"""Export PDF to PNG/JPEG/WebP/TIFF, Images to PDF, Text/Markdown export, Compress & Encrypt."""

from __future__ import annotations

import io
from pathlib import Path

import pymupdf
from PIL import Image

from vellum_engine.core.session import PAGE_SIZE_MAP, DocumentSession, session_manager
from vellum_engine.schemas import (
    CompressPdfRequest,
    CompressPdfResponse,
    DocumentSummary,
    EncryptPdfRequest,
    ExportImagesRequest,
    ExportImagesResponse,
    ExportTextRequest,
    ImagesToPdfRequest,
)


def export_pages_to_images(
    session: DocumentSession,
    req: ExportImagesRequest,
) -> ExportImagesResponse:
    """Export selected or all PDF pages to PNG, JPEG, WebP, or multi-page TIFF."""
    out_dir = Path(req.output_dir).expanduser().resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    stem = req.prefix or Path(session.title).stem or "document"
    scale = req.dpi / 72.0
    matrix = pymupdf.Matrix(scale, scale)

    written: list[str] = []
    with session.lock:
        targets = (
            [i for i in req.page_indices if 0 <= i < session.doc.page_count]
            if req.page_indices is not None
            else list(range(session.doc.page_count))
        )
        if not targets:
            raise ValueError("No valid pages selected for image export.")

        if req.format == "tiff":
            pil_pages: list[Image.Image] = []
            for p_idx in targets:
                pix = session.doc[p_idx].get_pixmap(matrix=matrix, alpha=False, annots=True)
                pil_pages.append(Image.frombytes("RGB", (pix.width, pix.height), pix.samples))
            out_file = out_dir / f"{stem}.tiff"
            pil_pages[0].save(
                str(out_file),
                format="TIFF",
                compression="tiff_deflate",
                save_all=True,
                append_images=pil_pages[1:],
                dpi=(req.dpi, req.dpi),
            )
            written.append(str(out_file))
        else:
            ext = "jpg" if req.format == "jpeg" else req.format
            for p_idx in targets:
                pix = session.doc[p_idx].get_pixmap(matrix=matrix, alpha=False, annots=True)
                out_file = out_dir / f"{stem}_page_{p_idx + 1:03d}.{ext}"
                img = Image.frombytes("RGB", (pix.width, pix.height), pix.samples)
                if req.format == "png":
                    img.save(str(out_file), format="PNG", dpi=(req.dpi, req.dpi))
                elif req.format == "jpeg":
                    img.save(
                        str(out_file),
                        format="JPEG",
                        quality=req.jpeg_quality,
                        optimize=True,
                        dpi=(req.dpi, req.dpi),
                    )
                elif req.format == "webp":
                    img.save(str(out_file), format="WEBP", quality=req.jpeg_quality)
                written.append(str(out_file))

    return ExportImagesResponse(output_dir=str(out_dir), files=written, count=len(written))


def images_to_pdf(req: ImagesToPdfRequest) -> DocumentSummary:
    """Convert one or more PNG/JPEG/WebP/BMP/TIFF images into a clean multi-page PDF."""
    if not req.image_paths:
        raise ValueError("At least one image file is required.")

    doc = pymupdf.open()
    try:
        for raw_path in req.image_paths:
            path = Path(raw_path).expanduser().resolve()
            if not path.exists():
                raise FileNotFoundError(f"Image not found: {path}")
            with Image.open(str(path)) as img:
                rgb_img = img.convert("RGB")
                iw, ih = rgb_img.size
                buf = io.BytesIO()
                rgb_img.save(buf, format="PNG")
                img_bytes = buf.getvalue()

            if req.page_size == "fit":
                # Assume 96 DPI -> 72 pt/in unless huge; clamp nicely
                w_pt = iw * 0.75
                h_pt = ih * 0.75
                page = doc.new_page(width=w_pt + 2 * req.margin_pt, height=h_pt + 2 * req.margin_pt)
                target_rect = pymupdf.Rect(
                    req.margin_pt, req.margin_pt, w_pt + req.margin_pt, h_pt + req.margin_pt
                )
            else:
                pw, ph = PAGE_SIZE_MAP[req.page_size]
                if iw > ih:
                    pw, ph = ph, pw
                page = doc.new_page(width=pw, height=ph)
                target_rect = pymupdf.Rect(
                    req.margin_pt, req.margin_pt, pw - req.margin_pt, ph - req.margin_pt
                )

            page.insert_image(target_rect, stream=img_bytes, keep_proportion=True)

        doc.set_metadata({"creator": "Vellum PDF", "producer": "Vellum PDF Engine"})
        pdf_bytes = doc.tobytes(garbage=3, deflate=True)

        saved_path: str | None = None
        if req.output_path:
            out = Path(req.output_path).expanduser().resolve()
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_bytes(pdf_bytes)
            saved_path = str(out)

        title = Path(saved_path).name if saved_path else (
            req.title if req.title.lower().endswith(".pdf") else f"{req.title}.pdf"
        )
        new_session = session_manager.open_bytes(
            pdf_bytes,
            title=title,
            file_path=saved_path,
            dirty=saved_path is None,
        )
        summary = new_session.to_summary()
        if not req.open_in_workspace:
            session_manager.close(new_session.doc_id)
        return summary
    finally:
        doc.close()


def export_document_text(session: DocumentSession, req: ExportTextRequest) -> str:
    """Export document contents to Plain Text (.txt) or Markdown (.md)."""
    out = Path(req.output_path).expanduser().resolve()
    out.parent.mkdir(parents=True, exist_ok=True)

    chunks: list[str] = []
    with session.lock:
        for idx, page in enumerate(session.doc):
            txt = (page.get_text("text") or "").strip()
            if req.format == "md":
                chunks.append(f"## Page {idx + 1}\n\n{txt}")
            else:
                chunks.append(f"--- Page {idx + 1} ---\n{txt}")

    out.write_text("\n\n".join(chunks), encoding="utf-8")
    return str(out)


def compress_document(session: DocumentSession, req: CompressPdfRequest) -> CompressPdfResponse:
    """Optimize PDF streams, deduplicate objects, and optionally downsample embedded images."""
    with session.lock:
        original_bytes = len(session.doc.tobytes(garbage=0, deflate=False))
        session.push_undo()

        if req.downsample_images_dpi:
            seen_xrefs: set[int] = set()
            for page in session.doc:
                for info in page.get_image_info(xrefs=True):
                    xref = int(info.get("xref", 0))
                    if xref <= 0 or xref in seen_xrefs:
                        continue
                    seen_xrefs.add(xref)
                    try:
                        img_data = session.doc.extract_image(xref)
                        if not img_data or not img_data.get("image"):
                            continue
                        pil_img = Image.open(io.BytesIO(img_data["image"])).convert("RGB")
                        bbox = info.get("bbox")
                        if not bbox:
                            continue
                        w_in = max(0.2, (bbox[2] - bbox[0]) / 72.0)
                        h_in = max(0.2, (bbox[3] - bbox[1]) / 72.0)
                        max_w = max(64, int(w_in * req.downsample_images_dpi))
                        max_h = max(64, int(h_in * req.downsample_images_dpi))
                        if pil_img.width > max_w or pil_img.height > max_h:
                            pil_img.thumbnail((max_w, max_h), Image.Resampling.LANCZOS)
                        buf = io.BytesIO()
                        pil_img.save(buf, format="JPEG", quality=req.jpeg_quality, optimize=True)
                        page.replace_image(xref, stream=buf.getvalue())
                    except Exception:
                        continue

        compressed_data = session.doc.tobytes(garbage=4, deflate=True, clean=True)
        compressed_bytes = len(compressed_data)
        session._reload_from_bytes(compressed_data)

        if req.output_path:
            out = Path(req.output_path).expanduser().resolve()
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_bytes(compressed_data)
            session.file_path = str(out)
            session.title = out.name
            session.dirty = False
            session.version += 1
        else:
            session.mark_mutated()

        saved_pct = (
            round(max(0.0, (1.0 - compressed_bytes / max(1, original_bytes)) * 100.0), 1)
        )
        return CompressPdfResponse(
            original_bytes=original_bytes,
            compressed_bytes=compressed_bytes,
            saved_percent=saved_pct,
            document=session.to_summary(),
        )


def encrypt_document(session: DocumentSession, req: EncryptPdfRequest) -> str:
    """Save an AES-256 password-encrypted copy of the open PDF."""
    out = Path(req.output_path).expanduser().resolve()
    out.parent.mkdir(parents=True, exist_ok=True)
    perms = int(pymupdf.PDF_PERM_ACCESSIBILITY)
    if req.allow_print:
        perms |= int(pymupdf.PDF_PERM_PRINT)
    if req.allow_copy:
        perms |= int(pymupdf.PDF_PERM_COPY)
    if req.allow_modify:
        perms |= int(pymupdf.PDF_PERM_MODIFY) | int(pymupdf.PDF_PERM_ANNOTATE)

    with session.lock:
        session.doc.save(
            str(out),
            encryption=pymupdf.PDF_ENCRYPT_AES_256,
            user_pw=req.user_password,
            owner_pw=req.owner_password or req.user_password,
            permissions=perms,
            garbage=3,
            deflate=True,
        )
    return str(out)
