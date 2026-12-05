import os
import re
import subprocess
from datetime import date, datetime
from pathlib import Path
from tempfile import TemporaryDirectory

from fastapi import HTTPException

from app.core.config import settings

SIGNATURES = {
    ".pdf": (b"%PDF-", "application/pdf"),
    ".png": (b"\x89PNG\r\n\x1a\n", "image/png"),
    ".jpg": (b"\xff\xd8\xff", "image/jpeg"),
    ".jpeg": (b"\xff\xd8\xff", "image/jpeg"),
}


def check_document(filename, content):
    extension = Path(filename).suffix.lower()
    signature, mime = SIGNATURES.get(extension, (None, None))
    if not signature or not content.startswith(signature):
        raise HTTPException(422, "Upload a valid JPG, JPEG, PNG, or PDF document.")
    if len(content) > 5 * 1024 * 1024:
        raise HTTPException(422, "The document exceeds 5 MB.")
    return mime


def run_ocr(path):
    try:
        if os.name == "nt" and settings.OCR_ENGINE in ("auto", "windows"):
            result = subprocess.run(
                [
                    "powershell.exe",
                    "-NoProfile",
                    "-NonInteractive",
                    "-ExecutionPolicy",
                    "Bypass",
                    "-File",
                    str(Path(__file__).with_name("windows_receipt_ocr.ps1")),
                    "-Path",
                    str(path.resolve()),
                ],
                check=True,
                capture_output=True,
                timeout=125,
            )
            text = result.stdout.decode("utf-8", errors="replace").strip()[:30000]
            if not text:
                raise ValueError("No readable text was found. Try a clearer document.")
            return text
        with TemporaryDirectory(prefix="organix-ocr-") as directory:
            images = [path]
            if path.suffix.lower() == ".pdf":
                prefix = Path(directory) / "page"
                subprocess.run(
                    [
                        settings.OCR_PDF_RENDERER,
                        "-f",
                        "1",
                        "-l",
                        "5",
                        "-scale-to",
                        "2000",
                        "-png",
                        str(path),
                        str(prefix),
                    ],
                    check=True,
                    capture_output=True,
                    timeout=30,
                )
                images = sorted(Path(directory).glob("page-*.png"))
            outputs = []
            for image in images:
                result = subprocess.run(
                    [
                        settings.OCR_TESSERACT,
                        str(image),
                        "stdout",
                        "-l",
                        settings.OCR_LANGUAGE,
                    ],
                    check=True,
                    capture_output=True,
                    timeout=25,
                )
                outputs.append(result.stdout.decode("utf-8", errors="replace"))
            text = "\n".join(outputs).strip()[:30000]
            if not text:
                raise ValueError("No readable text was found. Try a clearer document.")
            return text
    except FileNotFoundError as exc:
        raise ValueError(
            "Local OCR is unavailable. Check your configured local OCR engine."
        ) from exc
    except (subprocess.CalledProcessError, subprocess.TimeoutExpired) as exc:
        raise ValueError(
            "Local OCR could not read this document. Try a clearer or smaller file."
        ) from exc


MONEY = r"([0-9]+(?:,[0-9]{3})*(?:\.[0-9]{2})?)\s*(?:[A-Z]{3}|[$??])?\s*$"


def extract_receipt(text):
    lines = [line.strip() for line in text.splitlines() if line.strip()]
    totals = []
    tax = ""
    items = []
    for line in lines:
        match = re.search(MONEY, line)
        if not match:
            continue
        number = match.group(1).replace(",", "")
        label = line[: match.start()].strip(" :$€£")
        if re.search(r"\b(tax|vat|gst)\b", label, re.IGNORECASE):
            tax = number
        elif re.search(
            r"\b(grand total|amount due|balance due|total paid|total)\b",
            label,
            re.IGNORECASE,
        ):
            if not re.search(r"sub\s*total|tax|discount|items", label, re.IGNORECASE):
                totals.append(number)
        elif (
            label
            and "." in number
            and not re.search(
                r"subtotal|change|cash|card|discount", label, re.IGNORECASE
            )
        ):
            items.append({"name": label[:180], "amount": number})
    transaction_date = ""
    date_match = re.search(
        r"\b(\d{4}[-/]\d{1,2}[-/]\d{1,2}|\d{1,2}[-/]\d{1,2}[-/]\d{4})\b", text
    )
    if date_match:
        value = date_match.group().replace("/", "-")
        for pattern in ("%Y-%m-%d", "%d-%m-%Y"):
            try:
                parsed: date = datetime.strptime(value, pattern).date()
                # Ambiguous numeric dates are left for the reader to confirm.
                if (
                    pattern == "%d-%m-%Y"
                    and parsed.day <= 12
                    and parsed.day != parsed.month
                ):
                    break
                transaction_date = parsed.isoformat()
                break
            except ValueError:
                continue
    currency = re.search(
        r"\b(LKR|USD|EUR|GBP|INR|AUD|CAD|JPY|AED|SGD)\b", text, re.IGNORECASE
    )
    if currency:
        code = currency.group().upper()
    elif "€" in text:
        code = "EUR"
    elif "£" in text:
        code = "GBP"
    else:
        code = ""
    payment = re.search(
        r"\b(VISA|MASTERCARD|AMEX|CASH|DEBIT CARD|CREDIT CARD)\b", text, re.IGNORECASE
    )
    merchant = next(
        (
            line
            for line in lines[:8]
            if re.search("[A-Za-z]", line)
            and not re.fullmatch(r"(tax )?(invoice|receipt)", line, re.IGNORECASE)
        ),
        "",
    )
    return {
        "merchant": merchant[:160],
        "document_type": "Invoice"
        if re.search(r"\binvoice\b", text, re.IGNORECASE)
        else "Receipt",
        "type": "expense",
        "date": transaction_date,
        "amount": totals[-1] if totals else "",
        "tax": tax,
        "currency_code": code,
        "payment_hint": payment.group() if payment else "",
        "items": items[:100],
        "description": "",
    }
