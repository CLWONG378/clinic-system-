import logging
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Optional

try:
    from zoneinfo import ZoneInfo
except ImportError:
    ZoneInfo = None

try:
    import pytz
except ImportError:
    pytz = None

logger = logging.getLogger("lohas.gcal")

BASE_DIR = Path(__file__).resolve().parent
CALENDAR_ID = os.getenv("GOOGLE_CALENDAR_ID", "lohas633@gmail.com")
CREDENTIALS_FILE = os.getenv(
    "GOOGLE_CALENDAR_CREDENTIALS",
    str(BASE_DIR / "credentials" / "google_calendar_sa.json"),
)
CLINIC_TZ = os.getenv("CLINIC_TIMEZONE", "Asia/Hong_Kong")
SCOPES = ["https://www.googleapis.com/auth/calendar.events"]

DOCTOR_LABELS = {
    "wong_yat_tak": "王溢德 醫師 (Wong Yat Tak)",
    "wong_yat_ki": "王溢琪 醫師 (Wong Yat Ki)",
}


def _get_calendar_service():
    cred_path = Path(CREDENTIALS_FILE)
    if not cred_path.exists():
        logger.warning("Google Calendar credentials file not found: %s", cred_path)
        return None

    from google.oauth2 import service_account
    from googleapiclient.discovery import build

    creds = service_account.Credentials.from_service_account_file(
        str(cred_path), scopes=SCOPES
    )
    return build("calendar", "v3", credentials=creds, cache_discovery=False)


def _get_timezone(tz_name: str):
    if ZoneInfo is not None:
        try:
            return ZoneInfo(tz_name)
        except Exception:
            pass
    if pytz is not None:
        try:
            return pytz.timezone(tz_name)
        except Exception:
            pass
    if tz_name == "Asia/Hong_Kong":
        return timezone(timedelta(hours=8))
    return timezone.utc


def _attach_tz(dt: datetime, tz):
    if hasattr(tz, "localize"):
        return tz.localize(dt)
    return dt.replace(tzinfo=tz)


def _parse_slot(appointment_date: str, appointment_time: str, duration_mins: int = 30):
    tz = _get_timezone(CLINIC_TZ)
    time_str = (appointment_time or "09:00").strip()
    start_dt = None
    for fmt in ("%Y-%m-%d %H:%M", "%Y-%m-%d %H:%M:%S"):
        try:
            naive_dt = datetime.strptime(f"{appointment_date.strip()} {time_str}", fmt)
            start_dt = _attach_tz(naive_dt, tz)
            break
        except ValueError:
            start_dt = None
    if start_dt is None:
        return None, None
    end_dt = start_dt + timedelta(minutes=max(15, int(duration_mins or 30)))
    return start_dt.isoformat(), end_dt.isoformat()


def sync_booking_to_google_calendar(
    *,
    appointment_id: int,
    patient_name: str,
    patient_phone: str,
    doctor: str,
    service: str,
    appointment_date: str,
    appointment_time: str,
    status: str = "Pending",
    payment_status: str = "Unpaid",
    notes: str = "",
    duration_mins: int = 30,
) -> Optional[str]:
    """Creates an event in lohas633@gmail.com and returns the Google event ID."""
    start_iso, end_iso = _parse_slot(appointment_date, appointment_time, duration_mins)
    if not start_iso or not end_iso:
        logger.warning("Invalid date/time for GCal sync: %s %s", appointment_date, appointment_time)
        return None

    try:
        service_client = _get_calendar_service()
        if service_client is None:
            return None

        doctor_label = DOCTOR_LABELS.get(doctor, doctor)
        summary = f"[{doctor_label}] {patient_name} - {service} ({status})"
        description = "\n".join([
            f"Appointment ID: #{appointment_id}",
            f"Doctor: {doctor_label}",
            f"Service: {service}",
            f"Patient: {patient_name}",
            f"Phone: {patient_phone}",
            f"Status: {status} | Payment: {payment_status}",
            f"Notes: {notes or '-'}",
        ])

        body = {
            "summary": summary,
            "description": description,
            "start": {"dateTime": start_iso, "timeZone": CLINIC_TZ},
            "end": {"dateTime": end_iso, "timeZone": CLINIC_TZ},
        }

        created = (
            service_client.events()
            .insert(calendarId=CALENDAR_ID, body=body)
            .execute()
        )
        return created.get("id")
    except Exception as exc:
        logger.warning("Failed to sync appointment #%s to Google Calendar: %s", appointment_id, exc)
        return None


def update_google_calendar_event_status(
    google_event_id: Optional[str],
    *,
    appointment_id: int,
    status: str,
) -> None:
    """Updates event summary when an appointment status changes (e.g., Cancelled)."""
    if not google_event_id:
        return
    try:
        service_client = _get_calendar_service()
        if service_client is None:
            return

        event = (
            service_client.events()
            .get(calendarId=CALENDAR_ID, eventId=google_event_id)
            .execute()
        )
        summary = event.get("summary", f"Appointment #{appointment_id}")
        if "(" in summary and summary.endswith(")"):
            base_part = summary.rsplit("(", 1)[0].rstrip()
            event["summary"] = f"{base_part} ({status})"
        else:
            event["summary"] = f"{summary} ({status})"

        service_client.events().patch(
            calendarId=CALENDAR_ID,
            eventId=google_event_id,
            body={"summary": event["summary"]},
        ).execute()
    except Exception as exc:
        logger.warning("Failed to update Google Calendar event %s: %s", google_event_id, exc)