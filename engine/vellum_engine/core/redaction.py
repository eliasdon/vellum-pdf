"""True irreversible PDF Redaction Engine (content-stream removal + pixel scrub + verification)."""

from __future__ import annotations

import contextlib

import pymupdf

from vellum_engine.config import hex_to_rgb01
from vellum_engine.core.pii_detector import scan_document_pii
from vellum_engine.core.session import DocumentSession
from vellum_engine.schemas import (
    ApplyRedactionsRequest,
    AutoRedactPiiRequest,
    PiiScanRequest,
    RectModel,
    RedactionBox,
    RedactionResult,
    SearchAndRedactRequest,
)


def apply_redactions(
    session: DocumentSession,
    req: ApplyRedactionsRequest,
    counts_by_category: dict[str, int] | None = None,
) -> RedactionResult:
    """Permanently strip underlying text & image pixels inside redaction boxes and paint solid cover."""
    if not req.boxes:
        return RedactionResult(
            redacted_count=0,
            pages_affected=[],
            counts_by_category=counts_by_category or {},
            metadata_sanitized=False,
            verified_unsearchable=True,
            remaining_leaks=[],
            document=session.to_summary(),
        )

    fill_rgb = hex_to_rgb01(req.fill_color)
    boxes_by_page: dict[int, list[RectModel]] = {}
    for b in req.boxes:
        boxes_by_page.setdefault(b.page_index, []).append(b.rect)

    pages_affected: list[int] = []

    with session.lock:
        session.push_undo()

        for page_idx, rects in sorted(boxes_by_page.items()):
            if page_idx < 0 or page_idx >= session.doc.page_count:
                continue
            page = session.doc[page_idx]
            for r in rects:
                # Pad slightly horizontally so edge serifs are covered, while gently insetting
                # tall font-metric bboxes vertically so tightly-spaced adjacent lines (1.1x leading)
                # are NEVER clipped by PyMuPDF's intersection check.
                pad_x = 0.6
                h = max(0.0, r.y1 - r.y0)
                inset_y = min(1.8, h * 0.14) if h >= 8.0 and h <= 24.0 else 0.0
                pdf_rect = pymupdf.Rect(
                    max(0.0, r.x0 - pad_x),
                    max(0.0, r.y0 + inset_y),
                    min(page.rect.width, r.x1 + pad_x),
                    min(page.rect.height, r.y1 - inset_y),
                )
                if pdf_rect.is_empty or pdf_rect.width < 0.5 or pdf_rect.height < 0.5:
                    continue
                page.add_redact_annot(
                    pdf_rect,
                    text="",
                    fill=fill_rgb,
                )

            # TRUE redaction: physically deletes text chars from content stream AND zeroes pixels in embedded images
            page.apply_redactions(
                images=pymupdf.PDF_REDACT_IMAGE_PIXELS,
                graphics=pymupdf.PDF_REDACT_LINE_ART_REMOVE_IF_COVERED,
                text=pymupdf.PDF_REDACT_TEXT_REMOVE,
            )
            pages_affected.append(page_idx)

        meta_sanitized = False
        if req.sanitize_metadata:
            session.doc.set_metadata(
                {
                    "title": "",
                    "author": "",
                    "subject": "",
                    "keywords": "",
                    "creator": "Vellum PDF (Redacted)",
                    "producer": "Vellum PDF Engine",
                }
            )
            with contextlib.suppress(Exception):
                session.doc.del_xml_metadata()
            meta_sanitized = True

        session.mark_mutated()

        # Verify post-redaction that none of the redacted strings remain searchable on affected pages
        remaining_leaks: list[str] = []
        if req.verify_texts:
            combined_remaining_text = "\n".join(
                (session.doc[p].get_text("text") or "").lower() for p in pages_affected
            )
            seen_leaks: set[str] = set()
            for secret in req.verify_texts:
                needle = " ".join(secret.split()).lower()
                if len(needle) < 4:
                    continue
                if needle in combined_remaining_text and needle not in seen_leaks:
                    # Double check via PyMuPDF search_for on affected pages
                    still_found = any(session.doc[p].search_for(secret) for p in pages_affected)
                    if still_found:
                        seen_leaks.add(needle)
                        remaining_leaks.append(secret)

        return RedactionResult(
            redacted_count=len(req.boxes),
            pages_affected=pages_affected,
            counts_by_category=counts_by_category or {},
            metadata_sanitized=meta_sanitized,
            verified_unsearchable=len(remaining_leaks) == 0,
            remaining_leaks=remaining_leaks,
            document=session.to_summary(),
        )


def auto_redact_pii(session: DocumentSession, req: AutoRedactPiiRequest) -> RedactionResult:
    """One-Click PII Auto-Redaction: detect all PII across the PDF and permanently black-redact it."""
    scan = scan_document_pii(
        session,
        PiiScanRequest(
            categories=req.categories,
            page_indices=req.page_indices,
            enable_ocr_fallback=req.enable_ocr_fallback,
            custom_terms=req.custom_terms,
        ),
    )
    boxes: list[RedactionBox] = []
    verify_texts: list[str] = []
    for match in scan.matches:
        verify_texts.append(match.text)
        for r in match.rects:
            boxes.append(
                RedactionBox(
                    page_index=match.page_index,
                    rect=r,
                    label=match.category.value,
                )
            )

    result = apply_redactions(
        session,
        ApplyRedactionsRequest(
            boxes=boxes,
            fill_color="#000000",
            sanitize_metadata=req.sanitize_metadata,
            verify_texts=verify_texts,
        ),
        counts_by_category=scan.counts_by_category,
    )
    # Report logical PII match count (even if a multi-line address spanned 2 boxes)
    result.redacted_count = scan.total_matches
    return result


def search_and_redact(session: DocumentSession, req: SearchAndRedactRequest) -> RedactionResult:
    """Find every occurrence of a query string across the PDF and permanently black-redact it."""
    query = req.query.strip()
    if not query:
        return RedactionResult(
            redacted_count=0,
            pages_affected=[],
            document=session.to_summary(),
        )

    boxes: list[RedactionBox] = []
    with session.lock:
        for page_idx, page in enumerate(session.doc):
            hits = page.search_for(query)
            for rect in hits:
                if req.case_sensitive:
                    extracted = page.get_textbox(rect).strip()
                    if query not in extracted:
                        continue
                boxes.append(
                    RedactionBox(
                        page_index=page_idx,
                        rect=RectModel(x0=rect.x0, y0=rect.y0, x1=rect.x1, y1=rect.y1),
                        label="SEARCH",
                    )
                )

    return apply_redactions(
        session,
        ApplyRedactionsRequest(
            boxes=boxes,
            fill_color="#000000",
            sanitize_metadata=req.sanitize_metadata,
            verify_texts=[query],
        ),
        counts_by_category={"CUSTOM": len(boxes)} if boxes else {},
    )
