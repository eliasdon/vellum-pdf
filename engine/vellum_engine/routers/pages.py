"""Page rendering, text layer, search, organization, splitting, watermarks, and page numbering routes."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status

from vellum_engine.config import verify_token
from vellum_engine.core import pages as pages_core
from vellum_engine.core import renderer
from vellum_engine.routers.documents import _get_session_or_404
from vellum_engine.schemas import (
    DeletePagesRequest,
    DocumentSummary,
    DuplicatePageRequest,
    InsertBlankPageRequest,
    InsertPdfPagesRequest,
    PageNumbersRequest,
    PageTextLayer,
    ReorderPagesRequest,
    RotatePagesRequest,
    SearchResponse,
    SplitPagesRequest,
    WatermarkRequest,
)

router = APIRouter(prefix="/api/documents/{doc_id}", tags=["pages"], dependencies=[Depends(verify_token)])


@router.get("/pages/{page_index}/render")
def render_page(
    doc_id: str,
    page_index: int,
    zoom: float = Query(default=1.5, ge=0.25, le=6.0),
    dpr: float = Query(default=1.0, ge=1.0, le=3.0),
) -> Response:
    session = _get_session_or_404(doc_id)
    try:
        png = renderer.render_page_png(session, page_index, zoom=zoom, dpr=dpr)
        return Response(
            content=png,
            media_type="image/png",
            headers={"Cache-Control": "private, max-age=60"},
        )
    except IndexError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.get("/pages/{page_index}/thumbnail")
def render_thumbnail(
    doc_id: str,
    page_index: int,
    max_width: int = Query(default=180, ge=60, le=400),
) -> Response:
    session = _get_session_or_404(doc_id)
    try:
        png = renderer.render_thumbnail_png(session, page_index, max_width=max_width)
        return Response(
            content=png,
            media_type="image/png",
            headers={"Cache-Control": "private, max-age=60"},
        )
    except IndexError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.get("/pages/{page_index}/text-layer", response_model=PageTextLayer)
def get_text_layer(doc_id: str, page_index: int) -> PageTextLayer:
    session = _get_session_or_404(doc_id)
    try:
        return renderer.extract_page_text_layer(session, page_index)
    except IndexError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.get("/search", response_model=SearchResponse)
def search_text(
    doc_id: str,
    q: str = Query(default=""),
    case_sensitive: bool = Query(default=False),
) -> SearchResponse:
    session = _get_session_or_404(doc_id)
    return renderer.search_document(session, q, case_sensitive=case_sensitive)


@router.post("/pages/reorder", response_model=DocumentSummary)
def reorder_pages(doc_id: str, req: ReorderPagesRequest) -> DocumentSummary:
    session = _get_session_or_404(doc_id)
    try:
        return pages_core.reorder_pages(session, req)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post("/pages/rotate", response_model=DocumentSummary)
def rotate_pages(doc_id: str, req: RotatePagesRequest) -> DocumentSummary:
    session = _get_session_or_404(doc_id)
    return pages_core.rotate_pages(session, req)


@router.post("/pages/delete", response_model=DocumentSummary)
def delete_pages(doc_id: str, req: DeletePagesRequest) -> DocumentSummary:
    session = _get_session_or_404(doc_id)
    try:
        return pages_core.delete_pages(session, req)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post("/pages/duplicate", response_model=DocumentSummary)
def duplicate_page(doc_id: str, req: DuplicatePageRequest) -> DocumentSummary:
    session = _get_session_or_404(doc_id)
    try:
        return pages_core.duplicate_page(session, req)
    except IndexError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.post("/pages/insert-blank", response_model=DocumentSummary)
def insert_blank_page(doc_id: str, req: InsertBlankPageRequest) -> DocumentSummary:
    session = _get_session_or_404(doc_id)
    return pages_core.insert_blank_page(session, req)


@router.post("/pages/insert-pdf", response_model=DocumentSummary)
def insert_pdf_pages(doc_id: str, req: InsertPdfPagesRequest) -> DocumentSummary:
    session = _get_session_or_404(doc_id)
    try:
        return pages_core.insert_pdf_pages(session, req)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.post("/pages/split", response_model=DocumentSummary)
def split_pages(doc_id: str, req: SplitPagesRequest) -> DocumentSummary:
    session = _get_session_or_404(doc_id)
    try:
        return pages_core.split_pages(session, req)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post("/watermark", response_model=DocumentSummary)
def add_watermark(doc_id: str, req: WatermarkRequest) -> DocumentSummary:
    session = _get_session_or_404(doc_id)
    return pages_core.add_watermark(session, req)


@router.post("/page-numbers", response_model=DocumentSummary)
def add_page_numbers(doc_id: str, req: PageNumbersRequest) -> DocumentSummary:
    session = _get_session_or_404(doc_id)
    return pages_core.add_page_numbers(session, req)
