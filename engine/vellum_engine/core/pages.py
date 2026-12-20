"""Page organization, combining/merging PDFs, splitting, watermarks, and page numbering."""

from __future__ import annotations

import math
from pathlib import Path

import pymupdf

from vellum_engine.config import hex_to_rgb01, resolve_font
from vellum_engine.core.session import (
    PAGE_SIZE_MAP,
    DocumentSession,
    draw_page_template,
    session_manager,
)
from vellum_engine.schemas import (
    DeletePagesRequest,
    DocumentSummary,
    DuplicatePageRequest,
    InsertBlankPageRequest,
    InsertPdfPagesRequest,
    MergePdfsRequest,
    PageNumbersRequest,
    ReorderPagesRequest,
    RotatePagesRequest,
    SplitPagesRequest,
    WatermarkRequest,
)


def parse_page_range(page_range: str | None, total_pages: int) -> list[int]:
    """Parse 1-based user page range strings like '1-3, 5, 8-10' into 0-based page indices."""
    if not page_range or not page_range.strip():
        return list(range(total_pages))
    indices: list[int] = []
    for token in page_range.split(","):
        part = token.strip()
        if not part:
            continue
        if "-" in part:
            lo_s, hi_s = part.split("-", 1)
            lo = max(1, int(lo_s.strip())) if lo_s.strip() else 1
            hi = min(total_pages, int(hi_s.strip())) if hi_s.strip() else total_pages
            step = 1 if lo <= hi else -1
            for p in range(lo, hi + step, step):
                if 1 <= p <= total_pages:
                    indices.append(p - 1)
        else:
            p = int(part)
            if 1 <= p <= total_pages:
                indices.append(p - 1)
    return indices


def reorder_pages(session: DocumentSession, req: ReorderPagesRequest) -> DocumentSummary:
    with session.lock:
        if sorted(req.new_order) != list(range(session.doc.page_count)):
            raise ValueError("new_order must be a permutation of all page indices.")
        session.push_undo()
        session.doc.select(req.new_order)
        session.mark_mutated()
        return session.to_summary()


def rotate_pages(session: DocumentSession, req: RotatePagesRequest) -> DocumentSummary:
    with session.lock:
        session.push_undo()
        for idx in req.page_indices:
            if 0 <= idx < session.doc.page_count:
                page = session.doc[idx]
                page.set_rotation((page.rotation + req.angle) % 360)
        session.mark_mutated()
        return session.to_summary()


def delete_pages(session: DocumentSession, req: DeletePagesRequest) -> DocumentSummary:
    with session.lock:
        to_delete = {i for i in req.page_indices if 0 <= i < session.doc.page_count}
        if not to_delete:
            return session.to_summary()
        if len(to_delete) >= session.doc.page_count:
            raise ValueError("Cannot delete all pages from a PDF document.")
        session.push_undo()
        keep = [i for i in range(session.doc.page_count) if i not in to_delete]
        session.doc.select(keep)
        session.mark_mutated()
        return session.to_summary()


def duplicate_page(session: DocumentSession, req: DuplicatePageRequest) -> DocumentSummary:
    with session.lock:
        if req.page_index < 0 or req.page_index >= session.doc.page_count:
            raise IndexError(f"Page index {req.page_index} out of bounds.")
        session.push_undo()
        session.doc.fullcopy_page(req.page_index, to=req.page_index + 1)
        session.mark_mutated()
        return session.to_summary()


def insert_blank_page(session: DocumentSession, req: InsertBlankPageRequest) -> DocumentSummary:
    with session.lock:
        session.push_undo()
        if req.page_size == "same" and session.doc.page_count > 0:
            ref_idx = max(0, min(req.after_index, session.doc.page_count - 1))
            ref_rect = session.doc[ref_idx].rect
            w, h = ref_rect.width, ref_rect.height
        else:
            w, h = PAGE_SIZE_MAP.get(req.page_size, PAGE_SIZE_MAP["letter"])

        insert_pos = req.after_index + 1 if req.after_index >= 0 else session.doc.page_count
        insert_pos = max(0, min(insert_pos, session.doc.page_count))
        page = session.doc.new_page(pno=insert_pos, width=w, height=h)
        draw_page_template(page, req.template)
        session.mark_mutated()
        return session.to_summary()


def insert_pdf_pages(session: DocumentSession, req: InsertPdfPagesRequest) -> DocumentSummary:
    src_path = Path(req.source_path).expanduser().resolve()
    if not src_path.exists():
        raise FileNotFoundError(f"Source PDF not found: {src_path}")

    with session.lock:
        session.push_undo()
        with pymupdf.open(str(src_path)) as src_doc:
            indices = parse_page_range(req.page_range, src_doc.page_count)
            insert_pos = req.insert_at if req.insert_at is not None else session.doc.page_count
            insert_pos = max(0, min(insert_pos, session.doc.page_count))
            for offset, p_idx in enumerate(indices):
                session.doc.insert_pdf(
                    src_doc,
                    from_page=p_idx,
                    to_page=p_idx,
                    start_at=insert_pos + offset,
                )
        session.mark_mutated()
        return session.to_summary()


def merge_pdfs(req: MergePdfsRequest) -> DocumentSummary:
    """Combine multiple PDFs (with optional per-file page ranges) into a unified PDF."""
    if not req.files:
        raise ValueError("At least one PDF file is required to combine.")

    merged = pymupdf.open()
    try:
        for spec in req.files:
            path = Path(spec.file_path).expanduser().resolve()
            if not path.exists():
                raise FileNotFoundError(f"PDF file not found: {path}")
            with pymupdf.open(str(path)) as src:
                indices = parse_page_range(spec.page_range, src.page_count)
                if not indices:
                    continue
                if indices == list(range(src.page_count)):
                    merged.insert_pdf(src)
                else:
                    for p_idx in indices:
                        merged.insert_pdf(src, from_page=p_idx, to_page=p_idx)

        if merged.page_count == 0:
            raise ValueError("No pages were selected across the supplied PDF files.")

        merged.set_metadata({"creator": "Vellum PDF", "producer": "Vellum PDF Engine"})
        pdf_bytes = merged.tobytes(garbage=3, deflate=True)

        saved_path: str | None = None
        if req.output_path:
            out = Path(req.output_path).expanduser().resolve()
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_bytes(pdf_bytes)
            saved_path = str(out)

        title = Path(saved_path).name if saved_path else (
            req.title if req.title.lower().endswith(".pdf") else f"{req.title}.pdf"
        )
        session = session_manager.open_bytes(
            pdf_bytes,
            title=title,
            file_path=saved_path,
            dirty=saved_path is None,
        )
        summary = session.to_summary()
        if not req.open_in_workspace:
            session_manager.close(session.doc_id)
        return summary
    finally:
        merged.close()


def split_pages(session: DocumentSession, req: SplitPagesRequest) -> DocumentSummary:
    """Extract chosen pages from an open document into a brand-new PDF."""
    with session.lock:
        valid_indices = [i for i in req.page_indices if 0 <= i < session.doc.page_count]
        if not valid_indices:
            raise ValueError("Select at least one valid page to extract.")
        out_doc = pymupdf.open()
        try:
            for idx in valid_indices:
                out_doc.insert_pdf(session.doc, from_page=idx, to_page=idx)
            pdf_bytes = out_doc.tobytes(garbage=3, deflate=True)
        finally:
            out_doc.close()

    saved_path: str | None = None
    if req.output_path:
        out = Path(req.output_path).expanduser().resolve()
        out.parent.mkdir(parents=True, exist_ok=True)
        out.write_bytes(pdf_bytes)
        saved_path = str(out)

    title = Path(saved_path).name if saved_path else (
        req.title if req.title.lower().endswith(".pdf") else f"{req.title}.pdf"
    )
    new_session = session_manager.open_bytes(
        pdf_bytes,
        title=title,
        file_path=saved_path,
        dirty=saved_path is None,
    )
    summary = new_session.to_summary()
    if not req.open_in_workspace:
        session_manager.close(new_session.doc_id)
    return summary


def add_watermark(session: DocumentSession, req: WatermarkRequest) -> DocumentSummary:
    """Stamp a diagonal semi-transparent text watermark across chosen/all pages."""
    if not req.text.strip():
        return session.to_summary()

    rgb = hex_to_rgb01(req.color)
    fontname, fontfile = resolve_font("Helvetica", bold=True, italic=False)

    with session.lock:
        session.push_undo()
        targets = (
            [i for i in req.page_indices if 0 <= i < session.doc.page_count]
            if req.page_indices is not None
            else list(range(session.doc.page_count))
        )
        for p_idx in targets:
            page = session.doc[p_idx]
            if fontfile:
                page.insert_font(fontname=fontname, fontfile=fontfile)
            cx = page.rect.width / 2.0
            cy = page.rect.height / 2.0
            # Estimate text width for true centering around page midpoint
            text_w = pymupdf.get_text_length(req.text, fontname="hebo", fontsize=req.font_size)
            pivot = pymupdf.Point(cx, cy)
            rad = math.radians(req.angle)
            start_pt = pymupdf.Point(
                cx - (text_w / 2.0) * math.cos(rad),
                cy + (text_w / 2.0) * math.sin(rad),
            )
            tw = pymupdf.TextWriter(page.rect, opacity=req.opacity, color=rgb)
            font_obj = pymupdf.Font(fontfile=fontfile) if fontfile else pymupdf.Font("hebo")
            tw.append(start_pt, req.text, font=font_obj, fontsize=req.font_size)
            morph = (pivot, pymupdf.Matrix(-req.angle))
            tw.write_text(page, morph=morph, overlay=True)

        session.mark_mutated()
        return session.to_summary()


def add_page_numbers(session: DocumentSession, req: PageNumbersRequest) -> DocumentSummary:
    """Stamp crisp page numbers (e.g. 'Page 1 of 12') on every page."""
    rgb = hex_to_rgb01(req.color)
    fontname, fontfile = resolve_font("Helvetica", bold=False, italic=False)

    with session.lock:
        session.push_undo()
        total = session.doc.page_count
        for idx, page in enumerate(session.doc):
            if fontfile:
                page.insert_font(fontname=fontname, fontfile=fontfile)
            label = req.format_template.format(page=idx + req.start_number, total=total)
            w, h = page.rect.width, page.rect.height
            margin = 36.0
            box_h = req.font_size * 1.8

            y0 = 18.0 if req.position.startswith("top") else h - margin

            if req.position.endswith("left"):
                rect = pymupdf.Rect(margin, y0, w / 2.0, y0 + box_h)
                align = pymupdf.TEXT_ALIGN_LEFT
            elif req.position.endswith("right"):
                rect = pymupdf.Rect(w / 2.0, y0, w - margin, y0 + box_h)
                align = pymupdf.TEXT_ALIGN_RIGHT
            else:
                rect = pymupdf.Rect(margin, y0, w - margin, y0 + box_h)
                align = pymupdf.TEXT_ALIGN_CENTER

            page.insert_textbox(
                rect,
                label,
                fontsize=req.font_size,
                fontname=fontname,
                color=rgb,
                align=align,
            )
        session.mark_mutated()
        return session.to_summary()
