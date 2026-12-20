import React, { useState } from 'react';
import {
  CheckSquare,
  CornerDownRight,
  Eraser,
  FilePlus,
  ImageDown,
  Layers,
  Loader2,
  Lock,
  MessageSquare,
  RotateCw,
  ScanText,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Square,
  Trash2,
  Wrench,
  X,
} from 'lucide-react';
import { engineClient } from '@/api/engineClient';
import { useAppStore } from '@/store/useAppStore';
import { ALL_PII_CATEGORIES } from '@/types/pdf';

export const RightSidebar: React.FC = () => {
  const {
    documents,
    activeDocId,
    currentPage,
    rightSidebarOpen,
    rightTab,
    toggleRightSidebar,
    annotations,
    selectedAnnotId,
    setSelectedAnnotId,
    jumpToPage,
    upsertDocument,
    refreshAnnotations,
    pushToast,
    setActiveTool,
    setActiveModal,

    // PII Redaction state
    piiScanning,
    piiRedacting,
    piiMatches,
    piiSelectedIds,
    piiCategories,
    piiCustomTerms,
    piiSanitizeMetadata,
    piiEnableOcr,
    piiNerEngine,
    togglePiiCategory,
    setPiiCustomTerms,
    setPiiSanitizeMetadata,
    setPiiEnableOcr,
    togglePiiMatchSelection,
    dismissPiiMatch,
    clearPiiReview,
    setAllPiiSelected,
    scanActivePii,
    runOneClickRedactAllPii,
    applySelectedPiiMatches,
    toolOptions,
  } = useAppStore();

  const [annotFilter, setAnnotFilter] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [editingAnnotId, setEditingAnnotId] = useState<string | null>(null);
  const [editingText, setEditingText] = useState('');
  const [quickRedactQuery, setQuickRedactQuery] = useState('');

  const activeDoc = documents.find((d) => d.doc_id === activeDocId) ?? null;
  if (!rightSidebarOpen || !activeDoc) return null;

  const filteredAnnots = annotations.filter((a) => {
    if (!annotFilter.trim()) return true;
    const q = annotFilter.toLowerCase();
    return (
      a.content.toLowerCase().includes(q) ||
      a.author.toLowerCase().includes(q) ||
      a.type.toLowerCase().includes(q)
    );
  });

  const handleDeleteAnnot = async (annotId: string, pageIndex: number) => {
    try {
      const updated = await engineClient.deleteAnnotation(activeDoc.doc_id, annotId, pageIndex);
      upsertDocument(updated, true);
      await refreshAnnotations(activeDoc.doc_id);
      if (selectedAnnotId === annotId) setSelectedAnnotId(null);
    } catch (err) {
      pushToast({ kind: 'error', title: 'Delete failed', detail: String(err) });
    }
  };

  const handleSaveAnnotEdit = async (annotId: string, pageIndex: number) => {
    try {
      const res = await engineClient.updateAnnotation(activeDoc.doc_id, annotId, {
        page_index: pageIndex,
        content: editingText,
      });
      upsertDocument(res.document, true);
      await refreshAnnotations(activeDoc.doc_id);
      setEditingAnnotId(null);
    } catch (err) {
      pushToast({ kind: 'error', title: 'Update failed', detail: String(err) });
    }
  };

  const handlePostReply = async (annotId: string, pageIndex: number) => {
    const text = (replyDrafts[annotId] || '').trim();
    if (!text) return;
    try {
      const res = await engineClient.addCommentReply(activeDoc.doc_id, annotId, {
        page_index: pageIndex,
        author: toolOptions.authorName || 'User',
        text,
      });
      upsertDocument(res.document, true);
      await refreshAnnotations(activeDoc.doc_id);
      setReplyDrafts((prev) => ({ ...prev, [annotId]: '' }));
    } catch (err) {
      pushToast({ kind: 'error', title: 'Reply failed', detail: String(err) });
    }
  };

  const handleQuickSearchRedact = async () => {
    const q = quickRedactQuery.trim();
    if (!q) return;
    try {
      const res = await engineClient.searchAndRedact(activeDoc.doc_id, {
        query: q,
        sanitize_metadata: false,
      });
      upsertDocument(res.document, true);
      setQuickRedactQuery('');
      pushToast({
        kind: res.redacted_count > 0 ? 'success' : 'info',
        title:
          res.redacted_count > 0
            ? `Redacted ${res.redacted_count} occurrence${res.redacted_count === 1 ? '' : 's'} of "${q}"`
            : `No matches found for "${q}"`,
      });
    } catch (err) {
      pushToast({ kind: 'error', title: 'Search redact failed', detail: String(err) });
    }
  };

  return (
    <aside className="w-80 bg-zinc-950/95 border-l border-zinc-800/80 flex flex-col shrink-0 select-none">
      {/* Right Inspector Tab Bar */}
      <div className="h-9 border-b border-zinc-800/80 grid grid-cols-3 p-1 gap-1">
        <button
          onClick={() => toggleRightSidebar('comments')}
          className={`rounded-md text-[11px] font-medium flex items-center justify-center gap-1 transition-colors ${
            rightTab === 'comments'
              ? 'bg-zinc-800 text-white'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <MessageSquare className="w-3 h-3" />
          Comments ({annotations.length})
        </button>
        <button
          onClick={() => toggleRightSidebar('redaction')}
          className={`rounded-md text-[11px] font-medium flex items-center justify-center gap-1 transition-colors ${
            rightTab === 'redaction'
              ? 'bg-rose-600/25 text-rose-200 border border-rose-500/35'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <ShieldAlert className="w-3 h-3 text-rose-400" />
          Redact
        </button>
        <button
          onClick={() => toggleRightSidebar('tools')}
          className={`rounded-md text-[11px] font-medium flex items-center justify-center gap-1 transition-colors ${
            rightTab === 'tools'
              ? 'bg-zinc-800 text-white'
              : 'text-zinc-400 hover:text-zinc-200'
          }`}
        >
          <Wrench className="w-3 h-3" />
          Tools
        </button>
      </div>

      {/* COMMENTS & ANNOTATIONS TAB */}
      {rightTab === 'comments' && (
        <div className="flex-1 flex flex-col min-h-0">
          <div className="p-2.5 border-b border-zinc-800/70">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-2" />
              <input
                type="text"
                value={annotFilter}
                onChange={(e) => setAnnotFilter(e.target.value)}
                placeholder="Filter comments & annotations..."
                className="w-full h-7 pl-8 pr-2.5 rounded-lg bg-zinc-900 border border-zinc-800 text-xs text-zinc-200 placeholder:text-zinc-500 focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-2.5 space-y-2.5">
            {filteredAnnots.length === 0 ? (
              <div className="text-center py-12 px-4 text-xs text-zinc-500 space-y-2">
                <MessageSquare className="w-8 h-8 mx-auto opacity-30" />
                <div>No annotations or comments yet.</div>
                <div className="text-[11px] text-zinc-600">
                  Use Pen, Highlight, Comment, Shapes, or Stamp from the toolbar.
                </div>
              </div>
            ) : (
              filteredAnnots.map((a) => {
                const isSelected = selectedAnnotId === a.annot_id;
                const isEditing = editingAnnotId === a.annot_id;
                return (
                  <div
                    key={a.annot_id}
                    onClick={() => {
                      setSelectedAnnotId(a.annot_id);
                      jumpToPage(a.page_index);
                    }}
                    className={`rounded-xl p-2.5 border text-xs cursor-pointer transition-all ${
                      isSelected
                        ? 'bg-zinc-900 border-indigo-500/70 shadow-md'
                        : 'bg-zinc-900/60 border-zinc-800/80 hover:border-zinc-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: a.color }}
                        />
                        <span className="font-semibold text-zinc-200 truncate">{a.author}</span>
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 capitalize">
                          {a.type}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 shrink-0">
                        <span className="text-[10px] text-zinc-500">p.{a.page_index + 1}</span>
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDeleteAnnot(a.annot_id, a.page_index);
                          }}
                          title="Delete annotation"
                          className="p-1 rounded hover:bg-rose-600/80 text-zinc-500 hover:text-white"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    {/* Editable Comment Body */}
                    {isEditing ? (
                      <div className="mt-2 space-y-1.5" onClick={(e) => e.stopPropagation()}>
                        <textarea
                          rows={2}
                          value={editingText}
                          onChange={(e) => setEditingText(e.target.value)}
                          className="w-full p-1.5 rounded bg-zinc-950 border border-indigo-500 text-zinc-100 focus:outline-none"
                        />
                        <div className="flex justify-end gap-1">
                          <button
                            onClick={() => setEditingAnnotId(null)}
                            className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-300"
                          >
                            Cancel
                          </button>
                          <button
                            onClick={() => void handleSaveAnnotEdit(a.annot_id, a.page_index)}
                            className="px-2 py-0.5 rounded bg-indigo-600 text-white"
                          >
                            Save
                          </button>
                        </div>
                      </div>
                    ) : (
                      <p
                        onDoubleClick={(e) => {
                          e.stopPropagation();
                          setEditingAnnotId(a.annot_id);
                          setEditingText(a.content);
                        }}
                        title="Double-click to edit comment"
                        className="mt-1.5 text-zinc-300 leading-relaxed whitespace-pre-wrap"
                      >
                        {a.content || <span className="italic text-zinc-500">No note text (double-click to add)</span>}
                      </p>
                    )}

                    {/* Threaded Replies */}
                    {a.replies.length > 0 && (
                      <div className="mt-2 pl-2.5 border-l-2 border-zinc-800 space-y-1.5">
                        {a.replies.map((r) => (
                          <div key={r.id} className="text-[11px]">
                            <span className="font-semibold text-zinc-300">{r.author}: </span>
                            <span className="text-zinc-400">{r.text}</span>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Quick Reply Input */}
                    {isSelected && (
                      <div
                        className="mt-2 flex items-center gap-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <CornerDownRight className="w-3 h-3 text-zinc-500 shrink-0" />
                        <input
                          type="text"
                          value={replyDrafts[a.annot_id] || ''}
                          onChange={(e) =>
                            setReplyDrafts((prev) => ({ ...prev, [a.annot_id]: e.target.value }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') void handlePostReply(a.annot_id, a.page_index);
                          }}
                          placeholder="Reply..."
                          className="flex-1 h-6 px-2 rounded bg-zinc-950 border border-zinc-800 text-[11px] text-zinc-200 focus:outline-none focus:border-indigo-500"
                        />
                        <button
                          onClick={() => void handlePostReply(a.annot_id, a.page_index)}
                          className="h-6 w-6 rounded bg-indigo-600 hover:bg-indigo-500 text-white flex items-center justify-center"
                        >
                          <Send className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </div>
      )}

      {/* PII REDACTION STUDIO TAB */}
      {rightTab === 'redaction' && (
        <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
          {/* Hero 1-Click Auto-Redact Card */}
          <div className="rounded-xl bg-gradient-to-br from-rose-950/60 to-zinc-900 border border-rose-500/35 p-3 space-y-2.5">
            <div className="flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold text-zinc-100">One-Click PII Redaction</div>
                <p className="text-[11px] text-zinc-400 mt-0.5 leading-relaxed">
                  100% offline. Physically removes text & image pixels and covers with solid black so nothing stays searchable.
                </p>
              </div>
            </div>

            <button
              disabled={piiRedacting || piiScanning}
              onClick={() => void runOneClickRedactAllPii()}
              className="w-full h-9 rounded-lg bg-rose-600 hover:bg-rose-500 active:bg-rose-700 text-white font-semibold flex items-center justify-center gap-2 shadow-md shadow-rose-950/50 disabled:opacity-45 transition-colors"
            >
              {piiRedacting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ShieldAlert className="w-4 h-4" />
              )}
              Redact All Personal Info Now
            </button>

            <div className="grid grid-cols-2 gap-1.5">
              <button
                disabled={piiScanning || piiRedacting}
                onClick={() => void scanActivePii()}
                className="h-7 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-medium flex items-center justify-center gap-1"
              >
                {piiScanning ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                )}
                Scan & Preview
              </button>
              <button
                onClick={() => setActiveTool('redact-box')}
                className="h-7 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-medium flex items-center justify-center gap-1"
              >
                <Eraser className="w-3.5 h-3.5 text-rose-300" />
                Manual Box
              </button>
            </div>
          </div>

          {/* Search & Redact Any Custom Word */}
          <div className="rounded-xl bg-zinc-900 border border-zinc-800 p-2.5 space-y-2">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">
              Search & Blackout Any Term
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={quickRedactQuery}
                onChange={(e) => setQuickRedactQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleQuickSearchRedact();
                }}
                placeholder="Word, company, case #..."
                className="flex-1 h-7 px-2 rounded-md bg-zinc-950 border border-zinc-800 text-zinc-200 focus:outline-none focus:border-rose-500"
              />
              <button
                onClick={() => void handleQuickSearchRedact()}
                className="h-7 px-2.5 rounded-md bg-rose-600/90 hover:bg-rose-500 text-white font-medium"
              >
                Redact
              </button>
            </div>
          </div>

          {/* Staged Preview Matches (if scanned) */}
          {piiMatches.length > 0 && (
            <div className="rounded-xl bg-zinc-900 border border-rose-500/40 p-2.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-rose-200">
                  Detected Hits ({piiSelectedIds.length} / {piiMatches.length})
                </span>
                <div className="flex items-center gap-2 text-[11px]">
                  <button
                    onClick={() => setAllPiiSelected(true)}
                    className="text-indigo-400 hover:underline"
                  >
                    All
                  </button>
                  <button
                    onClick={() => setAllPiiSelected(false)}
                    className="text-zinc-400 hover:underline"
                  >
                    None
                  </button>
                  <button
                    data-testid="clear-pii-review-btn"
                    onClick={() => clearPiiReview()}
                    title="Clear all red highlight boxes and exit PII review"
                    className="text-rose-400 hover:underline font-medium"
                  >
                    Exit Review
                  </button>
                </div>
              </div>

              <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
                {piiMatches.map((m) => {
                  const checked = piiSelectedIds.includes(m.match_id);
                  return (
                    <div
                      key={m.match_id}
                      onClick={() => jumpToPage(m.page_index)}
                      className={`p-2 rounded-lg border flex items-start gap-2 cursor-pointer ${
                        checked
                          ? 'bg-rose-950/35 border-rose-500/40'
                          : 'bg-zinc-950/60 border-zinc-800 opacity-65'
                      }`}
                    >
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          togglePiiMatchSelection(m.match_id);
                        }}
                        className="mt-0.5 text-rose-400"
                      >
                        {checked ? <CheckSquare className="w-3.5 h-3.5" /> : <Square className="w-3.5 h-3.5" />}
                      </button>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[10px] font-bold uppercase text-rose-300">
                            {m.category.replace(/_/g, ' ')}
                          </span>
                          <div className="flex items-center gap-1">
                            <span className="text-[10px] text-zinc-500">p.{m.page_index + 1}</span>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                dismissPiiMatch(m.match_id);
                              }}
                              title="Dismiss false positive (remove red box)"
                              className="p-0.5 rounded hover:bg-rose-600/80 text-zinc-400 hover:text-white transition-colors"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                        <div className="text-zinc-200 font-mono text-[11px] truncate">
                          {m.masked_preview}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              <button
                disabled={piiSelectedIds.length === 0 || piiRedacting}
                onClick={() => void applySelectedPiiMatches()}
                className="w-full h-8 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-semibold disabled:opacity-40"
              >
                Permanently Blackout Selected ({piiSelectedIds.length})
              </button>
            </div>
          )}

          {/* Detection Categories & Privacy Settings */}
          <div className="rounded-xl bg-zinc-900 border border-zinc-800 p-2.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">
                PII Categories ({piiCategories.length})
              </span>
              <span className="text-[10px] text-emerald-400 font-mono">{piiNerEngine}</span>
            </div>
            <div className="grid grid-cols-1 gap-1">
              {ALL_PII_CATEGORIES.map((cat) => {
                const enabled = piiCategories.includes(cat.id);
                return (
                  <label
                    key={cat.id}
                    className="flex items-center justify-between py-0.5 px-1 rounded hover:bg-zinc-800/60 cursor-pointer"
                  >
                    <span className="flex items-center gap-2 text-zinc-300">
                      <input
                        type="checkbox"
                        checked={enabled}
                        onChange={() => togglePiiCategory(cat.id)}
                        className="accent-rose-500"
                      />
                      {cat.label}
                    </span>
                  </label>
                );
              })}
            </div>

            <div className="pt-2 border-t border-zinc-800 space-y-1.5">
              <label className="block">
                <span className="text-[11px] text-zinc-400">Extra Custom Terms (comma-separated)</span>
                <input
                  type="text"
                  value={piiCustomTerms}
                  onChange={(e) => setPiiCustomTerms(e.target.value)}
                  placeholder="e.g. Project Orion, Internal ID"
                  className="mt-1 w-full h-7 px-2 rounded bg-zinc-950 border border-zinc-800 text-zinc-200 focus:outline-none focus:border-rose-500"
                />
              </label>
              <label className="flex items-center gap-2 text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={piiSanitizeMetadata}
                  onChange={(e) => setPiiSanitizeMetadata(e.target.checked)}
                  className="accent-rose-500"
                />
                Scrub hidden PDF author/title metadata
              </label>
              <label className="flex items-center gap-2 text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={piiEnableOcr}
                  onChange={(e) => setPiiEnableOcr(e.target.checked)}
                  className="accent-rose-500"
                />
                Auto-OCR scanned image-only pages
              </label>
            </div>
          </div>
        </div>
      )}

      {/* QUICK DOCUMENT TOOLS TAB */}
      {rightTab === 'tools' && (
        <div className="flex-1 overflow-y-auto p-3 space-y-2 text-xs">
          <QuickActionCard
            icon={<ScanText className="w-4 h-4 text-sky-400" />}
            title="OCR — Recognize Text"
            desc="Make scanned PDFs & images searchable, selectable & highlightable"
            onClick={() => setActiveModal('ocr')}
          />
          <QuickActionCard
            icon={<RotateCw className="w-4 h-4 text-indigo-400" />}
            title="Rotate Current Page 90° CW"
            desc="Quickly fix sideways scanned pages"
            onClick={async () => {
              const updated = await engineClient.rotatePages(activeDoc.doc_id, [currentPage], 90);
              upsertDocument(updated, true);
            }}
          />
          <QuickActionCard
            icon={<FilePlus className="w-4 h-4 text-indigo-400" />}
            title="Insert Blank Page Here"
            desc="Add an empty white page after current page"
            onClick={async () => {
              const updated = await engineClient.insertBlankPage(activeDoc.doc_id, currentPage, 'blank', 'same');
              upsertDocument(updated, true);
              jumpToPage(currentPage + 1);
            }}
          />
          <QuickActionCard
            icon={<Layers className="w-4 h-4 text-sky-400" />}
            title="Organize, Reorder & Split Pages"
            desc="Grid view for rearranging or extracting pages"
            onClick={() => setActiveModal('organizer')}
          />
          <QuickActionCard
            icon={<ImageDown className="w-4 h-4 text-emerald-400" />}
            title="Export Pages to Images"
            desc="Save pages as crisp PNG, JPEG, WebP, or TIFF"
            onClick={() => setActiveModal('export-images')}
          />
          <QuickActionCard
            icon={<Lock className="w-4 h-4 text-amber-400" />}
            title="Watermark, Compress & Encrypt"
            desc="Add watermarks, page numbers, reduce size, or AES-256 lock"
            onClick={() => setActiveModal('security-tools')}
          />
        </div>
      )}
    </aside>
  );
};

const QuickActionCard: React.FC<{
  icon: React.ReactNode;
  title: string;
  desc: string;
  onClick: () => void | Promise<void>;
}> = ({ icon, title, desc, onClick }) => (
  <button
    onClick={() => void onClick()}
    className="w-full text-left p-3 rounded-xl bg-zinc-900 hover:bg-zinc-800/90 border border-zinc-800 hover:border-zinc-700 flex items-start gap-2.5 transition-all"
  >
    <div className="p-2 rounded-lg bg-zinc-950 border border-zinc-800 shrink-0">{icon}</div>
    <div>
      <div className="font-semibold text-zinc-100">{title}</div>
      <div className="text-[11px] text-zinc-400 mt-0.5">{desc}</div>
    </div>
  </button>
);
