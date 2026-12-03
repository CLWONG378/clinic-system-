import os
import shutil
import subprocess
import tempfile
from pathlib import Path
from typing import Optional
from docx.shared import Mm
from docxtpl import DocxTemplate, InlineImage

BASE_DIR = Path(__file__).resolve().parent
TEMPLATES_DIR = Path(os.getenv("RECEIPT_TEMPLATES_DIR", str(BASE_DIR / "templates")))
ASSETS_DIR = Path(os.getenv("RECEIPT_ASSETS_DIR", str(BASE_DIR / "assets")))
RECEIPTS_DIR = Path(os.getenv("RECEIPTS_DIR", str(BASE_DIR / "receipts")))
LIBREOFFICE_BIN = os.getenv("LIBREOFFICE_BIN", "libreoffice")
KEEP_GENERATED_DOCX = os.getenv("KEEP_GENERATED_DOCX", "false").lower() in {"1", "true", "yes"}

CHECKED = "☑"
UNCHECKED = "☐"

# Maps internal service keys to the 4 receipt rows: "tcm", "product", "physio", "chiro"
SERVICE_TO_RECEIPT_CATEGORY = {
    "chinese_orthopedics": "tcm",
    "nutrition": "product",
    "psychological_consultation": "product",
    "online_consultation": "product",
    "pain_rehabilitation": "physio",
    "postpartum_recovery": "physio",
    "posture_adjustment": "physio",
    "foot_treatment": "physio",
    "spinal_correction": "chiro",
}


def format_hkd(amount: float) -> str:
    val = float(amount or 0)
    return f"HK$ {int(val):,}" if val.is_integer() else f"HK$ {val:,.2f}"


def resolve_receipt_category(service: str, category_override: Optional[str] = None) -> str:
    valid = {"tcm", "product", "physio", "chiro"}
    if category_override:
        override_clean = category_override.strip().lower()
        if override_clean in valid:
            return override_clean
    service_clean = (service or "").strip().lower()
    return SERVICE_TO_RECEIPT_CATEGORY.get(service_clean, "physio")


def build_receipt_context(
    *,
    receipt_no: str,
    issue_date: str,
    file_no: str,
    patient_name: str,
    service: str,
    amount: float,
    diagnosis: str = "",
    category_override: Optional[str] = None,
) -> dict:
    """Builds the exact template dictionary matching the 4-item LOHAS Medical receipt."""
    category = resolve_receipt_category(service, category_override)
    formatted_amt = format_hkd(amount)

    return {
        "patient_name": (patient_name or "").strip(),
        "issue_date": issue_date,
        "file_no": file_no,
        "receipt_no": receipt_no,
        "chk_tcm": CHECKED if category == "tcm" else UNCHECKED,
        "amt_tcm": formatted_amt if category == "tcm" else "",
        "chk_product": CHECKED if category == "product" else UNCHECKED,
        "amt_product": formatted_amt if category == "product" else "",
        "chk_physio": CHECKED if category == "physio" else UNCHECKED,
        "amt_physio": formatted_amt if category == "physio" else "",
        "chk_chiro": CHECKED if category == "chiro" else UNCHECKED,
        "amt_chiro": formatted_amt if category == "chiro" else "",
        "total_amount": formatted_amt,
        "diagnosis": diagnosis or "",
    }


def generate_receipt_pdf(
    receipt_context: dict,
    template_name: str = "receipt_template.docx",
    stamp_name: str = "company_stamp.png",
) -> Path:
    """
    Populates the Word receipt template (including checkboxes & company stamp),
    converts it to a portable PDF via LibreOffice headless mode if available,
    or falls back to returning the rendered .docx Path if LibreOffice is unavailable.
    """
    receipt_no = str(receipt_context.get("receipt_no") or "").strip()
    if not receipt_no:
        raise ValueError("receipt_no is required in receipt_context")

    template_path = TEMPLATES_DIR / template_name
    if not template_path.exists():
        raise FileNotFoundError(f"Receipt template not found: {template_path}")

    issue_date = str(receipt_context.get("issue_date", ""))
    parts = issue_date.split("-")
    year = parts[0] if len(parts) >= 1 and parts[0].isdigit() else "general"
    month = parts[1] if len(parts) >= 2 and parts[1].isdigit() else "misc"

    output_dir = RECEIPTS_DIR / year / month
    output_dir.mkdir(parents=True, exist_ok=True)

    docx_path = output_dir / f"{receipt_no}.docx"
    pdf_path = output_dir / f"{receipt_no}.pdf"

    doc = DocxTemplate(str(template_path))

    context = dict(receipt_context)
    stamp_path = ASSETS_DIR / stamp_name
    if stamp_path.exists():
        context["company_stamp"] = InlineImage(doc, str(stamp_path), width=Mm(38))
    else:
        context["company_stamp"] = ""

    doc.render(context)
    doc.save(str(docx_path))

    if shutil.which(LIBREOFFICE_BIN) is None:
        return docx_path

    profile_dir = Path(tempfile.mkdtemp(prefix="lo_receipt_profile_"))
    try:
        profile_uri = profile_dir.as_uri()
        cmd = [
            LIBREOFFICE_BIN,
            f"-env:UserInstallation={profile_uri}",
            "--headless",
            "--norestore",
            "--convert-to",
            "pdf",
            "--outdir",
            str(output_dir),
            str(docx_path),
        ]
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=60)
        if result.returncode != 0 or not pdf_path.exists():
            return docx_path
    except FileNotFoundError:
        return docx_path
    finally:
        shutil.rmtree(profile_dir, ignore_errors=True)
        if not KEEP_GENERATED_DOCX and docx_path.exists() and pdf_path.exists():
            docx_path.unlink(missing_ok=True)

    return pdf_path if pdf_path.exists() else docx_path