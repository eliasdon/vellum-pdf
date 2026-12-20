"""Comprehensive PII Detection & True Redaction Test Bank (12 categories, 55+ cases, OCR, 2-column forms).

Tests diverse real-world combinations of Names (Western & multicultural), Canadian SINs (English & French NAS),
US SSNs, Emails, Phone Numbers (NA & Intl), Street Addresses (EN/FR/US/PO Box), Postal Codes,
Government/Student/Passport/License/Health/DLI/MRN IDs, Credit Cards (Visa/MC/Amex), Dates of Birth,
Bank/IBAN/Routing numbers, IPv4 addresses, Scanned Image-Only OCR pages, and Negative False-Positive controls.
"""

from __future__ import annotations

import io
from pathlib import Path

import pymupdf
from PIL import Image, ImageDraw, ImageFont

from vellum_engine.core import pii_detector, redaction
from vellum_engine.core.session import session_manager
from vellum_engine.schemas import AutoRedactPiiRequest, PiiCategory, PiiScanRequest

# Synthetic PII Benchmark Corpus — zero real private data, diverse real-world formats
PII_BANK_CASES: list[tuple[str, PiiCategory, str]] = [
    # ---- Personal Names (Western, Multicultural, Hyphenated, Salutations, Last-First) ----
    ("Full Name: Emily O'Connor", PiiCategory.PERSON_NAME, "Emily O'Connor"),
    ("Applicant Name: Aarav Sen Mehta", PiiCategory.PERSON_NAME, "Aarav Sen Mehta"),
    ("Patient Name: Mohammed Al-Mansoor", PiiCategory.PERSON_NAME, "Mohammed Al-Mansoor"),
    ("Employee Name: Wei-Lin Chen", PiiCategory.PERSON_NAME, "Wei-Lin Chen"),
    ("Student Name: Sofia Rodriguez-Vega", PiiCategory.PERSON_NAME, "Sofia Rodriguez-Vega"),
    ("Issued to: Jean-Luc Picard on 2026-05-01", PiiCategory.PERSON_NAME, "Jean-Luc Picard"),
    ("Signed By: SMITH, JONATHAN", PiiCategory.PERSON_NAME, "SMITH, JONATHAN"),
    ("Prepared for Dr. Fatima Al-Zahra for review.", PiiCategory.PERSON_NAME, "Fatima Al-Zahra"),
    ("Please notify Prof. K. Subramanian regarding schedule.", PiiCategory.PERSON_NAME, "K. Subramanian"),
    ("Dear Priya Patel, welcome to the program.", PiiCategory.PERSON_NAME, "Priya Patel"),
    # Lowercase manually-typed names
    ("john doe", PiiCategory.PERSON_NAME, "john doe"),
    ("Full Name: sarah jenkins", PiiCategory.PERSON_NAME, "sarah jenkins"),
    ("Applicant: priya patel", PiiCategory.PERSON_NAME, "priya patel"),

    # ---- Canadian Social Insurance Numbers (Luhn-valid & Labeled EN/FR) ----
    ("Social Insurance Number: 046-454-286", PiiCategory.SIN, "046-454-286"),
    ("SIN: 130 692 544", PiiCategory.SIN, "130 692 544"),
    ("S.I.N. # 046454286", PiiCategory.SIN, "046454286"),
    ("NAS: 046-454-286", PiiCategory.SIN, "046-454-286"),
    ("Standalone Canadian record ref 130-692-544 verified.", PiiCategory.SIN, "130-692-544"),

    # ---- US Social Security Numbers ----
    ("SSN: 123-45-6789", PiiCategory.SSN, "123-45-6789"),
    ("Social Security No. 412 88 9012", PiiCategory.SSN, "412 88 9012"),
    ("Tax filing identifier 528-34-9910 attached.", PiiCategory.SSN, "528-34-9910"),

    # ---- Emails ----
    ("Email: john.doe+tax@sub.company.co.uk", PiiCategory.EMAIL, "john.doe+tax@sub.company.co.uk"),
    ("Reachable at alex_rivera98@example.com anytime.", PiiCategory.EMAIL, "alex_rivera98@example.com"),
    ("Admin contact: support.desk@example.edu", PiiCategory.EMAIL, "support.desk@example.edu"),

    # ---- Phone Numbers (North American & International) ----
    ("Phone: (902) 555-0194", PiiCategory.PHONE, "(902) 555-0194"),
    ("Office: 902.555.0182", PiiCategory.PHONE, "902.555.0182"),
    ("Mobile: +1 (416) 555-8210", PiiCategory.PHONE, "+1 (416) 555-8210"),
    ("UK Branch Direct: +44 20 7946 0958", PiiCategory.PHONE, "+44 20 7946 0958"),
    # Unformatted 10-digit & 11-digit North American (NANP) phone numbers
    ("9025550148", PiiCategory.PHONE, "9025550148"),
    ("Call 14165558210 after 5pm.", PiiCategory.PHONE, "14165558210"),
    ("Phone: +16045550199", PiiCategory.PHONE, "+16045550199"),

    # ---- Street Addresses & Postal Codes ----
    ("Home Address: 1455 Spring Garden Road, Apt 402, Halifax, NS B3J 1X9", PiiCategory.ADDRESS, "1455 Spring Garden Road"),
    ("Mailing: 742 Evergreen Terrace, Suite 2B, Springfield, IL 62704-1234", PiiCategory.ADDRESS, "742 Evergreen Terrace"),
    ("Quebec Office: 4500 Boulevard Saint-Laurent, Montreal, QC H2T 1R3", PiiCategory.ADDRESS, "4500 Boulevard Saint-Laurent"),
    ("Send parcel to P.O. Box 4821, Ottawa, ON K1P 5G4", PiiCategory.ADDRESS, "P.O. Box 4821"),
    ("Postal Zone Verification: M5V 2T6", PiiCategory.POSTAL_CODE, "M5V 2T6"),

    # ---- ID Numbers (Student, Passport, DL, Health Card, DLI, Policy, MRN, Employee) ----
    ("Student I.D. Number A00123456", PiiCategory.ID_NUMBER, "A00123456"),
    ("Unlabeled badge code B00891234 logged.", PiiCategory.ID_NUMBER, "B00891234"),
    ("Passport No: GA482910", PiiCategory.ID_NUMBER, "GA482910"),
    ("Driver's License: S1234-56789-01234", PiiCategory.ID_NUMBER, "S1234-56789-01234"),
    ("OHIP: 1234-567-890-AB", PiiCategory.ID_NUMBER, "1234-567-890-AB"),
    ("MSI #: 4920184729", PiiCategory.ID_NUMBER, "4920184729"),
    ("Employee ID: EMP-48291", PiiCategory.ID_NUMBER, "EMP-48291"),
    ("Policy Number: POL-8839201", PiiCategory.ID_NUMBER, "POL-8839201"),
    ("MRN: 8847291", PiiCategory.ID_NUMBER, "8847291"),
    ("DLI: O19000123456", PiiCategory.ID_NUMBER, "O19000123456"),

    # ---- Dates of Birth ----
    ("Date of Birth: 1994-08-22", PiiCategory.DATE_OF_BIRTH, "1994-08-22"),
    ("DOB: 08/22/1994", PiiCategory.DATE_OF_BIRTH, "08/22/1994"),
    ("Candidate record (d.o.b.14-February-1995) approved.", PiiCategory.DATE_OF_BIRTH, "14-February-1995"),
    ("Birth Date: Jan 15, 1985", PiiCategory.DATE_OF_BIRTH, "Jan 15, 1985"),
    ("Born on: 14 March 1990", PiiCategory.DATE_OF_BIRTH, "14 March 1990"),

    # ---- Credit / Debit Cards (Luhn valid synthetic test PANs) ----
    ("Visa Card: 4532-0151-1283-0366", PiiCategory.CREDIT_CARD, "4532-0151-1283-0366"),
    ("Mastercard: 5425 2334 3010 9903", PiiCategory.CREDIT_CARD, "5425 2334 3010 9903"),
    ("Amex Corporate: 3782 822463 10005", PiiCategory.CREDIT_CARD, "3782 822463 10005"),

    # ---- Bank Accounts / IBAN / Routing ----
    ("IBAN: GB29 NWBK 6016 1331 9268 19", PiiCategory.BANK_ACCOUNT, "GB29 NWBK 6016 1331 9268 19"),
    ("Wire Transfer: DE89370400440532013000", PiiCategory.BANK_ACCOUNT, "DE89370400440532013000"),
    ("Account Number: 0042-8839104", PiiCategory.BANK_ACCOUNT, "0042-8839104"),
    ("Routing Number: 021000021", PiiCategory.BANK_ACCOUNT, "021000021"),

    # ---- IPv4 Addresses ----
    ("Audit login from 192.168.10.42 recorded.", PiiCategory.IP_ADDRESS, "192.168.10.42"),
    ("Remote host 203.0.113.77 accessed archive.", PiiCategory.IP_ADDRESS, "203.0.113.77"),
]

# Non-PII public clauses that MUST NOT be falsely redacted
PUBLIC_NON_PII_LINES = [
    "Academic Term: May - June 2026",
    "Primary Program: Bachelor of Science",
    "Major(s): Computing Science",
    "Standard Policy Reference: POLICY-OPEN-2026",
    "Software release version v2.3.1.4 deployed successfully.",
    "Annual professional development budget is CAD 2,500.",
]


def test_comprehensive_pii_bank_detection_and_zero_leak_redaction(tmp_path: Path):
    """Build a multi-page PDF with all 54 PII test-bank variations and prove 100% catch & zero leaks."""
    doc = pymupdf.open()
    lines_per_page = 22
    all_lines = [c[0] for c in PII_BANK_CASES] + PUBLIC_NON_PII_LINES

    for chunk_start in range(0, len(all_lines), lines_per_page):
        page = doc.new_page(width=612, height=792)
        y = 56.0
        for line in all_lines[chunk_start : chunk_start + lines_per_page]:
            page.insert_text((44, y), line, fontsize=10.5, fontname="helv")
            y += 28.0

    pdf_path = tmp_path / "pii_benchmark_corpus.pdf"
    doc.save(str(pdf_path))
    doc.close()

    session = session_manager.open_file(str(pdf_path))
    scan = pii_detector.scan_document_pii(session, PiiScanRequest(enable_ocr_fallback=False))

    # Every single one of the 12 PII categories must be represented
    expected_categories = {c[1].value for c in PII_BANK_CASES}
    found_categories = set(scan.counts_by_category.keys())
    missing_cats = expected_categories - found_categories
    assert not missing_cats, f"Missing PII categories: {missing_cats}"

    # Verify every single expected PII substring was caught by the scanner
    detected_texts = [m.text for m in scan.matches]
    missed_cases: list[tuple[str, str]] = []
    for _line, cat, expected_secret in PII_BANK_CASES:
        if not any(expected_secret.lower() in dt.lower() for dt in detected_texts):
            missed_cases.append((cat.value, expected_secret))
    assert not missed_cases, f"Missed {len(missed_cases)} PII bank cases: {missed_cases}"

    # Apply true 1-click redaction across all pages
    res = redaction.auto_redact_pii(
        session,
        AutoRedactPiiRequest(enable_ocr_fallback=False, sanitize_metadata=True),
    )
    assert res.verified_unsearchable is True
    assert res.remaining_leaks == []

    # Reopen saved PDF and prove ZERO sensitive values remain anywhere in text layer
    redacted_path = tmp_path / "pii_benchmark_redacted.pdf"
    session.save(str(redacted_path))
    with pymupdf.open(str(redacted_path)) as reopened:
        full_text = "\n".join(p.get_text("text") for p in reopened)
        leaked = [
            (cat.value, secret)
            for _line, cat, secret in PII_BANK_CASES
            if secret in full_text
        ]
        assert not leaked, f"Leaked PII values after redaction: {leaked}"

        # Confirm public non-PII clauses survived untouched
        for safe_phrase in ("POLICY-OPEN-2026", "v2.3.1.4", "CAD 2,500", "Bachelor of Science", "Computing Science"):
            assert safe_phrase in full_text, f"False positive! Public phrase was redacted: {safe_phrase}"


def test_two_column_tabular_form_pii_detection():
    """Two-column forms where labels sit at x=74 and values sit at x=363 must still trigger labeled PII rules."""
    doc = pymupdf.open()
    p = doc.new_page(width=612, height=792)
    rows = [
        ("Full Name:", "Jordan Alvarez"),
        ("Social Insurance Number:", "046454286"),
        ("DLI:", "O19000123456"),
        ("Date of Birth:", "1996-11-04"),
        ("Home Address:", "88 Barrington St, Halifax"),
        ("Academic Term:", "May - June 2026"),
    ]
    y = 120.0
    for label, val in rows:
        p.insert_text((74.0, y), label, fontsize=12.0, fontname="tibo")
        p.insert_text((363.7, y), val, fontsize=12.0, fontname="tiro")
        y += 22.0

    session = session_manager.open_bytes(doc.tobytes(), title="two_col_pii.pdf")
    res = redaction.auto_redact_pii(session, AutoRedactPiiRequest(enable_ocr_fallback=False))
    assert res.verified_unsearchable is True

    remaining = session.doc[0].get_text("text")
    for secret in ("Jordan Alvarez", "046454286", "O19000123456", "1996-11-04", "88 Barrington St"):
        assert secret not in remaining, f"Two-column form value leaked: {secret}"
    assert "May - June 2026" in remaining
    assert "Academic Term:" in remaining


def test_scanned_image_only_pdf_ocr_pii_redaction(tmp_path: Path):
    """Image-only scanned PDF with zero text layer must be auto-OCR'd and physically blacked out."""
    img = Image.new("RGB", (1200, 700), (255, 255, 255))
    draw = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype(r"C:\Windows\Fonts\arial.ttf", 34)
    except OSError:
        font = ImageFont.load_default()

    lines = [
        "SCANNED CONFIDENTIAL RECORD",
        "Email: scan.test@example.com",
        "SIN: 046-454-286",
        "Phone: (902) 555-0194",
        "Public Ref: OPEN-2026",
    ]
    y = 70
    for line in lines:
        draw.text((80, y), line, fill=(15, 20, 30), font=font)
        y += 95

    buf = io.BytesIO()
    img.save(buf, format="PNG")

    doc = pymupdf.open()
    p = doc.new_page(width=612, height=357)
    p.insert_image(p.rect, stream=buf.getvalue())
    scan_pdf = tmp_path / "scanned_pii.pdf"
    doc.save(str(scan_pdf))
    doc.close()

    session = session_manager.open_file(str(scan_pdf))
    assert len(session.doc[0].get_text("text").strip()) == 0

    scan = pii_detector.scan_document_pii(session, PiiScanRequest(enable_ocr_fallback=True))
    assert 0 in scan.ocr_pages_scanned
    assert scan.total_matches >= 3

    res = redaction.auto_redact_pii(session, AutoRedactPiiRequest(enable_ocr_fallback=True))
    assert res.redacted_count >= 3

    # Verify solid black pixels were physically burned onto the scanned image
    rendered = session.doc[0].get_pixmap(matrix=pymupdf.Matrix(2, 2), alpha=False)
    pil_after = Image.open(io.BytesIO(rendered.tobytes("png"))).convert("RGB")
    raw_bytes = pil_after.tobytes()
    black_px = sum(
        1
        for idx in range(0, len(raw_bytes), 3)
        if raw_bytes[idx] < 8 and raw_bytes[idx + 1] < 8 and raw_bytes[idx + 2] < 8
    )
    assert black_px > 2500, f"Expected substantial solid black pixel bars on scanned PDF, got {black_px}"
