import os
import re
from datetime import datetime
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import xlrd

from database import create_tables, get_connection, normalize_phone
from member_profile_store import save_patient_profile_file

EXCEL_PATH = os.getenv(
    "MEMBER_EXCEL_PATH",
    "/volume1/Lohas_Medical/Lohas Medical/1. 樂活醫療/1. 樂活醫療會員資料/會員記錄2026.xls",
)
SAVE_MEMBER_JSON_FILES = os.getenv("SAVE_MEMBER_JSON_FILES", "false").lower() == "true"

HEADER_ALIASES = {
    "member_code": ["會員no.", "會員no", "會員編號", "档案编号", "檔案編號", "編號", "member code", "member_code"],
    "name": ["姓 名", "姓名", "病人姓名", "會員姓名", "name", "patient name", "client name"],
    "gender": ["性別", "性别", "gender", "sex"],
    "address": ["聯絡地址", "地址", "住址", "address"],
    "email": ["e-mail address", "email", "e-mail", "電郵", "電子郵件", "邮箱"],
    "id_no": ["身份證號碼", "身分證號碼", "身份证号码", "hkid", "id no"],
    "birthday": ["出生日期", "生日", "dob", "birthday", "birth date"],
    "age": ["年齡", "年龄", "age"],
    "phone": ["聯絡電話", "電話", "手機", "手提", "tel", "phone", "mobile", "contact"],
    "phone2": ["聯絡電話2", "電話2", "第二電話", "phone2", "mobile2"],
    "source": ["會籍來源", "会籍来源", "來源", "source"],
    "receipt_no": ["收據號碼", "收据号码", "receipt no", "receipt"],
    "referrer_notes": ["備註(介紹人)", "備註（介紹人）", "备注(介绍人)", "介紹人", "備註", "备注", "notes", "remark"],
    "registered_at": ["登記日期", "登记日期", "註冊日期", "register date", "registered_at"],
    "doctor": ["跟進醫生", "跟进医生", "主診醫生", "doctor", "physician"],
}


def _norm_header(text: str) -> str:
    return re.sub(r"\s+", " ", str(text or "").strip().lower())


def _clean_text(val, datemode: int = 0, is_date: bool = False) -> str:
    if val is None:
        return ""
    if is_date and isinstance(val, (int, float)):
        try:
            dt = xlrd.xldate_as_datetime(val, datemode)
            return dt.strftime("%Y-%m-%d")
        except Exception:
            pass
    if isinstance(val, float):
        if val.is_integer():
            return str(int(val))
    return re.sub(r"\s+", " ", str(val).strip())


def _detect_columns(header_row: List[str]) -> Dict[str, int]:
    mapping: Dict[str, int] = {}
    normalized_headers = [_norm_header(h) for h in header_row]

    # Exact / normalized match first so "聯絡電話" and "聯絡電話2" never collide
    for field, aliases in HEADER_ALIASES.items():
        for idx, h in enumerate(normalized_headers):
            if not h:
                continue
            if any(h == _norm_header(alias) for alias in aliases):
                mapping[field] = idx
                break

    # Fallback substring match for any remaining unmapped fields
    for field, aliases in HEADER_ALIASES.items():
        if field in mapping:
            continue
        for idx, h in enumerate(normalized_headers):
            if not h or idx in mapping.values():
                continue
            if any(_norm_header(alias) in h for alias in aliases):
                mapping[field] = idx
                break

    return mapping


def _find_header_row(sheet) -> Tuple[int, Dict[str, int]]:
    max_scan = min(15, sheet.nrows)
    best_row = 0
    best_map: Dict[str, int] = {}
    for r in range(max_scan):
        row_vals = [str(sheet.cell_value(r, c)).strip() for c in range(sheet.ncols)]
        col_map = _detect_columns(row_vals)
        if len(col_map) > len(best_map):
            best_row = r
            best_map = col_map
    return best_row, best_map


def _generate_member_code(patient_id: int) -> str:
    year = datetime.now().year
    return f"LM-{year}-{patient_id:04d}"


def _merge_lines(existing: Optional[str], incoming_lines: List[str]) -> str:
    parts: List[str] = []
    seen = set()

    for block in [existing or "", "\n".join(incoming_lines)]:
        for line in str(block).splitlines():
            clean = line.strip()
            if clean and clean not in seen:
                seen.add(clean)
                parts.append(clean)

    return "\n".join(parts)


def sync_excel_members(excel_path: str = EXCEL_PATH) -> dict:
    path = Path(excel_path)
    if not path.exists():
        raise FileNotFoundError(f"Excel file not found: {path}")

    create_tables()
    wb = xlrd.open_workbook(str(path))
    sheet = wb.sheet_by_index(0)

    header_row_idx, col_map = _find_header_row(sheet)
    if "name" not in col_map and "phone" not in col_map:
        raise ValueError(
            f"Could not detect 'name' or 'phone' columns in header row {header_row_idx + 1}. "
            f"Detected: {col_map}"
        )

    conn = get_connection()
    cursor = conn.cursor()

    total_rows = 0
    inserted = 0
    updated = 0
    skipped = 0
    files_written = 0

    try:
        for r in range(header_row_idx + 1, sheet.nrows):
            total_rows += 1

            def get_val(field: str, is_date: bool = False) -> str:
                idx = col_map.get(field)
                if idx is None or idx >= sheet.ncols:
                    return ""
                cell = sheet.cell(r, idx)
                if cell.ctype == xlrd.XL_CELL_DATE:
                    return _clean_text(cell.value, wb.datemode, is_date=True)
                return _clean_text(cell.value, wb.datemode, is_date=is_date)

            member_code_in = get_val("member_code").upper()
            name = get_val("name")
            gender = get_val("gender")
            address = get_val("address")
            email = get_val("email")
            id_no = get_val("id_no")
            birthday = get_val("birthday", is_date=True)
            age = get_val("age")
            phone = get_val("phone")
            phone_norm = normalize_phone(phone)
            phone2 = get_val("phone2")
            source = get_val("source")
            receipt_no = get_val("receipt_no")
            referrer_notes = get_val("referrer_notes")
            registered_at = get_val("registered_at", is_date=True)
            doctor = get_val("doctor")

            if not name and not phone_norm and not email and not member_code_in:
                skipped += 1
                continue

            extra_notes: List[str] = []
            if id_no:
                extra_notes.append(f"身份證: {id_no}")
            if age:
                extra_notes.append(f"年齡: {age}")
            if phone2:
                extra_notes.append(f"聯絡電話2: {phone2}")
            if source:
                extra_notes.append(f"會籍來源: {source}")
            if receipt_no:
                extra_notes.append(f"收據號碼: {receipt_no}")
            if doctor:
                extra_notes.append(f"跟進醫生: {doctor}")
            if referrer_notes:
                extra_notes.append(f"備註(介紹人): {referrer_notes}")

            existing = None
            if member_code_in:
                cursor.execute(
                    "SELECT * FROM patients WHERE UPPER(member_code) = ? LIMIT 1",
                    (member_code_in,),
                )
                existing = cursor.fetchone()

            if not existing and phone_norm:
                cursor.execute(
                    "SELECT * FROM patients WHERE phone_normalized = ? LIMIT 1",
                    (phone_norm,),
                )
                existing = cursor.fetchone()

            if not existing and email:
                cursor.execute(
                    "SELECT * FROM patients WHERE LOWER(email) = ? LIMIT 1",
                    (email.lower(),),
                )
                existing = cursor.fetchone()

            if existing:
                patient_id = existing["id"]
                final_code = existing["member_code"] or member_code_in or _generate_member_code(patient_id)
                merged_notes = _merge_lines(existing["notes"], extra_notes)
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
                        notes = ?,
                        created_at = COALESCE(NULLIF(created_at, ''), NULLIF(?, ''))
                    WHERE id = ?
                    """,
                    (
                        final_code,
                        name,
                        phone,
                        phone_norm,
                        email,
                        birthday,
                        gender,
                        address,
                        merged_notes,
                        registered_at,
                        patient_id,
                    ),
                )
                updated += 1
            else:
                merged_notes = _merge_lines("", extra_notes)
                cursor.execute(
                    """
                    INSERT INTO patients (
                        member_code, name, phone, phone_normalized, email,
                        birthday, gender, address, notes, created_at
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(NULLIF(?, ''), CURRENT_TIMESTAMP))
                    """,
                    (
                        member_code_in or None,
                        name or "未命名會員",
                        phone,
                        phone_norm,
                        email,
                        birthday,
                        gender,
                        address,
                        merged_notes,
                        registered_at,
                    ),
                )
                patient_id = cursor.lastrowid
                final_code = member_code_in or _generate_member_code(patient_id)
                if not member_code_in:
                    cursor.execute(
                        "UPDATE patients SET member_code = ? WHERE id = ?",
                        (final_code, patient_id),
                    )
                inserted += 1

            if SAVE_MEMBER_JSON_FILES:
                save_patient_profile_file(cursor, patient_id)
                files_written += 1

        conn.commit()
    finally:
        conn.close()

    return {
        "excel_path": str(path),
        "header_row": header_row_idx + 1,
        "detected_columns": col_map,
        "total_data_rows": total_rows,
        "inserted": inserted,
        "updated": updated,
        "skipped": skipped,
        "files_written": files_written,
    }


if __name__ == "__main__":
    summary = sync_excel_members()
    print(summary)