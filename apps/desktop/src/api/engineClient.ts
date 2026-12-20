import type {
  AnnotationItem,
  AnnotationType,
  DocumentSummary,
  EngineConnectionInfo,
  PageEditData,
  PageTextLayer,
  PiiCategory,
  PiiScanResponse,
  PointModel,
  RectModel,
  RedactionResult,
  SearchResponse,
} from '@/types/pdf';

class VellumEngineClient {
  private baseUrl = 'http://127.0.0.1:18421';
  private token = '';

  configure(info: EngineConnectionInfo): void {
    if (info.baseUrl) {
      this.baseUrl = info.baseUrl.replace(/\/$/, '');
    }
    this.token = info.token || '';
  }

  getBaseUrl(): string {
    return this.baseUrl;
  }

  private headers(): Record<string, string> {
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (this.token) {
      h['X-Vellum-Token'] = this.token;
    }
    return h;
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: this.headers(),
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) {
      let detail = `Engine HTTP ${res.status}`;
      try {
        const err = (await res.json()) as { detail?: string };
        if (err.detail) detail = err.detail;
      } catch {
        // Ignore JSON decode error
      }
      throw new Error(detail);
    }
    return (await res.json()) as T;
  }

  // ---- Image & Binary URL Builders ----

  getPageRenderUrl(docId: string, pageIndex: number, zoom: number, dpr: number, version: number): string {
    const params = new URLSearchParams({
      zoom: zoom.toFixed(3),
      dpr: dpr.toFixed(2),
      v: String(version),
    });
    if (this.token) params.set('token', this.token);
    return `${this.baseUrl}/api/documents/${docId}/pages/${pageIndex}/render?${params.toString()}`;
  }

  getThumbnailUrl(docId: string, pageIndex: number, version: number, maxWidth = 180): string {
    const params = new URLSearchParams({
      max_width: String(maxWidth),
      v: String(version),
    });
    if (this.token) params.set('token', this.token);
    return `${this.baseUrl}/api/documents/${docId}/pages/${pageIndex}/thumbnail?${params.toString()}`;
  }

  getDocumentPdfUrl(docId: string, version: number): string {
    const params = new URLSearchParams({ v: String(version) });
    if (this.token) params.set('token', this.token);
    return `${this.baseUrl}/api/documents/${docId}/bytes?${params.toString()}`;
  }

  getEmbeddedImageUrl(docId: string, xref: number, version: number): string {
    const params = new URLSearchParams({ v: String(version) });
    if (this.token) params.set('token', this.token);
    return `${this.baseUrl}/api/documents/${docId}/edit/images/${xref}?${params.toString()}`;
  }

  // ---- Document Lifecycle ----

  health(): Promise<{ status: string; version: string; pymupdf: string; open_documents: number }> {
    return this.request('GET', '/health');
  }

  listDocuments(): Promise<DocumentSummary[]> {
    return this.request('GET', '/api/documents');
  }

  openDocument(filePath: string, password?: string): Promise<DocumentSummary> {
    return this.request('POST', '/api/documents/open', { file_path: filePath, password });
  }

  async uploadDocument(file: File): Promise<DocumentSummary> {
    const form = new FormData();
    form.append('file', file, file.name);
    const headers: Record<string, string> = {};
    if (this.token) headers['X-Vellum-Token'] = this.token;
    const res = await fetch(`${this.baseUrl}/api/documents/upload`, {
      method: 'POST',
      headers,
      body: form,
    });
    if (!res.ok) {
      let detail = `Engine HTTP ${res.status}`;
      try {
        const err = (await res.json()) as { detail?: string };
        if (err.detail) detail = err.detail;
      } catch {
        // Ignore parse error
      }
      throw new Error(detail);
    }
    return (await res.json()) as DocumentSummary;
  }

  createBlankDocument(payload: {
    title: string;
    page_size: 'letter' | 'a4' | 'legal' | 'tabloid' | 'custom';
    orientation: 'portrait' | 'landscape';
    custom_width_pt?: number;
    custom_height_pt?: number;
    page_count: number;
    template: 'blank' | 'ruled' | 'grid' | 'dot';
  }): Promise<DocumentSummary> {
    return this.request('POST', '/api/documents/blank', payload);
  }

  saveDocument(docId: string, filePath?: string): Promise<DocumentSummary> {
    return this.request('POST', `/api/documents/${docId}/save`, {
      file_path: filePath ?? null,
      deflate: true,
      garbage: 3,
    });
  }

  closeDocument(docId: string): Promise<{ closed: boolean }> {
    return this.request('DELETE', `/api/documents/${docId}`);
  }

  undo(docId: string): Promise<DocumentSummary> {
    return this.request('POST', `/api/documents/${docId}/undo`);
  }

  redo(docId: string): Promise<DocumentSummary> {
    return this.request('POST', `/api/documents/${docId}/redo`);
  }

  updateMetadata(
    docId: string,
    payload: { title?: string; author?: string; subject?: string; keywords?: string; creator?: string },
  ): Promise<DocumentSummary> {
    return this.request('PUT', `/api/documents/${docId}/metadata`, payload);
  }

  sanitizeMetadata(docId: string): Promise<DocumentSummary> {
    return this.request('POST', `/api/documents/${docId}/sanitize-metadata`);
  }

  // ---- Text, Search & Page Organization ----

  getTextLayer(docId: string, pageIndex: number): Promise<PageTextLayer> {
    return this.request('GET', `/api/documents/${docId}/pages/${pageIndex}/text-layer`);
  }

  search(docId: string, query: string, caseSensitive = false): Promise<SearchResponse> {
    const params = new URLSearchParams({ q: query, case_sensitive: String(caseSensitive) });
    return this.request('GET', `/api/documents/${docId}/search?${params.toString()}`);
  }

  reorderPages(docId: string, newOrder: number[]): Promise<DocumentSummary> {
    return this.request('POST', `/api/documents/${docId}/pages/reorder`, { new_order: newOrder });
  }

  rotatePages(docId: string, pageIndices: number[], angle: 90 | 180 | 270 | -90): Promise<DocumentSummary> {
    return this.request('POST', `/api/documents/${docId}/pages/rotate`, {
      page_indices: pageIndices,
      angle,
    });
  }

  deletePages(docId: string, pageIndices: number[]): Promise<DocumentSummary> {
    return this.request('POST', `/api/documents/${docId}/pages/delete`, { page_indices: pageIndices });
  }

  duplicatePage(docId: string, pageIndex: number): Promise<DocumentSummary> {
    return this.request('POST', `/api/documents/${docId}/pages/duplicate`, { page_index: pageIndex });
  }

  insertBlankPage(
    docId: string,
    afterIndex: number,
    template: 'blank' | 'ruled' | 'grid' | 'dot' = 'blank',
    pageSize: 'same' | 'letter' | 'a4' | 'legal' = 'same',
  ): Promise<DocumentSummary> {
    return this.request('POST', `/api/documents/${docId}/pages/insert-blank`, {
      after_index: afterIndex,
      template,
      page_size: pageSize,
    });
  }

  insertPdfPages(docId: string, sourcePath: string, insertAt?: number, pageRange?: string): Promise<DocumentSummary> {
    return this.request('POST', `/api/documents/${docId}/pages/insert-pdf`, {
      source_path: sourcePath,
      insert_at: insertAt ?? null,
      page_range: pageRange ?? null,
    });
  }

  splitPages(
    docId: string,
    pageIndices: number[],
    title = 'Extracted.pdf',
    outputPath?: string,
  ): Promise<DocumentSummary> {
    return this.request('POST', `/api/documents/${docId}/pages/split`, {
      page_indices: pageIndices,
      title,
      output_path: outputPath ?? null,
      open_in_workspace: true,
    });
  }

  addWatermark(
    docId: string,
    payload: { text: string; opacity?: number; font_size?: number; color?: string; angle?: number },
  ): Promise<DocumentSummary> {
    return this.request('POST', `/api/documents/${docId}/watermark`, payload);
  }

  addPageNumbers(
    docId: string,
    payload: {
      position?: 'bottom-center' | 'bottom-right' | 'bottom-left' | 'top-right' | 'top-center';
      format_template?: string;
      start_number?: number;
      font_size?: number;
      color?: string;
    },
  ): Promise<DocumentSummary> {
    return this.request('POST', `/api/documents/${docId}/page-numbers`, payload);
  }

  // ---- Inline Content Editing ----

  getEditableElements(docId: string, pageIndex: number): Promise<PageEditData> {
    return this.request('GET', `/api/documents/${docId}/edit/pages/${pageIndex}/elements`);
  }

  updateTextBlock(
    docId: string,
    pageIndex: number,
    payload: {
      original_bbox: RectModel;
      new_bbox: RectModel;
      text: string;
      original_text?: string;
      font_family: string;
      font_size: number;
      bold: boolean;
      italic: boolean;
      color: string;
      background_color?: string;
      align?: 'left' | 'center' | 'right';
      origin_y?: number | null;
      line_height?: number | null;
      original_line_count?: number;
      prefer_base14?: boolean;
    },
  ): Promise<DocumentSummary> {
    return this.request('POST', `/api/documents/${docId}/edit/pages/${pageIndex}/text/update`, payload);
  }

  addTextBlock(
    docId: string,
    pageIndex: number,
    payload: {
      bbox: RectModel;
      text: string;
      font_family: string;
      font_size: number;
      bold: boolean;
      italic: boolean;
      color: string;
      align?: 'left' | 'center' | 'right';
    },
  ): Promise<DocumentSummary> {
    return this.request('POST', `/api/documents/${docId}/edit/pages/${pageIndex}/text/add`, payload);
  }

  deleteRegion(
    docId: string,
    pageIndex: number,
    bbox: RectModel,
    backgroundColor?: string,
    originalText?: string,
  ): Promise<DocumentSummary> {
    return this.request('POST', `/api/documents/${docId}/edit/pages/${pageIndex}/delete-region`, {
      bbox,
      background_color: backgroundColor ?? null,
      original_text: originalText ?? null,
    });
  }

  insertImage(docId: string, pageIndex: number, bbox: RectModel, imageBase64: string): Promise<DocumentSummary> {
    return this.request('POST', `/api/documents/${docId}/edit/pages/${pageIndex}/image/insert`, {
      bbox,
      image_base64: imageBase64,
      keep_aspect: true,
    });
  }

  transformImage(
    docId: string,
    pageIndex: number,
    payload: { xref: number; original_bbox: RectModel; new_bbox: RectModel; delete_only?: boolean },
  ): Promise<DocumentSummary> {
    return this.request('POST', `/api/documents/${docId}/edit/pages/${pageIndex}/image/transform`, payload);
  }

  batchMoveItems(
    docId: string,
    pageIndex: number,
    payload: {
      text_updates: Array<{
        original_bbox: RectModel;
        new_bbox: RectModel;
        text: string;
        original_text?: string;
        font_family: string;
        font_size: number;
        bold: boolean;
        italic: boolean;
        color: string;
        background_color?: string;
        align?: 'left' | 'center' | 'right';
        origin_y?: number | null;
        line_height?: number | null;
        original_line_count?: number;
        prefer_base14?: boolean;
      }>;
      image_updates: Array<{
        xref: number;
        original_bbox: RectModel;
        new_bbox: RectModel;
        delete_only?: boolean;
      }>;
    },
  ): Promise<DocumentSummary> {
    return this.request('POST', `/api/documents/${docId}/edit/pages/${pageIndex}/batch-move`, payload);
  }

  batchDeleteItems(
    docId: string,
    pageIndex: number,
    payload: {
      text_regions: Array<{
        bbox: RectModel;
        background_color?: string | null;
        original_text?: string | null;
      }>;
      image_xrefs: number[];
    },
  ): Promise<DocumentSummary> {
    return this.request('POST', `/api/documents/${docId}/edit/pages/${pageIndex}/batch-delete`, payload);
  }

  // ---- Annotations, Comments, Pen & Signatures ----

  listAnnotations(docId: string, pageIndex?: number): Promise<AnnotationItem[]> {
    const q = pageIndex !== undefined ? `?page_index=${pageIndex}` : '';
    return this.request('GET', `/api/documents/${docId}/annotations${q}`);
  }

  createAnnotation(
    docId: string,
    payload: {
      page_index: number;
      type: AnnotationType;
      rect: RectModel;
      quads?: RectModel[];
      points?: PointModel[];
      color?: string;
      fill_color?: string | null;
      opacity?: number;
      stroke_width?: number;
      author?: string;
      content?: string;
      subject?: string;
      font_size?: number;
      stamp_text?: string;
    },
  ): Promise<{ annotation: AnnotationItem; document: DocumentSummary }> {
    return this.request('POST', `/api/documents/${docId}/annotations`, payload);
  }

  createInkStroke(
    docId: string,
    payload: {
      page_index: number;
      strokes: PointModel[][];
      color: string;
      stroke_width: number;
      opacity: number;
      author?: string;
    },
  ): Promise<{ annotation: AnnotationItem; document: DocumentSummary }> {
    return this.request('POST', `/api/documents/${docId}/annotations/ink`, payload);
  }

  updateAnnotation(
    docId: string,
    annotId: string,
    payload: { page_index: number; content?: string; color?: string; rect?: RectModel; author?: string },
  ): Promise<{ annotation: AnnotationItem; document: DocumentSummary }> {
    return this.request('PUT', `/api/documents/${docId}/annotations/${annotId}`, payload);
  }

  addCommentReply(
    docId: string,
    annotId: string,
    payload: { page_index: number; author: string; text: string },
  ): Promise<{ annotation: AnnotationItem; document: DocumentSummary }> {
    return this.request('POST', `/api/documents/${docId}/annotations/${annotId}/replies`, payload);
  }

  deleteAnnotation(docId: string, annotId: string, pageIndex: number): Promise<DocumentSummary> {
    return this.request('DELETE', `/api/documents/${docId}/annotations/${annotId}?page_index=${pageIndex}`);
  }

  placeSignature(
    docId: string,
    payload: {
      page_index: number;
      rect: RectModel;
      image_base64: string;
      signer_name?: string;
      include_timestamp?: boolean;
    },
  ): Promise<DocumentSummary> {
    return this.request('POST', `/api/documents/${docId}/annotations/signature`, payload);
  }

  // ---- PII Detection & True Redaction ----

  scanPii(
    docId: string,
    payload: {
      categories?: PiiCategory[];
      page_indices?: number[];
      enable_ocr_fallback?: boolean;
      custom_terms?: string[];
    } = {},
  ): Promise<PiiScanResponse> {
    return this.request('POST', `/api/documents/${docId}/redact/scan-pii`, payload);
  }

  autoRedactPii(
    docId: string,
    payload: {
      categories?: PiiCategory[];
      page_indices?: number[];
      enable_ocr_fallback?: boolean;
      sanitize_metadata?: boolean;
      custom_terms?: string[];
    } = {},
  ): Promise<RedactionResult> {
    return this.request('POST', `/api/documents/${docId}/redact/auto-pii`, payload);
  }

  applyRedactions(
    docId: string,
    payload: {
      boxes: Array<{ page_index: number; rect: RectModel; label?: string }>;
      fill_color?: string;
      sanitize_metadata?: boolean;
      verify_texts?: string[];
    },
  ): Promise<RedactionResult> {
    return this.request('POST', `/api/documents/${docId}/redact/apply`, payload);
  }

  searchAndRedact(
    docId: string,
    payload: { query: string; case_sensitive?: boolean; sanitize_metadata?: boolean },
  ): Promise<RedactionResult> {
    return this.request('POST', `/api/documents/${docId}/redact/search`, payload);
  }

  // ---- Merge & Conversion ----

  mergePdfs(payload: {
    files: Array<{ file_path: string; page_range?: string | null }>;
    output_path?: string | null;
    open_in_workspace?: boolean;
    title?: string;
  }): Promise<DocumentSummary> {
    return this.request('POST', '/api/convert/merge', payload);
  }

  imagesToPdf(payload: {
    image_paths: string[];
    output_path?: string | null;
    page_size: 'fit' | 'letter' | 'a4';
    margin_pt: number;
    open_in_workspace?: boolean;
    title?: string;
  }): Promise<DocumentSummary> {
    return this.request('POST', '/api/convert/images-to-pdf', payload);
  }

  exportImages(
    docId: string,
    payload: {
      output_dir: string;
      format: 'png' | 'jpeg' | 'webp' | 'tiff';
      dpi: number;
      page_indices?: number[];
      prefix?: string;
    },
  ): Promise<{ output_dir: string; files: string[]; count: number }> {
    return this.request('POST', `/api/convert/documents/${docId}/export-images`, payload);
  }

  exportText(docId: string, outputPath: string, format: 'txt' | 'md'): Promise<{ output_path: string }> {
    return this.request('POST', `/api/convert/documents/${docId}/export-text`, {
      output_path: outputPath,
      format,
    });
  }

  compressPdf(
    docId: string,
    payload: { downsample_images_dpi?: number | null; jpeg_quality?: number } = {},
  ): Promise<{
    original_bytes: number;
    compressed_bytes: number;
    saved_percent: number;
    document: DocumentSummary;
  }> {
    return this.request('POST', `/api/convert/documents/${docId}/compress`, payload);
  }

  encryptPdf(
    docId: string,
    payload: {
      output_path: string;
      user_password: string;
      owner_password?: string;
      allow_print?: boolean;
      allow_copy?: boolean;
      allow_modify?: boolean;
    },
  ): Promise<{ output_path: string }> {
    return this.request('POST', `/api/convert/documents/${docId}/encrypt`, payload);
  }

  // ---- Offline OCR (Make Scanned PDFs Searchable & Highlightable) ----

  runOcr(
    docId: string,
    payload: {
      page_indices?: number[];
      dpi?: number;
      mode?: 'auto' | 'scanned_only' | 'force_all';
    } = {},
  ): Promise<{
    pages_processed: number[];
    pages_skipped: number[];
    lines_recognized: number;
    words_recognized: number;
    engine: string;
    document: DocumentSummary;
  }> {
    return this.request('POST', `/api/documents/${docId}/ocr`, payload);
  }
}

export const engineClient = new VellumEngineClient();
