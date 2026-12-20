"""Tests for Acrobat-grade inline text editing, adding text, deleting blocks, and image editing."""

from __future__ import annotations

from pathlib import Path

from vellum_engine.core import editor
from vellum_engine.core.session import session_manager
from vellum_engine.schemas import (
    AddTextBlockRequest,
    BatchDeleteItemsRequest,
    BatchMoveItemsRequest,
    CreateBlankPdfRequest,
    DeleteRegionRequest,
    InsertImageRequest,
    MoveResizeImageRequest,
    RectModel,
    UpdateTextBlockRequest,
)


def test_extract_and_inline_edit_existing_text_block(pii_pdf_path: Path):
    session = session_manager.open_file(str(pii_pdf_path))
    edit_data = editor.extract_page_edit_data(session, 0)

    assert len(edit_data.text_blocks) >= 1
    assert len(edit_data.images) == 1

    # Find block containing FY2026 notes
    target = next((b for b in edit_data.text_blocks if "FY2026" in b.text), None)
    assert target is not None

    summary = editor.update_text_block(
        session,
        0,
        UpdateTextBlockRequest(
            original_bbox=target.bbox,
            new_bbox=RectModel(
                x0=target.bbox.x0,
                y0=target.bbox.y0,
                x1=max(target.bbox.x1, target.bbox.x0 + 360),
                y1=target.bbox.y1 + 20,
            ),
            text="Updated inline text: Compliance certified for FY2027.",
            font_family="Arial",
            font_size=12.0,
            bold=True,
            color="#1e293b",
        ),
    )
    assert summary.dirty is True

    updated_text = session.doc[0].get_text("text")
    assert "FY2026" not in updated_text
    assert "FY2027" in updated_text


def test_blank_pdf_text_and_image_creation_and_delete(sample_png_base64: str):
    session = session_manager.create_blank(
        CreateBlankPdfRequest(title="Notes.pdf", page_size="letter", template="ruled")
    )
    editor.add_text_block(
        session,
        0,
        AddTextBlockRequest(
            bbox=RectModel(x0=72, y0=72, x1=420, y1=130),
            text="Project Kickoff Notes — Vellum PDF Studio",
            font_family="Helvetica",
            font_size=16.0,
            bold=True,
            color="#0f172a",
        ),
    )
    assert "Project Kickoff Notes" in session.doc[0].get_text("text").replace("\xa0", " ")

    editor.insert_image(
        session,
        0,
        InsertImageRequest(
            bbox=RectModel(x0=72, y0=200, x1=250, y1=280),
            image_base64=sample_png_base64,
        ),
    )
    data = editor.extract_page_edit_data(session, 0)
    assert len(data.images) == 1

    # Move & resize the inserted image
    img = data.images[0]
    editor.move_resize_image(
        session,
        0,
        MoveResizeImageRequest(
            xref=img.xref,
            original_bbox=img.bbox,
            new_bbox=RectModel(x0=140, y0=260, x1=360, y1=360),
        ),
    )
    data_after = editor.extract_page_edit_data(session, 0)
    assert len(data_after.images) == 1
    assert data_after.images[0].bbox.x0 > 130

    # Delete text region
    editor.delete_region(session, 0, DeleteRegionRequest(bbox=RectModel(x0=68, y0=68, x1=440, y1=140)))
    assert "Project Kickoff Notes" not in session.doc[0].get_text("text")


def test_two_column_form_preserves_indentation_and_baseline_on_inline_edit():
    """Editing the right column of a 2-column form must not merge or break column indentation."""
    import pymupdf

    doc = pymupdf.open()
    p = doc.new_page(width=612, height=792)
    p.insert_text((74.0, 237.0), "Academic Term:", fontsize=12.0, fontname="tibo")
    p.insert_text((363.7, 237.0), "May - June 2026", fontsize=12.0, fontname="tiro")
    p.insert_text((74.0, 255.0), "Primary Program:", fontsize=12.0, fontname="tibo")
    p.insert_text((363.7, 255.0), "Bachelor of Science", fontsize=12.0, fontname="tiro")

    session = session_manager.open_bytes(doc.tobytes(), title="two_col.pdf")
    data = editor.extract_page_edit_data(session, 0)

    term_val = next(b for b in data.text_blocks if b.text == "May - June 2026")
    assert abs(term_val.bbox.x0 - 363.7) < 1.0
    assert term_val.bold is False
    assert term_val.prefer_base14 is True

    editor.update_text_block(
        session,
        0,
        UpdateTextBlockRequest(
            original_bbox=term_val.bbox,
            new_bbox=term_val.bbox,
            text="May - June 2027",
            font_family=term_val.font_family,
            font_size=term_val.font_size,
            bold=term_val.bold,
            italic=term_val.italic,
            color=term_val.color,
            background_color=term_val.background_color,
            align=term_val.align,
            origin_y=term_val.origin_y,
            line_height=term_val.line_height,
            original_line_count=term_val.line_count,
            prefer_base14=term_val.prefer_base14,
        ),
    )

    after = editor.extract_page_edit_data(session, 0)
    updated_val = next(b for b in after.text_blocks if "May - June 2027" in b.text)
    label = next(b for b in after.text_blocks if "Academic Term:" in b.text)
    assert "Academic Term" not in updated_val.text
    assert abs(updated_val.bbox.x0 - 363.7) < 1.0
    assert abs(updated_val.bbox.y0 - term_val.bbox.y0) < 1.5
    assert abs(label.bbox.x0 - 74.0) < 1.0


def test_batch_move_batch_delete_and_image_preview(sample_png_base64: str):
    """Multi-selected text + images move & delete atomically in a single Undo step."""
    session = session_manager.create_blank(CreateBlankPdfRequest(title="batch.pdf"))
    editor.add_text_block(
        session,
        0,
        AddTextBlockRequest(
            bbox=RectModel(x0=72, y0=80, x1=260, y1=105),
            text="Block Alpha",
            font_family="Helvetica",
            font_size=12.0,
        ),
    )
    editor.add_text_block(
        session,
        0,
        AddTextBlockRequest(
            bbox=RectModel(x0=72, y0=130, x1=260, y1=155),
            text="Block Beta",
            font_family="Helvetica",
            font_size=12.0,
        ),
    )
    editor.insert_image(
        session,
        0,
        InsertImageRequest(bbox=RectModel(x0=72, y0=200, x1=220, y1=260), image_base64=sample_png_base64),
    )

    data = editor.extract_page_edit_data(session, 0)
    assert len(data.text_blocks) == 2
    assert len(data.images) == 1

    # Verify transparent PNG preview extraction works
    png_bytes = editor.get_embedded_image_png(session, data.images[0].xref)
    assert png_bytes[:8] == b"\x89PNG\r\n\x1a\n"

    # Batch move all 3 items right by +100pt, down by +40pt in ONE Undo step
    dx, dy = 100.0, 40.0
    editor.batch_move_items(
        session,
        0,
        BatchMoveItemsRequest(
            text_updates=[
                UpdateTextBlockRequest(
                    original_bbox=b.bbox,
                    new_bbox=RectModel(x0=b.bbox.x0 + dx, y0=b.bbox.y0 + dy, x1=b.bbox.x1 + dx, y1=b.bbox.y1 + dy),
                    text=b.text,
                    font_family=b.font_family,
                    font_size=b.font_size,
                    bold=b.bold,
                    italic=b.italic,
                    color=b.color,
                    background_color=b.background_color,
                    align=b.align,
                    origin_y=b.origin_y,
                    original_line_count=b.line_count,
                    prefer_base14=b.prefer_base14,
                )
                for b in data.text_blocks
            ],
            image_updates=[
                MoveResizeImageRequest(
                    xref=im.xref,
                    original_bbox=im.bbox,
                    new_bbox=RectModel(x0=im.bbox.x0 + dx, y0=im.bbox.y0 + dy, x1=im.bbox.x1 + dx, y1=im.bbox.y1 + dy),
                )
                for im in data.images
            ],
        ),
    )

    moved = editor.extract_page_edit_data(session, 0)
    assert all(b.bbox.x0 > 165 for b in moved.text_blocks)
    assert moved.images[0].bbox.x0 > 165

    # Single Undo restores all 3 items cleanly!
    assert session.undo() is True
    restored = editor.extract_page_edit_data(session, 0)
    assert all(b.bbox.x0 < 80 for b in restored.text_blocks)
    assert restored.images[0].bbox.x0 < 80

    # Batch delete all 3 items in one Undo step
    editor.batch_delete_items(
        session,
        0,
        BatchDeleteItemsRequest(
            text_regions=[DeleteRegionRequest(bbox=b.bbox) for b in restored.text_blocks],
            image_xrefs=[im.xref for im in restored.images],
        ),
    )
    empty = editor.extract_page_edit_data(session, 0)
    assert len(empty.text_blocks) == 0
    assert len(empty.images) == 0


def test_image_survives_repeated_moves_and_overlapping_text_edits(sample_png_base64: str):
    """Moving an image repeatedly (and editing text right next to/on top of it) must never lose the image."""
    session = session_manager.create_blank(CreateBlankPdfRequest(title="repeat_img.pdf"))
    editor.add_text_block(
        session,
        0,
        AddTextBlockRequest(
            bbox=RectModel(x0=100, y0=200, x1=260, y1=224),
            text="Adjacent Signature Label",
            font_family="Helvetica",
            font_size=12.0,
        ),
    )
    editor.insert_image(
        session,
        0,
        InsertImageRequest(bbox=RectModel(x0=80, y0=190, x1=220, y1=250), image_base64=sample_png_base64),
    )

    for step in range(5):
        data = editor.extract_page_edit_data(session, 0)
        assert len(data.images) == 1, f"Image disappeared on move #{step}!"
        im = data.images[0]
        editor.move_resize_image(
            session,
            0,
            MoveResizeImageRequest(
                xref=im.xref,
                original_bbox=im.bbox,
                new_bbox=RectModel(
                    x0=im.bbox.x0 + 20,
                    y0=im.bbox.y0 + 10,
                    x1=im.bbox.x1 + 20,
                    y1=im.bbox.y1 + 10,
                ),
            ),
        )

    # Also edit overlapping text and confirm image still exists intact!
    data_mid = editor.extract_page_edit_data(session, 0)
    assert len(data_mid.images) == 1
    blk = data_mid.text_blocks[0]
    editor.update_text_block(
        session,
        0,
        UpdateTextBlockRequest(
            original_bbox=blk.bbox,
            new_bbox=RectModel(x0=blk.bbox.x0 + 15, y0=blk.bbox.y0, x1=blk.bbox.x1 + 15, y1=blk.bbox.y1),
            text="Updated Adjacent Label",
            font_family=blk.font_family,
            font_size=blk.font_size,
            bold=blk.bold,
            italic=blk.italic,
            color=blk.color,
            background_color=blk.background_color,
            align=blk.align,
            origin_y=blk.origin_y,
            original_line_count=blk.line_count,
            prefer_base14=blk.prefer_base14,
        ),
    )
    final_data = editor.extract_page_edit_data(session, 0)
    assert len(final_data.images) == 1
    normalized = session.doc[0].get_text("text").replace("\xa0", " ").replace("\xad", "-")
    assert "Updated Adjacent Label" in normalized


def test_add_long_multi_paragraph_text_never_disappears_and_respects_boundary():
    """Long pasted text (>2500 chars) in a fixed-width boundary must wrap & appear cleanly (never vanish)."""
    session = session_manager.create_blank(CreateBlankPdfRequest(title="long_text.pdf"))
    long_text = (
        "This is a very long multi-sentence test paragraph simulating pasting a full prompt into "
        "a PDF text box with a defined horizontal boundary. "
    ) * 25  # ~3,500 chars

    editor.add_text_block(
        session,
        0,
        AddTextBlockRequest(
            bbox=RectModel(x0=72, y0=90, x1=332, y1=134),
            text=long_text,
            font_family="Arial",
            font_size=12.0,
        ),
    )

    extracted = session.doc[0].get_text("text").replace("\xa0", " ").replace("\xad", "-")
    assert "multi-sentence test paragraph" in extracted
    assert len(extracted.strip()) > 500
    # Verify horizontal boundary [x0=72, x1=332] is respected (allowing small glyph overhang tolerance)
    for w in session.doc[0].get_text("words"):
        assert w[2] <= 345.0, f"Word exceeded dragged boundary x1=332: {w}"


def test_dragging_text_over_existing_text_and_away_preserves_underlying_text():
    """Dragging a text block on top of background text and then dragging it away must NOT erase background text."""
    import pymupdf

    doc = pymupdf.open()
    p = doc.new_page(width=612, height=792)
    p.insert_text((74.0, 260.0), "Year of Study:", fontsize=12.0, fontname="tibo")
    p.insert_text((74.0, 278.0), "Total Credit Hours Completed:", fontsize=12.0, fontname="tibo")
    p.insert_text((74.0, 296.0), "Immigration Status:", fontsize=12.0, fontname="tibo")
    p.insert_text((74.0, 520.0), "Morgan Vance, BComm", fontsize=12.0, fontname="tiro")
    p.insert_text((74.0, 534.0), "Enrolment Services", fontsize=12.0, fontname="tiro")
    p.insert_text((74.0, 560.0), "19-Dec-26", fontsize=12.0, fontname="tiro")

    session = session_manager.open_bytes(doc.tobytes(), title="overlap_roundtrip.pdf")
    d0 = editor.extract_page_edit_data(session, 0)
    sig_blk0 = next(b for b in d0.text_blocks if "Morgan Vance" in b.text)
    date0 = next(b for b in d0.text_blocks if "19-Dec-26" in b.text)

    # 1. Drag Morgan Vance + Date UP right on top of Year of Study .. Immigration Status
    dy = -265.0
    editor.batch_move_items(
        session,
        0,
        BatchMoveItemsRequest(
            text_updates=[
                UpdateTextBlockRequest(
                    original_bbox=b.bbox,
                    new_bbox=RectModel(x0=b.bbox.x0, y0=b.bbox.y0 + dy, x1=b.bbox.x1, y1=b.bbox.y1 + dy),
                    text=b.text,
                    original_text=b.text,
                    font_family=b.font_family,
                    font_size=b.font_size,
                    bold=b.bold,
                    italic=b.italic,
                    color=b.color,
                    align=b.align,
                    origin_y=b.origin_y,
                    line_height=b.line_height,
                    original_line_count=b.line_count,
                    prefer_base14=b.prefer_base14,
                )
                for b in (sig_blk0, date0)
            ],
            image_updates=[],
        ),
    )

    # 2. Extract while overlaid — Morgan Vance & Date must stay distinct from bold background labels
    d1 = editor.extract_page_edit_data(session, 0)
    sig_blk1 = next(b for b in d1.text_blocks if "Morgan Vance" in b.text)
    date1 = next(b for b in d1.text_blocks if "19-Dec-26" in b.text)
    assert "Year of Study" not in sig_blk1.text

    # 3. Drag Morgan Vance + Date BACK DOWN off the background labels
    dy2 = 265.0
    editor.batch_move_items(
        session,
        0,
        BatchMoveItemsRequest(
            text_updates=[
                UpdateTextBlockRequest(
                    original_bbox=b.bbox,
                    new_bbox=RectModel(x0=b.bbox.x0, y0=b.bbox.y0 + dy2, x1=b.bbox.x1, y1=b.bbox.y1 + dy2),
                    text=b.text,
                    original_text=b.text,
                    font_family=b.font_family,
                    font_size=b.font_size,
                    bold=b.bold,
                    italic=b.italic,
                    color=b.color,
                    align=b.align,
                    origin_y=b.origin_y,
                    line_height=b.line_height,
                    original_line_count=b.line_count,
                    prefer_base14=b.prefer_base14,
                )
                for b in (sig_blk1, date1)
            ],
            image_updates=[],
        ),
    )

    # 4. ALL background labels AND moved blocks must survive 100% intact!
    final_txt = session.doc[0].get_text("text").replace("\xa0", " ").replace("\xad", "-")
    for expected in (
        "Year of Study:",
        "Total Credit Hours Completed:",
        "Immigration Status:",
        "Morgan Vance, BComm",
        "Enrolment Services",
        "19-Dec-26",
    ):
        assert expected in final_txt, f"Lost text after overlapping drag roundtrip: {expected!r}"


def test_chaotic_page_edge_group_drags_never_merge_duplicate_or_lose_bystanders(sample_png_base64: str):
    """Smashing a 3-item group (image + 5-line block + separate date) into page borders over bystanders."""
    import pymupdf

    doc = pymupdf.open()
    p = doc.new_page(width=612, height=792)
    p.insert_text((74.0, 260.0), "Year of Study:", fontsize=12.0, fontname="tibo")
    p.insert_text((363.7, 260.0), "Third Year", fontsize=12.0, fontname="tiro")
    p.insert_text((340.0, 536.0), "john doe", fontsize=12.0, fontname="tiro")
    p.insert_text((430.0, 536.0), "9025550148", fontsize=12.0, fontname="tiro")
    p.insert_text((74.0, 606.0), "______________________________", fontsize=12.0, fontname="tiro")
    p.insert_text((74.0, 620.0), "Morgan Vance, BComm", fontsize=12.0, fontname="tiro")
    p.insert_text((74.0, 633.3), "Director, Service Centre & Financial Aid & Awards", fontsize=12.0, fontname="tiro")
    p.insert_text((74.0, 646.6), "Enrolment Services", fontsize=12.0, fontname="tiro")
    p.insert_text((74.0, 659.9), "Northbridge University", fontsize=12.0, fontname="tiro")
    p.insert_text((74.0, 680.1), "19-Dec-26", fontsize=12.0, fontname="tiro")

    session = session_manager.open_bytes(doc.tobytes(), title="edge_chaos.pdf")
    editor.insert_image(
        session,
        0,
        InsertImageRequest(bbox=RectModel(x0=72, y0=540, x1=222, y1=598), image_base64=sample_png_base64),
    )

    d = editor.extract_page_edit_data(session, 0)
    sig_xref = d.images[0].xref
    moves = [(400.0, 0.0), (0.0, -320.0), (-400.0, 0.0), (400.0, 250.0), (-300.0, 80.0)]

    for dx, dy in moves:
        signer = next(b for b in d.text_blocks if "Morgan Vance" in b.text)
        date = next(b for b in d.text_blocks if b.text.strip() == "19-Dec-26")
        sig = next(im for im in d.images if im.xref == sig_xref)

        gx0 = min(signer.bbox.x0, date.bbox.x0, sig.bbox.x0)
        gy0 = min(signer.bbox.y0, date.bbox.y0, sig.bbox.y0)
        gx1 = max(signer.bbox.x1, date.bbox.x1, sig.bbox.x1)
        gy1 = max(signer.bbox.y1, date.bbox.y1, sig.bbox.y1)
        cdx = max(min(0.0, 6.0 - gx0), min(max(0.0, 606.0 - gx1), dx))
        cdy = max(min(0.0, 6.0 - gy0), min(max(0.0, 786.0 - gy1), dy))

        def _shift(r: RectModel, sdx: float = cdx, sdy: float = cdy) -> RectModel:
            w, h = r.x1 - r.x0, r.y1 - r.y0
            nx0 = max(6.0, min(606.0 - w, r.x0 + sdx))
            ny0 = max(6.0, min(786.0 - h, r.y0 + sdy))
            return RectModel(x0=nx0, y0=ny0, x1=nx0 + w, y1=ny0 + h)

        editor.batch_move_items(
            session,
            0,
            BatchMoveItemsRequest(
                text_updates=[
                    UpdateTextBlockRequest(
                        original_bbox=b.bbox,
                        new_bbox=_shift(b.bbox),
                        text=b.text,
                        original_text=b.text,
                        font_family=b.font_family,
                        font_size=b.font_size,
                        bold=b.bold,
                        italic=b.italic,
                        color=b.color,
                        align=b.align,
                        origin_y=b.origin_y,
                        line_height=b.line_height,
                        original_line_count=b.line_count,
                        prefer_base14=b.prefer_base14,
                    )
                    for b in (signer, date)
                ],
                image_updates=[
                    MoveResizeImageRequest(xref=sig.xref, original_bbox=sig.bbox, new_bbox=_shift(sig.bbox))
                ],
            ),
        )
        d = editor.extract_page_edit_data(session, 0)
        assert len(d.images) == 1
        signer_after = [b for b in d.text_blocks if "Morgan Vance" in b.text]
        date_after = [b for b in d.text_blocks if b.text.strip() == "19-Dec-26"]
        assert len(signer_after) == 1 and signer_after[0].line_count == 5
        assert len(date_after) == 1 and date_after[0].line_count == 1
        for marker in ("Year of Study:", "Third Year", "john doe", "9025550148"):
            assert len(session.doc[0].search_for(marker)) == 1




