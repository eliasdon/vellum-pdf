"""Native PDF annotations, threaded comments, smooth freehand ink, stamps, and signatures."""

from __future__ import annotations

import base64
import io
import json
import uuid
from datetime import UTC, datetime

import pymupdf
from PIL import Image

from vellum_engine.config import hex_to_rgb01, resolve_font
from vellum_engine.core.session import DocumentSession
from vellum_engine.schemas import (
    AddCommentReplyRequest,
    AnnotationItem,
    AnnotationType,
    CommentReply,
    CreateAnnotationRequest,
    CreateInkStrokeRequest,
    DocumentSummary,
    PlaceSignatureRequest,
    RectModel,
    UpdateAnnotationRequest,
)

REPLY_MARKER = "\n---VELLUM_REPLIES---\n"

PYMUPDF_TYPE_MAP: dict[int, str] = {
    pymupdf.PDF_ANNOT_TEXT: "note",
    pymupdf.PDF_ANNOT_FREE_TEXT: "freetext",
    pymupdf.PDF_ANNOT_LINE: "line",
    pymupdf.PDF_ANNOT_SQUARE: "rectangle",
    pymupdf.PDF_ANNOT_CIRCLE: "ellipse",
    pymupdf.PDF_ANNOT_HIGHLIGHT: "highlight",
    pymupdf.PDF_ANNOT_UNDERLINE: "underline",
    pymupdf.PDF_ANNOT_STRIKE_OUT: "strikeout",
    pymupdf.PDF_ANNOT_STAMP: "stamp",
    pymupdf.PDF_ANNOT_INK: "ink",
}


def _rgb_tuple_to_hex(rgb: list[float] | tuple[float, ...] | None, default: str = "#facc15") -> str:
    if not rgb or len(rgb) < 3:
        return default
    r = max(0, min(255, int(round(rgb[0] * 255))))
    g = max(0, min(255, int(round(rgb[1] * 255))))
    b = max(0, min(255, int(round(rgb[2] * 255))))
    return f"#{r:02x}{g:02x}{b:02x}"


def _split_content_and_replies(raw_content: str) -> tuple[str, list[CommentReply]]:
    if not raw_content or REPLY_MARKER not in raw_content:
        return raw_content or "", []
    body, encoded = raw_content.split(REPLY_MARKER, 1)
    try:
        items = json.loads(encoded)
        replies = [CommentReply(**item) for item in items if isinstance(item, dict)]
        return body, replies
    except Exception:
        return body, []


def _join_content_and_replies(body: str, replies: list[CommentReply]) -> str:
    if not replies:
        return body
    payload = json.dumps([r.model_dump() for r in replies], ensure_ascii=False)
    return f"{body}{REPLY_MARKER}{payload}"


def _annot_to_item(annot: pymupdf.Annot, page_index: int) -> AnnotationItem:
    info = annot.info or {}
    annot_id = str(info.get("id") or f"xref_{annot.xref}")
    type_code = annot.type[0]
    mapped_type = PYMUPDF_TYPE_MAP.get(type_code, annot.type[1].lower())
    colors = annot.colors or {}
    color_rgb = colors.get("stroke") or colors.get("fill")
    r = annot.rect
    body, replies = _split_content_and_replies(str(info.get("content") or ""))
    border = annot.border or {}
    stroke_w = float(border.get("width", 2.0) or 2.0)

    return AnnotationItem(
        annot_id=annot_id,
        page_index=page_index,
        type=mapped_type,
        rect=RectModel(x0=round(r.x0, 2), y0=round(r.y0, 2), x1=round(r.x1, 2), y1=round(r.y1, 2)),
        color=_rgb_tuple_to_hex(color_rgb),
        opacity=round(float(annot.opacity if annot.opacity is not None and annot.opacity >= 0 else 1.0), 2),
        author=str(info.get("title") or "User"),
        content=body,
        subject=str(info.get("subject") or mapped_type.capitalize()),
        created_at=str(info.get("creationDate") or ""),
        modified_at=str(info.get("modDate") or ""),
        stroke_width=stroke_w,
        replies=replies,
    )


def list_annotations(session: DocumentSession, page_index: int | None = None) -> list[AnnotationItem]:
    """List native PDF annotations on a specific page or across the entire document."""
    results: list[AnnotationItem] = []
    with session.lock:
        indices = (
            [page_index]
            if page_index is not None and 0 <= page_index < session.doc.page_count
            else range(session.doc.page_count)
        )
        for p_idx in indices:
            page = session.doc[p_idx]
            for annot in page.annots() or []:
                if annot.type[0] == pymupdf.PDF_ANNOT_LINK:
                    continue
                results.append(_annot_to_item(annot, p_idx))
    return results


def create_annotation(session: DocumentSession, req: CreateAnnotationRequest) -> tuple[AnnotationItem, DocumentSummary]:
    """Create a native PDF annotation (highlight, underline, strikeout, sticky note, shape, stamp, callout)."""
    with session.lock:
        if req.page_index < 0 or req.page_index >= session.doc.page_count:
            raise IndexError(f"Page index {req.page_index} out of bounds.")
        session.push_undo()
        page = session.doc[req.page_index]
        rgb = hex_to_rgb01(req.color)
        fill_rgb = hex_to_rgb01(req.fill_color) if req.fill_color else None
        rect = pymupdf.Rect(req.rect.x0, req.rect.y0, req.rect.x1, req.rect.y1)
        now_iso = datetime.now(UTC).strftime("%Y-%m-%d %H:%M UTC")
        annot_id = f"vl_{uuid.uuid4().hex[:10]}"

        quads_or_rect = (
            [pymupdf.Rect(q.x0, q.y0, q.x1, q.y1) for q in req.quads]
            if req.quads
            else rect
        )

        if req.type == AnnotationType.HIGHLIGHT:
            annot = page.add_highlight_annot(quads_or_rect)
            annot.set_colors(stroke=rgb)
            annot.set_opacity(min(0.6, req.opacity))
        elif req.type == AnnotationType.UNDERLINE:
            annot = page.add_underline_annot(quads_or_rect)
            annot.set_colors(stroke=rgb)
            annot.set_opacity(req.opacity)
        elif req.type == AnnotationType.STRIKEOUT:
            annot = page.add_strikeout_annot(quads_or_rect)
            annot.set_colors(stroke=rgb)
            annot.set_opacity(req.opacity)
        elif req.type == AnnotationType.NOTE:
            pt = pymupdf.Point(rect.x0, rect.y0)
            annot = page.add_text_annot(pt, req.content or "Comment", icon="Comment")
            annot.set_colors(stroke=rgb)
            annot.set_opacity(1.0)
        elif req.type == AnnotationType.FREETEXT:
            annot = page.add_freetext_annot(
                rect,
                req.content or "Text Note",
                fontsize=req.font_size,
                fontname="helv",
                text_color=rgb,
                fill_color=fill_rgb or (1.0, 0.99, 0.90),
                border_color=rgb,
                border_width=1.0,
                richtext=True,
            )
            annot.set_opacity(req.opacity)
        elif req.type == AnnotationType.RECTANGLE:
            annot = page.add_rect_annot(rect)
            annot.set_colors(stroke=rgb, fill=fill_rgb)
            annot.set_border(width=req.stroke_width)
            annot.set_opacity(req.opacity)
        elif req.type == AnnotationType.ELLIPSE:
            annot = page.add_circle_annot(rect)
            annot.set_colors(stroke=rgb, fill=fill_rgb)
            annot.set_border(width=req.stroke_width)
            annot.set_opacity(req.opacity)
        elif req.type in (AnnotationType.LINE, AnnotationType.ARROW):
            if len(req.points) >= 2:
                p1 = pymupdf.Point(req.points[0].x, req.points[0].y)
                p2 = pymupdf.Point(req.points[-1].x, req.points[-1].y)
            else:
                p1 = pymupdf.Point(rect.x0, rect.y0)
                p2 = pymupdf.Point(rect.x1, rect.y1)
            annot = page.add_line_annot(p1, p2)
            annot.set_colors(stroke=rgb)
            annot.set_border(width=req.stroke_width)
            if req.type == AnnotationType.ARROW:
                annot.set_line_ends(pymupdf.PDF_ANNOT_LE_NONE, pymupdf.PDF_ANNOT_LE_OPEN_ARROW)
            annot.set_opacity(req.opacity)
        elif req.type == AnnotationType.STAMP:
            label = (req.stamp_text or req.content or "APPROVED").upper()
            # Draw a clean bordered vector rubber-stamp using rich FreeText annotation
            annot = page.add_freetext_annot(
                rect,
                label,
                fontsize=max(11.0, min(20.0, rect.height * 0.48)),
                fontname="hebo",
                text_color=rgb,
                fill_color=(1.0, 1.0, 1.0),
                border_color=rgb,
                border_width=2.0,
                align=pymupdf.TEXT_ALIGN_CENTER,
                richtext=True,
            )
            annot.set_opacity(0.9)
        else:
            annot = page.add_rect_annot(rect)
            annot.set_colors(stroke=rgb)

        annot.set_info(
            {
                "id": annot_id,
                "title": req.author or "User",
                "content": req.content or (req.stamp_text or ""),
                "subject": req.subject or req.type.value.capitalize(),
                "creationDate": now_iso,
                "modDate": now_iso,
            }
        )
        annot.update()
        item = _annot_to_item(annot, req.page_index)
        session.mark_mutated()
        return item, session.to_summary()


def add_ink_strokes(
    session: DocumentSession,
    req: CreateInkStrokeRequest,
) -> tuple[AnnotationItem, DocumentSummary]:
    """Commit smooth freehand Pen drawing strokes as a native PDF Ink annotation."""
    with session.lock:
        if req.page_index < 0 or req.page_index >= session.doc.page_count:
            raise IndexError(f"Page index {req.page_index} out of bounds.")
        valid_strokes = [
            [(pt.x, pt.y) for pt in stroke]
            for stroke in req.strokes
            if len(stroke) >= 2
        ]
        if not valid_strokes:
            raise ValueError("Ink annotation requires at least one stroke with 2+ points.")

        session.push_undo()
        page = session.doc[req.page_index]
        rgb = hex_to_rgb01(req.color)
        now_iso = datetime.now(UTC).strftime("%Y-%m-%d %H:%M UTC")
        annot_id = f"ink_{uuid.uuid4().hex[:10]}"

        annot = page.add_ink_annot(valid_strokes)
        annot.set_colors(stroke=rgb)
        annot.set_border(width=req.stroke_width)
        annot.set_opacity(req.opacity)
        annot.set_info(
            {
                "id": annot_id,
                "title": req.author or "User",
                "content": "Freehand Drawing",
                "subject": "Ink",
                "creationDate": now_iso,
                "modDate": now_iso,
            }
        )
        annot.update()
        item = _annot_to_item(annot, req.page_index)
        session.mark_mutated()
        return item, session.to_summary()


def _find_annot(page: pymupdf.Page, annot_id: str) -> pymupdf.Annot | None:
    for annot in page.annots() or []:
        info = annot.info or {}
        if str(info.get("id") or "") == annot_id or f"xref_{annot.xref}" == annot_id:
            return annot
    return None


def update_annotation(
    session: DocumentSession,
    annot_id: str,
    req: UpdateAnnotationRequest,
) -> tuple[AnnotationItem, DocumentSummary]:
    """Update annotation text content, color, author, or position."""
    with session.lock:
        page = session.doc[req.page_index]
        annot = _find_annot(page, annot_id)
        if annot is None:
            raise KeyError(f"Annotation not found: {annot_id}")
        session.push_undo()
        # Re-fetch after snapshot (same doc, still valid)
        info = annot.info or {}
        existing_body, replies = _split_content_and_replies(str(info.get("content") or ""))
        new_body = req.content if req.content is not None else existing_body
        now_iso = datetime.now(UTC).strftime("%Y-%m-%d %H:%M UTC")

        if req.color:
            annot.set_colors(stroke=hex_to_rgb01(req.color))
        if req.rect:
            annot.set_rect(pymupdf.Rect(req.rect.x0, req.rect.y0, req.rect.x1, req.rect.y1))

        annot.set_info(
            title=req.author if req.author is not None else info.get("title", "User"),
            content=_join_content_and_replies(new_body, replies),
            modDate=now_iso,
        )
        annot.update()
        item = _annot_to_item(annot, req.page_index)
        session.mark_mutated()
        return item, session.to_summary()


def add_comment_reply(
    session: DocumentSession,
    annot_id: str,
    req: AddCommentReplyRequest,
) -> tuple[AnnotationItem, DocumentSummary]:
    """Append a threaded reply to an existing annotation/comment."""
    with session.lock:
        page = session.doc[req.page_index]
        annot = _find_annot(page, annot_id)
        if annot is None:
            raise KeyError(f"Annotation not found: {annot_id}")
        session.push_undo()
        info = annot.info or {}
        body, replies = _split_content_and_replies(str(info.get("content") or ""))
        now_iso = datetime.now(UTC).strftime("%Y-%m-%d %H:%M UTC")
        replies.append(
            CommentReply(
                id=uuid.uuid4().hex[:8],
                author=req.author or "User",
                text=req.text,
                created_at=now_iso,
            )
        )
        annot.set_info(content=_join_content_and_replies(body, replies), modDate=now_iso)
        annot.update()
        item = _annot_to_item(annot, req.page_index)
        session.mark_mutated()
        return item, session.to_summary()


def delete_annotation(
    session: DocumentSession,
    page_index: int,
    annot_id: str,
) -> DocumentSummary:
    """Delete an annotation from the PDF page."""
    with session.lock:
        if page_index < 0 or page_index >= session.doc.page_count:
            raise IndexError(f"Page index {page_index} out of bounds.")
        page = session.doc[page_index]
        annot = _find_annot(page, annot_id)
        if annot is None:
            raise KeyError(f"Annotation not found: {annot_id}")
        session.push_undo()
        page.delete_annot(annot)
        session.mark_mutated()
        return session.to_summary()


def place_signature(
    session: DocumentSession,
    req: PlaceSignatureRequest,
) -> DocumentSummary:
    """Embed a crisp transparent PNG signature onto a PDF page with optional signer timestamp."""
    with session.lock:
        if req.page_index < 0 or req.page_index >= session.doc.page_count:
            raise IndexError(f"Page index {req.page_index} out of bounds.")
        session.push_undo()
        page = session.doc[req.page_index]

        cleaned = req.image_base64.strip()
        if "," in cleaned and cleaned.startswith("data:"):
            cleaned = cleaned.split(",", 1)[1]
        raw = base64.b64decode(cleaned)
        img = Image.open(io.BytesIO(raw)).convert("RGBA")
        out = io.BytesIO()
        img.save(out, format="PNG")

        sig_rect = pymupdf.Rect(req.rect.x0, req.rect.y0, req.rect.x1, req.rect.y1)
        page.insert_image(sig_rect, stream=out.getvalue(), keep_proportion=True)

        if req.include_timestamp or req.signer_name.strip():
            now_str = datetime.now().strftime("%Y-%m-%d %H:%M")
            parts = []
            if req.signer_name.strip():
                parts.append(f"Signed by {req.signer_name.strip()}")
            if req.include_timestamp:
                parts.append(now_str)
            caption = " • ".join(parts)
            fontname, fontfile = resolve_font("Helvetica", bold=False, italic=False)
            if fontfile:
                page.insert_font(fontname=fontname, fontfile=fontfile)
            cap_rect = pymupdf.Rect(
                max(6.0, sig_rect.x0 - 20.0),
                sig_rect.y1 + 2.0,
                min(page.rect.width - 6.0, sig_rect.x1 + 20.0),
                sig_rect.y1 + 16.0,
            )
            page.insert_textbox(
                cap_rect,
                caption,
                fontsize=7.5,
                fontname=fontname,
                color=(0.32, 0.36, 0.42),
                align=pymupdf.TEXT_ALIGN_CENTER,
            )

        session.mark_mutated()
        return session.to_summary()
