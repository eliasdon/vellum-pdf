"""High-DPI page rendering, thumbnails, text-layer extraction, and full-text search."""

from __future__ import annotations

import pymupdf

from vellum_engine.config import _normalize_family, config
from vellum_engine.core.session import DocumentSession
from vellum_engine.schemas import (
    PageTextLayer,
    RectModel,
    SearchResponse,
    SearchResultMatch,
    TextSpanGeometry,
)


def render_page_png(
    session: DocumentSession,
    page_index: int,
    zoom: float = 1.5,
    dpr: float = 1.0,
) -> bytes:
    """Render a PDF page to crisp PNG bytes at zoom * device pixel ratio."""
    with session.lock:
        if page_index < 0 or page_index >= session.doc.page_count:
            raise IndexError(f"Page index {page_index} out of bounds.")
        scale = max(0.25, min(zoom * max(1.0, dpr), config.max_render_dpi / 72.0))
        page = session.doc[page_index]
        matrix = pymupdf.Matrix(scale, scale)
        pix = page.get_pixmap(matrix=matrix, alpha=False, annots=True)
        return pix.tobytes("png")


def render_thumbnail_png(
    session: DocumentSession,
    page_index: int,
    max_width: int = 180,
) -> bytes:
    """Render a lightweight crisp page thumbnail PNG."""
    with session.lock:
        if page_index < 0 or page_index >= session.doc.page_count:
            raise IndexError(f"Page index {page_index} out of bounds.")
        page = session.doc[page_index]
        page_w = max(1.0, page.rect.width)
        scale = max(0.1, min(max_width / page_w, 1.5))
        matrix = pymupdf.Matrix(scale, scale)
        pix = page.get_pixmap(matrix=matrix, alpha=False, annots=True)
        return pix.tobytes("png")


def extract_page_text_layer(session: DocumentSession, page_index: int) -> PageTextLayer:
    """Extract positioned text spans for interactive selection and highlighting."""
    with session.lock:
        if page_index < 0 or page_index >= session.doc.page_count:
            raise IndexError(f"Page index {page_index} out of bounds.")
        page = session.doc[page_index]
        raw = page.get_text("dict", flags=pymupdf.TEXTFLAGS_TEXT)
        spans: list[TextSpanGeometry] = []
        for block in raw.get("blocks", []):
            if block.get("type") != 0:
                continue
            for line in block.get("lines", []):
                for span in line.get("spans", []):
                    txt = span.get("text", "").replace("\xa0", " ").replace("\xad", "-")
                    if not txt or not txt.strip():
                        continue
                    x0, y0, x1, y1 = span["bbox"]
                    spans.append(
                        TextSpanGeometry(
                            text=txt,
                            bbox=RectModel(x0=round(x0, 2), y0=round(y0, 2), x1=round(x1, 2), y1=round(y1, 2)),
                            font_size=round(float(span.get("size", 12.0)), 2),
                            font_family=_normalize_family(str(span.get("font", "Helvetica"))),
                        )
                    )
        # Sort spans in natural visual reading order (top-to-bottom line bands, left-to-right)
        # so multi-line mouse selection & Ctrl+C copy follow visual layout rather than raw PDF stream order.
        spans.sort(key=lambda sp: (round(sp.bbox.y0 / 4.0), sp.bbox.x0))
        return PageTextLayer(
            page_index=page_index,
            width=round(page.rect.width, 2),
            height=round(page.rect.height, 2),
            spans=spans,
        )


def search_document(
    session: DocumentSession,
    query: str,
    case_sensitive: bool = False,
) -> SearchResponse:
    """Search for text across every page and return bounding rects with snippets."""
    cleaned = query.strip()
    if not cleaned:
        return SearchResponse(query=query, total_matches=0, matches=[])

    matches: list[SearchResultMatch] = []
    with session.lock:
        for page_idx, page in enumerate(session.doc):
            rects = list(page.search_for(cleaned))
            if "-" in cleaned:
                for alt_hyphen in ("\xad", "\u2010"):
                    for r in page.search_for(cleaned.replace("-", alt_hyphen)):
                        if not any(abs(r.x0 - e.x0) < 1.5 and abs(r.y0 - e.y0) < 1.5 for e in rects):
                            rects.append(r)
            if not rects:
                continue
            page_text = (
                (page.get_text("text") or "")
                .replace("\xa0", " ")
                .replace("\xad", "-")
                .replace("\u2010", "-")
            )
            for rect in rects:
                if case_sensitive:
                    extracted = (
                        page.get_textbox(rect)
                        .replace("\xa0", " ")
                        .replace("\xad", "-")
                        .replace("\u2010", "-")
                        .strip()
                    )
                    if cleaned not in extracted:
                        continue
                snippet = _build_snippet(page_text, cleaned, case_sensitive)
                matches.append(
                    SearchResultMatch(
                        page_index=page_idx,
                        rect=RectModel(
                            x0=round(rect.x0, 2),
                            y0=round(rect.y0, 2),
                            x1=round(rect.x1, 2),
                            y1=round(rect.y1, 2),
                        ),
                        snippet=snippet,
                    )
                )

    return SearchResponse(query=query, total_matches=len(matches), matches=matches)


def _build_snippet(page_text: str, query: str, case_sensitive: bool) -> str:
    haystack = page_text if case_sensitive else page_text.lower()
    needle = query if case_sensitive else query.lower()
    pos = haystack.find(needle)
    if pos == -1:
        return query
    start = max(0, pos - 35)
    end = min(len(page_text), pos + len(query) + 45)
    snippet = " ".join(page_text[start:end].split())
    if start > 0:
        snippet = "..." + snippet
    if end < len(page_text):
        snippet = snippet + "..."
    return snippet
