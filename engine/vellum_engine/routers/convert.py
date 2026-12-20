"""Conversion, Merge, Image Export, Images-to-PDF, Compress, and AES-256 Encryption routes."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status

from vellum_engine.config import verify_token
from vellum_engine.core import converter
from vellum_engine.core import pages as pages_core
from vellum_engine.routers.documents import _get_session_or_404
from vellum_engine.schemas import (
    CompressPdfRequest,
    CompressPdfResponse,
    DocumentSummary,
    EncryptPdfRequest,
    ExportImagesRequest,
    ExportImagesResponse,
    ExportTextRequest,
    ImagesToPdfRequest,
    MergePdfsRequest,
)

router = APIRouter(prefix="/api/convert", tags=["convert"], dependencies=[Depends(verify_token)])


@router.post("/merge", response_model=DocumentSummary)
def merge_pdfs(req: MergePdfsRequest) -> DocumentSummary:
    try:
        return pages_core.merge_pdfs(req)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post("/images-to-pdf", response_model=DocumentSummary)
def images_to_pdf(req: ImagesToPdfRequest) -> DocumentSummary:
    try:
        return converter.images_to_pdf(req)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post("/documents/{doc_id}/export-images", response_model=ExportImagesResponse)
def export_images(doc_id: str, req: ExportImagesRequest) -> ExportImagesResponse:
    session = _get_session_or_404(doc_id)
    try:
        return converter.export_pages_to_images(session, req)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post("/documents/{doc_id}/export-text")
def export_text(doc_id: str, req: ExportTextRequest) -> dict[str, str]:
    session = _get_session_or_404(doc_id)
    out_path = converter.export_document_text(session, req)
    return {"output_path": out_path}


@router.post("/documents/{doc_id}/compress", response_model=CompressPdfResponse)
def compress_pdf(doc_id: str, req: CompressPdfRequest) -> CompressPdfResponse:
    session = _get_session_or_404(doc_id)
    return converter.compress_document(session, req)


@router.post("/documents/{doc_id}/encrypt")
def encrypt_pdf(doc_id: str, req: EncryptPdfRequest) -> dict[str, str]:
    session = _get_session_or_404(doc_id)
    out_path = converter.encrypt_document(session, req)
    return {"output_path": out_path}
