"""Tests for native PDF annotations, threaded comments, smooth ink pen, stamps, and signatures."""

from __future__ import annotations

from pathlib import Path

from vellum_engine.core import annotations
from vellum_engine.core.session import session_manager
from vellum_engine.schemas import (
    AddCommentReplyRequest,
    AnnotationType,
    CreateAnnotationRequest,
    CreateInkStrokeRequest,
    PlaceSignatureRequest,
    PointModel,
    RectModel,
    UpdateAnnotationRequest,
)


def test_full_annotation_and_comment_lifecycle(pii_pdf_path: Path, sample_png_base64: str):
    session = session_manager.open_file(str(pii_pdf_path))

    # Highlight
    hl, _ = annotations.create_annotation(
        session,
        CreateAnnotationRequest(
            page_index=0,
            type=AnnotationType.HIGHLIGHT,
            rect=RectModel(x0=72, y0=54, x1=260, y1=72),
            color="#facc15",
            author="Elias",
            content="Check header wording",
        ),
    )
    assert hl.type == "highlight"

    # Sticky Note + Threaded Reply + Update
    note, _ = annotations.create_annotation(
        session,
        CreateAnnotationRequest(
            page_index=0,
            type=AnnotationType.NOTE,
            rect=RectModel(x0=420, y0=110, x1=444, y1=134),
            color="#f59e0b",
            author="Elias",
            content="Need manager approval here",
        ),
    )
    updated, _ = annotations.update_annotation(
        session,
        note.annot_id,
        UpdateAnnotationRequest(page_index=0, content="Updated comment text"),
    )
    assert updated.content == "Updated comment text"

    replied, _ = annotations.add_comment_reply(
        session,
        note.annot_id,
        AddCommentReplyRequest(page_index=0, author="Reviewer", text="Approved!"),
    )
    assert len(replied.replies) == 1
    assert replied.replies[0].text == "Approved!"

    # Stamp & Shape & Freehand Ink Pen
    annotations.create_annotation(
        session,
        CreateAnnotationRequest(
            page_index=0,
            type=AnnotationType.STAMP,
            rect=RectModel(x0=360, y0=300, x1=520, y1=345),
            color="#dc2626",
            stamp_text="CONFIDENTIAL",
        ),
    )
    ink, _ = annotations.add_ink_strokes(
        session,
        CreateInkStrokeRequest(
            page_index=0,
            strokes=[[PointModel(x=100, y=500), PointModel(x=160, y=520), PointModel(x=240, y=495)]],
            color="#2563eb",
            stroke_width=3.0,
        ),
    )
    assert ink.type == "ink"

    # Signature with timestamp caption
    annotations.place_signature(
        session,
        PlaceSignatureRequest(
            page_index=0,
            rect=RectModel(x0=72, y0=600, x1=230, y1=655),
            image_base64=sample_png_base64,
            signer_name="Elias Abi Adal",
            include_timestamp=True,
        ),
    )
    assert "Signed by Elias Abi Adal" in session.doc[0].get_text("text").replace("\xa0", " ")

    all_annots = annotations.list_annotations(session)
    assert len(all_annots) == 4

    # Delete annotation cleanly
    annotations.delete_annotation(session, 0, hl.annot_id)
    assert len(annotations.list_annotations(session)) == 3
