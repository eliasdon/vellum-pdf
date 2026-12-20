import { create } from 'zustand';
import { engineClient } from '@/api/engineClient';
import {
  ALL_PII_CATEGORIES,
  type AnnotationItem,
  type DocumentSummary,
  type EngineConnectionInfo,
  type LeftTab,
  type PiiCategory,
  type PiiMatch,
  type RecentFileEntry,
  type RightTab,
  type SavedSignature,
  type SearchResultMatch,
  type ToolId,
  type ViewMode,
} from '@/types/pdf';

export interface ToastMessage {
  id: string;
  kind: 'info' | 'success' | 'warning' | 'error';
  title: string;
  detail?: string;
}

export type ActiveModal =
  | null
  | 'new-blank'
  | 'combine'
  | 'export-images'
  | 'images-to-pdf'
  | 'signature'
  | 'organizer'
  | 'security-tools'
  | 'ocr'
  | 'command-palette';

export interface ToolOptions {
  penColor: string;
  penWidth: number;
  penOpacity: number;
  annotColor: string;
  annotOpacity: number;
  annotStrokeWidth: number;
  authorName: string;
  stampText: string;
  stampColor: string;
  fontFamily: string;
  fontSize: number;
  fontBold: boolean;
  fontItalic: boolean;
  fontColor: string;
  textAlign: 'left' | 'center' | 'right';
}

interface AppState {
  // Engine & Theme
  engineInfo: EngineConnectionInfo;
  theme: 'dark' | 'light';
  themePreference: 'system' | 'light' | 'dark';
  isMaximized: boolean;

  // Multi-tab Open Documents
  documents: DocumentSummary[];
  activeDocId: string | null;
  currentPage: number;
  scrollTargetPage: { page: number; nonce: number } | null;

  // View State
  zoom: number;
  viewMode: ViewMode;
  leftSidebarOpen: boolean;
  leftTab: LeftTab;
  rightSidebarOpen: boolean;
  rightTab: RightTab;

  // Active Tool & Tool Options
  activeTool: ToolId;
  toolOptions: ToolOptions;

  // Annotations & Comments for Active Doc
  annotations: AnnotationItem[];
  selectedAnnotId: string | null;

  // Search State
  findBarOpen: boolean;
  searchQuery: string;
  searchMatches: SearchResultMatch[];
  activeSearchIndex: number;

  // PII Redaction Studio State
  piiScanning: boolean;
  piiRedacting: boolean;
  piiMatches: PiiMatch[];
  piiSelectedIds: string[];
  piiDismissedKeys: string[];
  piiCategories: PiiCategory[];
  piiCustomTerms: string;
  piiSanitizeMetadata: boolean;
  piiEnableOcr: boolean;
  piiNerEngine: string;

  // Signatures & Recents
  recentFiles: RecentFileEntry[];
  savedSignatures: SavedSignature[];
  activeSignature: SavedSignature | null;
  signatureIncludeTimestamp: boolean;
  signatureSignerName: string;

  // Modals & Notifications
  activeModal: ActiveModal;
  toasts: ToastMessage[];
  busyMessage: string | null;

  // Actions
  setEngineInfo: (info: EngineConnectionInfo) => void;
  initTheme: () => Promise<void>;
  applyThemeValue: (effective: 'dark' | 'light', preference?: 'system' | 'light' | 'dark') => void;
  toggleTheme: () => void;
  setMaximized: (max: boolean) => void;
  setActiveTool: (tool: ToolId) => void;
  updateToolOptions: (partial: Partial<ToolOptions>) => void;
  setZoom: (zoom: number) => void;
  setViewMode: (mode: ViewMode) => void;
  setCurrentPage: (page: number) => void;
  jumpToPage: (page: number) => void;
  toggleLeftSidebar: (tab?: LeftTab) => void;
  toggleRightSidebar: (tab?: RightTab) => void;
  setActiveModal: (modal: ActiveModal) => void;
  setFindBarOpen: (open: boolean) => void;
  setSelectedAnnotId: (id: string | null) => void;
  setBusyMessage: (msg: string | null) => void;
  pushToast: (toast: Omit<ToastMessage, 'id'>) => void;
  dismissToast: (id: string) => void;

  // Document Operations
  upsertDocument: (summary: DocumentSummary, activate?: boolean) => void;
  setActiveDocId: (docId: string | null) => void;
  openPdfPath: (filePath: string, password?: string) => Promise<void>;
  openPdfFileObject: (file: File) => Promise<void>;
  openPdfViaDialog: () => Promise<void>;
  closeTab: (docId: string) => Promise<void>;
  saveActiveDocument: (forceSaveAs?: boolean) => Promise<void>;
  undoActive: () => Promise<void>;
  redoActive: () => Promise<void>;
  refreshAnnotations: (docId?: string) => Promise<void>;

  // Search Operations
  runSearch: (query: string) => Promise<void>;
  stepSearchMatch: (delta: 1 | -1) => void;
  clearSearch: () => void;

  // PII Redaction Operations
  togglePiiCategory: (cat: PiiCategory) => void;
  setPiiCustomTerms: (terms: string) => void;
  setPiiSanitizeMetadata: (val: boolean) => void;
  setPiiEnableOcr: (val: boolean) => void;
  togglePiiMatchSelection: (matchId: string) => void;
  dismissPiiMatch: (matchId: string) => void;
  clearPiiReview: () => void;
  resyncActivePiiPreview: (docId?: string) => Promise<void>;
  redactSinglePiiMatch: (matchId: string) => Promise<void>;
  setAllPiiSelected: (selected: boolean) => void;
  scanActivePii: () => Promise<void>;
  runOneClickRedactAllPii: () => Promise<void>;
  applySelectedPiiMatches: () => Promise<void>;

  // Recents & Signatures
  loadLocalPreferences: () => Promise<void>;
  addSavedSignature: (label: string, dataUrl: string) => Promise<SavedSignature>;
  deleteSavedSignature: (id: string) => Promise<void>;
  armSignatureForPlacement: (sig: SavedSignature) => void;
  setSignatureMeta: (signerName: string, includeTimestamp: boolean) => void;
}

const DEFAULT_CATEGORIES: PiiCategory[] = ALL_PII_CATEGORIES.map((c) => c.id);

export const useAppStore = create<AppState>((set, get) => ({
  engineInfo: { baseUrl: 'http://127.0.0.1:18421', token: '', port: 18421, status: 'starting' },
  theme: 'dark',
  themePreference: 'system',
  isMaximized: false,

  documents: [],
  activeDocId: null,
  currentPage: 0,
  scrollTargetPage: null,

  zoom: 1.15,
  viewMode: 'continuous',
  leftSidebarOpen: true,
  leftTab: 'thumbnails',
  rightSidebarOpen: false,
  rightTab: 'comments',

  activeTool: 'select',
  toolOptions: {
    penColor: '#1d4ed8',
    penWidth: 2.5,
    penOpacity: 1.0,
    annotColor: '#facc15',
    annotOpacity: 0.85,
    annotStrokeWidth: 2.0,
    authorName: 'User',
    stampText: 'APPROVED',
    stampColor: '#16a34a',
    fontFamily: 'Arial',
    fontSize: 13,
    fontBold: false,
    fontItalic: false,
    fontColor: '#111827',
    textAlign: 'left',
  },

  annotations: [],
  selectedAnnotId: null,

  findBarOpen: false,
  searchQuery: '',
  searchMatches: [],
  activeSearchIndex: 0,

  piiScanning: false,
  piiRedacting: false,
  piiMatches: [],
  piiSelectedIds: [],
  piiDismissedKeys: [],
  piiCategories: DEFAULT_CATEGORIES,
  piiCustomTerms: '',
  piiSanitizeMetadata: true,
  piiEnableOcr: true,
  piiNerEngine: 'spacy:en_core_web_sm',

  recentFiles: [],
  savedSignatures: [],
  activeSignature: null,
  signatureIncludeTimestamp: true,
  signatureSignerName: '',

  activeModal: null,
  toasts: [],
  busyMessage: null,

  setEngineInfo: (info) => {
    engineClient.configure(info);
    set({ engineInfo: info });
  },

  applyThemeValue: (effective, preference) => {
    if (typeof document !== 'undefined') {
      document.documentElement.classList.toggle('dark', effective === 'dark');
      document.documentElement.classList.toggle('light', effective === 'light');
    }
    set((s) => ({
      theme: effective,
      themePreference: preference ?? s.themePreference,
    }));
  },

  initTheme: async () => {
    if (window.vellumDesktop?.getThemeState) {
      try {
        const state = await window.vellumDesktop.getThemeState();
        get().applyThemeValue(state.effectiveTheme, state.preference);
        return;
      } catch {
        // Fallback to matchMedia below
      }
    }
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem('vellum-theme-pref');
    } catch {
      saved = null;
    }
    const pref: 'system' | 'light' | 'dark' =
      saved === 'light' || saved === 'dark' || saved === 'system' ? saved : 'system';
    const sysDark =
      typeof window !== 'undefined' && window.matchMedia
        ? window.matchMedia('(prefers-color-scheme: dark)').matches
        : true;
    const effective: 'dark' | 'light' = pref === 'system' ? (sysDark ? 'dark' : 'light') : pref;
    get().applyThemeValue(effective, pref);
  },

  toggleTheme: () => {
    const next: 'dark' | 'light' = get().theme === 'dark' ? 'light' : 'dark';
    get().applyThemeValue(next, next);
    if (window.vellumDesktop?.setThemePreference) {
      void window.vellumDesktop.setThemePreference(next);
    } else {
      try {
        window.localStorage.setItem('vellum-theme-pref', next);
      } catch {
        // Non-fatal
      }
    }
  },

  setMaximized: (isMaximized) => set({ isMaximized }),

  setActiveTool: (tool) => {
    set({ activeTool: tool });
    if (tool === 'note') {
      set({ rightSidebarOpen: true, rightTab: 'comments' });
    }
  },

  updateToolOptions: (partial) =>
    set((s) => ({ toolOptions: { ...s.toolOptions, ...partial } })),

  setZoom: (zoom) => set({ zoom: Math.max(0.35, Math.min(4.0, Number(zoom.toFixed(2)))) }),

  setViewMode: (viewMode) => set({ viewMode }),

  setCurrentPage: (currentPage) => set({ currentPage }),

  jumpToPage: (page) => {
    const doc = get().documents.find((d) => d.doc_id === get().activeDocId);
    const clamped = doc ? Math.max(0, Math.min(page, doc.page_count - 1)) : 0;
    set({ currentPage: clamped, scrollTargetPage: { page: clamped, nonce: Date.now() } });
  },

  toggleLeftSidebar: (tab) =>
    set((s) => {
      if (tab && (!s.leftSidebarOpen || s.leftTab !== tab)) {
        return { leftSidebarOpen: true, leftTab: tab };
      }
      return { leftSidebarOpen: !s.leftSidebarOpen };
    }),

  toggleRightSidebar: (tab) =>
    set((s) => {
      if (tab && (!s.rightSidebarOpen || s.rightTab !== tab)) {
        return { rightSidebarOpen: true, rightTab: tab };
      }
      return { rightSidebarOpen: !s.rightSidebarOpen };
    }),

  setActiveModal: (activeModal) => set({ activeModal }),
  setFindBarOpen: (findBarOpen) => set({ findBarOpen }),
  setSelectedAnnotId: (selectedAnnotId) => set({ selectedAnnotId }),
  setBusyMessage: (busyMessage) => set({ busyMessage }),

  pushToast: (toast) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { ...toast, id }] }));
    setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 5200);
  },

  dismissToast: (id) => set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })),

  upsertDocument: (summary, activate = true) => {
    const prevDoc = get().documents.find((d) => d.doc_id === summary.doc_id);
    const versionChanged = Boolean(prevDoc && prevDoc.version !== summary.version);
    set((s) => {
      const exists = s.documents.some((d) => d.doc_id === summary.doc_id);
      const documents = exists
        ? s.documents.map((d) => (d.doc_id === summary.doc_id ? summary : d))
        : [...s.documents, summary];
      return {
        documents,
        activeDocId: activate ? summary.doc_id : s.activeDocId,
        currentPage: activate && !exists ? 0 : Math.min(s.currentPage, Math.max(0, summary.page_count - 1)),
      };
    });
    if (activate) {
      void get().refreshAnnotations(summary.doc_id);
      // If unapplied PII review overlays are active and the document was edited/moved/undone,
      // silently resync PII coordinates so red preview boxes follow moved text!
      if (
        versionChanged &&
        get().piiMatches.length > 0 &&
        !get().piiRedacting &&
        !get().piiScanning
      ) {
        void get().resyncActivePiiPreview(summary.doc_id);
      }
    }
  },

  setActiveDocId: (docId) => {
    set({
      activeDocId: docId,
      currentPage: 0,
      piiMatches: [],
      piiSelectedIds: [],
      piiDismissedKeys: [],
      findBarOpen: false,
      searchQuery: '',
      searchMatches: [],
      activeSearchIndex: 0,
      selectedAnnotId: null,
    });
    if (docId) {
      void get().refreshAnnotations(docId);
    } else {
      set({ annotations: [] });
    }
  },

  openPdfPath: async (filePath, password) => {
    // Switch to existing tab if already open
    const existing = get().documents.find(
      (d) => d.file_path && d.file_path.toLowerCase() === filePath.toLowerCase(),
    );
    if (existing) {
      get().setActiveDocId(existing.doc_id);
      return;
    }

    try {
      set({ busyMessage: 'Opening PDF...' });
      const summary = await engineClient.openDocument(filePath, password);
      get().upsertDocument(summary, true);
      if (window.vellumDesktop) {
        const recentFiles = await window.vellumDesktop.addRecentFile(filePath);
        set({ recentFiles });
      }
      get().pushToast({
        kind: 'success',
        title: `Opened ${summary.title}`,
        detail: `${summary.page_count} page${summary.page_count === 1 ? '' : 's'}`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('PASSWORD_REQUIRED') || msg.includes('INVALID_PASSWORD')) {
        const entered = window.prompt(
          msg.includes('INVALID_PASSWORD')
            ? 'Incorrect password. Enter the PDF password to unlock:'
            : 'This PDF is password-protected. Enter password:',
        );
        if (entered) {
          set({ busyMessage: null });
          await get().openPdfPath(filePath, entered);
          return;
        }
      } else {
        get().pushToast({ kind: 'error', title: 'Could not open PDF', detail: msg });
      }
    } finally {
      set({ busyMessage: null });
    }
  },

  openPdfFileObject: async (file) => {
    try {
      set({ busyMessage: `Opening ${file.name}...` });
      const summary = await engineClient.uploadDocument(file);
      get().upsertDocument(summary, true);
      get().pushToast({
        kind: 'success',
        title: `Opened ${summary.title}`,
        detail: `${summary.page_count} page${summary.page_count === 1 ? '' : 's'}`,
      });
    } catch (err) {
      get().pushToast({
        kind: 'error',
        title: 'Could not open PDF',
        detail: err instanceof Error ? err.message : String(err),
      });
    } finally {
      set({ busyMessage: null });
    }
  },

  openPdfViaDialog: async () => {
    if (window.vellumDesktop) {
      const paths = await window.vellumDesktop.openPdfDialog(true);
      for (const p of paths) {
        await get().openPdfPath(p);
      }
      return;
    }

    // Browser preview fallback: HTML5 file picker -> engine multipart upload
    if (get().engineInfo.status !== 'ready') {
      get().pushToast({
        kind: 'warning',
        title: 'Use the Vellum Desktop window',
        detail:
          'You opened Vite dev URL in a browser without a connected engine. Switch to the Vellum PDF Electron desktop app launched by npm run dev.',
      });
      return;
    }

    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.pdf,application/pdf';
    input.multiple = true;
    input.onchange = async () => {
      const picked = Array.from(input.files || []);
      for (const file of picked) {
        await get().openPdfFileObject(file);
      }
    };
    input.click();
  },

  closeTab: async (docId) => {
    const doc = get().documents.find((d) => d.doc_id === docId);
    if (doc?.dirty) {
      const proceed = window.confirm(
        `"${doc.title}" has unsaved changes. Close without saving?`,
      );
      if (!proceed) return;
    }
    try {
      await engineClient.closeDocument(docId);
    } catch {
      // Ignore close error
    }
    set((s) => {
      const remaining = s.documents.filter((d) => d.doc_id !== docId);
      const nextActive =
        s.activeDocId === docId
          ? (remaining[remaining.length - 1]?.doc_id ?? null)
          : s.activeDocId;
      return {
        documents: remaining,
        activeDocId: nextActive,
        piiMatches: [],
        piiSelectedIds: [],
        annotations: [],
      };
    });
    const nextId = get().activeDocId;
    if (nextId) {
      void get().refreshAnnotations(nextId);
    }
  },

  saveActiveDocument: async (forceSaveAs = false) => {
    const doc = get().documents.find((d) => d.doc_id === get().activeDocId);
    if (!doc) return;
    let targetPath = forceSaveAs ? null : doc.file_path;
    if (!targetPath) {
      if (!window.vellumDesktop) {
        // Browser preview fallback: download modified PDF directly
        const url = engineClient.getDocumentPdfUrl(doc.doc_id, doc.version);
        const a = document.createElement('a');
        a.href = url;
        a.download = doc.title;
        a.click();
        get().pushToast({ kind: 'success', title: `Downloaded ${doc.title}` });
        return;
      }
      targetPath = await window.vellumDesktop.savePdfDialog(doc.title);
      if (!targetPath) return;
    }
    try {
      set({ busyMessage: 'Saving PDF...' });
      const updated = await engineClient.saveDocument(doc.doc_id, targetPath);
      get().upsertDocument(updated, true);
      if (window.vellumDesktop && updated.file_path) {
        const recentFiles = await window.vellumDesktop.addRecentFile(updated.file_path);
        set({ recentFiles });
      }
      get().pushToast({
        kind: 'success',
        title: 'Document saved',
        detail: updated.file_path ?? updated.title,
      });
    } catch (err) {
      get().pushToast({
        kind: 'error',
        title: 'Save failed',
        detail: err instanceof Error ? err.message : String(err),
      });
    } finally {
      set({ busyMessage: null });
    }
  },

  undoActive: async () => {
    const docId = get().activeDocId;
    if (!docId) return;
    try {
      const updated = await engineClient.undo(docId);
      get().upsertDocument(updated, true);
    } catch (err) {
      get().pushToast({
        kind: 'error',
        title: 'Undo failed',
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  },

  redoActive: async () => {
    const docId = get().activeDocId;
    if (!docId) return;
    try {
      const updated = await engineClient.redo(docId);
      get().upsertDocument(updated, true);
    } catch (err) {
      get().pushToast({
        kind: 'error',
        title: 'Redo failed',
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  },

  refreshAnnotations: async (docId) => {
    const id = docId ?? get().activeDocId;
    if (!id) return;
    try {
      const list = await engineClient.listAnnotations(id);
      if (get().activeDocId === id) {
        set({ annotations: list });
      }
    } catch {
      // Non-fatal
    }
  },

  runSearch: async (query) => {
    const docId = get().activeDocId;
    set({ searchQuery: query });
    if (!docId || !query.trim()) {
      set({ searchMatches: [], activeSearchIndex: 0 });
      return;
    }
    try {
      const res = await engineClient.search(docId, query);
      set({ searchMatches: res.matches, activeSearchIndex: 0 });
      if (res.matches.length > 0) {
        get().jumpToPage(res.matches[0].page_index);
      }
    } catch {
      set({ searchMatches: [], activeSearchIndex: 0 });
    }
  },

  stepSearchMatch: (delta) => {
    const { searchMatches, activeSearchIndex } = get();
    if (searchMatches.length === 0) return;
    const next = (activeSearchIndex + delta + searchMatches.length) % searchMatches.length;
    set({ activeSearchIndex: next });
    get().jumpToPage(searchMatches[next].page_index);
  },

  clearSearch: () => set({ findBarOpen: false, searchQuery: '', searchMatches: [], activeSearchIndex: 0 }),

  togglePiiCategory: (cat) =>
    set((s) => ({
      piiCategories: s.piiCategories.includes(cat)
        ? s.piiCategories.filter((c) => c !== cat)
        : [...s.piiCategories, cat],
    })),

  setPiiCustomTerms: (piiCustomTerms) => set({ piiCustomTerms }),
  setPiiSanitizeMetadata: (piiSanitizeMetadata) => set({ piiSanitizeMetadata }),
  setPiiEnableOcr: (piiEnableOcr) => set({ piiEnableOcr }),

  togglePiiMatchSelection: (matchId) =>
    set((s) => ({
      piiSelectedIds: s.piiSelectedIds.includes(matchId)
        ? s.piiSelectedIds.filter((id) => id !== matchId)
        : [...s.piiSelectedIds, matchId],
    })),

  dismissPiiMatch: (matchId) =>
    set((s) => {
      const target = s.piiMatches.find((m) => m.match_id === matchId);
      const key = target ? `${target.category}::${target.text}` : null;
      return {
        piiMatches: s.piiMatches.filter((m) => m.match_id !== matchId),
        piiSelectedIds: s.piiSelectedIds.filter((id) => id !== matchId),
        piiDismissedKeys:
          key && !s.piiDismissedKeys.includes(key)
            ? [...s.piiDismissedKeys, key]
            : s.piiDismissedKeys,
      };
    }),

  clearPiiReview: () => set({ piiMatches: [], piiSelectedIds: [], piiDismissedKeys: [] }),

  resyncActivePiiPreview: async (docId) => {
    const id = docId ?? get().activeDocId;
    if (!id || get().activeDocId !== id || get().piiMatches.length === 0) return;
    if (get().piiScanning || get().piiRedacting) return;

    const prevMatches = get().piiMatches;
    const prevSelected = new Set(get().piiSelectedIds);
    const uncheckedKeys = new Set(
      prevMatches
        .filter((m) => !prevSelected.has(m.match_id))
        .map((m) => `${m.category}::${m.text}`),
    );
    const dismissedKeys = new Set(get().piiDismissedKeys);

    try {
      const customTerms = get()
        .piiCustomTerms.split(/[,\n]/)
        .map((t) => t.trim())
        .filter(Boolean);
      const res = await engineClient.scanPii(id, {
        categories: get().piiCategories,
        enable_ocr_fallback: get().piiEnableOcr,
        custom_terms: customTerms,
      });
      // Guard against stale async completion if user exited review or switched tabs
      if (get().activeDocId !== id || get().piiMatches.length === 0) return;
      const filtered = res.matches.filter(
        (m) => !dismissedKeys.has(`${m.category}::${m.text}`),
      );
      set({
        piiMatches: filtered,
        piiSelectedIds: filtered
          .filter((m) => !uncheckedKeys.has(`${m.category}::${m.text}`))
          .map((m) => m.match_id),
        piiNerEngine: res.ner_engine,
      });
    } catch {
      // Non-fatal background resync
    }
  },

  redactSinglePiiMatch: async (matchId) => {
    const docId = get().activeDocId;
    const match = get().piiMatches.find((m) => m.match_id === matchId);
    if (!docId || !match) return;
    set({ piiRedacting: true, busyMessage: 'Applying permanent black redaction...' });
    try {
      const res = await engineClient.applyRedactions(docId, {
        boxes: match.rects.map((rect) => ({
          page_index: match.page_index,
          rect,
          label: match.category,
        })),
        fill_color: '#000000',
        sanitize_metadata: false,
        verify_texts: [match.text],
      });
      get().upsertDocument(res.document, true);
      set((s) => ({
        piiMatches: s.piiMatches.filter((m) => m.match_id !== matchId),
        piiSelectedIds: s.piiSelectedIds.filter((id) => id !== matchId),
      }));
      get().pushToast({
        kind: 'success',
        title: `Redacted ${match.category.replace(/_/g, ' ').toLowerCase()}`,
        detail: 'Permanently stripped & blacked out (Ctrl+Z to undo).',
      });
    } catch (err) {
      get().pushToast({
        kind: 'error',
        title: 'Redaction failed',
        detail: err instanceof Error ? err.message : String(err),
      });
    } finally {
      set({ piiRedacting: false, busyMessage: null });
    }
  },

  setAllPiiSelected: (selected) =>
    set((s) => ({
      piiSelectedIds: selected ? s.piiMatches.map((m) => m.match_id) : [],
    })),

  scanActivePii: async () => {
    const docId = get().activeDocId;
    if (!docId) return;
    // Fresh manual scan resets in-session dismissals (never carries over old false-positive dismissals)
    set({ piiScanning: true, piiDismissedKeys: [], rightSidebarOpen: true, rightTab: 'redaction' });
    try {
      const customTerms = get()
        .piiCustomTerms.split(/[,\n]/)
        .map((t) => t.trim())
        .filter(Boolean);
      const res = await engineClient.scanPii(docId, {
        categories: get().piiCategories,
        enable_ocr_fallback: get().piiEnableOcr,
        custom_terms: customTerms,
      });
      set({
        piiMatches: res.matches,
        piiSelectedIds: res.matches.map((m) => m.match_id),
        piiNerEngine: res.ner_engine,
      });
      get().pushToast({
        kind: res.total_matches > 0 ? 'info' : 'success',
        title:
          res.total_matches > 0
            ? `Found ${res.total_matches} PII item${res.total_matches === 1 ? '' : 's'}`
            : 'No personal information detected',
        detail:
          res.total_matches > 0
            ? 'Review highlighted hits in the Redaction panel or click Permanently Blackout Selected.'
            : `Scanned with ${res.ner_engine}.`,
      });
    } catch (err) {
      get().pushToast({
        kind: 'error',
        title: 'PII Scan failed',
        detail: err instanceof Error ? err.message : String(err),
      });
    } finally {
      set({ piiScanning: false });
    }
  },

  runOneClickRedactAllPii: async () => {
    const docId = get().activeDocId;
    if (!docId) return;
    set({ piiRedacting: true, busyMessage: 'Scanning & permanently redacting all PII...' });
    try {
      const customTerms = get()
        .piiCustomTerms.split(/[,\n]/)
        .map((t) => t.trim())
        .filter(Boolean);
      const res = await engineClient.autoRedactPii(docId, {
        categories: get().piiCategories,
        enable_ocr_fallback: get().piiEnableOcr,
        sanitize_metadata: get().piiSanitizeMetadata,
        custom_terms: customTerms,
      });
      get().upsertDocument(res.document, true);
      set({ piiMatches: [], piiSelectedIds: [], piiDismissedKeys: [] });

      if (res.redacted_count === 0) {
        get().pushToast({
          kind: 'info',
          title: 'No PII found to redact',
          detail: 'All pages scanned locally. Use Redact Box for manual blackouts.',
        });
      } else {
        const summaryParts = Object.entries(res.counts_by_category)
          .map(([k, v]) => `${v} ${k.replace(/_/g, ' ').toLowerCase()}`)
          .slice(0, 4)
          .join(', ');
        get().pushToast({
          kind: res.verified_unsearchable ? 'success' : 'warning',
          title: `Redacted ${res.redacted_count} PII item${res.redacted_count === 1 ? '' : 's'} across ${res.pages_affected.length} page${res.pages_affected.length === 1 ? '' : 's'}`,
          detail: `${summaryParts}. Verified non-searchable & blacked out (Ctrl+Z to undo, Save to commit).`,
        });
      }
    } catch (err) {
      get().pushToast({
        kind: 'error',
        title: 'Auto-Redaction failed',
        detail: err instanceof Error ? err.message : String(err),
      });
    } finally {
      set({ piiRedacting: false, busyMessage: null });
    }
  },

  applySelectedPiiMatches: async () => {
    const docId = get().activeDocId;
    const { piiMatches, piiSelectedIds, piiSanitizeMetadata } = get();
    if (!docId || piiSelectedIds.length === 0) return;

    const chosen = piiMatches.filter((m) => piiSelectedIds.includes(m.match_id));
    const boxes = chosen.flatMap((m) =>
      m.rects.map((rect) => ({ page_index: m.page_index, rect, label: m.category })),
    );
    const verifyTexts = chosen.map((m) => m.text);

    set({ piiRedacting: true, busyMessage: 'Applying permanent black redactions...' });
    try {
      const res = await engineClient.applyRedactions(docId, {
        boxes,
        fill_color: '#000000',
        sanitize_metadata: piiSanitizeMetadata,
        verify_texts: verifyTexts,
      });
      get().upsertDocument(res.document, true);
      set({
        piiMatches: piiMatches.filter((m) => !piiSelectedIds.includes(m.match_id)),
        piiSelectedIds: [],
      });
      get().pushToast({
        kind: 'success',
        title: `Permanently redacted ${chosen.length} item${chosen.length === 1 ? '' : 's'}`,
        detail: res.verified_unsearchable
          ? 'Verified stripped from PDF text stream & blacked out.'
          : `${res.remaining_leaks.length} partial match(es) may remain.`,
      });
    } catch (err) {
      get().pushToast({
        kind: 'error',
        title: 'Redaction failed',
        detail: err instanceof Error ? err.message : String(err),
      });
    } finally {
      set({ piiRedacting: false, busyMessage: null });
    }
  },

  loadLocalPreferences: async () => {
    if (!window.vellumDesktop) return;
    try {
      const [recentFiles, savedSignatures] = await Promise.all([
        window.vellumDesktop.getRecentFiles(),
        window.vellumDesktop.getSavedSignatures(),
      ]);
      set({ recentFiles, savedSignatures });
    } catch {
      // Non-fatal
    }
  },

  addSavedSignature: async (label, dataUrl) => {
    const newSig: SavedSignature = {
      id: `sig_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      label: label.trim() || 'My Signature',
      dataUrl,
      createdAt: new Date().toISOString(),
    };
    const updated = [newSig, ...get().savedSignatures];
    set({ savedSignatures: updated });
    if (window.vellumDesktop) {
      await window.vellumDesktop.saveSignatures(updated);
    }
    return newSig;
  },

  deleteSavedSignature: async (id) => {
    const updated = get().savedSignatures.filter((s) => s.id !== id);
    set((s) => ({
      savedSignatures: updated,
      activeSignature: s.activeSignature?.id === id ? null : s.activeSignature,
    }));
    if (window.vellumDesktop) {
      await window.vellumDesktop.saveSignatures(updated);
    }
  },

  armSignatureForPlacement: (sig) => {
    set({
      activeSignature: sig,
      activeTool: 'signature',
      activeModal: null,
    });
    get().pushToast({
      kind: 'info',
      title: 'Signature ready to place',
      detail: 'Click anywhere on a PDF page to stamp your signature.',
    });
  },

  setSignatureMeta: (signatureSignerName, signatureIncludeTimestamp) =>
    set({ signatureSignerName, signatureIncludeTimestamp }),
}));
