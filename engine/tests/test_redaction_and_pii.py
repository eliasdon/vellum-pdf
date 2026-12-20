"""Tests proving 1-click PII detection and true irreversible black-box PDF redaction."""

from __future__ import annotations

import io
from pathlib import Path

import pymupdf
from PIL import Image

from vellum_engine.core import pii_detector, redaction
from vellum_engine.core.session import session_manager
from vellum_engine.schemas import (
    ApplyRedactionsRequest,
    AutoRedactPiiRequest,
    PiiCategory,
    PiiScanRequest,
    RectModel,
    RedactionBox,
    SearchAndRedactRequest,
)


def test_pii_scanner_detects_all_major_categories(pii_pdf_path: Path):
    session = session_manager.open_file(str(pii_pdf_path))
    scan = pii_detector.scan_document_pii(session, PiiScanRequest(enable_ocr_fallback=False))

    cats = set(scan.counts_by_category.keys())
    assert PiiCategory.PERSON_NAME.value in cats
    assert PiiCategory.EMAIL.value in cats
    assert PiiCategory.PHONE.value in cats
    assert PiiCategory.SIN.value in cats
    assert PiiCategory.ADDRESS.value in cats
    assert PiiCategory.ID_NUMBER.value in cats
    assert PiiCategory.DATE_OF_BIRTH.value in cats
    assert scan.total_matches >= 10
    assert scan.ner_engine.startswith("spacy:")


def test_one_click_auto_redact_permanently_strips_text_and_paints_black(
    pii_pdf_path: Path, tmp_path: Path
):
    session = session_manager.open_file(str(pii_pdf_path))
    result = redaction.auto_redact_pii(
        session,
        AutoRedactPiiRequest(enable_ocr_fallback=False, sanitize_metadata=True),
    )

    assert result.redacted_count >= 10
    assert result.pages_affected == [0, 1]
    assert result.metadata_sanitized is True
    assert result.verified_unsearchable is True
    assert result.remaining_leaks == []

    # Save redacted PDF to disk and reopen fresh to prove persistence and irreversibility
    out_path = tmp_path / "redacted_employee.pdf"
    session.save(str(out_path))

    with pymupdf.open(str(out_path)) as reopened:
        full_text = "\n".join(page.get_text("text") for page in reopened)

        sensitive_secrets = [
            "Sarah Jenkins",
            "Sarah",
            "Jenkins",
            "enkins",
            "sarah.jenkins@example.com",
            "046-454-286",
            "902) 555-0194",
            "1455 Spring Garden Road",
            "B3J 1X9",
            "A00451829",
            "GA482910",
            "1994-08-22",
            "Michael Carter",
            "Carter",
            "michael.carter@clinic.org",
            "416-555-8210",
        ]
        for secret in sensitive_secrets:
            assert secret not in full_text, f"Leaked secret remained extractable: {secret}"
            for page in reopened:
                assert not page.search_for(secret), f"Leaked secret remained searchable: {secret}"

        # Non-PII public content must remain intact!
        assert "POLICY-OPEN-2026" in full_text
        assert "FY2026" in full_text

        # Metadata must be scrubbed
        assert reopened.metadata.get("author", "") == ""
        assert "Sarah Jenkins" not in (reopened.metadata.get("title") or "")

        # Visually verify the SIN line area on page 1 is genuinely covered with solid black (0, 0, 0)
        pix = reopened[0].get_pixmap(matrix=pymupdf.Matrix(2, 2), alpha=False)
        img = Image.open(io.BytesIO(pix.tobytes("png"))).convert("RGB")
        # Scan horizontal strip where "046-454-286" was placed (y ~ 172..184 pt -> 344..368 px at 2x)
        black_pixels = 0
        for x in range(380, 560, 2):
            for y in range(344, 366, 2):
                r, g, b = img.getpixel((x, y))
                if r < 10 and g < 10 and b < 10:
                    black_pixels += 1
        assert black_pixels > 100, "Expected solid black redaction bar over SIN region"


def test_redaction_can_be_undone_before_saving(pii_pdf_path: Path):
    session = session_manager.open_file(str(pii_pdf_path))
    redaction.auto_redact_pii(session, AutoRedactPiiRequest(enable_ocr_fallback=False))
    assert "046-454-286" not in session.doc[0].get_text("text")

    assert session.undo() is True
    assert "046-454-286" in session.doc[0].get_text("text")


def test_search_and_redact_and_manual_box(pii_pdf_path: Path):
    session = session_manager.open_file(str(pii_pdf_path))
    res = redaction.search_and_redact(session, SearchAndRedactRequest(query="POLICY-OPEN-2026"))
    assert res.redacted_count == 1
    assert res.verified_unsearchable is True
    assert "POLICY-OPEN-2026" not in session.doc[1].get_text("text")

    manual = redaction.apply_redactions(
        session,
        ApplyRedactionsRequest(
            boxes=[RedactionBox(page_index=0, rect=RectModel(x0=68, y0=50, x1=320, y1=78))],
            fill_color="#000000",
            verify_texts=["EMPLOYEE CONFIDENTIAL RECORD"],
        ),
    )
    assert manual.redacted_count == 1
    assert "EMPLOYEE CONFIDENTIAL RECORD" not in session.doc[0].get_text("text")


def test_pii_preview_rect_covers_exact_glyphs_inside_punctuated_token():
    """Partial-word PII match '14-February-1995' inside '(d.o.b.14-February-1995,' must cover '1' through '5' exactly."""
    doc = pymupdf.open()
    p = doc.new_page(width=612, height=792)
    p.insert_text(
        (74.0, 185.0),
        "This is to certify that Sarah Jenkins (d.o.b.14-February-1995, Student I.D. Number A00123456).",
        fontsize=12.0,
        fontname="tiro",
    )
    session = session_manager.open_bytes(doc.tobytes(), title="dob_glyph.pdf")
    scan = pii_detector.scan_document_pii(session, PiiScanRequest(enable_ocr_fallback=False))
    dob_match = next(m for m in scan.matches if m.category == PiiCategory.DATE_OF_BIRTH)
    assert dob_match.text == "14-February-1995"

    exact_search = session.doc[0].search_for("14-February-1995")[0]
    r = dob_match.rects[0]
    assert abs(r.x0 - exact_search.x0) <= 0.6, f"Leading glyph clipped: rect.x0={r.x0} vs exact={exact_search.x0}"
    assert abs(r.x1 - exact_search.x1) <= 0.6, f"Trailing glyph clipped: rect.x1={r.x1} vs exact={exact_search.x1}"

