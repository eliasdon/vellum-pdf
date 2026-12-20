"""Offline OCR (Recognize Text / Make Searchable PDF) routes."""

from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status

from vellum_engine.config import verify_token
from vellum_engine.core import ocr as ocr_core
from vellum_engine.routers.documents import _get_session_or_404
from vellum_engine.schemas import OcrRequest, OcrResponse

router = APIRouter(
    prefix="/api/documents/{doc_id}/ocr",
    tags=["ocr"],
    dependencies=[Depends(verify_token)],
)


@router.post("", response_model=OcrResponse)
def run_ocr(doc_id: str, req: OcrRequest) -> OcrResponse:
    session = _get_session_or_404(doc_id)
    try:
        return ocr_core.run_document_ocr(session, req)
    except RuntimeError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=str(exc),
        ) from exc
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=f"OCR failed: {exc}",
        ) from exc
