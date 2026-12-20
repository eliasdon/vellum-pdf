"""Offline PDF OCR engine (RapidOCR ONNX -> pixel-aligned invisible searchable PDF text layer)."""

from __future__ import annotations

import io

import numpy as np
import pymupdf
from PIL import Image

from vellum_engine.config import resolve_font
from vellum_engine.core.pii_detector import _get_rapid_ocr
from vellum_engine.core.session import DocumentSession
from vellum_engine.schemas import OcrRequest, OcrResponse


def _has_overlapping_native_text(rect: pymupdf.Rect, existing_word_rects: list[pymupdf.Rect]) -> bool:
    """Return True if an OCR box significantly overlaps already-selectable native PDF text."""
    area = max(1.0, rect.get_area())
    overlap_area = 0.0
    for wr in existing_word_rects:
        if wr.y1 < rect.y0 or wr.y0 > rect.y1 or wr.x1 < rect.x0 or wr.x0 > rect.x1:
            continue
        inter = rect & wr
        if not inter.is_empty:
            overlap_area += inter.get_area()
            if overlap_area / area >= 0.25:
                return True
    return False


def _is_winansi(text: str) -> bool:
    try:
        text.encode("cp1252")
        return True
    except UnicodeEncodeError:
        return False


def run_document_ocr(session: DocumentSession, req: OcrRequest) -> OcrResponse:
    """Recognize text on scanned/image PDF pages and embed an invisible searchable PDF text layer."""
    ocr = _get_rapid_ocr()
    if ocr is None:
        raise RuntimeError(
            "Offline OCR engine (rapidocr-onnxruntime) is not available in this environment."
        )

    pages_processed: list[int] = []
    pages_skipped: list[int] = []
    lines_recognized = 0
    words_recognized = 0

    with session.lock:
        targets = (
            [i for i in req.page_indices if 0 <= i < session.doc.page_count]
            if req.page_indices is not None
            else list(range(session.doc.page_count))
        )
        if not targets:
            return OcrResponse(
                pages_processed=[],
                pages_skipped=[],
                lines_recognized=0,
                words_recognized=0,
                document=session.to_summary(),
            )

        # Pre-check which pages need OCR before pushing an Undo snapshot
        plan: list[tuple[int, list[pymupdf.Rect]]] = []
        for p_idx in targets:
            page = session.doc[p_idx]
            existing_words = page.get_text("words") or []
            existing_text_len = sum(len(str(w[4])) for w in existing_words)
            has_images = len(page.get_images()) > 0

            if req.mode == "scanned_only" and existing_text_len >= 15:
                pages_skipped.append(p_idx)
                continue
            if req.mode == "auto" and existing_text_len >= 15 and not has_images:
                # Purely digital page with no embedded images -> skip quickly
                pages_skipped.append(p_idx)
                continue

            existing_rects = [
                pymupdf.Rect(float(w[0]), float(w[1]), float(w[2]), float(w[3]))
                for w in existing_words
            ]
            plan.append((p_idx, existing_rects))

        if not plan:
            return OcrResponse(
                pages_processed=[],
                pages_skipped=pages_skipped,
                lines_recognized=0,
                words_recognized=0,
                document=session.to_summary(),
            )

        # Render & run RapidOCR outside document mutation first, collecting insertions
        ocr_insertions: list[tuple[int, list[tuple[pymupdf.Rect, str]]]] = []
        for p_idx, existing_rects in plan:
            page = session.doc[p_idx]
            # Upgrade DPI to >=200 on pages with compact/thin embedded images (e.g. 8pt footers)
            # so small text never collapses word spaces or clips trailing postal codes in 150 DPI mode.
            page_dpi = req.dpi
            if page_dpi < 200:
                img_infos = page.get_image_info(xrefs=False)
                if any((info["bbox"][3] - info["bbox"][1]) < 48.0 for info in img_infos):
                    page_dpi = 200
            scale = page_dpi / 72.0
            matrix = pymupdf.Matrix(scale, scale)
            pix = page.get_pixmap(matrix=matrix, alpha=False, annots=False)
            img = Image.open(io.BytesIO(pix.tobytes("png"))).convert("RGB")
            result, _ = ocr(np.array(img))
            if not result:
                pages_skipped.append(p_idx)
                continue

            page_lines: list[tuple[pymupdf.Rect, str]] = []
            for item in result:
                quad, raw_text, score = item
                text = " ".join(str(raw_text or "").split())
                if not text or float(score or 0.0) < 0.35:
                    continue
                xs = [float(pt[0]) / scale for pt in quad]
                ys = [float(pt[1]) / scale for pt in quad]
                rect = pymupdf.Rect(min(xs), min(ys), max(xs), max(ys))
                if rect.is_empty or rect.width < 2.0 or rect.height < 2.0:
                    continue

                # In 'auto' mode, never duplicate already-selectable native PDF text
                if req.mode == "auto" and existing_rects and _has_overlapping_native_text(rect, existing_rects):
                    continue
                page_lines.append((rect, text))

            if page_lines:
                ocr_insertions.append((p_idx, page_lines))
            else:
                pages_skipped.append(p_idx)

        if not ocr_insertions:
            return OcrResponse(
                pages_processed=[],
                pages_skipped=pages_skipped,
                lines_recognized=0,
                words_recognized=0,
                document=session.to_summary(),
            )

        # Push single atomic Undo snapshot & embed pixel-aligned invisible text layer (render_mode=3)
        session.push_undo()
        unicode_fontname, unicode_fontfile = resolve_font("Helvetica", bold=False, italic=False)

        for p_idx, page_lines in ocr_insertions:
            page = session.doc[p_idx]
            unicode_font_loaded = False

            for rect, text in page_lines:
                fontsize = max(4.0, min(rect.height * 0.90, 120.0))
                if _is_winansi(text):
                    fontname = "helv"
                    nat_w = max(1.0, pymupdf.get_text_length(text, fontname="helv", fontsize=fontsize))
                else:
                    if unicode_fontfile and not unicode_font_loaded:
                        page.insert_font(fontname=unicode_fontname, fontfile=unicode_fontfile)
                        unicode_font_loaded = True
                    fontname = unicode_fontname if unicode_fontfile else "helv"
                    try:
                        nat_w = (
                            max(1.0, pymupdf.Font(fontfile=unicode_fontfile).text_length(text, fontsize=fontsize))
                            if unicode_fontfile
                            else max(1.0, len(text) * fontsize * 0.55)
                        )
                    except Exception:
                        nat_w = max(1.0, len(text) * fontsize * 0.55)

                scale_x = max(0.35, min(3.2, rect.width / nat_w))
                origin = pymupdf.Point(rect.x0, rect.y1 - rect.height * 0.14)

                page.insert_text(
                    origin,
                    text,
                    fontsize=fontsize,
                    fontname=fontname,
                    render_mode=3,  # Standard PDF invisible searchable text layer!
                    morph=(origin, pymupdf.Matrix(scale_x, 1.0)),
                )
                lines_recognized += 1
                words_recognized += len(text.split())

            pages_processed.append(p_idx)

        session.mark_mutated()
        return OcrResponse(
            pages_processed=pages_processed,
            pages_skipped=pages_skipped,
            lines_recognized=lines_recognized,
            words_recognized=words_recognized,
            document=session.to_summary(),
        )
