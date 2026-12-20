"""Tests for blank PDF templates, combine/merge, split, organize pages, image export/import, compress & encrypt."""

from __future__ import annotations

from pathlib import Path

import pymupdf
from PIL import Image

from vellum_engine.core import converter, pages
from vellum_engine.core.session import session_manager
from vellum_engine.schemas import (
    CompressPdfRequest,
    CreateBlankPdfRequest,
    DeletePagesRequest,
    DuplicatePageRequest,
    EncryptPdfRequest,
    ExportImagesRequest,
    ExportTextRequest,
    ImagesToPdfRequest,
    InsertBlankPageRequest,
    MergeFileSpec,
    MergePdfsRequest,
    PageNumbersRequest,
    ReorderPagesRequest,
    RotatePagesRequest,
    SplitPagesRequest,
    WatermarkRequest,
)


def test_create_blank_templates_and_organize_pages():
    for tmpl in ("blank", "ruled", "grid", "dot"):
        s = session_manager.create_blank(
            CreateBlankPdfRequest(title=f"doc_{tmpl}.pdf", page_count=2, template=tmpl)
        )
        assert s.doc.page_count == 2
        session_manager.close(s.doc_id)

    s = session_manager.create_blank(CreateBlankPdfRequest(title="org.pdf", page_count=3))
    pages.rotate_pages(s, RotatePagesRequest(page_indices=[0], angle=90))
    assert s.doc[0].rotation == 90

    pages.duplicate_page(s, DuplicatePageRequest(page_index=0))
    assert s.doc.page_count == 4

    pages.reorder_pages(s, ReorderPagesRequest(new_order=[3, 2, 1, 0]))
    pages.delete_pages(s, DeletePagesRequest(page_indices=[3]))
    assert s.doc.page_count == 3

    pages.insert_blank_page(s, InsertBlankPageRequest(after_index=0, template="grid"))
    assert s.doc.page_count == 4

    pages.add_watermark(s, WatermarkRequest(text="DRAFT COPY"))
    pages.add_page_numbers(s, PageNumbersRequest(position="bottom-center"))
    assert "Page 1 of 4" in s.doc[0].get_text("text").replace("\xa0", " ")


def test_merge_split_and_image_conversions(pii_pdf_path: Path, second_pdf_path: Path, tmp_path: Path):
    merged_out = tmp_path / "merged.pdf"
    merged_summary = pages.merge_pdfs(
        MergePdfsRequest(
            files=[
                MergeFileSpec(file_path=str(pii_pdf_path), page_range="1-2"),
                MergeFileSpec(file_path=str(second_pdf_path), page_range="1"),
            ],
            output_path=str(merged_out),
            open_in_workspace=True,
        )
    )
    assert merged_summary.page_count == 3
    assert merged_out.exists()

    merged_session = session_manager.get(merged_summary.doc_id)

    # Split page 3 into separate PDF
    split_summary = pages.split_pages(
        merged_session, SplitPagesRequest(page_indices=[2], title="Split.pdf")
    )
    assert split_summary.page_count == 1

    # Export to PNG & Multi-page TIFF
    img_dir = tmp_path / "exported_pngs"
    png_res = converter.export_pages_to_images(
        merged_session,
        ExportImagesRequest(output_dir=str(img_dir), format="png", dpi=120),
    )
    assert png_res.count == 3
    for f in png_res.files:
        assert Path(f).exists()

    tiff_res = converter.export_pages_to_images(
        merged_session,
        ExportImagesRequest(output_dir=str(tmp_path / "tiff"), format="tiff", dpi=100),
    )
    assert tiff_res.count == 1
    with Image.open(tiff_res.files[0]) as tiff_img:
        assert getattr(tiff_img, "n_frames", 1) == 3

    # Convert exported PNGs back into a new PDF!
    img_pdf = converter.images_to_pdf(
        ImagesToPdfRequest(
            image_paths=png_res.files,
            page_size="letter",
            margin_pt=18.0,
            title="FromImages.pdf",
        )
    )
    assert img_pdf.page_count == 3

    # Export Markdown & Compress & AES-256 Encrypt
    md_path = tmp_path / "out.md"
    converter.export_document_text(merged_session, ExportTextRequest(output_path=str(md_path), format="md"))
    assert "## Page 1" in md_path.read_text(encoding="utf-8")

    comp = converter.compress_document(merged_session, CompressPdfRequest())
    assert comp.compressed_bytes > 0

    enc_path = tmp_path / "protected.pdf"
    converter.encrypt_document(
        merged_session,
        EncryptPdfRequest(output_path=str(enc_path), user_password="SecretPassword123!"),
    )
    with pymupdf.open(str(enc_path)) as enc_doc:
        assert bool(enc_doc.needs_pass) is True
        assert enc_doc.authenticate("SecretPassword123!") > 0
