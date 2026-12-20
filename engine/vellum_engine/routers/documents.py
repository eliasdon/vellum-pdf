"""Document lifecycle routes: open, create blank, save, undo/redo, metadata, security."""

from __future__ import annotations

import contextlib

from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile, status

from vellum_engine.config import verify_token
from vellum_engine.core.session import DocumentSession, session_manager
from vellum_engine.schemas import (
    CreateBlankPdfRequest,
    DocumentSummary,
    OpenDocumentRequest,
    SaveDocumentRequest,
    UpdateMetadataRequest,
)

router = APIRouter(prefix="/api/documents", tags=["documents"], dependencies=[Depends(verify_token)])


def _get_session_or_404(doc_id: str) -> DocumentSession:
    try:
        return session_manager.get(doc_id)
    except KeyError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc


@router.get("", response_model=list[DocumentSummary])
def list_documents() -> list[DocumentSummary]:
    return session_manager.list_all()


@router.post("/open", response_model=DocumentSummary)
def open_document(req: OpenDocumentRequest) -> DocumentSummary:
    try:
        session = session_manager.open_file(req.file_path, password=req.password)
        return session.to_summary()
    except FileNotFoundError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except PermissionError as exc:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=f"Failed to open PDF: {exc}") from exc


@router.post("/upload", response_model=DocumentSummary)
async def upload_document(file: UploadFile = File(...)) -> DocumentSummary:
    """Open a PDF uploaded via multipart form-data (enables browser preview file open & drag-drop)."""
    try:
        raw = await file.read()
        if not raw:
            raise ValueError("Uploaded PDF file is empty.")
        title = file.filename or "Uploaded.pdf"
        session = session_manager.open_bytes(raw, title=title, file_path=None, dirty=False)
        return session.to_summary()
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Failed to open uploaded PDF: {exc}",
        ) from exc


@router.post("/blank", response_model=DocumentSummary)
def create_blank_document(req: CreateBlankPdfRequest) -> DocumentSummary:
    session = session_manager.create_blank(req)
    return session.to_summary()


@router.get("/{doc_id}", response_model=DocumentSummary)
def get_document(doc_id: str) -> DocumentSummary:
    return _get_session_or_404(doc_id).to_summary()


@router.get("/{doc_id}/bytes")
def download_document_bytes(doc_id: str) -> Response:
    session = _get_session_or_404(doc_id)
    with session.lock:
        data = session.doc.tobytes(garbage=2, deflate=True)
    return Response(content=data, media_type="application/pdf")


@router.post("/{doc_id}/save", response_model=DocumentSummary)
def save_document(doc_id: str, req: SaveDocumentRequest) -> DocumentSummary:
    session = _get_session_or_404(doc_id)
    try:
        session.save(target_path=req.file_path, deflate=req.deflate, garbage=req.garbage)
        return session.to_summary()
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=f"Save failed: {exc}") from exc


@router.post("/{doc_id}/undo", response_model=DocumentSummary)
def undo_document(doc_id: str) -> DocumentSummary:
    session = _get_session_or_404(doc_id)
    session.undo()
    return session.to_summary()


@router.post("/{doc_id}/redo", response_model=DocumentSummary)
def redo_document(doc_id: str) -> DocumentSummary:
    session = _get_session_or_404(doc_id)
    session.redo()
    return session.to_summary()


@router.put("/{doc_id}/metadata", response_model=DocumentSummary)
def update_metadata(doc_id: str, req: UpdateMetadataRequest) -> DocumentSummary:
    session = _get_session_or_404(doc_id)
    with session.lock:
        session.push_undo()
        current = dict(session.doc.metadata or {})
        for field_name in ("title", "author", "subject", "keywords", "creator"):
            val = getattr(req, field_name)
            if val is not None:
                current[field_name] = val
        session.doc.set_metadata(current)
        session.mark_mutated()
        return session.to_summary()


@router.post("/{doc_id}/sanitize-metadata", response_model=DocumentSummary)
def sanitize_metadata(doc_id: str) -> DocumentSummary:
    session = _get_session_or_404(doc_id)
    with session.lock:
        session.push_undo()
        session.doc.set_metadata(
            {
                "title": "",
                "author": "",
                "subject": "",
                "keywords": "",
                "creator": "Vellum PDF",
                "producer": "Vellum PDF Engine",
            }
        )
        with contextlib.suppress(Exception):
            session.doc.del_xml_metadata()
        session.mark_mutated()
        return session.to_summary()


@router.delete("/{doc_id}")
def close_document(doc_id: str) -> dict[str, bool]:
    session_manager.close(doc_id)
    return {"closed": True}
