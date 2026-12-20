"""Pydantic v2 request and response schemas for Vellum PDF Engine."""

from __future__ import annotations

from enum import StrEnum
from typing import Literal

from pydantic import BaseModel, Field


class RectModel(BaseModel):
    x0: float
    y0: float
    x1: float
    y1: float

    @property
    def width(self) -> float:
        return max(0.0, self.x1 - self.x0)

    @property
    def height(self) -> float:
        return max(0.0, self.y1 - self.y0)


class PointModel(BaseModel):
    x: float
    y: float


class PageInfo(BaseModel):
    index: int
    width: float
    height: float
    rotation: int


class OutlineItem(BaseModel):
    level: int
    title: str
    page_index: int


class MetadataModel(BaseModel):
    title: str = ""
    author: str = ""
    subject: str = ""
    keywords: str = ""
    creator: str = ""
    producer: str = ""
    creation_date: str = ""
    mod_date: str = ""


class DocumentSummary(BaseModel):
    doc_id: str
    title: str
    file_path: str | None = None
    page_count: int
    pages: list[PageInfo]
    outline: list[OutlineItem] = Field(default_factory=list)
    metadata: MetadataModel
    dirty: bool = False
    version: int = 1
    can_undo: bool = False
    can_redo: bool = False
    is_encrypted: bool = False
    file_size_bytes: int = 0


class OpenDocumentRequest(BaseModel):
    file_path: str
    password: str | None = None


class CreateBlankPdfRequest(BaseModel):
    title: str = "Untitled.pdf"
    page_size: Literal["letter", "a4", "legal", "tabloid", "custom"] = "letter"
    orientation: Literal["portrait", "landscape"] = "portrait"
    custom_width_pt: float = 612.0
    custom_height_pt: float = 792.0
    page_count: int = Field(default=1, ge=1, le=200)
    template: Literal["blank", "ruled", "grid", "dot"] = "blank"


class SaveDocumentRequest(BaseModel):
    file_path: str | None = None
    deflate: bool = True
    garbage: int = Field(default=3, ge=0, le=4)


class UpdateMetadataRequest(BaseModel):
    title: str | None = None
    author: str | None = None
    subject: str | None = None
    keywords: str | None = None
    creator: str | None = None


# ---- Text Extraction & Search ----


class TextSpanGeometry(BaseModel):
    text: str
    bbox: RectModel
    font_size: float
    font_family: str = "Helvetica"


class PageTextLayer(BaseModel):
    page_index: int
    width: float
    height: float
    spans: list[TextSpanGeometry]


class SearchResultMatch(BaseModel):
    page_index: int
    rect: RectModel
    snippet: str


class SearchResponse(BaseModel):
    query: str
    total_matches: int
    matches: list[SearchResultMatch]


# ---- Inline Content Editor ----


class EditableTextBlock(BaseModel):
    block_id: str
    page_index: int
    bbox: RectModel
    text: str
    font_family: str
    font_size: float
    bold: bool = False
    italic: bool = False
    color: str = "#000000"
    background_color: str = "#ffffff"
    line_count: int = 1
    align: Literal["left", "center", "right"] = "left"
    origin_y: float | None = None
    line_height: float | None = None
    prefer_base14: bool = False


class EditableImageItem(BaseModel):
    image_id: str
    xref: int
    page_index: int
    bbox: RectModel
    natural_width: int
    natural_height: int


class PageEditData(BaseModel):
    page_index: int
    width: float
    height: float
    text_blocks: list[EditableTextBlock]
    images: list[EditableImageItem]


class UpdateTextBlockRequest(BaseModel):
    original_bbox: RectModel
    new_bbox: RectModel
    text: str
    original_text: str | None = None
    font_family: str = "Helvetica"
    font_size: float = Field(default=12.0, gt=2.0, le=240.0)
    bold: bool = False
    italic: bool = False
    color: str = "#000000"
    background_color: str | None = None
    align: Literal["left", "center", "right"] = "left"
    origin_y: float | None = None
    line_height: float | None = None
    original_line_count: int = 1
    prefer_base14: bool = False


class AddTextBlockRequest(BaseModel):
    bbox: RectModel
    text: str
    original_text: str | None = None
    font_family: str = "Helvetica"
    font_size: float = Field(default=14.0, gt=2.0, le=240.0)
    bold: bool = False
    italic: bool = False
    color: str = "#111827"
    align: Literal["left", "center", "right"] = "left"


class DeleteRegionRequest(BaseModel):
    bbox: RectModel
    background_color: str | None = None
    original_text: str | None = None


class InsertImageRequest(BaseModel):
    bbox: RectModel
    image_base64: str
    keep_aspect: bool = True


class MoveResizeImageRequest(BaseModel):
    xref: int
    original_bbox: RectModel
    new_bbox: RectModel
    delete_only: bool = False


class BatchMoveItemsRequest(BaseModel):
    text_updates: list[UpdateTextBlockRequest] = Field(default_factory=list)
    image_updates: list[MoveResizeImageRequest] = Field(default_factory=list)


class BatchDeleteItemsRequest(BaseModel):
    text_regions: list[DeleteRegionRequest] = Field(default_factory=list)
    image_xrefs: list[int] = Field(default_factory=list)


# ---- Annotations, Comments, Ink & Signatures ----


class AnnotationType(StrEnum):
    HIGHLIGHT = "highlight"
    UNDERLINE = "underline"
    STRIKEOUT = "strikeout"
    NOTE = "note"
    FREETEXT = "freetext"
    RECTANGLE = "rectangle"
    ELLIPSE = "ellipse"
    LINE = "line"
    ARROW = "arrow"
    INK = "ink"
    STAMP = "stamp"
    SIGNATURE = "signature"


class CommentReply(BaseModel):
    id: str
    author: str
    text: str
    created_at: str


class AnnotationItem(BaseModel):
    annot_id: str
    page_index: int
    type: str
    rect: RectModel
    color: str = "#facc15"
    opacity: float = 1.0
    author: str = "User"
    content: str = ""
    subject: str = ""
    created_at: str = ""
    modified_at: str = ""
    stroke_width: float = 2.0
    replies: list[CommentReply] = Field(default_factory=list)


class CreateAnnotationRequest(BaseModel):
    page_index: int
    type: AnnotationType
    rect: RectModel
    quads: list[RectModel] = Field(default_factory=list)
    points: list[PointModel] = Field(default_factory=list)
    color: str = "#facc15"
    fill_color: str | None = None
    opacity: float = Field(default=0.85, ge=0.05, le=1.0)
    stroke_width: float = Field(default=2.0, ge=0.5, le=40.0)
    author: str = "User"
    content: str = ""
    subject: str = ""
    font_size: float = 12.0
    stamp_text: str | None = None


class UpdateAnnotationRequest(BaseModel):
    page_index: int
    content: str | None = None
    color: str | None = None
    rect: RectModel | None = None
    author: str | None = None


class AddCommentReplyRequest(BaseModel):
    page_index: int
    author: str = "User"
    text: str


class CreateInkStrokeRequest(BaseModel):
    page_index: int
    strokes: list[list[PointModel]]
    color: str = "#111827"
    stroke_width: float = Field(default=2.5, ge=0.5, le=40.0)
    opacity: float = Field(default=1.0, ge=0.05, le=1.0)
    author: str = "User"


class PlaceSignatureRequest(BaseModel):
    page_index: int
    rect: RectModel
    image_base64: str
    signer_name: str = ""
    include_timestamp: bool = False


# ---- PII Detection & True Redaction ----


class PiiCategory(StrEnum):
    PERSON_NAME = "PERSON_NAME"
    EMAIL = "EMAIL"
    PHONE = "PHONE"
    SIN = "SIN"
    SSN = "SSN"
    ADDRESS = "ADDRESS"
    POSTAL_CODE = "POSTAL_CODE"
    ID_NUMBER = "ID_NUMBER"
    CREDIT_CARD = "CREDIT_CARD"
    DATE_OF_BIRTH = "DATE_OF_BIRTH"
    BANK_ACCOUNT = "BANK_ACCOUNT"
    IP_ADDRESS = "IP_ADDRESS"
    CUSTOM = "CUSTOM"


class PiiMatch(BaseModel):
    match_id: str
    page_index: int
    category: PiiCategory
    text: str
    masked_preview: str
    confidence: float
    source: str
    rects: list[RectModel]


class PiiScanRequest(BaseModel):
    categories: list[PiiCategory] | None = None
    page_indices: list[int] | None = None
    enable_ocr_fallback: bool = True
    custom_terms: list[str] = Field(default_factory=list)


class PiiScanResponse(BaseModel):
    total_matches: int
    counts_by_category: dict[str, int]
    ner_engine: str
    ocr_pages_scanned: list[int] = Field(default_factory=list)
    matches: list[PiiMatch]


class RedactionBox(BaseModel):
    page_index: int
    rect: RectModel
    label: str = ""


class ApplyRedactionsRequest(BaseModel):
    boxes: list[RedactionBox]
    fill_color: str = "#000000"
    sanitize_metadata: bool = True
    verify_texts: list[str] = Field(default_factory=list)


class AutoRedactPiiRequest(BaseModel):
    categories: list[PiiCategory] | None = None
    page_indices: list[int] | None = None
    enable_ocr_fallback: bool = True
    sanitize_metadata: bool = True
    custom_terms: list[str] = Field(default_factory=list)


class SearchAndRedactRequest(BaseModel):
    query: str
    case_sensitive: bool = False
    whole_word: bool = False
    sanitize_metadata: bool = False


class RedactionResult(BaseModel):
    redacted_count: int
    pages_affected: list[int]
    counts_by_category: dict[str, int] = Field(default_factory=dict)
    metadata_sanitized: bool = False
    verified_unsearchable: bool = True
    remaining_leaks: list[str] = Field(default_factory=list)
    document: DocumentSummary


# ---- Page Organization, Merge, Split, Watermarks & Conversion ----


class ReorderPagesRequest(BaseModel):
    new_order: list[int]


class RotatePagesRequest(BaseModel):
    page_indices: list[int]
    angle: Literal[90, 180, 270, -90]


class DeletePagesRequest(BaseModel):
    page_indices: list[int]


class DuplicatePageRequest(BaseModel):
    page_index: int


class InsertBlankPageRequest(BaseModel):
    after_index: int = -1
    page_size: Literal["same", "letter", "a4", "legal"] = "same"
    template: Literal["blank", "ruled", "grid", "dot"] = "blank"


class InsertPdfPagesRequest(BaseModel):
    source_path: str
    insert_at: int | None = None
    page_range: str | None = None


class MergeFileSpec(BaseModel):
    file_path: str
    page_range: str | None = None


class MergePdfsRequest(BaseModel):
    files: list[MergeFileSpec]
    output_path: str | None = None
    open_in_workspace: bool = True
    title: str = "Combined.pdf"


class SplitPagesRequest(BaseModel):
    page_indices: list[int]
    output_path: str | None = None
    open_in_workspace: bool = True
    title: str = "Extracted.pdf"


class WatermarkRequest(BaseModel):
    text: str
    opacity: float = Field(default=0.22, ge=0.05, le=1.0)
    font_size: float = Field(default=48.0, ge=10.0, le=140.0)
    color: str = "#64748b"
    angle: float = 45.0
    page_indices: list[int] | None = None


class PageNumbersRequest(BaseModel):
    position: Literal["bottom-center", "bottom-right", "bottom-left", "top-right", "top-center"] = "bottom-center"
    format_template: str = "Page {page} of {total}"
    start_number: int = 1
    font_size: float = 10.0
    color: str = "#475569"


class ExportImagesRequest(BaseModel):
    output_dir: str
    format: Literal["png", "jpeg", "webp", "tiff"] = "png"
    dpi: int = Field(default=200, ge=72, le=600)
    page_indices: list[int] | None = None
    prefix: str | None = None
    jpeg_quality: int = Field(default=92, ge=50, le=100)


class ExportImagesResponse(BaseModel):
    output_dir: str
    files: list[str]
    count: int


class ImagesToPdfRequest(BaseModel):
    image_paths: list[str]
    output_path: str | None = None
    page_size: Literal["fit", "letter", "a4"] = "fit"
    margin_pt: float = Field(default=0.0, ge=0.0, le=144.0)
    open_in_workspace: bool = True
    title: str = "Images.pdf"


class ExportTextRequest(BaseModel):
    output_path: str
    format: Literal["txt", "md"] = "txt"


class CompressPdfRequest(BaseModel):
    output_path: str | None = None
    downsample_images_dpi: int | None = Field(default=None, ge=72, le=300)
    jpeg_quality: int = Field(default=80, ge=40, le=95)


class CompressPdfResponse(BaseModel):
    original_bytes: int
    compressed_bytes: int
    saved_percent: float
    document: DocumentSummary


class EncryptPdfRequest(BaseModel):
    output_path: str
    user_password: str
    owner_password: str | None = None
    allow_print: bool = True
    allow_copy: bool = False
    allow_modify: bool = False


# ---- Offline OCR (Make Scanned PDFs Searchable & Highlightable) ----


class OcrRequest(BaseModel):
    page_indices: list[int] | None = None
    dpi: int = Field(default=200, ge=100, le=400)
    mode: Literal["auto", "scanned_only", "force_all"] = "auto"


class OcrResponse(BaseModel):
    pages_processed: list[int]
    pages_skipped: list[int]
    lines_recognized: int
    words_recognized: int
    engine: str = "rapidocr-onnxruntime"
    document: DocumentSummary
