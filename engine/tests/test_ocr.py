"""Tests for offline PDF OCR (scanned PDFs & mixed image+text PDFs -> searchable/highlightable text)."""

from __future__ import annotations

import io
from pathlib import Path

import pymupdf
from fastapi.testclient import TestClient
from PIL import Image, ImageDraw, ImageFont

from vellum_engine.core import ocr, renderer
from vellum_engine.core.session import session_manager
from vellum_engine.schemas import OcrRequest


def _make_scan_image_bytes(lines: list[str], width: int = 1200, height: int = 620) -> bytes:
    img = Image.new("RGB", (width, height), (255, 255, 255))
    draw = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype(r"C:\Windows\Fonts\arial.ttf", 36)
    except OSError:
        font = ImageFont.load_default()
    y = 70
    for line in lines:
        draw.text((70, y), line, fill=(15, 20, 30), font=font)
        y += 100
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def test_ocr_makes_scanned_image_pdf_searchable_and_selectable(tmp_path: Path):
    """OCR embeds an invisible searchable text layer on image-only scans without altering visual appearance."""
    png_bytes = _make_scan_image_bytes(
        [
            "ANNUAL RECEIPT SUMMARY",
            "Invoice Reference: INV-94821",
            "Customer: Sarah Jenkins",
            "Total Paid: CAD 450.00",
        ]
    )
    doc = pymupdf.open()
    p = doc.new_page(width=612, height=316)
    p.insert_image(p.rect, stream=png_bytes)
    scan_path = tmp_path / "scanned_receipt.pdf"
    doc.save(str(scan_path))
    doc.close()

    session = session_manager.open_file(str(scan_path))
    assert session.doc[0].get_text("text").strip() == ""
    before_visual = session.doc[0].get_pixmap(alpha=False).tobytes("png")

    res = ocr.run_document_ocr(session, OcrRequest(dpi=200, mode="auto"))
    assert res.pages_processed == [0]
    assert res.lines_recognized >= 4
    assert res.words_recognized >= 8

    # Verify visual pixels are 100% identical (invisible render_mode=3 text layer!)
    after_visual = session.doc[0].get_pixmap(alpha=False).tobytes("png")
    assert before_visual == after_visual

    # Verify search & text-layer extraction work cleanly
    search_res = renderer.search_document(session, "INV-94821")
    assert search_res.total_matches == 1
    layer = renderer.extract_page_text_layer(session, 0)
    assert any("Sarah" in sp.text for sp in layer.spans)

    # Save & reopen to confirm persistence in standard PDF viewers (Acrobat/Chrome/Edge)
    saved_path = tmp_path / "scanned_receipt_searchable.pdf"
    session.save(str(saved_path))
    with pymupdf.open(str(saved_path)) as reopened:
        assert reopened[0].search_for("INV-94821")

    # Verify single Undo cleanly reverts OCR
    assert session.undo() is True
    assert session.doc[0].get_text("text").strip() == ""


def test_ocr_auto_mode_preserves_existing_digital_text_and_ocrs_embedded_image(api_client: TestClient, tmp_path: Path):
    """Mixed PDF (digital text + pasted screenshot image) gets image OCR'd without duplicating digital text."""
    doc = pymupdf.open()
    p = doc.new_page(width=612, height=792)
    p.insert_text((72, 90), "Native Digital Header Text", fontsize=16, fontname="helv")

    img_bytes = _make_scan_image_bytes(["Scanned Stamp Code: OCR-7741"], width=900, height=220)
    p.insert_image(pymupdf.Rect(72, 240, 480, 340), stream=img_bytes)

    pdf_path = tmp_path / "mixed_scan.pdf"
    doc.save(str(pdf_path))
    doc.close()

    opened = api_client.post("/api/documents/open", json={"file_path": str(pdf_path)})
    assert opened.status_code == 200
    doc_id = opened.json()["doc_id"]

    # Before OCR, embedded image text is NOT searchable
    s_before = api_client.get(f"/api/documents/{doc_id}/search?q=OCR-7741")
    assert s_before.json()["total_matches"] == 0

    # Run Smart Auto OCR via HTTP API
    ocr_resp = api_client.post(f"/api/documents/{doc_id}/ocr", json={"dpi": 200, "mode": "auto"})
    assert ocr_resp.status_code == 200
    body = ocr_resp.json()
    assert body["pages_processed"] == [0]
    assert body["words_recognized"] >= 3

    # After OCR, embedded image text IS searchable AND native text is NOT duplicated!
    s_img = api_client.get(f"/api/documents/{doc_id}/search?q=OCR-7741")
    assert s_img.json()["total_matches"] == 1
    s_native = api_client.get(f"/api/documents/{doc_id}/search?q=Native Digital Header")
    assert s_native.json()["total_matches"] == 1


def test_ocr_compact_footer_preserves_full_canadian_postal_code_even_at_150_dpi(tmp_path: Path):
    """Thin wide footer images (e.g. 8pt address + Canadian postal code) retain full postal code & spaces."""
    from vellum_engine.core.pii_detector import scan_document_pii
    from vellum_engine.schemas import PiiCategory, PiiScanRequest

    img = Image.new("RGB", (2200, 120), (255, 255, 255))
    draw = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype(r"C:\Windows\Fonts\arial.ttf", 34)
    except OSError:
        font = ImageFont.load_default()
    draw.text((20, 42), "1200 Maple Street Halifax NS Canada B3H 1A1", fill=(115, 25, 45), font=font)
    buf = io.BytesIO()
    img.save(buf, format="PNG")

    doc = pymupdf.open()
    p = doc.new_page(width=612, height=792)
    p.insert_text((72, 100), "Official University Letter", fontsize=12, fontname="tiro")
    p.insert_image(pymupdf.Rect(26, 738, 578, 768), stream=buf.getvalue())
    pdf_path = tmp_path / "compact_footer.pdf"
    doc.save(str(pdf_path))
    doc.close()

    session = session_manager.open_file(str(pdf_path))
    res = ocr.run_document_ocr(session, OcrRequest(dpi=150, mode="auto"))
    assert res.pages_processed == [0]

    # Full postal code including trailing "1A1" must be cleanly recognized and searchable
    postal_search = renderer.search_document(session, "B3H 1A1")
    assert postal_search.total_matches == 1
    tail_search = renderer.search_document(session, "1A1")
    assert tail_search.total_matches == 1

    # PII scan must capture the entire comma-less Canadian address + postal code
    pii = scan_document_pii(session, PiiScanRequest())
    addr_texts = [m.text for m in pii.matches if m.category in (PiiCategory.ADDRESS, PiiCategory.POSTAL_CODE)]
    assert any("1200 Maple Street" in t and "B3H 1A1" in t for t in addr_texts), addr_texts

