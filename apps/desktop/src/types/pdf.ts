export interface RectModel {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface PointModel {
  x: number;
  y: number;
}

export interface PageInfo {
  index: number;
  width: number;
  height: number;
  rotation: number;
}

export interface OutlineItem {
  level: number;
  title: string;
  page_index: number;
}

export interface MetadataModel {
  title: string;
  author: string;
  subject: string;
  keywords: string;
  creator: string;
  producer: string;
  creation_date: string;
  mod_date: string;
}

export interface DocumentSummary {
  doc_id: string;
  title: string;
  file_path: string | null;
  page_count: number;
  pages: PageInfo[];
  outline: OutlineItem[];
  metadata: MetadataModel;
  dirty: boolean;
  version: number;
  can_undo: boolean;
  can_redo: boolean;
  is_encrypted: boolean;
  file_size_bytes: number;
}

export interface TextSpanGeometry {
  text: string;
  bbox: RectModel;
  font_size: number;
  font_family: string;
}

export interface PageTextLayer {
  page_index: number;
  width: number;
  height: number;
  spans: TextSpanGeometry[];
}

export interface SearchResultMatch {
  page_index: number;
  rect: RectModel;
  snippet: string;
}

export interface SearchResponse {
  query: string;
  total_matches: number;
  matches: SearchResultMatch[];
}

export interface EditableTextBlock {
  block_id: string;
  page_index: number;
  bbox: RectModel;
  text: string;
  font_family: string;
  font_size: number;
  bold: boolean;
  italic: boolean;
  color: string;
  background_color: string;
  line_count: number;
  align: 'left' | 'center' | 'right';
  origin_y: number | null;
  line_height: number | null;
  prefer_base14: boolean;
}

export interface EditableImageItem {
  image_id: string;
  xref: number;
  page_index: number;
  bbox: RectModel;
  natural_width: number;
  natural_height: number;
}

export interface PageEditData {
  page_index: number;
  width: number;
  height: number;
  text_blocks: EditableTextBlock[];
  images: EditableImageItem[];
}

export type AnnotationType =
  | 'highlight'
  | 'underline'
  | 'strikeout'
  | 'note'
  | 'freetext'
  | 'rectangle'
  | 'ellipse'
  | 'line'
  | 'arrow'
  | 'ink'
  | 'stamp'
  | 'signature';

export interface CommentReply {
  id: string;
  author: string;
  text: string;
  created_at: string;
}

export interface AnnotationItem {
  annot_id: string;
  page_index: number;
  type: string;
  rect: RectModel;
  color: string;
  opacity: number;
  author: string;
  content: string;
  subject: string;
  created_at: string;
  modified_at: string;
  stroke_width: number;
  replies: CommentReply[];
}

export type PiiCategory =
  | 'PERSON_NAME'
  | 'EMAIL'
  | 'PHONE'
  | 'SIN'
  | 'SSN'
  | 'ADDRESS'
  | 'POSTAL_CODE'
  | 'ID_NUMBER'
  | 'CREDIT_CARD'
  | 'DATE_OF_BIRTH'
  | 'BANK_ACCOUNT'
  | 'IP_ADDRESS'
  | 'CUSTOM';

export const ALL_PII_CATEGORIES: Array<{ id: PiiCategory; label: string; color: string }> = [
  { id: 'PERSON_NAME', label: 'Personal Names', color: '#f43f5e' },
  { id: 'SIN', label: 'Social Insurance (SIN)', color: '#dc2626' },
  { id: 'SSN', label: 'Social Security (SSN)', color: '#dc2626' },
  { id: 'ADDRESS', label: 'Street Addresses', color: '#ea580c' },
  { id: 'POSTAL_CODE', label: 'Postal / ZIP Codes', color: '#d97706' },
  { id: 'EMAIL', label: 'Email Addresses', color: '#2563eb' },
  { id: 'PHONE', label: 'Phone Numbers', color: '#0284c7' },
  { id: 'ID_NUMBER', label: 'ID / Passport / License', color: '#9333ea' },
  { id: 'DATE_OF_BIRTH', label: 'Dates of Birth', color: '#db2777' },
  { id: 'CREDIT_CARD', label: 'Credit / Debit Cards', color: '#b91c1c' },
  { id: 'BANK_ACCOUNT', label: 'Bank / IBAN Accounts', color: '#7c3aed' },
  { id: 'IP_ADDRESS', label: 'IP Addresses', color: '#0d9488' },
];

export interface PiiMatch {
  match_id: string;
  page_index: number;
  category: PiiCategory;
  text: string;
  masked_preview: string;
  confidence: number;
  source: string;
  rects: RectModel[];
}

export interface PiiScanResponse {
  total_matches: number;
  counts_by_category: Record<string, number>;
  ner_engine: string;
  ocr_pages_scanned: number[];
  matches: PiiMatch[];
}

export interface RedactionResult {
  redacted_count: number;
  pages_affected: number[];
  counts_by_category: Record<string, number>;
  metadata_sanitized: boolean;
  verified_unsearchable: boolean;
  remaining_leaks: string[];
  document: DocumentSummary;
}

export interface SavedSignature {
  id: string;
  label: string;
  dataUrl: string;
  createdAt: string;
}

export interface RecentFileEntry {
  path: string;
  name: string;
  openedAt: string;
}

export type ToolId =
  | 'select'
  | 'hand'
  | 'edit'
  | 'add-text'
  | 'pen'
  | 'highlight'
  | 'underline'
  | 'strikeout'
  | 'note'
  | 'freetext'
  | 'rectangle'
  | 'ellipse'
  | 'line'
  | 'arrow'
  | 'stamp'
  | 'signature'
  | 'redact-box';

export type ViewMode = 'continuous' | 'single' | 'spread';
export type LeftTab = 'thumbnails' | 'outline' | 'info';
export type RightTab = 'comments' | 'redaction' | 'tools';

export interface EngineConnectionInfo {
  baseUrl: string;
  token: string;
  port: number;
  status: 'ready' | 'starting' | 'error';
  error?: string;
}

declare global {
  interface Window {
    vellumDesktop?: {
      getEngineInfo: () => Promise<EngineConnectionInfo>;
      openPdfDialog: (multi?: boolean) => Promise<string[]>;
      openImagesDialog: () => Promise<string[]>;
      savePdfDialog: (defaultName?: string) => Promise<string | null>;
      saveTextDialog: (defaultName?: string, format?: 'txt' | 'md') => Promise<string | null>;
      selectFolderDialog: () => Promise<string | null>;
      readImageAsDataUrl: (filePath: string) => Promise<string>;
      openPathInExplorer: (targetPath: string) => Promise<void>;
      printPdfUrl: (pdfUrl: string) => Promise<boolean>;
      getDroppedFilePath: (file: File) => string;
      getRecentFiles: () => Promise<RecentFileEntry[]>;
      addRecentFile: (filePath: string) => Promise<RecentFileEntry[]>;
      clearRecentFiles: () => Promise<RecentFileEntry[]>;
      getSavedSignatures: () => Promise<SavedSignature[]>;
      saveSignatures: (items: SavedSignature[]) => Promise<SavedSignature[]>;
      windowMinimize: () => Promise<void>;
      windowMaximizeToggle: () => Promise<void>;
      windowClose: () => Promise<void>;
      isWindowMaximized: () => Promise<boolean>;
      onWindowStateChange: (callback: (maximized: boolean) => void) => () => void;
      consumePendingLaunchFile: () => Promise<string | null>;
      onOpenFileFromOS: (callback: (filePath: string) => void) => () => void;
      writeClipboardText: (text: string) => Promise<void>;
      readClipboardText: () => Promise<string>;
      editCut: () => Promise<void>;
      editCopy: () => Promise<void>;
      editPaste: () => Promise<void>;
      editSelectAll: () => Promise<void>;
      getThemeState: () => Promise<{
        preference: 'system' | 'light' | 'dark';
        effectiveTheme: 'light' | 'dark';
      }>;
      setThemePreference: (pref: 'system' | 'light' | 'dark') => Promise<{
        preference: 'system' | 'light' | 'dark';
        effectiveTheme: 'light' | 'dark';
      }>;
      onSystemThemeChange: (callback: (effectiveTheme: 'light' | 'dark') => void) => () => void;
    };
  }
}
