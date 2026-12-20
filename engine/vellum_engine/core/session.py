"""Document session store with copy-on-write Undo/Redo snapshots and atomic saving."""

from __future__ import annotations

import contextlib
import os
import tempfile
import threading
import uuid
from dataclasses import dataclass, field
from pathlib import Path

import pymupdf

from vellum_engine.config import config
from vellum_engine.schemas import (
    CreateBlankPdfRequest,
    DocumentSummary,
    MetadataModel,
    OutlineItem,
    PageInfo,
)

PAGE_SIZE_MAP: dict[str, tuple[float, float]] = {
    "letter": (612.0, 792.0),
    "a4": (595.276, 841.89),
    "legal": (612.0, 1008.0),
    "tabloid": (792.0, 1224.0),
}


def draw_page_template(page: pymupdf.Page, template: str) -> None:
    """Draw optional subtle lined/grid/dot paper background on a newly created blank page."""
    if template == "blank":
        return
    rect = page.rect
    shape = page.new_shape()
    stroke = (0.82, 0.86, 0.91)

    if template == "ruled":
        margin_x = 48.0
        top_y = 64.0
        step = 24.0
        y = top_y
        while y < rect.height - 48.0:
            shape.draw_line(pymupdf.Point(margin_x, y), pymupdf.Point(rect.width - margin_x, y))
            y += step
        shape.finish(color=stroke, width=0.6)
        # Subtle margin rule
        shape.draw_line(pymupdf.Point(margin_x + 18.0, 36.0), pymupdf.Point(margin_x + 18.0, rect.height - 36.0))
        shape.finish(color=(0.94, 0.78, 0.78), width=0.7)
        shape.commit()
    elif template == "grid":
        step = 20.0
        x = step
        while x < rect.width:
            shape.draw_line(pymupdf.Point(x, 0), pymupdf.Point(x, rect.height))
            x += step
        y = step
        while y < rect.height:
            shape.draw_line(pymupdf.Point(0, y), pymupdf.Point(rect.width, y))
            y += step
        shape.finish(color=(0.88, 0.91, 0.94), width=0.45)
        shape.commit()
    elif template == "dot":
        step = 20.0
        y = step
        while y < rect.height:
            x = step
            while x < rect.width:
                shape.draw_circle(pymupdf.Point(x, y), 0.9)
                x += step
            y += step
        shape.finish(color=(0.76, 0.80, 0.86), fill=(0.76, 0.80, 0.86), width=0.2)
        shape.commit()


@dataclass
class DocumentSession:
    doc_id: str
    doc: pymupdf.Document
    title: str
    file_path: str | None = None
    dirty: bool = False
    version: int = 1
    undo_stack: list[bytes] = field(default_factory=list)
    redo_stack: list[bytes] = field(default_factory=list)
    lock: threading.RLock = field(default_factory=threading.RLock)

    def snapshot_bytes(self) -> bytes:
        return self.doc.tobytes(garbage=0, deflate=True)

    def push_undo(self) -> None:
        """Capture current document state onto undo stack before mutating."""
        with self.lock:
            snap = self.snapshot_bytes()
            self.undo_stack.append(snap)
            if len(self.undo_stack) > config.max_undo_steps:
                self.undo_stack.pop(0)
            self.redo_stack.clear()

    def mark_mutated(self) -> None:
        with self.lock:
            self.dirty = True
            self.version += 1

    def undo(self) -> bool:
        with self.lock:
            if not self.undo_stack:
                return False
            current = self.snapshot_bytes()
            self.redo_stack.append(current)
            prev_bytes = self.undo_stack.pop()
            self._reload_from_bytes(prev_bytes)
            self.dirty = True
            self.version += 1
            return True

    def redo(self) -> bool:
        with self.lock:
            if not self.redo_stack:
                return False
            current = self.snapshot_bytes()
            self.undo_stack.append(current)
            next_bytes = self.redo_stack.pop()
            self._reload_from_bytes(next_bytes)
            self.dirty = True
            self.version += 1
            return True

    def _reload_from_bytes(self, data: bytes) -> None:
        old_doc = self.doc
        self.doc = pymupdf.open(stream=data, filetype="pdf")
        with contextlib.suppress(Exception):
            old_doc.close()

    def save(self, target_path: str | None = None, deflate: bool = True, garbage: int = 3) -> str:
        with self.lock:
            dest = target_path or self.file_path
            if not dest:
                raise ValueError("No target file path specified for saving.")
            dest_path = Path(dest).expanduser().resolve()
            dest_path.parent.mkdir(parents=True, exist_ok=True)

            # Write atomically via temp file in same directory to avoid corruption or Windows file lock errors
            fd, tmp_name = tempfile.mkstemp(prefix=".vellum_save_", suffix=".pdf", dir=str(dest_path.parent))
            os.close(fd)
            tmp_path = Path(tmp_name)
            try:
                self.doc.save(str(tmp_path), garbage=garbage, deflate=deflate, clean=True)
                # Close original file handle if we are overwriting the open file
                saved_bytes = tmp_path.read_bytes()
                self._reload_from_bytes(saved_bytes)
                os.replace(str(tmp_path), str(dest_path))
            except Exception:
                if tmp_path.exists():
                    with contextlib.suppress(OSError):
                        tmp_path.unlink()
                raise

            self.file_path = str(dest_path)
            self.title = dest_path.name
            self.dirty = False
            self.version += 1
            return str(dest_path)

    def to_summary(self) -> DocumentSummary:
        with self.lock:
            pages = [
                PageInfo(
                    index=i,
                    width=round(page.rect.width, 2),
                    height=round(page.rect.height, 2),
                    rotation=page.rotation,
                )
                for i, page in enumerate(self.doc)
            ]
            toc = self.doc.get_toc(simple=True) or []
            outline = [
                OutlineItem(level=int(lvl), title=str(title), page_index=max(0, int(pno) - 1))
                for lvl, title, pno in toc
            ]
            raw_meta = self.doc.metadata or {}
            metadata = MetadataModel(
                title=raw_meta.get("title") or "",
                author=raw_meta.get("author") or "",
                subject=raw_meta.get("subject") or "",
                keywords=raw_meta.get("keywords") or "",
                creator=raw_meta.get("creator") or "",
                producer=raw_meta.get("producer") or "",
                creation_date=raw_meta.get("creationDate") or "",
                mod_date=raw_meta.get("modDate") or "",
            )
            size_bytes = 0
            if self.file_path and Path(self.file_path).exists():
                try:
                    size_bytes = Path(self.file_path).stat().st_size
                except OSError:
                    size_bytes = 0

            return DocumentSummary(
                doc_id=self.doc_id,
                title=self.title,
                file_path=self.file_path,
                page_count=self.doc.page_count,
                pages=pages,
                outline=outline,
                metadata=metadata,
                dirty=self.dirty,
                version=self.version,
                can_undo=len(self.undo_stack) > 0,
                can_redo=len(self.redo_stack) > 0,
                is_encrypted=bool(self.doc.is_encrypted),
                file_size_bytes=size_bytes,
            )

    def close(self) -> None:
        with self.lock:
            with contextlib.suppress(Exception):
                self.doc.close()
            self.undo_stack.clear()
            self.redo_stack.clear()


class SessionManager:
    """Thread-safe registry of open PDF document sessions."""

    def __init__(self) -> None:
        self._sessions: dict[str, DocumentSession] = {}
        self._lock = threading.RLock()

    def open_file(self, file_path: str, password: str | None = None) -> DocumentSession:
        resolved = Path(file_path).expanduser().resolve()
        if not resolved.exists() or not resolved.is_file():
            raise FileNotFoundError(f"PDF file not found: {resolved}")

        # Load bytes into memory so Windows never keeps the original file locked on disk!
        raw_bytes = resolved.read_bytes()
        doc = pymupdf.open(stream=raw_bytes, filetype="pdf")
        if doc.needs_pass:
            if not password:
                doc.close()
                raise PermissionError("PASSWORD_REQUIRED")
            if not doc.authenticate(password):
                doc.close()
                raise PermissionError("INVALID_PASSWORD")

        doc_id = uuid.uuid4().hex
        session = DocumentSession(
            doc_id=doc_id,
            doc=doc,
            title=resolved.name,
            file_path=str(resolved),
            dirty=False,
        )
        with self._lock:
            self._sessions[doc_id] = session
        return session

    def open_bytes(
        self,
        data: bytes,
        title: str = "Untitled.pdf",
        file_path: str | None = None,
        dirty: bool = True,
    ) -> DocumentSession:
        doc = pymupdf.open(stream=data, filetype="pdf")
        doc_id = uuid.uuid4().hex
        session = DocumentSession(
            doc_id=doc_id,
            doc=doc,
            title=title,
            file_path=file_path,
            dirty=dirty,
        )
        with self._lock:
            self._sessions[doc_id] = session
        return session

    def create_blank(self, req: CreateBlankPdfRequest) -> DocumentSession:
        if req.page_size == "custom":
            w, h = req.custom_width_pt, req.custom_height_pt
        else:
            w, h = PAGE_SIZE_MAP[req.page_size]
        if req.orientation == "landscape":
            w, h = max(w, h), min(w, h)
        else:
            w, h = min(w, h), max(w, h)

        doc = pymupdf.open()
        for _ in range(req.page_count):
            page = doc.new_page(width=w, height=h)
            draw_page_template(page, req.template)

        doc.set_metadata({"creator": "Vellum PDF", "producer": "Vellum PDF Engine"})
        doc_id = uuid.uuid4().hex
        title = req.title if req.title.lower().endswith(".pdf") else f"{req.title}.pdf"
        session = DocumentSession(
            doc_id=doc_id,
            doc=doc,
            title=title,
            file_path=None,
            dirty=True,
        )
        with self._lock:
            self._sessions[doc_id] = session
        return session

    def get(self, doc_id: str) -> DocumentSession:
        with self._lock:
            session = self._sessions.get(doc_id)
            if not session:
                raise KeyError(f"Document session not found: {doc_id}")
            return session

    def list_all(self) -> list[DocumentSummary]:
        with self._lock:
            return [s.to_summary() for s in self._sessions.values()]

    def close(self, doc_id: str) -> None:
        with self._lock:
            session = self._sessions.pop(doc_id, None)
            if session:
                session.close()

    def close_all(self) -> None:
        with self._lock:
            for session in list(self._sessions.values()):
                session.close()
            self._sessions.clear()


session_manager = SessionManager()
