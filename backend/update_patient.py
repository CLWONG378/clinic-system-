import os
import re
import sqlite3
from datetime import datetime
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DATABASE = os.getenv("DATABASE_PATH", str(BASE_DIR / "clinic.db"))


def normalize_phone(phone: str | None) -> str:
    """Strips spaces, dashes, and '+' so returning members match reliably."""
    if not phone:
        return ""
    return re.sub(r"[^\d]", "", phone)


def migrate_patients_table():
    conn = sqlite3.connect(DATABASE, timeout=15.0)
    conn.row_factory = sqlite3.Row
    try:
        cursor = conn.cursor()
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA busy_timeout=15000")

        cursor.execute("SELECT name FROM sqlite_master WHERE type='table' AND name='patients'")
        if not cursor.fetchone():
            print("Table 'patients' does not exist. Skipped.")
            return

        cursor.execute("PRAGMA table_info(patients)")
        existing_columns = {row["name"] for row in cursor.fetchall()}

        columns_to_add = [