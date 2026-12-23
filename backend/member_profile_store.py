import json
import os
import re
import tempfile
from datetime import datetime
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent
PROFILES_DIR = Path(os.getenv("MEMBER_PROFILES_DIR", str(BASE_DIR / "member_profiles")))


def _safe_filename(member_code: str, patient_id: int) -> str:
    pid = int(patient_id)
    clean_code = re.sub(r"[^A-Za-z0-9_-]", "_", (member_code or "").strip()) or f"LM-{pid:04d}"
    return f"{clean_code}_id{pid}.json"


def get_patient_profile_file_path(member_code: str, patient_id: int) -> Path:
    root = PROFILES_DIR.resolve()
    root.mkdir(parents=True, exist_ok=True)
    target = (root / _safe_filename(member_code, patient_id)).resolve()
    if not str(target).startswith(str(root) + os.sep):
        raise ValueError("Invalid profile snapshot path")
    return target


def _atomic_write_json(file_path: Path, payload: dict) -> None:
    parent = file_path.parent
    fd, tmp_name = tempfile.mkstemp(prefix=".tmp_", suffix=".json", dir=str(parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            json.dump(payload, f, ensure_ascii=False, indent=2)
            f.flush()
            os.fsync(f.fileno())
        os.replace(tmp_name, file_path)
    except Exception:
        try:
            if os.path.exists(tmp_name):
                os.unlink(tmp_name)
        except OSError:
            pass
        raise


def save_patient_profile_file(cursor, patient_id: int) -> dict:
    """Builds a complete snapshot for patient_id and atomically saves it to disk."""
    cursor.execute(
        """
        SELECT id, member_code, name, phone, email, birthday, gender, address, medical_history, notes, created_at
        FROM patients
        WHERE id = ?
        """,
        (patient_id,),
    )
    patient = cursor.fetchone()
    if not patient:
        return {}

    cursor.execute(
        """
        SELECT id, service, doctor, appointment_date, appointment_time, status, payment_status, notes, google_event_id
        FROM appointments
        WHERE patient_id = ?
        ORDER BY appointment_date DESC, appointment_time DESC
        """,
        (patient_id,),
    )
    appointments = [dict(r) for r in cursor.fetchall()]

    cursor.execute(
        """
        SELECT id, appointment_id, service, doctor, date, pain_score, notes, image
        FROM treatment_records
        WHERE patient_id = ?
        ORDER BY date DESC, id DESC
        """,
        (patient_id,),
    )
    treatments = [dict(r) for r in cursor.fetchall()]

    cursor.execute(
        """
        SELECT id, date, next_followup_date, status, progress_rating, notes
        FROM followups
        WHERE patient_id = ?
        ORDER BY date DESC, id DESC
        """,
        (patient_id,),
    )
    followups = [dict(r) for r in cursor.fetchall()]

    cursor.execute(
        """
        SELECT
            pp.id, pkg.name, pkg.service, pkg.sessions, pp.used_sessions,
            pp.purchase_date, pp.expiry_date, pp.status
        FROM patient_packages pp
        JOIN packages pkg ON pkg.id = pp.package_id
        WHERE pp.patient_id = ?
        ORDER BY pp.id DESC
        """,
        (patient_id,),
    )
    packages = [
        {
            "id": p["id"],
            "name": p["name"],
            "service": p["service"],
            "total": p["sessions"],
            "used": p["used_sessions"],
            "remaining": int(p["sessions"] or 0) - int(p["used_sessions"] or 0),
            "purchase_date": p["purchase_date"],
            "expiry_date": p["expiry_date"],
            "status": p["status"],
        }
        for p in cursor.fetchall()
    ]

    cursor.execute(
        """
        SELECT id, appointment_id, item_type, item_name, amount, currency, method, transaction_ref, status, paid_at, created_at
        FROM payments
        WHERE patient_id = ?
        ORDER BY id DESC
        """,
        (patient_id,),
    )
    payments = [dict(r) for r in cursor.fetchall()]

    cursor.execute(
        """
        SELECT id, appointment_id, payment_id, receipt_no, item_type, item_name, amount, currency, method, transaction_ref, diagnosis, issued_at
        FROM receipts
        WHERE patient_id = ?
        ORDER BY id DESC
        """,
        (patient_id,),
    )
    receipts = [dict(r) for r in cursor.fetchall()]

    member_code = patient["member_code"] or f"LM-{datetime.now().year}-{patient_id:04d}"
    file_path = get_patient_profile_file_path(member_code, patient_id)

    payload = {
        "updated_at": datetime.now().isoformat(timespec="seconds"),
        "profile_file": file_path.name,
        "id": patient["id"],
        "member_code": member_code,
        "name": patient["name"],
        "phone": patient["phone"],
        "email": patient["email"],
        "birthday": patient["birthday"],
        "gender": patient["gender"],
        "address": patient["address"],
        "medical_history": patient["medical_history"],
        "notes": patient["notes"],
        "created_at": patient["created_at"],
        "appointments": appointments,
        "treatments": treatments,
        "followups": followups,
        "packages": packages,
        "payments": payments,
        "receipts": receipts,
    }

    _atomic_write_json(file_path, payload)

    return {"file_name": file_path.name, "file_path": str(file_path), "data": payload}


def load_patient_profile_file(member_code: str, patient_id: int) -> dict:
    file_path = get_patient_profile_file_path(member_code, patient_id)
    if not file_path.exists():
        return {}
    try:
        with open(file_path, "r", encoding="utf-8") as f:
            data = json.load(f)
            return data if isinstance(data, dict) else {}
    except (json.JSONDecodeError, OSError):
        return {}