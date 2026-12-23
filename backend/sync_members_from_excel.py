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

# Map common Traditional/Simplified Chinese or English column headers to DB fields
HEADER_ALIASES = {
    "member_code": ["會員編號", "档案编号", "檔案編號", "編號", "member code", "member_code", "id", "no", "code"],
    "name": ["姓名", "病人姓名", "會員姓名", "name", "patient name", "client name"],
    "phone": ["電話", "聯絡電話", "手機", "手提", "tel", "phone", "mobile", "contact"],
    "email": ["電郵", "電子郵件", "邮箱", "email", "e-mail"],
    "birthday": ["出生日期", "生日", "dob", "birthday", "birth date"],
    "gender": ["性別", "性别", "gender", "sex"],
    "address": ["地址", "住址", "address"],
    "medical_history": ["病歷", "過敏史", "病史", "既往病史", "medical history", "allergy"],
    "notes": ["備註", "备注", "紀錄", "記錄", "notes", "remark", "remarks"],
}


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
        # Avoid turning phone numbers like 91234567 into "91234567.0"
        if val.is_integer():
            return str(int(val))
    return str(val).strip()


def _detect_columns(header_row: List[str]) -> Dict[str, int]:
    mapping: Dict[str, int] = {}
    normalized_headers = [re.sub(r"\s+", " ", str(h).strip().lower()) for h in header_row]
    for field, aliases in HEADER_ALIASES.items():
        for idx, h in enumerate(normalized_headers):
            if not h:
                continue
            for alias in aliases:
                if alias.lower() in h:
                    mapping[field] = idx
                    break
            if field in mapping:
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


def _merge_notes(existing: Optional[str], incoming: str) -> str:
    old_txt = (existing or "").strip()
    new_txt = (incoming or "").strip()
    if not new_txt:
        return old_txt
    if not old_txt:
        return new_txt
    if new_txt in old_txt:
        return old_txt
    return f"{old_txt}\n{new_txt}"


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

            name = get_val("name")
            phone = get_val("phone")
            phone_norm = normalize_phone(phone)
            email = get_val("email")
            member_code_in = get_val("member_code").upper()
            birthday = get_val("birthday", is_date=True)
            gender = get_val("gender")
            address = get_val("address")
            medical_history = get_val("medical_history")
            notes = get_val("notes")

            if not name and not phone_norm and not email:
                skipped += 1
                continue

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
                        medical_history = ?,
                        notes = ?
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
                        _merge_notes(existing["medical_history"], medical_history),
                        _merge_notes(existing["notes"], notes),
                        patient_id,
                    ),
                )
                updated += 1
            else:
                cursor.execute(
                    """
                    INSERT INTO patients (
                        member_code, name, phone, phone_normalized, email,
                        birthday, gender, address, medical_history, notes
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
                        medical_history,
                        notes,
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