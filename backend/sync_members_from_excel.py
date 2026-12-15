import os
import re
import sqlite3
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, Optional

import xlrd

from database import create_tables, get_connection, normalize_phone
from member_profile_store import save_patient_profile_file

BASE_DIR = Path(__file__).resolve().parent
DEFAULT_XLS_PATH = (
    "/volume1/Lohas_Medical/Lohas Medical/1. 樂活醫療/1. 樂活醫療會員資料/會員記錄2026.xls"
)
EXCEL_PATH = Path(os.getenv("MEMBER_EXCEL_PATH", DEFAULT_XLS_PATH))


def _cell_str(val: Any) -> str:
    if val is None:
        return ""
    if isinstance(val, float) and val.is_integer():
        return str(int(val)).strip()
    return str(val).strip()


def _normalize_gender(raw: str) -> str:
    val = (raw or "").strip().upper()
    if val in {"M", "MALE", "男"}:
        return "男"
    if val in {"F", "FEMALE", "女"}:
        return "女"
    return (raw or "").strip()


def _normalize_date(raw: str, book: Optional[xlrd.Book] = None, cell_type: Optional[int] = None) -> str:
    val = (raw or "").strip()
    if not val:
        return ""
    if book is not None and cell_type == xlrd.XL_CELL_DATE:
        try:
            dt = xlrd.xldate_as_datetime(float(val), book.datemode)
            return dt.strftime("%Y-%m-%d")
        except Exception:
            pass
    for fmt in ("%d/%m/%Y", "%d-%m-%Y", "%Y/%m/%d", "%Y-%m-%d", "%d.%m.%Y"):
        try:
            return datetime.strptime(val, fmt).strftime("%Y-%m-%d")
        except ValueError:
            continue
    return val


def _build_legacy_notes(fields: Dict[str, str]) -> str:
    parts = []
    label_map = [
        ("id_no", "身份證"),
        ("source_ref", "會籍來源"),
        ("receipt_no", "收據號碼"),
        ("introducer", "介紹人"),
        ("reg_date", "登記日期"),
        ("doctor", "跟進醫生"),
        ("phone2", "電話2"),
        ("age", "年齡"),
    ]
    for key, label in label_map:
        v = (fields.get(key) or "").strip()
        if v:
            parts.append(f"{label}: {v}")
    return " | ".join(parts)


def _merge_notes(existing_notes: Optional[str], legacy_notes: str) -> str:
    base = (existing_notes or "").strip()
    extra = (legacy_notes or "").strip()
    if not extra:
        return base
    if not base:
        return extra
    if extra in base:
        return base
    return f"{base}\n[Excel匯入] {extra}"


def _find_existing_patient(cursor, member_code: str, phone_norm: str, name: str, email: str):
    if member_code:
        cursor.execute(
            "SELECT * FROM patients WHERE UPPER(TRIM(member_code)) = UPPER(TRIM(?)) LIMIT 1",
            (member_code,),
        )
        row = cursor.fetchone()
        if row:
            return row

    if phone_norm:
        cursor.execute(
            "SELECT * FROM patients WHERE phone_normalized = ? LIMIT 1",
            (phone_norm,),
        )
        row = cursor.fetchone()
        if row:
            return row

    if email:
        cursor.execute(
            "SELECT * FROM patients WHERE LOWER(TRIM(email)) = LOWER(TRIM(?)) LIMIT 1",
            (email,),
        )
        row = cursor.fetchone()
        if row:
            return row

    if name and phone_norm == "":
        cursor.execute(
            "SELECT * FROM patients WHERE TRIM(name) = TRIM(?) LIMIT 1",
            (name,),
        )
        row = cursor.fetchone()
        if row:
            return row

    return None


def sync_excel_members(xls_path: Path = EXCEL_PATH) -> Dict[str, Any]:
    if not xls_path.exists():
        raise FileNotFoundError(f"Excel file not found: {xls_path}")

    create_tables()

    book = xlrd.open_workbook(str(xls_path))
    sheet = book.sheet_by_index(0)

    if sheet.nrows < 2:
        return {"total_rows": 0, "inserted": 0, "updated": 0, "skipped": 0, "files_written": 0}

    # Build header lookup (supports minor spacing differences)
    headers = {}
    for col_idx in range(sheet.ncols):
        h = re.sub(r"\s+", "", _cell_str(sheet.cell_value(0, col_idx)))
        if h:
            headers[h] = col_idx

    def col_val(row_idx: int, *candidates: str) -> tuple:
        for cand in candidates:
            norm_cand = re.sub(r"\s+", "", cand)
            if norm_cand in headers:
                c = headers[norm_cand]
                return _cell_str(sheet.cell_value(row_idx, c)), sheet.cell_type(row_idx, c)
        return "", xlrd.XL_CELL_EMPTY

    conn = get_connection()
    cursor = conn.cursor()

    inserted = 0
    updated = 0
    skipped = 0
    files_written = 0
    synced_ids = []

    for r_idx in range(1, sheet.nrows):
        member_code, _ = col_val(r_idx, "會員No.", "會員編號", "MemberNo")
        name, _ = col_val(r_idx, "姓名", "姓 名", "Name")
        gender_raw, _ = col_val(r_idx, "性別", "Gender")
        address, _ = col_val(r_idx, "聯絡地址", "地址", "Address")
        email, _ = col_val(r_idx, "E-mailAddress", "Email", "電郵")
        id_no, _ = col_val(r_idx, "身份證號碼", "身份證", "ID")
        bday_raw, bday_type = col_val(r_idx, "出生日期", "Birthday")
        age, _ = col_val(r_idx, "年齡", "Age")
        phone1, _ = col_val(r_idx, "聯絡電話", "電話", "Phone")
        phone2, _ = col_val(r_idx, "聯絡電話2", "電話2", "Phone2")
        source_ref, _ = col_val(r_idx, "會籍來源", "Source")
        receipt_no, _ = col_val(r_idx, "收據號碼", "ReceiptNo")
        introducer, _ = col_val(r_idx, "備註(介紹人)", "介紹人", "備註")
        reg_raw, reg_type = col_val(r_idx, "登記日期", "RegisterDate")
        doctor, _ = col_val(r_idx, "跟進醫生", "Doctor")

        if not any([member_code, name, phone1, phone2, email]):
            skipped += 1
            continue

        clean_name = name or member_code or "未命名會員"
        primary_phone = phone1 or phone2
        phone_norm = normalize_phone(primary_phone)
        gender = _normalize_gender(gender_raw)
        birthday = _normalize_date(bday_raw, book, bday_type)
        reg_date = _normalize_date(reg_raw, book, reg_type)

        legacy_notes = _build_legacy_notes({
            "id_no": id_no,
            "source_ref": source_ref,
            "receipt_no": receipt_no,
            "introducer": introducer,
            "reg_date": reg_date,
            "doctor": doctor,
            "phone2": phone2 if phone1 else "",
            "age": age,
        })

        existing = _find_existing_patient(cursor, member_code, phone_norm, clean_name, email)

        if existing:
            patient_id = existing["id"]
            final_code = (existing["member_code"] or member_code or f"LM-{datetime.now().year}-{patient_id:04d}").strip()
            merged_notes = _merge_notes(existing["notes"], legacy_notes)

            cursor.execute(
                """
                UPDATE patients
                SET member_code = ?,
                    name = COALESCE(NULLIF(?, ''), name),
                    phone = COALESCE(NULLIF(?, ''), phone),
                    phone_normalized = COALESCE(NULLIF(?, ''), phone_normalized),
                    email = COALESCE(NULLIF(?, ''), email),
                    birthday = COALESCE(NULLIF(?, ''), birthday),
                    gender = COALESCE(NULLIF(?, ''), gender),
                    address = COALESCE(NULLIF(?, ''), address),
                    notes = ?
                WHERE id = ?
                """,
                (
                    final_code,
                    clean_name,
                    primary_phone,
                    phone_norm,
                    email,
                    birthday,
                    gender,
                    address,
                    merged_notes,
                    patient_id,
                ),
            )
            updated += 1
        else:
            cursor.execute(
                """
                INSERT INTO patients (
                    member_code, name, phone, phone_normalized, email,
                    birthday, gender, address, notes
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    member_code or None,
                    clean_name,
                    primary_phone,
                    phone_norm,
                    email,
                    birthday,
                    gender,
                    address,
                    legacy_notes,
                ),
            )
            patient_id = cursor.lastrowid
            final_code = (member_code or f"LM-{datetime.now().year}-{patient_id:04d}").strip()
            if not member_code:
                cursor.execute(
                    "UPDATE patients SET member_code = ? WHERE id = ?",
                    (final_code, patient_id),
                )
            inserted += 1

        saved = save_patient_profile_file(cursor, patient_id)
        if saved and saved.get("file_path"):
            files_written += 1
        synced_ids.append(patient_id)

    conn.commit()
    conn.close()

    return {
        "excel_path": str(xls_path),
        "total_data_rows": max(0, sheet.nrows - 1),
        "inserted": inserted,
        "updated": updated,
        "skipped": skipped,
        "files_written": files_written,
        "sample_patient_ids": synced_ids[:10],
    }


if __name__ == "__main__":
    summary = sync_excel_members()
    print("Excel member sync complete:", summary)