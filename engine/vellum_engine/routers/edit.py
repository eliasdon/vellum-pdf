"""Inline PDF text and image editing routes."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Response, status

from vellum_engine.config import verify_token
from vellum_engine.core import editor
from vellum_engine.routers.documents import _get_session_or_404
from vellum_engine.schemas import (
    AddTextBlockRequest,
    BatchDeleteItemsRequest,
    BatchMoveItemsRequest,
    DeleteRegionRequest,
    DocumentSummary,
    InsertImageRequest,
    MoveResizeImageRequest,
    PageEditData,
    UpdateTextBlockRequest,
)

router = APIRouter(prefix="/api/documents/{doc_id}/edit", tags=["edit"], dependencies=[Depends(verify_token)])


@router.get("/pages/{page_index}/elements", response_model=PageEditData)
def get_editable_elements(doc_id: str, page_index: int) -> PageEditData:
    session = _get_session_or_404(doc_id)
    try:
        return editor.extract_page_edit_data(session, page_index)
    except IndexError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.post("/pages/{page_index}/text/update", response_model=DocumentSummary)
def update_text(doc_id: str, page_index: int, req: UpdateTextBlockRequest) -> DocumentSummary:
    session = _get_session_or_404(doc_id)
    try:
        return editor.update_text_block(session, page_index, req)
    except IndexError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.post("/pages/{page_index}/text/add", response_model=DocumentSummary)
def add_text(doc_id: str, page_index: int, req: AddTextBlockRequest) -> DocumentSummary:
    session = _get_session_or_404(doc_id)
    try:
        return editor.add_text_block(session, page_index, req)
    except IndexError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.post("/pages/{page_index}/delete-region", response_model=DocumentSummary)
def delete_region(doc_id: str, page_index: int, req: DeleteRegionRequest) -> DocumentSummary:
    session = _get_session_or_404(doc_id)
    try:
        return editor.delete_region(session, page_index, req)
    except IndexError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.post("/pages/{page_index}/image/insert", response_model=DocumentSummary)
def insert_image(doc_id: str, page_index: int, req: InsertImageRequest) -> DocumentSummary:
    session = _get_session_or_404(doc_id)
    try:
        return editor.insert_image(session, page_index, req)
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post("/pages/{page_index}/image/transform", response_model=DocumentSummary)
def transform_image(doc_id: str, page_index: int, req: MoveResizeImageRequest) -> DocumentSummary:
    session = _get_session_or_404(doc_id)
    try:
        return editor.move_resize_image(session, page_index, req)
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.get("/images/{xref}")
def get_image_preview(doc_id: str, xref: int) -> Response:
    session = _get_session_or_404(doc_id)
    try:
        png = editor.get_embedded_image_png(session, xref)
        return Response(
            content=png,
            media_type="image/png",
            headers={"Cache-Control": "private, max-age=120"},
        )
    except KeyError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.post("/pages/{page_index}/batch-move", response_model=DocumentSummary)
def batch_move(doc_id: str, page_index: int, req: BatchMoveItemsRequest) -> DocumentSummary:
    session = _get_session_or_404(doc_id)
    try:
        return editor.batch_move_items(session, page_index, req)
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post("/pages/{page_index}/batch-delete", response_model=DocumentSummary)
def batch_delete(doc_id: str, page_index: int, req: BatchDeleteItemsRequest) -> DocumentSummary:
    session = _get_session_or_404(doc_id)
    try:
        return editor.batch_delete_items(session, page_index, req)
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
