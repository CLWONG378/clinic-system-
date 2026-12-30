import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import shutil
import sqlite3
import time
import uuid
from datetime import datetime
from pathlib import Path
from typing import Optional, Tuple
from fastapi import Body, Depends, FastAPI, File, Form, HTTPException, Request, Response, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from database import create_tables, get_connection, normalize_phone
from google_calendar_sync import (
    sync_booking_to_google_calendar,
    update_google_calendar_event_status,
)
from member_profile_store import (
    load_patient_profile_file,
    save_patient_profile_file,
)
from receipt_generator import RECEIPTS_DIR, build_receipt_context, generate_receipt_pdf

app = FastAPI(title="LOHAS Medical Clinic System")

# --- Setup Directory Paths ---
BASE_DIR = Path(__file__).resolve().parent
ROOT_DIR = BASE_DIR.parent if BASE_DIR.name == "backend" else BASE_DIR

ADMIN_DIR = ROOT_DIR / "admin"
PAGES_DIR = ROOT_DIR / "pages"
ASSETS_DIR = ROOT_DIR / "assets"
UPLOADS_DIR = BASE_DIR / "uploads"

os.makedirs(UPLOADS_DIR, exist_ok=True)
os.makedirs(RECEIPTS_DIR, exist_ok=True)

# --- CORS Middleware ---
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://127.0.0.1:5500",
        "http://localhost:5500",
        "https://lohas.synology.me",
        "https://lohasmedical.synology.me",
        "https://www.lohas.com.hk",
        "http://www.lohas.com.hk",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Initialize database tables and safe migrations on startup
create_tables()

# Authoritative service consultation fees (HK$)
SERVICE_PRICES_HKD = {
    "pain_rehabilitation": 700.0,
    "spinal_correction": 700.0,
    "postpartum_recovery": 700.0,
    "posture_adjustment": 700.0,
    "foot_treatment": 700.0,
    "chinese_orthopedics": 500.0,
    "psychological_consultation": 800.0,
    "nutrition": 600.0,
    "online_consultation": 400.0,
}

# Payment methods that require manual / admin confirmation before marking Paid
DEFERRED_PAYMENT_KEYWORDS = (
    "clinic",
    "到診",
    "fps",
    "轉數快",
    "payme",
    "alipay",
    "支付寶",
    "wechat",
    "微信",
)

# --- Security & Session Config ---
ADMIN_USERNAME = os.getenv("ADMIN_USERNAME", "lohasmedical")
ADMIN_PASSWORD = os.getenv("ADMIN_PASSWORD", "Lohas21857548")
ADMIN_SESSION_SECRET = os.getenv("ADMIN_SESSION_SECRET") or secrets.token_hex(32)
ADMIN_COOKIE_NAME = "lohas_admin_session"
ADMIN_SESSION_TTL_SECONDS = int(os.getenv("ADMIN_SESSION_TTL_SECONDS", "43200"))  # 12 hours
ADMIN_COOKIE_SECURE = os.getenv("ADMIN_COOKIE_SECURE", "true").lower() == "true"

PATIENT_COOKIE_NAME = "lohas_patient_session"
PATIENT_SESSION_TTL_SECONDS = int(os.getenv("PATIENT_SESSION_TTL_SECONDS", "2592000"))  # 30 days

# Disable duplicate plaintext JSON profile files on disk by default
SAVE_MEMBER_JSON_FILES = os.getenv("SAVE_MEMBER_JSON_FILES", "false").lower() == "true"

PASSWORD_POLICY_MSG = (
    "密碼須至少 8 個字元，並包含大寫字母、小寫字母、數字及特殊符號 "
    "(Password must be at least 8 chars with uppercase, lowercase, number, and special character)"
)


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(encoded: str) -> bytes:
    padding = "=" * (-len(encoded) % 4)
    return base64.urlsafe_b64decode(encoded + padding)


def _create_admin_token(username: str) -> str:
    payload = {
        "sub": username,
        "exp": int(time.time()) + ADMIN_SESSION_TTL_SECONDS,
    }
    payload_b64 = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = hmac.new(
        ADMIN_SESSION_SECRET.encode("utf-8"),
        payload_b64.encode("ascii"),
        hashlib.sha256,
    ).digest()
    return f"{payload_b64}.{_b64url_encode(sig)}"


def _verify_admin_token(token: Optional[str]) -> Optional[str]:
    if not token or "." not in token:
        return None
    try:
        payload_b64, sig_b64 = token.split(".", 1)
        expected_sig = hmac.new(
            ADMIN_SESSION_SECRET.encode("utf-8"),
            payload_b64.encode("ascii"),
            hashlib.sha256,
        ).digest()
        if not hmac.compare_digest(_b64url_encode(expected_sig), sig_b64):
            return None
        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
        if int(payload.get("exp", 0)) < int(time.time()):
            return None
        return payload.get("sub")
    except Exception:
        return None


def _create_patient_token(patient_id: int) -> str:
    payload = {
        "pid": int(patient_id),
        "exp": int(time.time()) + PATIENT_SESSION_TTL_SECONDS,
    }
    payload_b64 = _b64url_encode(json.dumps(payload, separators=(",", ":")).encode("utf-8"))
    sig = hmac.new(
        ADMIN_SESSION_SECRET.encode("utf-8"),
        payload_b64.encode("ascii"),
        hashlib.sha256,
    ).digest()
    return f"{payload_b64}.{_b64url_encode(sig)}"


def _verify_patient_token(token: Optional[str]) -> Optional[int]:
    if not token or "." not in token:
        return None
    try:
        payload_b64, sig_b64 = token.split(".", 1)
        expected_sig = hmac.new(
            ADMIN_SESSION_SECRET.encode("utf-8"),
            payload_b64.encode("ascii"),
            hashlib.sha256,
        ).digest()
        if not hmac.compare_digest(_b64url_encode(expected_sig), sig_b64):
            return None
        payload = json.loads(_b64url_decode(payload_b64).decode("utf-8"))
        if int(payload.get("exp", 0)) < int(time.time()):
            return None
        return int(payload.get("pid"))
    except Exception:
        return None


def _set_patient_cookie(response: Response, patient_id: int) -> None:
    response.set_cookie(
        key=PATIENT_COOKIE_NAME,
        value=_create_patient_token(patient_id),
        max_age=PATIENT_SESSION_TTL_SECONDS,
        httponly=True,
        samesite="lax",
        secure=ADMIN_COOKIE_SECURE,
        path="/",
    )


def require_admin(request: Request) -> str:
    """Blocks unauthenticated API calls to protected admin endpoints."""
    token = request.cookies.get(ADMIN_COOKIE_NAME)
    username = _verify_admin_token(token)
    if not username:
        raise HTTPException(
            status_code=401,
            detail="未授權：請先登入管理員帳號 (Admin login required)",
        )
    return username


def _maybe_save_profile_file(cursor, patient_id: int) -> None:
    if SAVE_MEMBER_JSON_FILES:
        save_patient_profile_file(cursor, patient_id)


def _is_deferred_payment_method(method: Optional[str]) -> bool:
    clean = (method or "").strip().lower()
    return any(keyword in clean for keyword in DEFERRED_PAYMENT_KEYWORDS)


def _validate_strong_password(password: str) -> Optional[str]:
    if not password or len(password) < 8:
        return PASSWORD_POLICY_MSG
    if not re.search(r"[A-Z]", password):
        return PASSWORD_POLICY_MSG
    if not re.search(r"[a-z]", password):
        return PASSWORD_POLICY_MSG
    if not re.search(r"\d", password):
        return PASSWORD_POLICY_MSG
    if not re.search(r"[^A-Za-z0-9]", password):
        return PASSWORD_POLICY_MSG
    return None


def _hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    iterations = 200_000
    dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), iterations)
    return f"pbkdf2_sha256${iterations}${salt}${dk.hex()}"


def _verify_password(password: str, stored_hash: Optional[str]) -> bool:
    if not stored_hash:
        return False
    try:
        algo, iter_str, salt, expected_hex = stored_hash.split("$", 3)
        if algo != "pbkdf2_sha256":
            return False
        iterations = int(iter_str)
        dk = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt.encode("utf-8"), iterations)
        return hmac.compare_digest(dk.hex(), expected_hex)
    except Exception:
        return False


def _unlink_paths_safely(base_dir: Path, rel_paths, *, basename_only: bool = False) -> None:
    base_resolved = base_dir.resolve()
    for rel in rel_paths:
        if not rel:
            continue
        target = (base_dir / Path(rel).name if basename_only else base_dir / rel).resolve()
        if str(target).startswith(str(base_resolved)) and target.exists():
            try:
                target.unlink()
            except OSError:
                pass


def _build_patient_portal_payload(cursor, patient_row) -> dict:
    pid = patient_row["id"]

    cursor.execute(
        """
        SELECT id, service, doctor, appointment_date, appointment_time, status, payment_status
        FROM appointments
        WHERE patient_id = ?
        ORDER BY appointment_date DESC, appointment_time DESC
        """,
        (pid,),
    )
    appointments = [dict(r) for r in cursor.fetchall()]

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
        (pid,),
    )
    packages = [
        {
            "id": r["id"],
            "name": r["name"],
            "service": r["service"],
            "total": r["sessions"],
            "used": r["used_sessions"],
            "remaining": r["sessions"] - r["used_sessions"],
            "purchase_date": r["purchase_date"],
            "expiry_date": r["expiry_date"],
            "status": r["status"],
        }
        for r in cursor.fetchall()
    ]

    cursor.execute(
        """
        SELECT
            pay.id, pay.appointment_id, pay.item_type, pay.item_name,
            pay.amount, pay.currency, pay.method, pay.transaction_ref,
            pay.status, pay.paid_at, pay.created_at,
            r.id AS receipt_id, r.receipt_no
        FROM payments pay
        LEFT JOIN receipts r
          ON r.payment_id = pay.id
          OR (r.payment_id IS NULL AND r.appointment_id IS NOT NULL AND r.appointment_id = pay.appointment_id)
        WHERE pay.patient_id = ?
        ORDER BY pay.id DESC
        """,
        (pid,),
    )
    payments = [
        {
            **dict(r),
            "download_url": f"/receipt/{r['receipt_id']}/download" if r["receipt_id"] else None,
        }
        for r in cursor.fetchall()
    ]

    cursor.execute(
        """
        SELECT r.id, r.receipt_no, r.item_type, r.item_name, r.amount, r.currency,
               r.method, p.status, r.issued_at
        FROM receipts r
        LEFT JOIN payments p ON r.payment_id = p.id
        WHERE r.patient_id = ?
        ORDER BY r.id DESC
        """,
        (pid,),
    )
    receipts = [
        {
            **dict(r),
            "download_url": f"/receipt/{r['id']}/download",
        }
        for r in cursor.fetchall()
    ]

    cursor.execute(
        """
        SELECT id, date, service, doctor, pain_score
        FROM treatment_records
        WHERE patient_id = ?
        ORDER BY date DESC, id DESC
        """,
        (pid,),
    )
    treatments = [dict(r) for r in cursor.fetchall()]

    cursor.execute(
        """
        SELECT id, date, next_followup_date, status, progress_rating
        FROM followups
        WHERE patient_id = ?
        ORDER BY date DESC, id DESC
        """,
        (pid,),
    )
    followups = [dict(r) for r in cursor.fetchall()]

    return {
        "member": {
            "member_code": patient_row["member_code"] or "NA",
            "name": patient_row["name"] or "NA",
            "phone": patient_row["phone"] or "NA",
            "email": patient_row["email"] or "NA",
            "birthday": patient_row["birthday"] or "NA",
            "gender": patient_row["gender"] or "NA",
            "created_at": patient_row["created_at"] or "NA",
        },
        "appointments": appointments,
        "packages": packages,
        "payments": payments,
        "receipts": receipts,
        "treatments": treatments,
        "followups": followups,
    }


# --- Pydantic Data Models ---

class AdminLoginRequest(BaseModel):
    username: str
    password: str

class ContactInquiryCreate(BaseModel):
    name: str
    phone: str
    message: str
    website: Optional[str] = ""

class InquiryStatusUpdate(BaseModel):
    status: str

class MemberLoginRequest(BaseModel):
    phone: Optional[str] = ""
    email: Optional[str] = ""
    member_code: Optional[str] = ""

class PatientPortalLoginRequest(BaseModel):
    phone: Optional[str] = ""
    email: Optional[str] = ""
    member_code: Optional[str] = ""

class PatientPhoneCheckRequest(BaseModel):
    phone: str

class PatientPasswordLoginRequest(BaseModel):
    phone: str
    password: str

class PatientSetPasswordRequest(BaseModel):
    phone: str
    password: str
    confirm_password: Optional[str] = ""

class PackageCreate(BaseModel):
    name: str
    service: Optional[str] = ""
    sessions: int
    price: Optional[float] = 0.0

class Booking(BaseModel):
    name: str
    phone: str
    email: Optional[str] = ""
    service: str
    doctor: str
    appointment_date: str
    appointment_time: str
    source: Optional[str] = "web"
    notes: Optional[str] = ""
    amount: Optional[float] = 0.0
    payment_method: Optional[str] = ""
    transaction_ref: Optional[str] = ""
    payment_status: Optional[str] = "Unpaid"
    diagnosis: Optional[str] = ""
    receipt_category: Optional[str] = None

class PaymentConfirm(BaseModel):
    appointment_id: int
    amount: float
    method: str = "Online"
    transaction_ref: str = ""
    diagnosis: Optional[str] = ""
    receipt_category: Optional[str] = None

class DirectPaymentCreate(BaseModel):
    patient_id: int
    appointment_id: Optional[int] = None
    item_type: str = "treatment"
    item_name: str
    service: Optional[str] = ""
    amount: float
    method: str = "Online"
    transaction_ref: Optional[str] = ""
    diagnosis: Optional[str] = ""
    receipt_category: Optional[str] = None

class PaymentUpdate(BaseModel):
    item_name: Optional[str] = None
    amount: Optional[float] = None
    method: Optional[str] = None
    status: Optional[str] = None
    transaction_ref: Optional[str] = None
    reason: str

class AppointmentDetailsUpdate(BaseModel):
    service: str
    doctor: str
    appointment_date: str
    appointment_time: str
    status: str
    notes: Optional[str] = ""

class PatientPackageCreate(BaseModel):
    patient_id: int
    package_id: int
    purchase_date: str
    expiry_date: Optional[str] = None

class PatientPackageUpdate(BaseModel):
    used_sessions: int
    expiry_date: Optional[str] = None
    status: str

class PackageConsume(BaseModel):
    patient_id: int
    service: str

class TreatmentUpdate(BaseModel):
    date: str
    service: str
    doctor: Optional[str] = ""
    pain_score: Optional[int] = None
    notes: str

class FollowupCreate(BaseModel):
    patient_id: int
    date: str
    status: str
    notes: str
    next_followup_date: Optional[str] = None
    progress_rating: Optional[str] = None

class FollowupUpdate(BaseModel):
    date: str
    next_followup_date: Optional[str] = None
    status: str
    progress_rating: Optional[str] = None
    notes: str

class PatientUpdate(BaseModel):
    name: str
    phone: str
    email: Optional[str] = ""
    birthday: Optional[str] = ""
    gender: Optional[str] = ""
    address: Optional[str] = ""
    medical_history: Optional[str] = ""
    notes: Optional[str] = ""

# --- Helper Functions ---

def _generate_member_code(patient_id: int) -> str:
    year = datetime.now().year
    return f"LM-{year}-{patient_id:04d}"


def _find_or_create_patient(cursor, name: str, phone: str, email: str) -> Tuple[int, str, bool]:
    phone_norm = normalize_phone(phone)
    clean_email = (email or "").strip().lower()
    clean_name = (name or "").strip()

    existing = None
    if phone_norm:
        cursor.execute(
            "SELECT id, member_code FROM patients WHERE phone_normalized = ? LIMIT 1",
            (phone_norm,)
        )
        existing = cursor.fetchone()

    if not existing and clean_email:
        cursor.execute(
            "SELECT id, member_code FROM patients WHERE LOWER(email) = ? LIMIT 1",
            (clean_email,)
        )
        existing = cursor.fetchone()

    if existing:
        patient_id = existing["id"]
        member_code = existing["member_code"] or _generate_member_code(patient_id)
        if not existing["member_code"]:
            cursor.execute(
                "UPDATE patients SET member_code = ? WHERE id = ?",
                (member_code, patient_id)
            )
        if clean_name:
            cursor.execute(
                "UPDATE patients SET name = ? WHERE id = ?",
                (clean_name, patient_id)
            )
        if clean_email:
            cursor.execute(
                "UPDATE patients SET email = COALESCE(NULLIF(email, ''), ?) WHERE id = ?",
                (email.strip(), patient_id)
            )
        return patient_id, member_code, False

    cursor.execute(
        """
        INSERT INTO patients (name, phone, phone_normalized, email)
        VALUES (?, ?, ?, ?)
        """,
        (clean_name, phone.strip(), phone_norm, (email or "").strip())
    )
    patient_id = cursor.lastrowid
    member_code = _generate_member_code(patient_id)

    cursor.execute(
        "UPDATE patients SET member_code = ? WHERE id = ?",
        (member_code, patient_id)
    )
    return patient_id, member_code, True


def _issue_receipt_record(
    cursor,
    *,
    patient_id: int,
    amount: float,
    method: str = "Online",
    transaction_ref: str = "",
    diagnosis: str = "",
    item_type: str = "treatment",
    item_name: str = "",
    service: str = "",
    appointment_id: Optional[int] = None,
    payment_id: Optional[int] = None,
    category_override: Optional[str] = None,
) -> dict:
    if payment_id is not None:
        cursor.execute(
            "SELECT id, receipt_no FROM receipts WHERE payment_id = ? LIMIT 1",
            (payment_id,)
        )
        existing = cursor.fetchone()
        if existing:
            return {
                "receipt_id": existing["id"],
                "receipt_no": existing["receipt_no"],
                "download_url": f"/receipt/{existing['id']}/download",
            }
    elif appointment_id is not None:
        cursor.execute(
            "SELECT id, receipt_no FROM receipts WHERE appointment_id = ? LIMIT 1",
            (appointment_id,)
        )
        existing = cursor.fetchone()
        if existing:
            return {
                "receipt_id": existing["id"],
                "receipt_no": existing["receipt_no"],
                "download_url": f"/receipt/{existing['id']}/download",
            }

    cursor.execute(
        "SELECT member_code, name FROM patients WHERE id = ?",
        (patient_id,)
    )
    patient = cursor.fetchone()
    if not patient:
        raise HTTPException(status_code=404, detail="Patient not found for receipt generation")

    now = datetime.now()
    issue_date = now.strftime("%Y-%m-%d")
    date_compact = now.strftime("%Y%m%d")

    cursor.execute(
        "SELECT COUNT(*) + 1 AS seq FROM receipts WHERE receipt_no LIKE ?",
        (f"RCPT-{date_compact}-%",)
    )
    seq = cursor.fetchone()["seq"]
    receipt_no = f"RCPT-{date_compact}-{seq:04d}"
    file_no = patient["member_code"] or _generate_member_code(patient_id)

    resolved_category = category_override
    if not resolved_category:
        if item_type == "product":
            resolved_category = "product"
        elif item_type == "package" and not service:
            resolved_category = "physio"

    context = build_receipt_context(
        receipt_no=receipt_no,
        issue_date=issue_date,
        file_no=file_no,
        patient_name=patient["name"] or "",
        service=service,
        amount=amount,
        diagnosis=diagnosis or item_name,
        category_override=resolved_category,
    )

    receipt_path = generate_receipt_pdf(context)
    rel_path = str(receipt_path.relative_to(RECEIPTS_DIR))

    cursor.execute(
        """
        INSERT INTO receipts (
            receipt_no, appointment_id, payment_id, patient_id,
            item_type, item_name, amount, method, transaction_ref, diagnosis, file_path, issued_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (
            receipt_no,
            appointment_id,
            payment_id,
            patient_id,
            item_type,
            item_name,
            float(amount or 0),
            method or "Online",
            transaction_ref or "",
            diagnosis or "",
            rel_path,
            now.isoformat(timespec="seconds"),
        )
    )
    receipt_id = cursor.lastrowid

    return {
        "receipt_id": receipt_id,
        "receipt_no": receipt_no,
        "download_url": f"/receipt/{receipt_id}/download",
    }

# --- Admin Auth Endpoints ---

@app.post("/admin/login")
def admin_login(data: AdminLoginRequest, response: Response):
    valid_user = hmac.compare_digest(data.username.strip(), ADMIN_USERNAME)
    valid_pass = hmac.compare_digest(data.password, ADMIN_PASSWORD)
    if not (valid_user and valid_pass):
        raise HTTPException(
            status_code=401,
            detail="登入名稱或密碼錯誤 (Invalid admin username or password)",
        )
    token = _create_admin_token(ADMIN_USERNAME)
    response.set_cookie(
        key=ADMIN_COOKIE_NAME,
        value=token,
        max_age=ADMIN_SESSION_TTL_SECONDS,
        httponly=True,
        samesite="lax",
        secure=ADMIN_COOKIE_SECURE,
        path="/",
    )
    return {"message": "Login successful", "username": ADMIN_USERNAME}

@app.post("/admin/logout")
def admin_logout(response: Response):
    response.delete_cookie(key=ADMIN_COOKIE_NAME, path="/")
    return {"message": "Logged out"}

@app.get("/admin/session")
def admin_session(admin_user: str = Depends(require_admin)):
    return {"authenticated": True, "username": admin_user}

# --- Public Endpoints ---

@app.get("/favicon.ico", include_in_schema=False)
def favicon():
    favicon_path = ASSETS_DIR / "favicon.ico"
    if favicon_path.exists():
        return FileResponse(favicon_path)
    return {"message": "No favicon set"}

@app.post("/contact")
def create_contact_inquiry(data: ContactInquiryCreate):
    if (data.website or "").strip():
        return {"message": "查詢已送出，我們會盡快聯絡您", "id": 0}

    clean_name = (data.name or "").strip()
    clean_phone = (data.phone or "").strip()
    clean_message = (data.message or "").strip()

    if not clean_name or not clean_phone or not clean_message:
        raise HTTPException(
            status_code=400,
            detail="請填寫姓名、電話及留言內容 (Name, phone, and message are required)",
        )

    now_iso = datetime.now().isoformat(timespec="seconds")
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute(
        """
        INSERT INTO inquiries (name, phone, phone_normalized, message, status, created_at)
        VALUES (?, ?, ?, ?, 'New', ?)
        """,
        (clean_name, clean_phone, normalize_phone(clean_phone), clean_message, now_iso),
    )
    inquiry_id = cursor.lastrowid
    conn.commit()
    conn.close()

    return {
        "message": "查詢已送出，我們會盡快聯絡您",
        "id": inquiry_id,
        "created_at": now_iso,
    }

@app.get("/booked-slots")
def get_booked_slots(doctor: str, appointment_date: str):
    conn = get_connection()
    cursor = conn.cursor()

    cursor.execute(
        """
        SELECT appointment_time
        FROM appointments
        WHERE doctor = ?
          AND appointment_date = ?
          AND COALESCE(status, 'Pending') NOT IN ('Cancelled', 'cancelled')
        """,
        (doctor, appointment_date)
    )
    rows = cursor.fetchall()
    conn.close()

    return {"booked_times": [row["appointment_time"] for row in rows]}

@app.post("/booking")
def create_booking(booking: Booking):
    conn = get_connection()
    cursor = conn.cursor()
    receipt_info = None

    try:
        cursor.execute(
            """
            SELECT id FROM appointments
            WHERE doctor = ?
              AND appointment_date = ?
              AND appointment_time = ?
              AND COALESCE(status, 'Pending') NOT IN ('Cancelled', 'cancelled')
            """,
            (booking.doctor, booking.appointment_date, booking.appointment_time)
        )
        if cursor.fetchone():
            raise HTTPException(
                status_code=409,
                detail="此時段已被預約 (This time slot is already booked)"
            )

        patient_id, member_code, is_new_member = _find_or_create_patient(
            cursor, booking.name, booking.phone, booking.email or ""
        )

        requested_paid = (booking.payment_status or "").lower() == "paid"
        is_deferred = _is_deferred_payment_method(booking.payment_method)
        is_paid = requested_paid and not is_deferred
        appt_status = "Confirmed" if is_paid else "Pending"
        pay_status = "Paid" if is_paid else "Unpaid"
        resolved_amount = (
            SERVICE_PRICES_HKD.get(booking.service, float(booking.amount or 0.0))
            if is_paid
            else 0.0
        )

        cursor.execute(
            """
            INSERT INTO appointments (
                patient_id, service, doctor, appointment_date, appointment_time,
                status, payment_status, source, notes
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                patient_id,
                booking.service,
                booking.doctor,
                booking.appointment_date,
                booking.appointment_time,
                appt_status,
                pay_status,
                booking.source or "web",
                booking.notes or ""
            )
        )
        appointment_id = cursor.lastrowid

        google_event_id = sync_booking_to_google_calendar(
            appointment_id=appointment_id,
            patient_name=booking.name.strip(),
            patient_phone=booking.phone.strip(),
            doctor=booking.doctor,
            service=booking.service,
            appointment_date=booking.appointment_date,
            appointment_time=booking.appointment_time,
            status=appt_status,
            payment_status=pay_status,
            notes=booking.notes or "",
        )
        if google_event_id:
            cursor.execute(
                "UPDATE appointments SET google_event_id = ? WHERE id = ?",
                (google_event_id, appointment_id),
            )

        payment_id = None
        paid_timestamp = datetime.now().isoformat(timespec="seconds") if is_paid else None

        if is_paid or resolved_amount > 0:
            cursor.execute(
                """
                INSERT INTO payments (
                    appointment_id, patient_id, item_type, item_name,
                    amount, method, transaction_ref, status, paid_at
                )
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    appointment_id,
                    patient_id,
                    "treatment",
                    booking.service,
                    resolved_amount,
                    booking.payment_method or "Online",
                    booking.transaction_ref or "",
                    pay_status,
                    paid_timestamp
                )
            )
            payment_id = cursor.lastrowid

        if is_paid:
            receipt_info = _issue_receipt_record(
                cursor,
                patient_id=patient_id,
                amount=resolved_amount,
                method=booking.payment_method or "Online",
                transaction_ref=booking.transaction_ref or "",
                diagnosis=booking.diagnosis or "",
                item_type="treatment",
                item_name=booking.service,
                service=booking.service,
                appointment_id=appointment_id,
                payment_id=payment_id,
                category_override=booking.receipt_category,
            )

        _maybe_save_profile_file(cursor, patient_id)
        conn.commit()
    except sqlite3.IntegrityError:
        conn.rollback()
        raise HTTPException(
            status_code=409,
            detail="此時段剛剛已被預約 (This time slot was just booked)"
        )
    finally:
        conn.close()

    return {
        "message": "預約成功！ (Booking created successfully)",
        "appointment_id": appointment_id,
        "patient_id": patient_id,
        "member_code": member_code,
        "is_new_member": is_new_member,
        "status": appt_status,
        "payment_status": pay_status,
        "amount": resolved_amount,
        "expected_amount": SERVICE_PRICES_HKD.get(booking.service, float(booking.amount or 0.0)),
        "google_event_id": google_event_id,
        "receipt": receipt_info,
    }

@app.get("/booking/{appointment_id}/status")
def get_booking_status(appointment_id: int):
    """Public non-PII status check for /pages/booking-status.html polling."""
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute(
        """
        SELECT
            a.id,
            a.service,
            a.doctor,
            a.appointment_date,
            a.appointment_time,
            a.status,
            a.payment_status,
            p.member_code,
            r.id AS receipt_id,
            r.receipt_no
        FROM appointments a
        LEFT JOIN patients p ON a.patient_id = p.id
        LEFT JOIN receipts r ON r.appointment_id = a.id
        WHERE a.id = ?
        ORDER BY r.id DESC
        LIMIT 1
        """,
        (appointment_id,),
    )
    row = cursor.fetchone()
    conn.close()

    if not row:
        raise HTTPException(status_code=404, detail="Booking not found")

    return {
        "id": row["id"],
        "member_code": row["member_code"] or "NA",
        "service": row["service"],
        "doctor": row["doctor"],
        "appointment_date": row["appointment_date"],
        "appointment_time": row["appointment_time"],
        "status": row["status"],
        "payment_status": row["payment_status"],
        "receipt_no": row["receipt_no"],
        "receipt_download_url": f"/receipt/{row['receipt_id']}/download" if row["receipt_id"] else None,
    }

@app.post("/patient/check-phone")
def patient_check_phone(data: PatientPhoneCheckRequest):
    phone_norm = normalize_phone(data.phone or "")
    if not phone_norm:
        raise HTTPException(status_code=400, detail="請輸入有效電話號碼 (Valid phone required)")

    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute(
        """
        SELECT id, name, member_code, password_hash
        FROM patients
        WHERE phone_normalized = ?
        LIMIT 1
        """,
        (phone_norm,),
    )
    row = cursor.fetchone()
    conn.close()

    if not row:
        raise HTTPException(status_code=404, detail="找不到此電話的會員記錄 (Member not found)")

    return {
        "exists": True,
        "has_password": bool(row["password_hash"]),
        "member_code": row["member_code"] or "NA",
        "masked_name": (row["name"][0] + "**") if row["name"] else "NA",
    }

@app.post("/patient/login-password")
def patient_login_password(data: PatientPasswordLoginRequest, response: Response):
    phone_norm = normalize_phone(data.phone or "")
    if not phone_norm or not data.password:
        raise HTTPException(status_code=400, detail="請輸入電話號碼及密碼")

    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute(
        """
        SELECT id, member_code, name, phone, email, birthday, gender, created_at, password_hash
        FROM patients
        WHERE phone_normalized = ?
        LIMIT 1
        """,
        (phone_norm,),
    )
    patient = cursor.fetchone()

    if not patient:
        conn.close()
        raise HTTPException(status_code=404, detail="找不到會員記錄")

    if not patient["password_hash"]:
        conn.close()
        raise HTTPException(status_code=409, detail="此帳號尚未設定密碼，請先建立密碼")

    if not _verify_password(data.password, patient["password_hash"]):
        conn.close()
        raise HTTPException(status_code=401, detail="密碼錯誤 (Incorrect password)")

    payload = _build_patient_portal_payload(cursor, patient)
    conn.close()
    _set_patient_cookie(response, patient["id"])
    return payload

@app.post("/patient/set-password")
def patient_set_password(data: PatientSetPasswordRequest, response: Response):
    phone_norm = normalize_phone(data.phone or "")
    if not phone_norm:
        raise HTTPException(status_code=400, detail="請輸入有效電話號碼")

    if data.confirm_password and data.password != data.confirm_password:
        raise HTTPException(status_code=400, detail="兩次輸入的密碼不一致")

    policy_err = _validate_strong_password(data.password or "")
    if policy_err:
        raise HTTPException(status_code=400, detail=policy_err)

    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute(
        """
        SELECT id, member_code, name, phone, email, birthday, gender, created_at, password_hash
        FROM patients
        WHERE phone_normalized = ?
        LIMIT 1
        """,
        (phone_norm,),
    )
    patient = cursor.fetchone()

    if not patient:
        conn.close()
        raise HTTPException(status_code=404, detail="找不到會員記錄")

    if patient["password_hash"]:
        conn.close()
        raise HTTPException(status_code=409, detail="此電話已設定密碼，請直接輸入密碼登入")

    new_hash = _hash_password(data.password)
    now_iso = datetime.now().isoformat(timespec="seconds")
    cursor.execute(
        """
        UPDATE patients
        SET password_hash = ?, password_updated_at = ?
        WHERE id = ?
        """,
        (new_hash, now_iso, patient["id"]),
    )
    conn.commit()

    payload = _build_patient_portal_payload(cursor, patient)
    conn.close()
    _set_patient_cookie(response, patient["id"])
    return payload

@app.get("/patient/session")
def patient_session(request: Request):
    pid = _verify_patient_token(request.cookies.get(PATIENT_COOKIE_NAME))
    if not pid:
        raise HTTPException(status_code=401, detail="Patient login required")

    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute(
        """
        SELECT id, member_code, name, phone, email, birthday, gender, created_at
        FROM patients
        WHERE id = ?
        """,
        (pid,),
    )
    patient = cursor.fetchone()
    if not patient:
        conn.close()
        raise HTTPException(status_code=404, detail="Member not found")

    payload = _build_patient_portal_payload(cursor, patient)
    conn.close()
    return payload

@app.post("/patient/logout")
def patient_logout(response: Response):
    response.delete_cookie(key=PATIENT_COOKIE_NAME, path="/")
    return {"message": "Logged out"}

@app.post("/patient/portal-login")
def patient_portal_login(data: PatientPortalLoginRequest):
    phone_norm = normalize_phone(data.phone or "")
    clean_email = (data.email or "").strip().lower()
    clean_code = (data.member_code or "").strip().upper()

    if not phone_norm and not clean_email and not clean_code:
        raise HTTPException(
            status_code=400,
            detail="請輸入電話號碼、電郵或會員編號 (Phone, email, or member code required)",
        )

    conn = get_connection()
    cursor = conn.cursor()

    patient = None
    if phone_norm:
        cursor.execute(
            """
            SELECT id, member_code, name, phone, email, birthday, gender, created_at
            FROM patients
            WHERE phone_normalized = ?
            LIMIT 1
            """,
            (phone_norm,),
        )
        patient = cursor.fetchone()

    if not patient and clean_email:
        cursor.execute(
            """
            SELECT id, member_code, name, phone, email, birthday, gender, created_at
            FROM patients
            WHERE LOWER(email) = ?
            LIMIT 1
            """,
            (clean_email,),
        )
        patient = cursor.fetchone()

    if not patient and clean_code:
        cursor.execute(
            """
            SELECT id, member_code, name, phone, email, birthday, gender, created_at
            FROM patients
            WHERE UPPER(member_code) = ?
            LIMIT 1
            """,
            (clean_code,),
        )
        patient = cursor.fetchone()

    if not patient:
        conn.close()
        raise HTTPException(status_code=404, detail="找不到會員記錄 (Member not found)")

    payload = _build_patient_portal_payload(cursor, patient)
    conn.close()
    return payload

@app.post("/member/login")
def member_login(data: MemberLoginRequest):
    return get_member_bookings(
        phone=data.phone,
        email=data.email,
        member_code=data.member_code,
    )

@app.get("/member/bookings")
def get_member_bookings(
    phone: Optional[str] = None,
    email: Optional[str] = None,
    member_code: Optional[str] = None,
):
    phone_norm = normalize_phone(phone or "")
    clean_email = (email or "").strip().lower()
    clean_code = (member_code or "").strip().upper()

    if not phone_norm and not clean_email and not clean_code:
        raise HTTPException(
            status_code=400,
            detail="請輸入電話號碼或電郵 (Please provide phone, email, or member_code)",
        )

    conn = get_connection()
    cursor = conn.cursor()

    patient = None
    if phone_norm:
        cursor.execute(
            "SELECT id, member_code, name, phone, email FROM patients WHERE phone_normalized = ? LIMIT 1",
            (phone_norm,),
        )
        patient = cursor.fetchone()

    if not patient and clean_email:
        cursor.execute(
            "SELECT id, member_code, name, phone, email FROM patients WHERE LOWER(email) = ? LIMIT 1",
            (clean_email,),
        )
        patient = cursor.fetchone()

    if not patient and clean_code:
        cursor.execute(
            "SELECT id, member_code, name, phone, email FROM patients WHERE UPPER(member_code) = ? LIMIT 1",
            (clean_code,),
        )
        patient = cursor.fetchone()

    if not patient:
        conn.close()
        raise HTTPException(status_code=404, detail="找不到會員記錄 (Member not found)")

    cursor.execute(
        """
        SELECT id, service, doctor, appointment_date, appointment_time, status, payment_status, notes
        FROM appointments
        WHERE patient_id = ?
        ORDER BY appointment_date DESC, appointment_time DESC
        """,
        (patient["id"],),
    )
    appointments = [dict(row) for row in cursor.fetchall()]
    conn.close()

    return {
        "member": {
            "id": patient["id"],
            "member_code": patient["member_code"],
            "name": patient["name"],
            "phone": patient["phone"],
            "email": patient["email"],
        },
        "appointments": appointments,
    }

@app.get("/packages")
def get_packages():
    conn = get_connection()
    cursor = conn.cursor()

    cursor.execute("SELECT id, name, service, sessions, price FROM packages")
    rows = cursor.fetchall()
    conn.close()

    return [dict(r) for r in rows]

@app.post("/packages")
def create_package(data: PackageCreate, _admin: str = Depends(require_admin)):
    conn = get_connection()
    cursor = conn.cursor()

    cursor.execute(
        "INSERT INTO packages (name, service, sessions, price) VALUES (?, ?, ?, ?)",
        (
            data.name.strip(),
            (data.service or "").strip(),
            int(data.sessions),
            float(data.price or 0.0),
        ),
    )
    package_id = cursor.lastrowid
    conn.commit()
    conn.close()

    return {"id": package_id, "message": "Package created"}

# --- Protected Admin API Endpoints (Require HttpOnly Admin Session Cookie) ---

@app.get("/inquiries")
def list_inquiries(status: Optional[str] = None, _admin: str = Depends(require_admin)):
    conn = get_connection()
    cursor = conn.cursor()

    if status and status.strip():
        cursor.execute(
            """
            SELECT id, name, phone, phone_normalized, message, status, created_at
            FROM inquiries
            WHERE status = ?
            ORDER BY id DESC
            """,
            (status.strip(),),
        )
    else:
        cursor.execute(
            """
            SELECT id, name, phone, phone_normalized, message, status, created_at
            FROM inquiries
            ORDER BY id DESC
            """
        )

    rows = cursor.fetchall()
    conn.close()
    return [dict(r) for r in rows]

@app.patch("/inquiries/{inquiry_id}/status")
def update_inquiry_status(
    inquiry_id: int,
    data: InquiryStatusUpdate,
    _admin: str = Depends(require_admin),
):
    allowed = {"New", "Contacted", "Resolved"}
    new_status = (data.status or "").strip()
    if new_status not in allowed:
        raise HTTPException(status_code=400, detail="Invalid inquiry status")

    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("UPDATE inquiries SET status = ? WHERE id = ?", (new_status, inquiry_id))
    if cursor.rowcount == 0:
        conn.close()
        raise HTTPException(status_code=404, detail="Inquiry not found")
    conn.commit()
    conn.close()
    return {"id": inquiry_id, "status": new_status}

@app.post("/payment/confirm")
def confirm_payment(data: PaymentConfirm, _admin: str = Depends(require_admin)):
    conn = get_connection()
    cursor = conn.cursor()

    cursor.execute(
        "SELECT id, patient_id, service FROM appointments WHERE id = ?",
        (data.appointment_id,)
    )
    appt = cursor.fetchone()
    if not appt:
        conn.close()
        raise HTTPException(status_code=404, detail="Appointment not found")

    now_iso = datetime.now().isoformat(timespec="seconds")

    cursor.execute(
        """
        UPDATE appointments
        SET payment_status = 'Paid',
            status = CASE WHEN status = 'Pending' THEN 'Confirmed' ELSE status END
        WHERE id = ?
        """,
        (data.appointment_id,)
    )

    cursor.execute(
        """
        INSERT INTO payments (
            appointment_id, patient_id, item_type, item_name,
            amount, method, transaction_ref, status, paid_at
        )
        VALUES (?, ?, 'treatment', ?, ?, ?, ?, 'Paid', ?)
        """,
        (
            data.appointment_id,
            appt["patient_id"],
            appt["service"] or "",
            data.amount,
            data.method,
            data.transaction_ref,
            now_iso,
        )
    )
    payment_id = cursor.lastrowid

    receipt_info = _issue_receipt_record(
        cursor,
        patient_id=appt["patient_id"],
        amount=data.amount,
        method=data.method,
        transaction_ref=data.transaction_ref,
        diagnosis=data.diagnosis or "",
        item_type="treatment",
        item_name=appt["service"] or "",
        service=appt["service"] or "",
        appointment_id=data.appointment_id,
        payment_id=payment_id,
        category_override=data.receipt_category,
    )

    _maybe_save_profile_file(cursor, appt["patient_id"])
    conn.commit()
    conn.close()

    return {
        "message": "Payment confirmed and receipt generated",
        "appointment_id": data.appointment_id,
        "payment_id": payment_id,
        "receipt": receipt_info,
    }

@app.post("/payment/record")
def record_payment_and_receipt(data: DirectPaymentCreate, _admin: str = Depends(require_admin)):
    conn = get_connection()
    cursor = conn.cursor()

    cursor.execute("SELECT id FROM patients WHERE id = ?", (data.patient_id,))
    if not cursor.fetchone():
        conn.close()
        raise HTTPException(status_code=404, detail="Patient not found")

    now_iso = datetime.now().isoformat(timespec="seconds")

    cursor.execute(
        """
        INSERT INTO payments (
            appointment_id, patient_id, item_type, item_name,
            amount, method, transaction_ref, status, paid_at
        )
        VALUES (?, ?, ?, ?, ?, ?, ?, 'Paid', ?)
        """,
        (
            data.appointment_id,
            data.patient_id,
            data.item_type,
            data.item_name,
            data.amount,
            data.method,
            data.transaction_ref or "",
            now_iso,
        )
    )
    payment_id = cursor.lastrowid

    if data.appointment_id:
        cursor.execute(
            """
            UPDATE appointments
            SET payment_status = 'Paid',
                status = CASE WHEN status = 'Pending' THEN 'Confirmed' ELSE status END
            WHERE id = ?
            """,
            (data.appointment_id,)
        )

    receipt_info = _issue_receipt_record(
        cursor,
        patient_id=data.patient_id,
        amount=data.amount,
        method=data.method,
        transaction_ref=data.transaction_ref or "",
        diagnosis=data.diagnosis or "",
        item_type=data.item_type,
        item_name=data.item_name,
        service=data.service or "",
        appointment_id=data.appointment_id,
        payment_id=payment_id,
        category_override=data.receipt_category,
    )

    _maybe_save_profile_file(cursor, data.patient_id)
    conn.commit()
    conn.close()

    return {
        "message": "Payment recorded and receipt generated",
        "payment_id": payment_id,
        "receipt": receipt_info,
    }

@app.put("/payment/{payment_id}")
def update_payment(payment_id: int, data: PaymentUpdate, _admin: str = Depends(require_admin)):
    reason = (data.reason or "").strip()
    if not reason:
        raise HTTPException(status_code=400, detail="修改付款記錄必須填寫原因 (Edit reason is required)")

    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute(
        "SELECT id, patient_id, appointment_id, item_name, amount, method, status, transaction_ref, paid_at FROM payments WHERE id = ?",
        (payment_id,),
    )
    row = cursor.fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Payment not found")

    new_name = data.item_name if data.item_name is not None else row["item_name"]
    new_amount = float(data.amount) if data.amount is not None else float(row["amount"] or 0.0)
    new_method = data.method if data.method is not None else row["method"]
    new_status = data.status if data.status is not None else row["status"]
    new_ref = data.transaction_ref if data.transaction_ref is not None else row["transaction_ref"]
    new_paid_at = row["paid_at"]
    if str(new_status).lower() == "paid" and not new_paid_at:
        new_paid_at = datetime.now().isoformat(timespec="seconds")

    cursor.execute(
        """
        UPDATE payments
        SET item_name = ?, amount = ?, method = ?, status = ?, transaction_ref = ?, paid_at = ?
        WHERE id = ?
        """,
        (new_name, new_amount, new_method, new_status, new_ref, new_paid_at, payment_id),
    )

    if row["appointment_id"]:
        appt_pay_status = "Paid" if str(new_status).lower() == "paid" else "Unpaid"
        cursor.execute(
            "UPDATE appointments SET payment_status = ? WHERE id = ?",
            (appt_pay_status, row["appointment_id"]),
        )

    _maybe_save_profile_file(cursor, row["patient_id"])
    conn.commit()
    conn.close()
    return {"message": "Payment updated", "id": payment_id}

@app.delete("/payment/{payment_id}")
def delete_payment(payment_id: int, _admin: str = Depends(require_admin)):
    conn = get_connection()
    cursor = conn.cursor()

    cursor.execute(
        "SELECT id, patient_id, appointment_id FROM payments WHERE id = ?",
        (payment_id,),
    )
    row = cursor.fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Payment not found")

    cursor.execute("SELECT file_path FROM receipts WHERE payment_id = ?", (payment_id,))
    receipt_files = [r["file_path"] for r in cursor.fetchall() if r["file_path"]]

    try:
        cursor.execute("DELETE FROM receipts WHERE payment_id = ?", (payment_id,))
        cursor.execute("DELETE FROM payments WHERE id = ?", (payment_id,))

        if row["appointment_id"]:
            cursor.execute(
                """
                SELECT COUNT(*) AS cnt FROM payments
                WHERE appointment_id = ? AND LOWER(COALESCE(status, '')) = 'paid'
                """,
                (row["appointment_id"],),
            )
            remaining_paid = cursor.fetchone()["cnt"]
            if remaining_paid == 0:
                cursor.execute(
                    "UPDATE appointments SET payment_status = 'Unpaid' WHERE id = ?",
                    (row["appointment_id"],),
                )

        _maybe_save_profile_file(cursor, row["patient_id"])
        conn.commit()
    except sqlite3.Error as exc:
        conn.rollback()
        conn.close()
        raise HTTPException(status_code=500, detail=f"Failed to delete payment: {exc}")

    conn.close()
    _unlink_paths_safely(RECEIPTS_DIR, receipt_files)
    return {"message": "Payment deleted", "id": payment_id}

@app.get("/receipt/{receipt_id}/download")
def download_receipt(receipt_id: int, request: Request):
    admin_user = _verify_admin_token(request.cookies.get(ADMIN_COOKIE_NAME))
    patient_id = _verify_patient_token(request.cookies.get(PATIENT_COOKIE_NAME))
    if not admin_user and not patient_id:
        raise HTTPException(status_code=401, detail="Login required")

    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute(
        "SELECT patient_id, receipt_no, file_path FROM receipts WHERE id = ?",
        (receipt_id,),
    )
    row = cursor.fetchone()
    conn.close()

    if not row:
        raise HTTPException(status_code=404, detail="Receipt not found")

    if not admin_user and int(row["patient_id"]) != int(patient_id):
        raise HTTPException(status_code=403, detail="Forbidden")

    full_path = (RECEIPTS_DIR / row["file_path"]).resolve()
    if not str(full_path).startswith(str(RECEIPTS_DIR.resolve())) or not full_path.exists():
        raise HTTPException(status_code=404, detail="Receipt file not found on disk")

    is_docx = full_path.suffix.lower() == ".docx"
    media_type = (
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
        if is_docx
        else "application/pdf"
    )
    ext = ".docx" if is_docx else ".pdf"

    return FileResponse(
        path=str(full_path),
        media_type=media_type,
        filename=f"{row['receipt_no']}{ext}",
    )

@app.get("/receipts/{patient_id}")
def get_patient_receipts(patient_id: int, _admin: str = Depends(require_admin)):
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute(
        """
        SELECT id, receipt_no, appointment_id, payment_id, item_type, item_name,
               amount, currency, method, transaction_ref, diagnosis, issued_at
        FROM receipts
        WHERE patient_id = ?
        ORDER BY id DESC
        """,
        (patient_id,)
    )
    rows = cursor.fetchall()
    conn.close()

    return [
        {
            **dict(r),
            "download_url": f"/receipt/{r['id']}/download",
        }
        for r in rows
    ]

@app.get("/calendar")
def get_calendar_events(
    start_date: Optional[str] = None,
    end_date: Optional[str] = None,
    doctor: Optional[str] = None,
    _admin: str = Depends(require_admin),
):
    conn = get_connection()
    cursor = conn.cursor()

    query = """
        SELECT
            a.id,
            a.patient_id,
            p.member_code,
            p.name AS patient_name,
            p.phone AS patient_phone,
            a.service,
            a.doctor,
            a.appointment_date,
            a.appointment_time,
            a.duration_mins,
            a.status,
            a.payment_status,
            a.source,
            a.google_event_id
        FROM appointments a
        JOIN patients p ON a.patient_id = p.id
        WHERE 1 = 1
    """
    params = []

    if start_date:
        query += " AND a.appointment_date >= ?"
        params.append(start_date)
    if end_date:
        query += " AND a.appointment_date <= ?"
        params.append(end_date)
    if doctor:
        query += " AND a.doctor = ?"
        params.append(doctor)

    query += " ORDER BY a.appointment_date ASC, a.appointment_time ASC"

    cursor.execute(query, params)
    rows = cursor.fetchall()
    conn.close()

    return [dict(row) for row in rows]

@app.get("/appointments")
def get_appointments(_admin: str = Depends(require_admin)):
    conn = get_connection()
    cursor = conn.cursor()

    cursor.execute(
        """
        SELECT
            a.id, a.patient_id, p.member_code, p.name AS patient_name, p.phone AS patient_phone,
            a.service, a.doctor, a.appointment_date, a.appointment_time, a.status, a.payment_status,
            a.google_event_id
        FROM appointments a
        LEFT JOIN patients p ON a.patient_id = p.id
        ORDER BY a.appointment_date DESC, a.appointment_time ASC
        """
    )
    rows = cursor.fetchall()
    conn.close()

    return [
        {
            "id": row["id"],
            "patient_id": row["patient_id"],
            "member_code": row["member_code"],
            "patient_name": row["patient_name"],
            "patient_phone": row["patient_phone"],
            "service": row["service"],
            "doctor": row["doctor"],
            "appointment_date": row["appointment_date"],
            "appointment_time": row["appointment_time"],
            "status": row["status"],
            "payment_status": row["payment_status"],
            "google_event_id": row["google_event_id"]
        }
        for row in rows
    ]

@app.get("/appointment/{appointment_id}")
def get_appointment(appointment_id: int, _admin: str = Depends(require_admin)):
    conn = get_connection()
    cursor = conn.cursor()

    cursor.execute(
        """
        SELECT
            appointments.id,
            patients.id AS patient_id,
            patients.member_code,
            patients.name,
            patients.phone,
            patients.email,
            appointments.service,
            appointments.doctor,
            appointments.appointment_date,
            appointments.appointment_time,
            appointments.status,
            appointments.payment_status,
            appointments.notes,
            appointments.google_event_id
        FROM appointments
        JOIN patients ON appointments.patient_id = patients.id
        WHERE appointments.id = ?
        """,
        (appointment_id,)
    )

    row = cursor.fetchone()
    conn.close()

    if row is None:
        raise HTTPException(status_code=404, detail="Appointment not found")

    return {
        "id": row["id"],
        "patient_id": row["patient_id"],
        "member_code": row["member_code"],
        "name": row["name"],
        "phone": row["phone"],
        "email": row["email"],
        "service": row["service"],
        "doctor": row["doctor"],
        "date": row["appointment_date"],
        "time": row["appointment_time"],
        "status": row["status"],
        "payment_status": row["payment_status"],
        "notes": row["notes"],
        "google_event_id": row["google_event_id"]
    }

@app.put("/appointment/{appointment_id}")
def update_appointment(appointment_id: int, status: str = Body(...), _admin: str = Depends(require_admin)):
    conn = get_connection()
    cursor = conn.cursor()

    cursor.execute(
        "SELECT patient_id, google_event_id FROM appointments WHERE id = ?",
        (appointment_id,)
    )
    row = cursor.fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Appointment not found")

    cursor.execute(
        "UPDATE appointments SET status = ? WHERE id = ?",
        (status, appointment_id)
    )
    update_google_calendar_event_status(
        row["google_event_id"],
        appointment_id=appointment_id,
        status=status,
    )
    _maybe_save_profile_file(cursor, row["patient_id"])

    conn.commit()
    conn.close()
    return {"message": "Status updated"}

@app.put("/appointment/{appointment_id}/details")
def update_appointment_details(
    appointment_id: int,
    data: AppointmentDetailsUpdate,
    _admin: str = Depends(require_admin),
):
    conn = get_connection()
    cursor = conn.cursor()

    cursor.execute(
        "SELECT patient_id, google_event_id FROM appointments WHERE id = ?",
        (appointment_id,),
    )
    row = cursor.fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Appointment not found")

    if data.status.lower() != "cancelled":
        cursor.execute(
            """
            SELECT id FROM appointments
            WHERE doctor = ?
              AND appointment_date = ?
              AND appointment_time = ?
              AND id != ?
              AND COALESCE(status, 'Pending') NOT IN ('Cancelled', 'cancelled')
            """,
            (data.doctor.strip(), data.appointment_date.strip(), data.appointment_time.strip(), appointment_id),
        )
        if cursor.fetchone():
            conn.close()
            raise HTTPException(status_code=409, detail="此時段已被其他預約佔用 (Slot conflict)")

    try:
        cursor.execute(
            """
            UPDATE appointments
            SET service = ?, doctor = ?, appointment_date = ?, appointment_time = ?, status = ?, notes = ?
            WHERE id = ?
            """,
            (
                data.service.strip(),
                data.doctor.strip(),
                data.appointment_date.strip(),
                data.appointment_time.strip(),
                data.status.strip(),
                data.notes or "",
                appointment_id,
            ),
        )
        update_google_calendar_event_status(
            row["google_event_id"],
            appointment_id=appointment_id,
            status=data.status.strip(),
        )
        _maybe_save_profile_file(cursor, row["patient_id"])
        conn.commit()
    except sqlite3.IntegrityError:
        conn.rollback()
        raise HTTPException(status_code=409, detail="此時段已被其他預約佔用 (Slot conflict)")
    finally:
        conn.close()

    return {"message": "Appointment updated", "id": appointment_id}

@app.delete("/appointment/{appointment_id}")
def delete_appointment(appointment_id: int, _admin: str = Depends(require_admin)):
    conn = get_connection()
    cursor = conn.cursor()

    cursor.execute(
        "SELECT patient_id, google_event_id FROM appointments WHERE id = ?",
        (appointment_id,),
    )
    row = cursor.fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Appointment not found")

    cursor.execute("SELECT file_path FROM receipts WHERE appointment_id = ?", (appointment_id,))
    receipt_files = [r["file_path"] for r in cursor.fetchall() if r["file_path"]]

    try:
        cursor.execute("DELETE FROM receipts WHERE appointment_id = ?", (appointment_id,))
        cursor.execute("DELETE FROM payments WHERE appointment_id = ?", (appointment_id,))
        cursor.execute("UPDATE treatment_records SET appointment_id = NULL WHERE appointment_id = ?", (appointment_id,))
        cursor.execute("DELETE FROM appointments WHERE id = ?", (appointment_id,))
        _maybe_save_profile_file(cursor, row["patient_id"])
        conn.commit()
    except sqlite3.Error as exc:
        conn.rollback()
        conn.close()
        raise HTTPException(status_code=500, detail=f"Failed to delete appointment: {exc}")

    conn.close()

    if row["google_event_id"]:
        update_google_calendar_event_status(
            row["google_event_id"],
            appointment_id=appointment_id,
            status="Cancelled",
        )

    _unlink_paths_safely(RECEIPTS_DIR, receipt_files)
    return {"message": "Appointment deleted", "id": appointment_id}

@app.get("/patients")
def get_patients(q: Optional[str] = None, _admin: str = Depends(require_admin)):
    conn = get_connection()
    cursor = conn.cursor()

    if q and q.strip():
        like_q = f"%{q.strip()}%"
        cursor.execute(
            """
            SELECT id, member_code, name, phone, email, created_at
            FROM patients
            WHERE name LIKE ? OR phone LIKE ? OR member_code LIKE ?
            ORDER BY id DESC
            """,
            (like_q, like_q, like_q)
        )
    else:
        cursor.execute("SELECT id, member_code, name, phone, email, created_at FROM patients ORDER BY id DESC")

    rows = cursor.fetchall()
    conn.close()

    return [dict(row) for row in rows]

@app.get("/patient/{patient_id}")
def get_patient(patient_id: int, _admin: str = Depends(require_admin)):
    conn = get_connection()
    cursor = conn.cursor()

    cursor.execute(
        """
        SELECT id, member_code, name, phone, email, birthday, gender, address, medical_history, notes, created_at
        FROM patients
        WHERE id = ?
        """,
        (patient_id,)
    )
    patient = cursor.fetchone()

    if patient is None:
        conn.close()
        raise HTTPException(status_code=404, detail="Patient not found")

    cursor.execute(
        """
        SELECT id, service, doctor, appointment_date, appointment_time, status, payment_status, notes, google_event_id
        FROM appointments
        WHERE patient_id = ?
        ORDER BY appointment_date DESC, appointment_time DESC
        """,
        (patient_id,)
    )
    appointments = cursor.fetchall()

    cursor.execute(
        """
        SELECT id, appointment_id, service, doctor, date, pain_score, notes, image
        FROM treatment_records
        WHERE patient_id = ?
        ORDER BY date DESC, id DESC
        """,
        (patient_id,)
    )
    treatments = cursor.fetchall()

    cursor.execute(
        """
        SELECT id, date, next_followup_date, status, progress_rating, notes
        FROM followups
        WHERE patient_id = ?
        ORDER BY date DESC, id DESC
        """,
        (patient_id,)
    )
    followups = cursor.fetchall()

    cursor.execute(
        """
        SELECT
            pp.id,
            pkg.name,
            pkg.service,
            pkg.sessions,
            pp.used_sessions,
            pp.purchase_date,
            pp.expiry_date,
            pp.status
        FROM patient_packages pp
        JOIN packages pkg ON pkg.id = pp.package_id
        WHERE pp.patient_id = ?
        ORDER BY pp.id DESC
        """,
        (patient_id,)
    )
    packages = cursor.fetchall()

    cursor.execute(
        """
        SELECT
            pay.id,
            pay.appointment_id,
            pay.item_type,
            pay.item_name,
            pay.amount,
            pay.currency,
            pay.method,
            pay.transaction_ref,
            pay.status,
            pay.paid_at,
            pay.created_at,
            a.service AS appointment_service,
            a.appointment_date,
            r.id AS receipt_id,
            r.receipt_no
        FROM payments pay
        LEFT JOIN appointments a ON pay.appointment_id = a.id
        LEFT JOIN receipts r
          ON r.payment_id = pay.id
          OR (r.payment_id IS NULL AND r.appointment_id IS NOT NULL AND r.appointment_id = pay.appointment_id)
        WHERE pay.patient_id = ?
        ORDER BY pay.id DESC
        """,
        (patient_id,)
    )
    payments = cursor.fetchall()

    cursor.execute(
        """
        SELECT id, receipt_no, appointment_id, payment_id, item_type, item_name,
               amount, currency, method, transaction_ref, diagnosis, issued_at
        FROM receipts
        WHERE patient_id = ?
        ORDER BY id DESC
        """,
        (patient_id,)
    )
    receipts = cursor.fetchall()

    member_code = patient["member_code"] or _generate_member_code(patient_id)
    profile_file_data = {}
    if SAVE_MEMBER_JSON_FILES:
        profile_file_data = load_patient_profile_file(member_code, patient_id)
        if not profile_file_data:
            saved = save_patient_profile_file(cursor, patient_id)
            profile_file_data = saved.get("data", {})
            conn.commit()

    conn.close()

    return {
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
        "profile_file": profile_file_data,
        "appointments": [
            {
                "id": a["id"],
                "service": a["service"],
                "doctor": a["doctor"],
                "date": a["appointment_date"],
                "time": a["appointment_time"],
                "status": a["status"],
                "payment_status": a["payment_status"],
                "notes": a["notes"],
                "google_event_id": a["google_event_id"],
            }
            for a in appointments
        ],
        "treatments": [dict(t) for t in treatments],
        "followups": [dict(f) for f in followups],
        "packages": [
            {
                "id": p["id"],
                "name": p["name"],
                "service": p["service"],
                "total": p["sessions"],
                "used": p["used_sessions"],
                "remaining": p["sessions"] - p["used_sessions"],
                "purchase_date": p["purchase_date"],
                "expiry_date": p["expiry_date"],
                "status": p["status"]
            }
            for p in packages
        ],
        "payments": [
            {
                **dict(pay),
                "download_url": f"/receipt/{pay['receipt_id']}/download" if pay["receipt_id"] else None,
            }
            for pay in payments
        ],
        "receipts": [
            {
                **dict(r),
                "download_url": f"/receipt/{r['id']}/download",
            }
            for r in receipts
        ],
    }

@app.put("/patient/{patient_id}")
def update_patient(patient_id: int, data: PatientUpdate, _admin: str = Depends(require_admin)):
    conn = get_connection()
    cursor = conn.cursor()

    cursor.execute(
        """
        UPDATE patients
        SET name = ?,
            phone = ?,
            phone_normalized = ?,
            email = ?,
            birthday = ?,
            gender = ?,
            address = ?,
            medical_history = ?,
            notes = ?
        WHERE id = ?
        """,
        (
            data.name,
            data.phone,
            normalize_phone(data.phone),
            data.email,
            data.birthday,
            data.gender,
            data.address,
            data.medical_history,
            data.notes,
            patient_id
        )
    )

    _maybe_save_profile_file(cursor, patient_id)
    conn.commit()
    conn.close()
    return {"message": "Patient updated"}

@app.delete("/patient/{patient_id}")
def delete_patient(patient_id: int, _admin: str = Depends(require_admin)):
    conn = get_connection()
    cursor = conn.cursor()

    cursor.execute("SELECT id FROM patients WHERE id = ?", (patient_id,))
    if not cursor.fetchone():
        conn.close()
        raise HTTPException(status_code=404, detail="Patient not found")

    cursor.execute("SELECT image FROM treatment_records WHERE patient_id = ?", (patient_id,))
    treatment_images = [r["image"] for r in cursor.fetchall() if r["image"]]

    cursor.execute("SELECT file_path FROM receipts WHERE patient_id = ?", (patient_id,))
    receipt_files = [r["file_path"] for r in cursor.fetchall() if r["file_path"]]

    try:
        cursor.execute("DELETE FROM receipts WHERE patient_id = ?", (patient_id,))
        cursor.execute("DELETE FROM payments WHERE patient_id = ?", (patient_id,))
        cursor.execute("DELETE FROM patient_packages WHERE patient_id = ?", (patient_id,))
        cursor.execute("DELETE FROM treatment_records WHERE patient_id = ?", (patient_id,))
        cursor.execute("DELETE FROM followups WHERE patient_id = ?", (patient_id,))
        cursor.execute("DELETE FROM appointments WHERE patient_id = ?", (patient_id,))
        cursor.execute("DELETE FROM patients WHERE id = ?", (patient_id,))
        conn.commit()
    except sqlite3.Error as exc:
        conn.rollback()
        conn.close()
        raise HTTPException(status_code=500, detail=f"Failed to delete patient: {exc}")

    conn.close()
    _unlink_paths_safely(UPLOADS_DIR, treatment_images, basename_only=True)
    _unlink_paths_safely(RECEIPTS_DIR, receipt_files)
    return {"message": "Patient deleted", "id": patient_id}

@app.post("/treatment/upload")
def upload_treatment(
    patient_id: int = Form(...),
    date: str = Form(...),
    notes: str = Form(...),
    service: str = Form(...),
    doctor: Optional[str] = Form(""),
    appointment_id: Optional[int] = Form(None),
    pain_score: Optional[int] = Form(None),
    image: UploadFile = File(None),
    _admin: str = Depends(require_admin),
):
    filename = None

    if image and image.filename:
        safe_name = Path(image.filename).name
        filename = f"{uuid.uuid4()}_{safe_name}"
        path = UPLOADS_DIR / filename

        with open(path, "wb") as buffer:
            shutil.copyfileobj(image.file, buffer)

    conn = get_connection()
    cursor = conn.cursor()

    cursor.execute(
        """
        INSERT INTO treatment_records (patient_id, appointment_id, date, notes, image, service, doctor, pain_score)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        """,
        (patient_id, appointment_id, date, notes, filename, service, doctor, pain_score)
    )

    if appointment_id:
        cursor.execute(
            "UPDATE appointments SET status = 'Completed' WHERE id = ?",
            (appointment_id,)
        )

    _maybe_save_profile_file(cursor, patient_id)
    conn.commit()
    conn.close()
    return {"message": "Treatment uploaded"}

@app.get("/treatment/{patient_id}")
def get_treatments(patient_id: int, _admin: str = Depends(require_admin)):
    conn = get_connection()
    cursor = conn.cursor()

    cursor.execute(
        """
        SELECT id, appointment_id, service, doctor, date, pain_score, notes, image
        FROM treatment_records
        WHERE patient_id = ?
        ORDER BY date DESC, id DESC
        """,
        (patient_id,)
    )

    rows = cursor.fetchall()
    conn.close()

    return [dict(r) for r in rows]

@app.put("/treatment/{treatment_id}")
def update_treatment(treatment_id: int, data: TreatmentUpdate, _admin: str = Depends(require_admin)):
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT patient_id FROM treatment_records WHERE id = ?", (treatment_id,))
    row = cursor.fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Treatment record not found")

    cursor.execute(
        """
        UPDATE treatment_records
        SET date = ?, service = ?, doctor = ?, pain_score = ?, notes = ?
        WHERE id = ?
        """,
        (data.date.strip(), data.service.strip(), (data.doctor or "").strip(), data.pain_score, data.notes, treatment_id),
    )
    _maybe_save_profile_file(cursor, row["patient_id"])
    conn.commit()
    conn.close()
    return {"message": "Treatment updated", "id": treatment_id}

@app.delete("/treatment/{treatment_id}")
def delete_treatment(treatment_id: int, _admin: str = Depends(require_admin)):
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT patient_id, image FROM treatment_records WHERE id = ?", (treatment_id,))
    row = cursor.fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Treatment record not found")

    cursor.execute("DELETE FROM treatment_records WHERE id = ?", (treatment_id,))
    _maybe_save_profile_file(cursor, row["patient_id"])
    conn.commit()
    conn.close()

    _unlink_paths_safely(UPLOADS_DIR, [row["image"]], basename_only=True)
    return {"message": "Treatment deleted", "id": treatment_id}

@app.post("/followup")
def add_followup(data: FollowupCreate, _admin: str = Depends(require_admin)):
    conn = get_connection()
    cursor = conn.cursor()

    cursor.execute(
        """
        INSERT INTO followups (patient_id, date, next_followup_date, status, progress_rating, notes)
        VALUES (?, ?, ?, ?, ?, ?)
        """,
        (data.patient_id, data.date, data.next_followup_date, data.status, data.progress_rating, data.notes)
    )

    _maybe_save_profile_file(cursor, data.patient_id)
    conn.commit()
    conn.close()
    return {"message": "Follow-up added"}

@app.get("/followup/{patient_id}")
def get_followups(patient_id: int, _admin: str = Depends(require_admin)):
    conn = get_connection()
    cursor = conn.cursor()

    cursor.execute(
        """
        SELECT id, date, next_followup_date, status, progress_rating, notes
        FROM followups
        WHERE patient_id = ?
        ORDER BY date DESC, id DESC
        """,
        (patient_id,)
    )

    rows = cursor.fetchall()
    conn.close()

    return [dict(r) for r in rows]

@app.put("/followup/{followup_id}")
def update_followup(followup_id: int, data: FollowupUpdate, _admin: str = Depends(require_admin)):
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT patient_id FROM followups WHERE id = ?", (followup_id,))
    row = cursor.fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Follow-up not found")

    cursor.execute(
        """
        UPDATE followups
        SET date = ?, next_followup_date = ?, status = ?, progress_rating = ?, notes = ?
        WHERE id = ?
        """,
        (data.date.strip(), data.next_followup_date, data.status.strip(), data.progress_rating, data.notes, followup_id),
    )
    _maybe_save_profile_file(cursor, row["patient_id"])
    conn.commit()
    conn.close()
    return {"message": "Follow-up updated", "id": followup_id}

@app.delete("/followup/{followup_id}")
def delete_followup(followup_id: int, _admin: str = Depends(require_admin)):
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT patient_id FROM followups WHERE id = ?", (followup_id,))
    row = cursor.fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Follow-up not found")

    cursor.execute("DELETE FROM followups WHERE id = ?", (followup_id,))
    _maybe_save_profile_file(cursor, row["patient_id"])
    conn.commit()
    conn.close()
    return {"message": "Follow-up deleted", "id": followup_id}

@app.get("/dashboard")
@app.get("/dashboard-data")
def dashboard_data(_admin: str = Depends(require_admin)):
    conn = get_connection()
    cursor = conn.cursor()

    cursor.execute("SELECT COUNT(*) FROM patients")
    patients = cursor.fetchone()[0]

    cursor.execute(
        """
        SELECT COUNT(*) FROM appointments
        WHERE COALESCE(status, 'Pending') NOT IN ('Cancelled', 'cancelled')
        """
    )
    bookings = cursor.fetchone()[0]

    cursor.execute("SELECT COUNT(*) FROM treatment_records")
    treatments = cursor.fetchone()[0]

    cursor.execute("SELECT COUNT(*) FROM followups")
    followups = cursor.fetchone()[0]

    cursor.execute(
        """
        SELECT COALESCE(SUM(amount), 0) FROM payments
        WHERE LOWER(COALESCE(status, '')) = 'paid'
        """
    )
    paid_amount_hkd = cursor.fetchone()[0]

    cursor.execute(
        """
        SELECT service, COUNT(*) AS cnt
        FROM appointments
        WHERE COALESCE(status, 'Pending') NOT IN ('Cancelled', 'cancelled')
        GROUP BY service
        ORDER BY cnt DESC
        """
    )
    services = cursor.fetchall()

    cursor.execute("SELECT COUNT(*) FROM inquiries WHERE status = 'New'")
    new_inquiries = cursor.fetchone()[0]

    conn.close()

    return {
        "patients": patients,
        "bookings": bookings,
        "treatments": treatments,
        "followups": followups,
        "paid_amount_hkd": paid_amount_hkd,
        "new_inquiries": new_inquiries,
        "services": [
            {"name": s["service"], "count": s["cnt"]}
            for s in services
        ]
    }

@app.get("/dashboard/details")
def dashboard_details(metric: str, _admin: str = Depends(require_admin)):
    key = (metric or "").strip().lower()
    conn = get_connection()
    cursor = conn.cursor()

    try:
        if key == "patients":
            cursor.execute(
                """
                SELECT id, member_code, name, phone, email, created_at
                FROM patients
                ORDER BY id DESC
                """
            )
            return {"metric": key, "items": [dict(r) for r in cursor.fetchall()]}

        if key == "bookings":
            cursor.execute(
                """
                SELECT
                    a.id, a.patient_id, p.member_code, p.name AS patient_name, p.phone AS patient_phone,
                    a.service, a.doctor, a.appointment_date, a.appointment_time,
                    a.status, a.payment_status, a.notes
                FROM appointments a
                LEFT JOIN patients p ON a.patient_id = p.id
                WHERE COALESCE(a.status, 'Pending') NOT IN ('Cancelled', 'cancelled')
                ORDER BY a.appointment_date DESC, a.appointment_time DESC
                """
            )
            return {"metric": key, "items": [dict(r) for r in cursor.fetchall()]}

        if key == "treatments":
            cursor.execute(
                """
                SELECT
                    t.id, t.patient_id, p.member_code, p.name AS patient_name,
                    t.appointment_id, t.service, t.doctor, t.date, t.pain_score, t.notes, t.image
                FROM treatment_records t
                LEFT JOIN patients p ON t.patient_id = p.id
                ORDER BY t.date DESC, t.id DESC
                """
            )
            return {"metric": key, "items": [dict(r) for r in cursor.fetchall()]}

        if key == "followups":
            cursor.execute(
                """
                SELECT
                    f.id, f.patient_id, p.member_code, p.name AS patient_name,
                    f.date, f.next_followup_date, f.status, f.progress_rating, f.notes
                FROM followups f
                LEFT JOIN patients p ON f.patient_id = p.id
                ORDER BY f.date DESC, f.id DESC
                """
            )
            return {"metric": key, "items": [dict(r) for r in cursor.fetchall()]}

        if key == "paid":
            cursor.execute(
                """
                SELECT
                    pay.id, pay.patient_id, p.member_code, p.name AS patient_name,
                    pay.appointment_id, pay.item_type, pay.item_name,
                    pay.amount, pay.currency, pay.method, pay.transaction_ref,
                    pay.status, pay.paid_at, pay.created_at,
                    r.id AS receipt_id, r.receipt_no
                FROM payments pay
                LEFT JOIN patients p ON pay.patient_id = p.id
                LEFT JOIN receipts r
                  ON r.payment_id = pay.id
                  OR (r.payment_id IS NULL AND r.appointment_id IS NOT NULL AND r.appointment_id = pay.appointment_id)
                WHERE LOWER(COALESCE(pay.status, '')) = 'paid'
                ORDER BY pay.id DESC
                """
            )
            items = [
                {
                    **dict(r),
                    "download_url": f"/receipt/{r['receipt_id']}/download" if r["receipt_id"] else None,
                }
                for r in cursor.fetchall()
            ]
            return {"metric": key, "items": items}

        raise HTTPException(status_code=400, detail="Invalid dashboard metric")
    finally:
        conn.close()

@app.post("/patient-package")
def add_patient_package(data: PatientPackageCreate, _admin: str = Depends(require_admin)):
    conn = get_connection()
    cursor = conn.cursor()

    cursor.execute(
        """
        INSERT INTO patient_packages (patient_id, package_id, purchase_date, expiry_date)
        VALUES (?, ?, ?, ?)
        """,
        (data.patient_id, data.package_id, data.purchase_date, data.expiry_date)
    )

    _maybe_save_profile_file(cursor, data.patient_id)
    conn.commit()
    conn.close()
    return {"message": "Package assigned"}

@app.put("/patient-package/{pp_id}")
def update_patient_package(pp_id: int, data: PatientPackageUpdate, _admin: str = Depends(require_admin)):
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute(
        """
        SELECT pp.patient_id, pkg.sessions
        FROM patient_packages pp
        JOIN packages pkg ON pkg.id = pp.package_id
        WHERE pp.id = ?
        """,
        (pp_id,),
    )
    row = cursor.fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Patient package not found")

    if data.used_sessions < 0 or data.used_sessions > row["sessions"]:
        conn.close()
        raise HTTPException(status_code=400, detail="已用堂數超出套餐總堂數範圍 (Invalid used sessions)")

    status = data.status.strip() or "Active"
    if data.used_sessions >= row["sessions"] and status == "Active":
        status = "Completed"

    cursor.execute(
        """
        UPDATE patient_packages
        SET used_sessions = ?, expiry_date = ?, status = ?
        WHERE id = ?
        """,
        (data.used_sessions, data.expiry_date, status, pp_id),
    )
    _maybe_save_profile_file(cursor, row["patient_id"])
    conn.commit()
    conn.close()
    return {"message": "Patient package updated", "id": pp_id, "status": status}

@app.delete("/patient-package/{pp_id}")
def delete_patient_package(pp_id: int, _admin: str = Depends(require_admin)):
    conn = get_connection()
    cursor = conn.cursor()
    cursor.execute("SELECT patient_id FROM patient_packages WHERE id = ?", (pp_id,))
    row = cursor.fetchone()
    if not row:
        conn.close()
        raise HTTPException(status_code=404, detail="Patient package not found")

    cursor.execute("DELETE FROM patient_packages WHERE id = ?", (pp_id,))
    _maybe_save_profile_file(cursor, row["patient_id"])
    conn.commit()
    conn.close()
    return {"message": "Patient package deleted", "id": pp_id}

@app.get("/patient-packages/{patient_id}")
def get_patient_packages(patient_id: int, _admin: str = Depends(require_admin)):
    conn = get_connection()
    cursor = conn.cursor()

    cursor.execute(
        """
        SELECT
            pp.id,
            pkg.name,
            pkg.service,
            pkg.sessions,
            pp.used_sessions,
            pp.purchase_date,
            pp.expiry_date,
            pp.status
        FROM patient_packages pp
        JOIN packages pkg ON pkg.id = pp.package_id
        WHERE pp.patient_id = ?
        ORDER BY pp.id DESC
        """,
        (patient_id,)
    )

    rows = cursor.fetchall()
    conn.close()

    return [
        {
            "id": r["id"],
            "name": r["name"],
            "service": r["service"],
            "total": r["sessions"],
            "used": r["used_sessions"],
            "remaining": r["sessions"] - r["used_sessions"],
            "purchase_date": r["purchase_date"],
            "expiry_date": r["expiry_date"],
            "status": r["status"]
        }
        for r in rows
    ]

@app.post("/consume-package")
def consume_package(data: PackageConsume, _admin: str = Depends(require_admin)):
    conn = get_connection()
    cursor = conn.cursor()

    cursor.execute(
        """
        SELECT
            pp.id,
            pkg.sessions,
            pp.used_sessions
        FROM patient_packages pp
        JOIN packages pkg ON pkg.id = pp.package_id
        WHERE pp.patient_id = ?
          AND pkg.service = ?
          AND pp.status = 'Active'
          AND pp.used_sessions < pkg.sessions
        ORDER BY pp.id ASC
        LIMIT 1
        """,
        (data.patient_id, data.service)
    )

    package = cursor.fetchone()

    if not package:
        conn.close()
        raise HTTPException(status_code=404, detail="No active package with remaining sessions found")

    new_used = package["used_sessions"] + 1
    new_status = "Completed" if new_used >= package["sessions"] else "Active"

    cursor.execute(
        "UPDATE patient_packages SET used_sessions = ?, status = ? WHERE id = ?",
        (new_used, new_status, package["id"])
    )
    _maybe_save_profile_file(cursor, data.patient_id)
    conn.commit()
    conn.close()

    return {
        "message": "Session consumed",
        "used_sessions": new_used,
        "remaining_sessions": package["sessions"] - new_used,
        "status": new_status
    }

@app.get("/", include_in_schema=False)
def root_about_page():
    about_path = PAGES_DIR / "index.html"
    if about_path.exists():
        return FileResponse(str(about_path), media_type="text/html")
    raise HTTPException(status_code=404, detail="About page not found")

# --- Static Files & Frontend HTML Mounts ---

if UPLOADS_DIR.exists():
    app.mount("/uploads", StaticFiles(directory=str(UPLOADS_DIR)), name="uploads")

if ASSETS_DIR.exists():
    app.mount("/assets", StaticFiles(directory=str(ASSETS_DIR)), name="assets")

if ADMIN_DIR.exists():
    app.mount("/admin", StaticFiles(directory=str(ADMIN_DIR), html=True), name="admin")

if PAGES_DIR.exists():
    app.mount("/pages", StaticFiles(directory=str(PAGES_DIR), html=True), name="pages")

if ROOT_DIR.exists():
    app.mount("/", StaticFiles(directory=str(ROOT_DIR), html=True), name="root")


# --- Entrypoint ---

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=False)