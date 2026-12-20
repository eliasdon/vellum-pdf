"""PII Detection & True Irreversible Black Redaction routes."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from vellum_engine.config import verify_token
from vellum_engine.core import pii_detector, redaction
from vellum_engine.routers.documents import _get_session_or_404
from vellum_engine.schemas import (
    ApplyRedactionsRequest,
    AutoRedactPiiRequest,
    PiiScanRequest,
    PiiScanResponse,
    RedactionResult,
    SearchAndRedactRequest,
)

router = APIRouter(
    prefix="/api/documents/{doc_id}/redact",
    tags=["redaction"],
    dependencies=[Depends(verify_token)],
)


@router.post("/scan-pii", response_model=PiiScanResponse)
def scan_pii(doc_id: str, req: PiiScanRequest) -> PiiScanResponse:
    session = _get_session_or_404(doc_id)
    return pii_detector.scan_document_pii(session, req)


@router.post("/auto-pii", response_model=RedactionResult)
def auto_redact_pii(doc_id: str, req: AutoRedactPiiRequest) -> RedactionResult:
    session = _get_session_or_404(doc_id)
    return redaction.auto_redact_pii(session, req)


@router.post("/apply", response_model=RedactionResult)
def apply_manual_redactions(doc_id: str, req: ApplyRedactionsRequest) -> RedactionResult:
    session = _get_session_or_404(doc_id)
    return redaction.apply_redactions(session, req)


@router.post("/search", response_model=RedactionResult)
def search_and_redact(doc_id: str, req: SearchAndRedactRequest) -> RedactionResult:
    session = _get_session_or_404(doc_id)
    return redaction.search_and_redact(session, req)
