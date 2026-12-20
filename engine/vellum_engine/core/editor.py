"""Acrobat-grade inline PDF text & image extraction and surgical editing engine.

Features geometric column/indentation/style-aware line segmentation so two-column tables,
indented forms, and right-aligned headers edit cleanly in place without breaking layout.
"""

from __future__ import annotations

import base64
import contextlib
import io
import re
import statistics
from collections import Counter
from dataclasses import dataclass, field

import pymupdf
from PIL import Image

from vellum_engine.config import _normalize_family, hex_to_rgb01, int_color_to_hex, resolve_font
from vellum_engine.core.session import DocumentSession
from vellum_engine.schemas import (
    AddTextBlockRequest,
    BatchDeleteItemsRequest,
    BatchMoveItemsRequest,
    DeleteRegionRequest,
    DocumentSummary,
    EditableImageItem,
    EditableTextBlock,
    InsertImageRequest,
    MoveResizeImageRequest,
    PageEditData,
    RectModel,
    UpdateTextBlockRequest,
)

BASE14_RAW_NAMES = {
    "times-roman",
    "times-bold",
    "times-italic",
    "times-bolditalic",
    "helvetica",
    "helvetica-bold",
    "helvetica-oblique",
    "helvetica-boldoblique",
    "courier",
    "courier-bold",
    "courier-oblique",
    "courier-boldoblique",
}


@dataclass
class _SavedSpan:
    text: str
    origin_x: float
    origin_y: float
    bbox: pymupdf.Rect
    font_family: str
    font_size: float
    bold: bool
    italic: bool
    color: str
    prefer_base14: bool


@dataclass
class _LineSegment:
    text: str
    x0: float
    y0: float
    x1: float
    y1: float
    origin_y: float
    font_family: str
    font_size: float
    bold: bool
    italic: bool
    color: str
    prefer_base14: bool
    saved_spans: list[_SavedSpan] = field(default_factory=list)


def _sample_background_hex(page: pymupdf.Page, rect: pymupdf.Rect) -> str:
    """Sample pixels around the outer border of a block to match colored or white backgrounds."""
    try:
        pad = 2.5
        clip = pymupdf.Rect(
            max(0.0, rect.x0 - pad),
            max(0.0, rect.y0 - pad),
            min(page.rect.width, rect.x1 + pad),
            min(page.rect.height, rect.y1 + pad),
        )
        if clip.is_empty or clip.width < 2 or clip.height < 2:
            return "#ffffff"
        pix = page.get_pixmap(clip=clip, matrix=pymupdf.Matrix(1.0, 1.0), alpha=False)
        img = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
        w, h = img.size
        samples: list[tuple[int, int, int]] = []
        for x in range(0, w, max(1, w // 12)):
            samples.append(img.getpixel((x, 0)))
            samples.append(img.getpixel((x, h - 1)))
        for y in range(0, h, max(1, h // 8)):
            samples.append(img.getpixel((0, y)))
            samples.append(img.getpixel((w - 1, y)))
        if not samples:
            return "#ffffff"
        r = int(statistics.median(p[0] for p in samples))
        g = int(statistics.median(p[1] for p in samples))
        b = int(statistics.median(p[2] for p in samples))
        return f"#{r:02x}{g:02x}{b:02x}"
    except Exception:
        return "#ffffff"


def _spans_to_line_segments(line: dict) -> list[_LineSegment]:
    """Split a PDF line into distinct horizontal segments if separated by a wide column gap."""
    raw_spans = [
        sp
        for sp in line.get("spans", [])
        if sp.get("text", "").replace("\xa0", " ")
    ]
    if not raw_spans:
        return []

    groups: list[list[dict]] = [[raw_spans[0]]]
    for sp in raw_spans[1:]:
        prev = groups[-1][-1]
        gap = float(sp["bbox"][0]) - float(prev["bbox"][2])
        ref_size = max(float(sp.get("size", 12.0)), float(prev.get("size", 12.0)))
        # Split on wide column gap OR negative horizontal overlap (two overlaid text layers on the same row)
        if gap > max(18.0, ref_size * 1.6) or gap < -max(4.0, ref_size * 0.4):
            groups.append([sp])
        else:
            groups[-1].append(sp)

    segments: list[_LineSegment] = []
    for grp in groups:
        texts: list[str] = []
        sizes: list[float] = []
        families: list[str] = []
        colors: list[str] = []
        origins_y: list[float] = []
        bold_votes = 0
        italic_votes = 0
        base14_votes = 0
        total_w = 0
        saved_spans: list[_SavedSpan] = []

        for sp in grp:
            t = sp.get("text", "").replace("\xa0", " ").replace("\xad", "-")
            if not t:
                continue
            texts.append(t)
            w = max(1, len(t.strip()))
            total_w += w
            sp_size = max(5.0, min(float(sp.get("size", 12.0)), 180.0))
            sizes.append(sp_size)
            raw_font = str(sp.get("font", "Helvetica"))
            sp_family = _normalize_family(raw_font)
            families.append(sp_family)
            sp_color = int_color_to_hex(int(sp.get("color", 0)))
            colors.append(sp_color)
            origin = sp.get("origin")
            sp_bbox = pymupdf.Rect(sp["bbox"])
            ox = float(origin[0]) if origin and len(origin) >= 2 else float(sp_bbox.x0)
            oy = float(origin[1]) if origin and len(origin) >= 2 else float(sp_bbox.y1 - sp_size * 0.22)
            if origin and len(origin) >= 2:
                origins_y.append(oy)
            flags = int(sp.get("flags", 0))
            is_bold = bool(flags & 16) or any(
                k in raw_font.lower() for k in ("bold", "black", "heavy", "demi", "semibold")
            )
            is_italic = bool(flags & 2) or any(
                k in raw_font.lower() for k in ("italic", "oblique", "slant")
            )
            is_b14 = raw_font.lower() in BASE14_RAW_NAMES
            if is_bold:
                bold_votes += w
            if is_italic:
                italic_votes += w
            if is_b14:
                base14_votes += w
            if t.strip():
                saved_spans.append(
                    _SavedSpan(
                        text=t,
                        origin_x=ox,
                        origin_y=oy,
                        bbox=sp_bbox,
                        font_family=sp_family,
                        font_size=sp_size,
                        bold=is_bold,
                        italic=is_italic,
                        color=sp_color,
                        prefer_base14=is_b14,
                    )
                )

        joined = "".join(texts).rstrip()
        if not joined.strip():
            continue

        x0 = min(float(sp["bbox"][0]) for sp in grp)
        y0 = min(float(sp["bbox"][1]) for sp in grp)
        x1 = max(float(sp["bbox"][2]) for sp in grp)
        y1 = max(float(sp["bbox"][3]) for sp in grp)
        med_size = round(statistics.median(sizes), 1) if sizes else 12.0
        origin_y = statistics.median(origins_y) if origins_y else (y1 - med_size * 0.22)

        segments.append(
            _LineSegment(
                text=joined,
                x0=x0,
                y0=y0,
                x1=x1,
                y1=y1,
                origin_y=origin_y,
                font_family=Counter(families).most_common(1)[0][0] if families else "Helvetica",
                font_size=max(5.0, min(med_size, 180.0)),
                bold=bold_votes > (total_w * 0.45),
                italic=italic_votes > (total_w * 0.45),
                color=Counter(colors).most_common(1)[0][0] if colors else "#000000",
                prefer_base14=base14_votes > (total_w * 0.45),
                saved_spans=saved_spans,
            )
        )

    return segments


def _can_merge_segments(
    prev: _LineSegment,
    curr: _LineSegment,
    expected_step: float | None = None,
) -> bool:
    """Decide whether two consecutive line segments belong to the same editable paragraph."""
    prev_h = max(4.0, prev.y1 - prev.y0)
    curr_h = max(4.0, curr.y1 - curr.y0)
    min_h = min(prev_h, curr_h)

    # 1. Side-by-side columns on the same visual row MUST stay separate editable blocks
    if abs(curr.y0 - prev.y0) < min_h * 0.55:
        return False

    # 2. Must flow downwards (not jump upwards into another column)
    if curr.y0 < prev.y0:
        return False

    # 3. Paragraph gap / baseline jump detection: keep separate paragraphs & dates (e.g. "19-Dec-26") split!
    ref_size = max(prev.font_size, curr.font_size)
    v_gap = curr.y0 - prev.y1
    if v_gap > max(ref_size * 0.42, 4.8):
        return False

    baseline_step = curr.origin_y - prev.origin_y
    if expected_step is not None and expected_step > 4.0 and baseline_step > expected_step * 1.24:
        return False
    if baseline_step > ref_size * 1.42:
        return False

    # 4. Typography mismatch (bold label vs regular text, heading vs body) -> split
    if prev.bold != curr.bold or prev.font_family != curr.font_family:
        return False
    if abs(prev.font_size - curr.font_size) > 1.5:
        return False

    # 5. Horizontal alignment check: preserve indentation & right/center alignment
    same_left = abs(curr.x0 - prev.x0) <= max(8.0, ref_size * 0.65)
    same_right = abs(curr.x1 - prev.x1) <= 3.5
    prev_cx = (prev.x0 + prev.x1) / 2.0
    curr_cx = (curr.x0 + curr.x1) / 2.0
    same_center = abs(curr_cx - prev_cx) <= 6.0

    return same_left or same_right or same_center


def _group_expected_step(grp: list[_LineSegment]) -> float | None:
    if len(grp) < 2:
        return None
    steps = [grp[i].origin_y - grp[i - 1].origin_y for i in range(1, len(grp)) if grp[i].origin_y > grp[i - 1].origin_y]
    return statistics.median(steps) if steps else None


def _detect_group_alignment(segs: list[_LineSegment]) -> str:
    if len(segs) < 2:
        return "left"
    x0_spread = max(s.x0 for s in segs) - min(s.x0 for s in segs)
    x1_spread = max(s.x1 for s in segs) - min(s.x1 for s in segs)
    cx_vals = [(s.x0 + s.x1) / 2.0 for s in segs]
    cx_spread = max(cx_vals) - min(cx_vals)

    if x1_spread <= 3.5 and x0_spread > 5.0:
        return "right"
    if cx_spread <= 5.0 and x0_spread > 5.0 and x1_spread > 5.0:
        return "center"
    return "left"


def extract_page_edit_data(session: DocumentSession, page_index: int) -> PageEditData:
    """Extract column- & indentation-preserving editable text blocks and embedded images."""
    with session.lock:
        if page_index < 0 or page_index >= session.doc.page_count:
            raise IndexError(f"Page index {page_index} out of bounds.")
        page = session.doc[page_index]
        raw = page.get_text("dict", flags=pymupdf.TEXTFLAGS_TEXT)

        text_blocks: list[EditableTextBlock] = []
        seq = 0

        for block in raw.get("blocks", []):
            if block.get("type") != 0:
                continue

            # Extract horizontal segments from all lines in the raw block
            all_segs: list[_LineSegment] = []
            for line in block.get("lines", []):
                all_segs.extend(_spans_to_line_segments(line))

            if not all_segs:
                continue

            # Group segments into geometrically consistent paragraphs / table cells.
            # Keep 2-column table rows independent; only reach past groups[-1] when overlaid layers overlap in X.
            groups: list[list[_LineSegment]] = [[all_segs[0]]]
            for seg in all_segs[1:]:
                if _can_merge_segments(groups[-1][-1], seg, _group_expected_step(groups[-1])):
                    groups[-1].append(seg)
                else:
                    last = groups[-1][-1]
                    overlaps_last_x = seg.x0 < last.x1 and seg.x1 > last.x0
                    matched_grp: list[_LineSegment] | None = None
                    if overlaps_last_x:
                        for grp in reversed(groups[:-1]):
                            if _can_merge_segments(grp[-1], seg, _group_expected_step(grp)):
                                matched_grp = grp
                                break
                    if matched_grp is not None:
                        matched_grp.append(seg)
                    else:
                        groups.append([seg])

            for grp in groups:
                x0 = min(s.x0 for s in grp)
                y0 = min(s.y0 for s in grp)
                x1 = max(s.x1 for s in grp)
                y1 = max(s.y1 for s in grp)
                full_text = "\n".join(s.text for s in grp).strip()
                if not full_text:
                    continue

                dominant_font = Counter(s.font_family for s in grp).most_common(1)[0][0]
                dominant_color = Counter(s.color for s in grp).most_common(1)[0][0]
                med_size = round(statistics.median(s.font_size for s in grp), 1)
                is_bold = sum(1 for s in grp if s.bold) > len(grp) / 2.0
                is_italic = sum(1 for s in grp if s.italic) > len(grp) / 2.0
                prefer_b14 = sum(1 for s in grp if s.prefer_base14) > len(grp) / 2.0
                align = _detect_group_alignment(grp)

                line_height_ratio: float | None = None
                if len(grp) >= 2 and med_size > 0:
                    avg_step = (grp[-1].origin_y - grp[0].origin_y) / (len(grp) - 1)
                    if avg_step > med_size * 0.8:
                        line_height_ratio = round(avg_step / med_size, 3)

                pdf_rect = pymupdf.Rect(x0, y0, x1, y1)
                bg_hex = _sample_background_hex(page, pdf_rect)

                text_blocks.append(
                    EditableTextBlock(
                        block_id=f"blk_{page_index}_{seq}",
                        page_index=page_index,
                        bbox=RectModel(x0=round(x0, 2), y0=round(y0, 2), x1=round(x1, 2), y1=round(y1, 2)),
                        text=full_text,
                        font_family=dominant_font,
                        font_size=med_size,
                        bold=is_bold,
                        italic=is_italic,
                        color=dominant_color,
                        background_color=bg_hex,
                        line_count=len(grp),
                        align=align,
                        origin_y=round(grp[0].origin_y, 2),
                        line_height=line_height_ratio,
                        prefer_base14=prefer_b14,
                    )
                )
                seq += 1

        images: list[EditableImageItem] = []
        try:
            img_infos = page.get_image_info(xrefs=True)
            for idx, info in enumerate(img_infos):
                xref = int(info.get("xref", 0))
                bbox = info.get("bbox")
                if not bbox or xref <= 0:
                    continue
                x0, y0, x1, y1 = bbox
                nat_w = int(info.get("width", 0))
                nat_h = int(info.get("height", 0))
                if (x1 - x0) < 4 or (y1 - y0) < 4 or (nat_w <= 2 and nat_h <= 2):
                    continue
                images.append(
                    EditableImageItem(
                        image_id=f"img_{page_index}_{xref}_{idx}",
                        xref=xref,
                        page_index=page_index,
                        bbox=RectModel(x0=round(x0, 2), y0=round(y0, 2), x1=round(x1, 2), y1=round(y1, 2)),
                        natural_width=nat_w,
                        natural_height=nat_h,
                    )
                )
        except Exception:
            pass

        return PageEditData(
            page_index=page_index,
            width=round(page.rect.width, 2),
            height=round(page.rect.height, 2),
            text_blocks=text_blocks,
            images=images,
        )


def _measure_text_width(text: str, fontname: str, fontfile: str | None, fontsize: float) -> float:
    if fontfile:
        try:
            return pymupdf.Font(fontfile=fontfile).text_length(text, fontsize=fontsize)
        except Exception:
            pass
    try:
        return pymupdf.get_text_length(text, fontname=fontname, fontsize=fontsize)
    except Exception:
        return len(text) * fontsize * 0.55


def _wrap_text_to_lines(
    text: str,
    max_width: float,
    fontname: str,
    fontfile: str | None,
    fontsize: float,
) -> list[str]:
    """Deterministically word-wrap arbitrarily long text within max_width points."""
    wrapped: list[str] = []
    safe_w = max(24.0, max_width)
    for raw_para in text.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        if not raw_para.strip():
            wrapped.append("")
            continue
        words = raw_para.split(" ")
        current = ""
        for word in words:
            candidate = word if not current else f"{current} {word}"
            if _measure_text_width(candidate, fontname, fontfile, fontsize) <= safe_w:
                current = candidate
                continue
            if current:
                wrapped.append(current)
                current = ""
            # Break a single oversized token cleanly across lines so nothing is ever lost
            if _measure_text_width(word, fontname, fontfile, fontsize) <= safe_w:
                current = word
            else:
                chunk = ""
                for ch in word:
                    if chunk and _measure_text_width(chunk + ch, fontname, fontfile, fontsize) > safe_w:
                        wrapped.append(chunk)
                        chunk = ch
                    else:
                        chunk += ch
                current = chunk
        if current:
            wrapped.append(current)
    return wrapped


def _write_wrapped_lines_fallback(
    page: pymupdf.Page,
    rect: pymupdf.Rect,
    text: str,
    fontname: str,
    fontfile: str | None,
    font_size: float,
    rgb: tuple[float, float, float],
    align: str,
    line_height: float | None,
) -> None:
    """Guaranteed fallback renderer when pasted text exceeds remaining page height."""
    lines = _wrap_text_to_lines(text, rect.width, fontname, fontfile, font_size)
    step = font_size * (line_height if line_height and line_height > 0.8 else 1.25)
    y = rect.y0 + font_size * 0.92
    max_y = page.rect.height - 6.0

    for line in lines:
        if y > max_y:
            break
        if line:
            lw = _measure_text_width(line, fontname, fontfile, font_size)
            if align == "right":
                x = max(rect.x0, rect.x1 - lw)
            elif align == "center":
                x = max(rect.x0, rect.x0 + (rect.width - lw) / 2.0)
            else:
                x = rect.x0
            page.insert_text(
                pymupdf.Point(x, y),
                line,
                fontsize=font_size,
                fontname=fontname,
                color=rgb,
            )
        y += step


def _insert_exact_moved_lines(
    page: pymupdf.Page,
    bbox: RectModel,
    text: str,
    fontname: str,
    fontfile: str | None,
    font_size: float,
    rgb: tuple[float, float, float],
    align: str,
    origin_y: float | None,
    line_height: float | None,
) -> None:
    """Insert an unchanged moved text block line-by-line at exact shifted baselines without re-wrapping.

    Prevents page-edge clamping from wrapping lines into extra rows or colliding with adjacent blocks.
    """
    lines = text.replace("\r\n", "\n").replace("\r", "\n").split("\n")
    widths = [_measure_text_width(ln, fontname, fontfile, font_size) for ln in lines]
    max_w = max(widths, default=0.0)
    block_w = max(bbox.width, max_w)

    # Keep entire block inside page bounds WITHOUT narrowing/wrapping any line
    x0 = max(4.0, min(bbox.x0, page.rect.width - max_w - 4.0))
    step = (
        font_size * line_height
        if (line_height and line_height > 0.8)
        else font_size * 1.16
    )
    start_y = origin_y if origin_y is not None else (bbox.y0 + font_size * 0.92)
    total_h = max(0, len(lines) - 1) * step
    max_start_y = max(font_size + 2.0, page.rect.height - total_h - 6.0)
    start_y = max(font_size + 2.0, min(start_y, max_start_y))

    for idx, (ln, lw) in enumerate(zip(lines, widths, strict=True)):
        if not ln.strip():
            continue
        if align == "right":
            lx = max(4.0, x0 + block_w - lw)
        elif align == "center":
            lx = max(4.0, x0 + (block_w - lw) / 2.0)
        else:
            lx = x0
        lx = max(4.0, min(lx, page.rect.width - lw - 4.0))
        page.insert_text(
            pymupdf.Point(lx, start_y + idx * step),
            ln,
            fontsize=font_size,
            fontname=fontname,
            color=rgb,
        )


def _insert_fitted_textbox(
    page: pymupdf.Page,
    bbox: RectModel,
    text: str,
    font_family: str,
    font_size: float,
    bold: bool,
    italic: bool,
    color_hex: str,
    align: str = "left",
    origin_y: float | None = None,
    line_height: float | None = None,
    prefer_single_line: bool = False,
    prefer_base14: bool = False,
    strict_width: bool = False,
    preserve_exact_lines: bool = False,
) -> None:
    """Insert crisp text preserving exact single-line baseline & multi-line boundary wrapping."""
    fontname, fontfile = resolve_font(
        font_family,
        bold=bold,
        italic=italic,
        prefer_base14=prefer_base14,
        text=text,
    )
    rgb = hex_to_rgb01(color_hex)

    if fontfile:
        page.insert_font(fontname=fontname, fontfile=fontfile)

    # Pure move (text unchanged, not resized narrower): preserve exact lines & baselines, never re-wrap!
    if preserve_exact_lines:
        _insert_exact_moved_lines(
            page=page,
            bbox=bbox,
            text=text,
            fontname=fontname,
            fontfile=fontfile,
            font_size=font_size,
            rgb=rgb,
            align=align,
            origin_y=origin_y,
            line_height=line_height,
        )
        return

    # Exact baseline single-line insertion (prevents accidental wrapping when changing e.g. 2026 -> 2027)
    if prefer_single_line and "\n" not in text:
        text_w = _measure_text_width(text, fontname, fontfile, font_size)
        if align == "right":
            x_pos = max(4.0, bbox.x1 - text_w)
        elif align == "center":
            x_pos = max(4.0, (bbox.x0 + bbox.x1 - text_w) / 2.0)
        else:
            x_pos = max(4.0, min(bbox.x0, page.rect.width - text_w - 4.0))

        baseline_y = origin_y if origin_y is not None else (bbox.y0 + font_size * 0.92)
        if text_w <= page.rect.width - 8.0:
            page.insert_text(
                pymupdf.Point(x_pos, baseline_y),
                text,
                fontsize=font_size,
                fontname=fontname,
                color=rgb,
            )
            return

    align_map = {
        "left": pymupdf.TEXT_ALIGN_LEFT,
        "center": pymupdf.TEXT_ALIGN_CENTER,
        "right": pymupdf.TEXT_ALIGN_RIGHT,
    }
    align_flag = align_map.get(align, pymupdf.TEXT_ALIGN_LEFT)

    # Honor user's horizontal boundary width (give slight +4pt metric tolerance when not strict)
    w_pad = 0.0 if strict_width else 6.0
    min_w = max(bbox.width + w_pad, font_size * 2.5, 48.0)
    min_h = max(bbox.height + 4.0, font_size * 1.45)
    x0 = max(6.0, bbox.x0)
    x1 = min(page.rect.width - 6.0, x0 + min_w)
    if align == "right":
        x1 = min(page.rect.width - 6.0, bbox.x1)
        x0 = max(6.0, x1 - min_w)

    lh_kwargs = {"lineheight": line_height} if line_height and line_height > 0.8 else {}
    rect = pymupdf.Rect(x0, bbox.y0, x1, min(page.rect.height - 6.0, bbox.y0 + min_h))

    # 1. Try fitting inside the requested box height first
    rc = page.insert_textbox(
        rect,
        text,
        fontsize=font_size,
        fontname=fontname,
        color=rgb,
        align=align_flag,
        **lh_kwargs,
    )
    if rc >= 0:
        return

    # 2. Expand vertically down to the bottom margin while strictly preserving horizontal boundary [x0, x1]
    full_rect = pymupdf.Rect(x0, bbox.y0, x1, max(bbox.y0 + font_size * 1.5, page.rect.height - 8.0))
    rc_full = page.insert_textbox(
        full_rect,
        text,
        fontsize=font_size,
        fontname=fontname,
        color=rgb,
        align=align_flag,
        **lh_kwargs,
    )
    if rc_full >= 0:
        return

    # 3. Text exceeds even remaining page height: render every wrapped line that fits instead of dropping text!
    _write_wrapped_lines_fallback(
        page=page,
        rect=full_rect,
        text=text,
        fontname=fontname,
        fontfile=fontfile,
        font_size=font_size,
        rgb=rgb,
        align=align,
        line_height=line_height,
    )


def _inset_redact_rect(page: pymupdf.Page, bbox: RectModel) -> pymupdf.Rect:
    orig_h = max(0.0, bbox.y1 - bbox.y0)
    inset_y = min(1.4, orig_h * 0.11) if 8.0 <= orig_h <= 24.0 else 0.0
    return pymupdf.Rect(
        max(0.0, bbox.x0 - 0.6),
        max(0.0, bbox.y0 + inset_y),
        min(page.rect.width, bbox.x1 + 0.6),
        min(page.rect.height, bbox.y1 - inset_y),
    )


def _norm_line(text: str) -> str:
    return " ".join(text.replace("\xa0", " ").replace("\xad", "-").replace("\u2010", "-").split())


def _erase_targets_preserving_bystanders(
    page: pymupdf.Page,
    targets: list[tuple[pymupdf.Rect, str | None, bool | None]],
) -> None:
    """Erase target text blocks transparently while preserving any overlapping background text.

    When a user drags a text block on top of existing text and later drags it away, a blind
    apply_redactions(orig_rect) would also delete the innocent underlying text. This routine
    snapshots any non-target line segments overlapping the erased rects and restores them at
    their exact original baseline, font, size, weight, and color immediately after redaction.
    """
    if not targets:
        return

    # If no target provides original_text, perform direct transparent region erase (legacy callers)
    if all(t_text is None for _r, t_text, _b in targets):
        for r, _t, _b in targets:
            page.add_redact_annot(r, text="", fill=False)
        page.apply_redactions(
            images=pymupdf.PDF_REDACT_IMAGE_NONE,
            graphics=pymupdf.PDF_REDACT_LINE_ART_NONE,
            text=pymupdf.PDF_REDACT_TEXT_REMOVE,
        )
        return

    # 1. Extract all line segments on the page with exact raw span geometry
    raw = page.get_text("dict", flags=pymupdf.TEXTFLAGS_TEXT)
    page_segs: list[_LineSegment] = []
    for block in raw.get("blocks", []):
        if block.get("type") != 0:
            continue
        for line in block.get("lines", []):
            page_segs.extend(_spans_to_line_segments(line))

    # Build per-target remaining line pools so duplicate overlaid lines only erase ONE copy
    target_pools: list[tuple[pymupdf.Rect, pymupdf.Rect, list[str], bool | None]] = []
    for r, t_text, t_bold in targets:
        lines = [_norm_line(ln) for ln in (t_text or "").splitlines() if _norm_line(ln)]
        match_env = pymupdf.Rect(
            max(0.0, r.x0 - 3.5),
            max(0.0, r.y0 - 3.5),
            min(page.rect.width, r.x1 + 3.5),
            min(page.rect.height, r.y1 + 3.5),
        )
        target_pools.append((r, match_env, lines, t_bold))

    target_seg_ids: set[int] = set()
    matched_target_indices: set[int] = set()
    redact_rects: list[pymupdf.Rect] = []
    bystander_seg_ids: set[int] = set()

    # 2. Identify target segments belonging to each moved/edited block (exact lines first, closest center)
    for t_idx, (t_rect, match_env, pool, t_bold) in enumerate(target_pools):
        if not pool:
            continue
        t_cx = (t_rect.x0 + t_rect.x1) / 2.0
        t_cy = (t_rect.y0 + t_rect.y1) / 2.0

        # Gather candidate segments inside match_env sorted by closeness & style match
        candidates: list[tuple[int, float, int]] = []
        for idx, seg in enumerate(page_segs):
            if idx in target_seg_ids:
                continue
            seg_rect = pymupdf.Rect(seg.x0, seg.y0, seg.x1, seg.y1)
            seg_area = max(1.0, seg_rect.get_area())
            inter = seg_rect & match_env
            if inter.is_empty or (inter.get_area() / seg_area) < 0.45:
                continue
            seg_norm = _norm_line(seg.text)
            if not seg_norm:
                continue
            bold_pen = 0 if (t_bold is None or seg.bold == t_bold) else 1
            s_cx = (seg.x0 + seg.x1) / 2.0
            s_cy = (seg.y0 + seg.y1) / 2.0
            dist = ((s_cx - t_cx) ** 2 + (s_cy - t_cy) ** 2) ** 0.5
            candidates.append((bold_pen, dist, idx))

        candidates.sort(key=lambda item: (item[0], item[1]))

        # Pass A: Exact normalized line matches first
        for _bold_pen, _dist, idx in candidates:
            if idx in target_seg_ids or not pool:
                continue
            seg = page_segs[idx]
            seg_norm = _norm_line(seg.text)
            if seg_norm in pool:
                pool.remove(seg_norm)
                target_seg_ids.add(idx)
                matched_target_indices.add(t_idx)
                sh = max(0.0, seg.y1 - seg.y0)
                sy_in = min(1.4, sh * 0.12) if 8.0 <= sh <= 24.0 else 0.0
                redact_rects.append(
                    pymupdf.Rect(
                        max(0.0, seg.x0 - 0.6),
                        max(0.0, seg.y0 + sy_in),
                        min(page.rect.width, seg.x1 + 0.6),
                        min(page.rect.height, seg.y1 - sy_in),
                    )
                )

        # Pass B: Strict high-overlap partial fallback only for still-unmatched lines (e.g., split fragments)
        if pool:
            for _bold_pen, _dist, idx in candidates:
                if idx in target_seg_ids or not pool:
                    continue
                seg = page_segs[idx]
                seg_norm = _norm_line(seg.text)
                if len(seg_norm) < 2:
                    continue
                best_li: int | None = None
                for li, cand_line in enumerate(pool):
                    if (seg_norm in cand_line or cand_line in seg_norm) and (
                        t_bold is None or seg.bold == t_bold
                    ):
                        ratio = min(len(seg_norm), len(cand_line)) / max(1, max(len(seg_norm), len(cand_line)))
                        if ratio >= 0.60 or (seg_norm in cand_line and len(seg_norm) >= 4):
                            best_li = li
                            break
                if best_li is not None:
                    target_seg_ids.add(idx)
                    matched_target_indices.add(t_idx)
                    sh = max(0.0, seg.y1 - seg.y0)
                    sy_in = min(1.4, sh * 0.12) if 8.0 <= sh <= 24.0 else 0.0
                    redact_rects.append(
                        pymupdf.Rect(
                            max(0.0, seg.x0 - 0.6),
                            max(0.0, seg.y0 + sy_in),
                            min(page.rect.width, seg.x1 + 0.6),
                            min(page.rect.height, seg.y1 - sy_in),
                        )
                    )

    # Fallback: if a target matched zero segments (e.g. non-standard encoding), include its original rect
    for t_idx, (t_rect, _env, _pool, _tb) in enumerate(target_pools):
        if t_idx not in matched_target_indices:
            redact_rects.append(t_rect)

    # 3. Collect ALL non-target bystander segments touched by any redact rect (converging for partial clips)
    changed = True
    while changed:
        changed = False
        for idx, seg in enumerate(page_segs):
            if idx in target_seg_ids or idx in bystander_seg_ids:
                continue
            seg_rect = pymupdf.Rect(seg.x0, seg.y0, seg.x1, seg.y1)
            if any(not (seg_rect & rr).is_empty for rr in redact_rects):
                bystander_seg_ids.add(idx)
                # Include full bystander rect (tightly inset vertically) so partial remnants like
                # "on Status:" are cleanly erased before restoring the full intact line!
                sh = max(0.0, seg.y1 - seg.y0)
                sy_in = min(1.4, sh * 0.12) if 8.0 <= sh <= 24.0 else 0.0
                redact_rects.append(
                    pymupdf.Rect(
                        max(0.0, seg.x0 - 0.5),
                        max(0.0, seg.y0 + sy_in),
                        min(page.rect.width, seg.x1 + 0.5),
                        min(page.rect.height, seg.y1 - sy_in),
                    )
                )
                changed = True

    # 4. Execute single transparent text removal pass
    for rr in redact_rects:
        if not rr.is_empty and rr.width > 0.2 and rr.height > 0.2:
            page.add_redact_annot(rr, text="", fill=False)
    page.apply_redactions(
        images=pymupdf.PDF_REDACT_IMAGE_NONE,
        graphics=pymupdf.PDF_REDACT_LINE_ART_NONE,
        text=pymupdf.PDF_REDACT_TEXT_REMOVE,
    )

    # 5. Restore every innocent bystander span at its exact original baseline & typography!
    loaded_fonts: set[str] = set()
    for idx in sorted(bystander_seg_ids):
        seg = page_segs[idx]
        for sp in seg.saved_spans:
            fontname, fontfile = resolve_font(
                sp.font_family,
                bold=sp.bold,
                italic=sp.italic,
                prefer_base14=sp.prefer_base14,
                text=sp.text,
            )
            if fontfile and fontname not in loaded_fonts:
                page.insert_font(fontname=fontname, fontfile=fontfile)
                loaded_fonts.add(fontname)
            page.insert_text(
                pymupdf.Point(sp.origin_x, sp.origin_y),
                sp.text,
                fontsize=sp.font_size,
                fontname=fontname,
                color=hex_to_rgb01(sp.color),
            )


def update_text_block(
    session: DocumentSession,
    page_index: int,
    req: UpdateTextBlockRequest,
) -> DocumentSummary:
    """Surgically erase original text block (preserving overlapping text) and write updated styled text."""
    with session.lock:
        if page_index < 0 or page_index >= session.doc.page_count:
            raise IndexError(f"Page index {page_index} out of bounds.")
        session.push_undo()
        page = session.doc[page_index]

        orig = _inset_redact_rect(page, req.original_bbox)
        _erase_targets_preserving_bystanders(
            page,
            [(orig, req.original_text, req.bold)],
        )

        # Preserve exact lines & baselines on pure moves so page edges never cause unexpected wrapping
        dy = req.new_bbox.y0 - req.original_bbox.y0
        adjusted_origin_y = (req.origin_y + dy) if req.origin_y is not None else None
        shrunk_width = req.new_bbox.width < (req.original_bbox.width - 10.0)
        is_pure_move = (
            req.original_text is not None
            and req.text == req.original_text
            and not shrunk_width
        )
        use_single_line = (
            req.original_line_count == 1
            and "\n" not in req.text
            and not shrunk_width
        )

        if req.text.strip():
            _insert_fitted_textbox(
                page=page,
                bbox=req.new_bbox,
                text=req.text,
                font_family=req.font_family,
                font_size=req.font_size,
                bold=req.bold,
                italic=req.italic,
                color_hex=req.color,
                align=req.align,
                origin_y=adjusted_origin_y,
                line_height=req.line_height,
                prefer_single_line=use_single_line,
                prefer_base14=req.prefer_base14,
                preserve_exact_lines=is_pure_move,
            )

        session.mark_mutated()
        return session.to_summary()


def add_text_block(
    session: DocumentSession,
    page_index: int,
    req: AddTextBlockRequest,
) -> DocumentSummary:
    """Insert a brand-new editable text block on any page (blank or existing PDF)."""
    with session.lock:
        if page_index < 0 or page_index >= session.doc.page_count:
            raise IndexError(f"Page index {page_index} out of bounds.")
        if not req.text.strip():
            return session.to_summary()
        session.push_undo()
        page = session.doc[page_index]
        _insert_fitted_textbox(
            page=page,
            bbox=req.bbox,
            text=req.text,
            font_family=req.font_family,
            font_size=req.font_size,
            bold=req.bold,
            italic=req.italic,
            color_hex=req.color,
            align=req.align,
            strict_width=True,
        )
        session.mark_mutated()
        return session.to_summary()


def delete_region(
    session: DocumentSession,
    page_index: int,
    req: DeleteRegionRequest,
) -> DocumentSummary:
    """Erase text inside a bounding box cleanly with matched page background color."""
    with session.lock:
        if page_index < 0 or page_index >= session.doc.page_count:
            raise IndexError(f"Page index {page_index} out of bounds.")
        session.push_undo()
        page = session.doc[page_index]
        rect = _inset_redact_rect(page, req.bbox)
        _erase_targets_preserving_bystanders(page, [(rect, req.original_text, None)])
        session.mark_mutated()
        return session.to_summary()


def _decode_base64_image(data_uri_or_b64: str) -> bytes:
    cleaned = data_uri_or_b64.strip()
    if "," in cleaned and cleaned.startswith("data:"):
        cleaned = cleaned.split(",", 1)[1]
    raw = base64.b64decode(cleaned)
    img = Image.open(io.BytesIO(raw))
    out = io.BytesIO()
    img.save(out, format="PNG")
    return out.getvalue()


def _extract_image_preserving_alpha(doc: pymupdf.Document, xref: int) -> bytes | None:
    """Extract embedded image bytes while preserving SMask alpha transparency when present."""
    try:
        info = doc.extract_image(xref)
        if not info or not info.get("image"):
            return None
        smask = int(info.get("smask") or 0)
        if smask > 0:
            base_pix = pymupdf.Pixmap(doc, xref)
            if base_pix.n - base_pix.alpha > 3:
                base_pix = pymupdf.Pixmap(pymupdf.csRGB, base_pix)
            mask_pix = pymupdf.Pixmap(doc, smask)
            rgba_pix = pymupdf.Pixmap(base_pix, mask_pix)
            return rgba_pix.tobytes("png")
        return bytes(info["image"])
    except Exception:
        return None


def insert_image(
    session: DocumentSession,
    page_index: int,
    req: InsertImageRequest,
) -> DocumentSummary:
    """Embed a PNG/JPG/WebP image onto a PDF page."""
    with session.lock:
        if page_index < 0 or page_index >= session.doc.page_count:
            raise IndexError(f"Page index {page_index} out of bounds.")
        session.push_undo()
        page = session.doc[page_index]
        png_bytes = _decode_base64_image(req.image_base64)
        rect = pymupdf.Rect(req.bbox.x0, req.bbox.y0, req.bbox.x1, req.bbox.y1)
        page.insert_image(rect, stream=png_bytes, keep_proportion=req.keep_aspect)
        session.mark_mutated()
        return session.to_summary()


def _remove_image_occurrence(
    doc: pymupdf.Document,
    page_index: int,
    target_xref: int,
    original_bbox: RectModel | None = None,
) -> bool:
    """Surgically remove an image /Name Do draw call without mutating target_xref into a 1x1 stub.

    Avoids PyMuPDF's delete_image() + MuPDF C-level MD5 resource cache bug where moving an
    image a second time re-inserts the mutated 1x1 transparent dummy xref and makes the image vanish.
    """
    page = doc[page_index]
    other_rects: list[pymupdf.Rect] = []
    if original_bbox is not None:
        all_infos = [
            i
            for i in page.get_image_info(xrefs=True)
            if int(i.get("xref", 0)) == target_xref and int(i.get("width", 0)) > 2
        ]
        if len(all_infos) > 1:
            skipped = False
            for info in all_infos:
                r = pymupdf.Rect(info["bbox"])
                if (
                    not skipped
                    and abs(r.x0 - original_bbox.x0) < 4.0
                    and abs(r.y0 - original_bbox.y0) < 4.0
                ):
                    skipped = True
                    continue
                other_rects.append(r)

    page.clean_contents()
    infos = [info for info in page.get_images(full=True) if info[0] == target_xref and info[7]]
    names = [info[7] for info in infos]
    referencers = {info[9] for info in infos if info[9] > 0}
    if not names:
        return False

    stream_xrefs = list(page.get_contents()) + list(referencers)
    removed = False
    for c_xref in stream_xrefs:
        stream = doc.xref_stream(c_xref)
        if not stream:
            continue
        new_stream = stream
        for nm in names:
            pat = rb"/" + re.escape(nm.encode("ascii")) + rb"\s+Do\b"
            updated, count = re.subn(pat, b"", new_stream)
            if count > 0:
                new_stream = updated
                removed = True
        if new_stream != stream:
            doc.update_stream(c_xref, new_stream)

    if other_rects:
        fresh_page = doc[page_index]
        for r in other_rects:
            fresh_page.insert_image(r, xref=target_xref, keep_proportion=False)

    return removed


def move_resize_image(
    session: DocumentSession,
    page_index: int,
    req: MoveResizeImageRequest,
) -> DocumentSummary:
    """Move, resize, or delete an existing embedded image on a PDF page without xref corruption."""
    with session.lock:
        if page_index < 0 or page_index >= session.doc.page_count:
            raise IndexError(f"Page index {page_index} out of bounds.")
        session.push_undo()

        removed = _remove_image_occurrence(
            session.doc, page_index, req.xref, req.original_bbox
        )

        if req.delete_only:
            if not removed:
                with contextlib.suppress(Exception):
                    session.doc[page_index].delete_image(req.xref)
        else:
            new_rect = pymupdf.Rect(
                req.new_bbox.x0, req.new_bbox.y0, req.new_bbox.x1, req.new_bbox.y1
            )
            if not removed:
                # Fallback for deeply nested XObjects: erase region without mutating xref
                orig_rect = pymupdf.Rect(
                    req.original_bbox.x0,
                    req.original_bbox.y0,
                    req.original_bbox.x1,
                    req.original_bbox.y1,
                )
                p = session.doc[page_index]
                p.add_redact_annot(orig_rect, text="", fill=False)
                p.apply_redactions(
                    images=pymupdf.PDF_REDACT_IMAGE_REMOVE,
                    graphics=pymupdf.PDF_REDACT_LINE_ART_NONE,
                    text=pymupdf.PDF_REDACT_TEXT_NONE,
                )
            try:
                session.doc[page_index].insert_image(
                    new_rect, xref=req.xref, keep_proportion=False
                )
            except Exception:
                extracted = _extract_image_preserving_alpha(session.doc, req.xref)
                if extracted:
                    session.doc[page_index].insert_image(
                        new_rect, stream=extracted, keep_proportion=False
                    )

        session.mark_mutated()
        return session.to_summary()


def get_embedded_image_png(session: DocumentSession, xref: int) -> bytes:
    """Return a clean PNG preview (with alpha SMask preserved) for an embedded PDF image xref."""
    with session.lock:
        raw = _extract_image_preserving_alpha(session.doc, xref)
        if not raw:
            raise KeyError(f"Embedded image xref {xref} not found.")
        img = Image.open(io.BytesIO(raw))
        out = io.BytesIO()
        img.save(out, format="PNG")
        return out.getvalue()


def batch_move_items(
    session: DocumentSession,
    page_index: int,
    req: BatchMoveItemsRequest,
) -> DocumentSummary:
    """Atomically move multiple text blocks and images in a single Undo snapshot."""
    if not req.text_updates and not req.image_updates:
        return session.to_summary()

    with session.lock:
        if page_index < 0 or page_index >= session.doc.page_count:
            raise IndexError(f"Page index {page_index} out of bounds.")
        session.push_undo()
        page = session.doc[page_index]

        # 1. Erase all original text regions transparently while preserving innocent overlapping background text!
        if req.text_updates:
            page = session.doc[page_index]
            targets = [
                (_inset_redact_rect(page, tu.original_bbox), tu.original_text or tu.text, tu.bold)
                for tu in req.text_updates
            ]
            _erase_targets_preserving_bystanders(page, targets)

        # 2. Surgically move images without corrupting their xref or poisoning MuPDF's image cache
        for item in req.image_updates:
            removed = _remove_image_occurrence(
                session.doc, page_index, item.xref, item.original_bbox
            )
            if item.delete_only:
                if not removed:
                    try:
                        session.doc[page_index].delete_image(item.xref)
                    except Exception:
                        continue
            else:
                new_rect = pymupdf.Rect(
                    item.new_bbox.x0, item.new_bbox.y0, item.new_bbox.x1, item.new_bbox.y1
                )
                if not removed:
                    orig_rect = pymupdf.Rect(
                        item.original_bbox.x0,
                        item.original_bbox.y0,
                        item.original_bbox.x1,
                        item.original_bbox.y1,
                    )
                    p = session.doc[page_index]
                    p.add_redact_annot(orig_rect, text="", fill=False)
                    p.apply_redactions(
                        images=pymupdf.PDF_REDACT_IMAGE_REMOVE,
                        graphics=pymupdf.PDF_REDACT_LINE_ART_NONE,
                        text=pymupdf.PDF_REDACT_TEXT_NONE,
                    )
                try:
                    session.doc[page_index].insert_image(
                        new_rect, xref=item.xref, keep_proportion=False
                    )
                except Exception:
                    extracted = _extract_image_preserving_alpha(session.doc, item.xref)
                    if extracted:
                        session.doc[page_index].insert_image(
                            new_rect, stream=extracted, keep_proportion=False
                        )

        # 3. Re-insert moved text blocks line-for-line at exact shifted baselines (zero edge-wrap/merge!)
        fresh_page = session.doc[page_index]
        for tu in req.text_updates:
            if not tu.text.strip():
                continue
            dy = tu.new_bbox.y0 - tu.original_bbox.y0
            adjusted_origin_y = (tu.origin_y + dy) if tu.origin_y is not None else None
            use_single_line = tu.original_line_count == 1 and "\n" not in tu.text
            _insert_fitted_textbox(
                page=fresh_page,
                bbox=tu.new_bbox,
                text=tu.text,
                font_family=tu.font_family,
                font_size=tu.font_size,
                bold=tu.bold,
                italic=tu.italic,
                color_hex=tu.color,
                align=tu.align,
                origin_y=adjusted_origin_y,
                line_height=tu.line_height,
                prefer_single_line=use_single_line,
                prefer_base14=tu.prefer_base14,
                preserve_exact_lines=True,
            )

        session.mark_mutated()
        return session.to_summary()


def batch_delete_items(
    session: DocumentSession,
    page_index: int,
    req: BatchDeleteItemsRequest,
) -> DocumentSummary:
    """Atomically delete multiple selected text blocks and embedded images in one Undo step."""
    if not req.text_regions and not req.image_xrefs:
        return session.to_summary()

    with session.lock:
        if page_index < 0 or page_index >= session.doc.page_count:
            raise IndexError(f"Page index {page_index} out of bounds.")
        session.push_undo()
        page = session.doc[page_index]

        if req.text_regions:
            targets = [
                (_inset_redact_rect(page, reg.bbox), reg.original_text, None)
                for reg in req.text_regions
            ]
            _erase_targets_preserving_bystanders(page, targets)

        for xref in set(req.image_xrefs):
            if not _remove_image_occurrence(session.doc, page_index, xref):
                try:
                    session.doc[page_index].delete_image(xref)
                except Exception:
                    continue

        session.mark_mutated()
        return session.to_summary()
