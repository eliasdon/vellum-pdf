"""Native PDF annotation, threaded comment, ink pen, and signature routes."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel

from vellum_engine.config import verify_token
from vellum_engine.core import annotations as annot_core
from vellum_engine.routers.documents import _get_session_or_404
from vellum_engine.schemas import (
    AddCommentReplyRequest,
    AnnotationItem,
    CreateAnnotationRequest,
    CreateInkStrokeRequest,
    DocumentSummary,
    PlaceSignatureRequest,
    UpdateAnnotationRequest,
)

router = APIRouter(
    prefix="/api/documents/{doc_id}/annotations",
    tags=["annotations"],
    dependencies=[Depends(verify_token)],
)


class AnnotationMutationResponse(BaseModel):
    annotation: AnnotationItem
    document: DocumentSummary


@router.get("", response_model=list[AnnotationItem])
def list_annotations(doc_id: str, page_index: int | None = Query(default=None)) -> list[AnnotationItem]:
    session = _get_session_or_404(doc_id)
    return annot_core.list_annotations(session, page_index=page_index)


@router.post("", response_model=AnnotationMutationResponse)
def create_annotation(doc_id: str, req: CreateAnnotationRequest) -> AnnotationMutationResponse:
    session = _get_session_or_404(doc_id)
    try:
        annot, summary = annot_core.create_annotation(session, req)
        return AnnotationMutationResponse(annotation=annot, document=summary)
    except IndexError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.post("/ink", response_model=AnnotationMutationResponse)
def create_ink(doc_id: str, req: CreateInkStrokeRequest) -> AnnotationMutationResponse:
    session = _get_session_or_404(doc_id)
    try:
        annot, summary = annot_core.add_ink_strokes(session, req)
        return AnnotationMutationResponse(annotation=annot, document=summary)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post("/signature", response_model=DocumentSummary)
def place_signature(doc_id: str, req: PlaceSignatureRequest) -> DocumentSummary:
    session = _get_session_or_404(doc_id)
    try:
        return annot_core.place_signature(session, req)
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.put("/{annot_id}", response_model=AnnotationMutationResponse)
def update_annotation(
    doc_id: str,
    annot_id: str,
    req: UpdateAnnotationRequest,
) -> AnnotationMutationResponse:
    session = _get_session_or_404(doc_id)
    try:
        annot, summary = annot_core.update_annotation(session, annot_id, req)
        return AnnotationMutationResponse(annotation=annot, document=summary)
    except KeyError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.post("/{annot_id}/replies", response_model=AnnotationMutationResponse)
def add_reply(
    doc_id: str,
    annot_id: str,
    req: AddCommentReplyRequest,
) -> AnnotationMutationResponse:
    session = _get_session_or_404(doc_id)
    try:
        annot, summary = annot_core.add_comment_reply(session, annot_id, req)
        return AnnotationMutationResponse(annotation=annot, document=summary)
    except KeyError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.delete("/{annot_id}", response_model=DocumentSummary)
def delete_annotation(
    doc_id: str,
    annot_id: str,
    page_index: int = Query(...),
) -> DocumentSummary:
    session = _get_session_or_404(doc_id)
    try:
        return annot_core.delete_annotation(session, page_index=page_index, annot_id=annot_id)
    except KeyError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
