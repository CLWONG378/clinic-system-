import os
import sqlite3
from datetime import datetime
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
DATABASE = os.getenv("DATABASE_PATH", str(BASE_DIR / "clinic.db"))


def migrate_treatment_records_table():
    conn = sqlite3.connect(DATABASE, timeout=15.0)
    conn.row_factory = sqlite3.Row
    cursor = conn.cursor()
    cursor.execute("PRAGMA busy_timeout = 5000")

    cursor.execute(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='treatment_records'"
    )
    if not cursor.fetchone():
        conn.close()
        print("Table 'treatment_records' does not exist. Skipped.")
        return

    cursor.execute("PRAGMA table_info(treatment_records)")
    existing_columns = {row["name"] for row in cursor.fetchall()}

    columns_to_add = [
        ("appointment_id", "INTEGER"),
        ("service", "TEXT"),
        ("doctor", "TEXT"),
        ("pain_score", "INTEGER"),
        ("created_at", "TEXT"),
    ]

    for col, col_type in columns_to_add:
        if col not in existing_columns:
            cursor.execute(f"ALTER TABLE treatment_records ADD COLUMN {col} {col_type}")
            print(f"Added '{col}' column to treatment_records table.")
        else:
            print(f"Column '{col}' already exists in treatment_records. Skipped.")

    now_iso = datetime.now().isoformat(timespec="seconds")
    cursor.execute(
        """
        UPDATE treatment_records
        SET created_at = COALESCE(NULLIF(TRIM(created_at), ''), NULLIF(TRIM(date), ''), ?)
        WHERE created_at IS NULL OR TRIM(created_at) = ''
        """,
        (now_iso,),
    )

    cursor.execute(
        "CREATE INDEX IF NOT EXISTS idx_treatment_records_patient_id ON treatment_records(patient_id)"
    )
    cursor.execute(
        "CREATE INDEX IF NOT EXISTS idx_treatment_records_appointment_id ON treatment_records(appointment_id)"
    )

    conn.commit()
    conn.close()
    print("Migration complete!")


if __name__ == "__main__":
    migrate_treatment_records_table()