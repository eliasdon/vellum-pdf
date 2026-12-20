import React, { useState } from 'react';
import {
  BookOpen,
  CopyPlus,
  FilePlus,
  Info,
  Layers,
  RotateCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { engineClient } from '@/api/engineClient';
import { useAppStore } from '@/store/useAppStore';

export const LeftSidebar: React.FC = () => {
  const {
    documents,
    activeDocId,
    currentPage,
    jumpToPage,
    leftSidebarOpen,
    leftTab,
    toggleLeftSidebar,
    upsertDocument,
    pushToast,
  } = useAppStore();

  const [dragFromIdx, setDragFromIdx] = useState<number | null>(null);
  const [metaDraft, setMetaDraft] = useState<{ title: string; author: string; subject: string } | null>(null);

  const activeDoc = documents.find((d) => d.doc_id === activeDocId) ?? null;
  if (!leftSidebarOpen || !activeDoc) return null;

  const handleDropPage = async (targetIdx: number) => {
    if (dragFromIdx === null || dragFromIdx === targetIdx) {
      setDragFromIdx(null);
      return;
    }
    const order = activeDoc.pages.map((p) => p.index);
    const [moved] = order.splice(dragFromIdx, 1);
    order.splice(targetIdx, 0, moved);
    setDragFromIdx(null);
    try {
      const updated = await engineClient.reorderPages(activeDoc.doc_id, order);
      upsertDocument(updated, true);
      jumpToPage(targetIdx);
    } catch (err) {
      pushToast({
        kind: 'error',
        title: 'Reorder failed',
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleRotate = async (pageIndex: number) => {
    try {
      const updated = await engineClient.rotatePages(activeDoc.doc_id, [pageIndex], 90);
      upsertDocument(updated, true);
    } catch (err) {
      pushToast({ kind: 'error', title: 'Rotate failed', detail: String(err) });
    }
  };

  const handleDuplicate = async (pageIndex: number) => {
    try {
      const updated = await engineClient.duplicatePage(activeDoc.doc_id, pageIndex);
      upsertDocument(updated, true);
    } catch (err) {
      pushToast({ kind: 'error', title: 'Duplicate failed', detail: String(err) });
    }
  };

  const handleDelete = async (pageIndex: number) => {
    if (activeDoc.page_count <= 1) {
      pushToast({ kind: 'warning', title: 'Cannot delete the only page in a PDF' });
      return;
    }
    try {
      const updated = await engineClient.deletePages(activeDoc.doc_id, [pageIndex]);
      upsertDocument(updated, true);
    } catch (err) {
      pushToast({ kind: 'error', title: 'Delete failed', detail: String(err) });
    }
  };

  const handleInsertBlankAfter = async (pageIndex: number) => {
    try {
      const updated = await engineClient.insertBlankPage(activeDoc.doc_id, pageIndex, 'blank', 'same');
      upsertDocument(updated, true);
      jumpToPage(pageIndex + 1);
    } catch (err) {
      pushToast({ kind: 'error', title: 'Insert failed', detail: String(err) });
    }
  };

  const handleSaveMetadata = async () => {
    if (!metaDraft) return;
    try {
      const updated = await engineClient.updateMetadata(activeDoc.doc_id, metaDraft);
      upsertDocument(updated, true);
      setMetaDraft(null);
      pushToast({ kind: 'success', title: 'Metadata updated' });
    } catch (err) {
      pushToast({ kind: 'error', title: 'Metadata update failed', detail: String(err) });
    }
  };

  const handleSanitizeMetadata = async () => {
    try {
      const updated = await engineClient.sanitizeMetadata(activeDoc.doc_id);
      upsertDocument(updated, true);
      setMetaDraft(null);
      pushToast({ kind: 'success', title: 'Hidden metadata & author info scrubbed' });
    } catch (err) {
      pushToast({ kind: 'error', title: 'Sanitize failed', detail: String(err) });
    }
  };

  return (
    <aside className="w-56 bg-zinc-950/90 border-r border-zinc-800/80 flex flex-col shrink-0 select-none">
      {/* Sidebar Mode Switcher */}
      <div className="h-9 border-b border-zinc-800/80 grid grid-cols-3 p-1 gap-1">
        {(
          [
            ['thumbnails', 'Pages', Layers],
            ['outline', 'Outline', BookOpen],
            ['info', 'Info', Info],
          ] as const
        ).map(([tabId, label, Icon]) => (
          <button
            key={tabId}
            onClick={() => toggleLeftSidebar(tabId)}
            className={`rounded-md text-[11px] font-medium flex items-center justify-center gap-1 transition-colors ${
              leftTab === tabId
                ? 'bg-zinc-800 text-white shadow-sm'
                : 'text-zinc-400 hover:text-zinc-200'
            }`}
          >
            <Icon className="w-3 h-3" />
            {label}
          </button>
        ))}
      </div>

      {/* Pages Thumbnails */}
      {leftTab === 'thumbnails' && (
        <div className="flex-1 overflow-y-auto p-2.5 space-y-3">
          {activeDoc.pages.map((p) => {
            const isActive = p.index === currentPage;
            return (
              <div
                key={`${activeDoc.doc_id}_${p.index}`}
                draggable
                onDragStart={() => setDragFromIdx(p.index)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => void handleDropPage(p.index)}
                onClick={() => jumpToPage(p.index)}
                className={`group relative rounded-lg p-2 cursor-pointer transition-all border ${
                  isActive
                    ? 'bg-indigo-600/15 border-indigo-500/80'
                    : 'bg-zinc-900/50 border-zinc-800/70 hover:border-zinc-700'
                }`}
              >
                <div className="bg-white rounded overflow-hidden shadow-md flex items-center justify-center min-h-[120px]">
                  <img
                    src={engineClient.getThumbnailUrl(activeDoc.doc_id, p.index, activeDoc.version, 170)}
                    alt={`Page ${p.index + 1}`}
                    loading="lazy"
                    className="w-full h-auto block pointer-events-none"
                  />
                </div>

                <div className="mt-1.5 flex items-center justify-between text-[11px]">
                  <span className={isActive ? 'text-indigo-300 font-semibold' : 'text-zinc-400'}>
                    Page {p.index + 1}
                  </span>
                  <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleRotate(p.index);
                      }}
                      title="Rotate 90° CW"
                      className="p-1 rounded hover:bg-zinc-700 text-zinc-300"
                    >
                      <RotateCw className="w-3 h-3" />
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDuplicate(p.index);
                      }}
                      title="Duplicate Page"
                      className="p-1 rounded hover:bg-zinc-700 text-zinc-300"
                    >
                      <CopyPlus className="w-3 h-3" />
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleInsertBlankAfter(p.index);
                      }}
                      title="Insert Blank Page After"
                      className="p-1 rounded hover:bg-zinc-700 text-zinc-300"
                    >
                      <FilePlus className="w-3 h-3" />
                    </button>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDelete(p.index);
                      }}
                      title="Delete Page"
                      className="p-1 rounded hover:bg-rose-600 text-zinc-300 hover:text-white"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Outline / Bookmarks */}
      {leftTab === 'outline' && (
        <div className="flex-1 overflow-y-auto p-2.5">
          {activeDoc.outline.length === 0 ? (
            <div className="text-center py-10 px-3 text-xs text-zinc-500">
              No bookmarks or outline entries in this PDF.
            </div>
          ) : (
            <div className="space-y-1">
              {activeDoc.outline.map((item, i) => (
                <button
                  key={`${item.title}_${i}`}
                  onClick={() => jumpToPage(item.page_index)}
                  style={{ paddingLeft: `${Math.min(4, Math.max(0, item.level - 1)) * 12 + 8}px` }}
                  className="w-full text-left py-1.5 pr-2 rounded-md text-xs text-zinc-300 hover:bg-zinc-800 hover:text-white flex items-center justify-between gap-2"
                >
                  <span className="truncate">{item.title}</span>
                  <span className="text-[10px] text-zinc-500 shrink-0">{item.page_index + 1}</span>
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Document Info & Metadata */}
      {leftTab === 'info' && (
        <div className="flex-1 overflow-y-auto p-3 space-y-3 text-xs">
          <div className="p-2.5 rounded-lg bg-zinc-900 border border-zinc-800 space-y-1.5">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">
              File Summary
            </div>
            <InfoRow label="Pages" value={String(activeDoc.page_count)} />
            <InfoRow
              label="Current Size"
              value={
                activeDoc.pages[currentPage]
                  ? `${Math.round(activeDoc.pages[currentPage].width)} × ${Math.round(activeDoc.pages[currentPage].height)} pt`
                  : '-'
              }
            />
            <InfoRow
              label="Disk Size"
              value={
                activeDoc.file_size_bytes > 0
                  ? `${(activeDoc.file_size_bytes / 1024).toFixed(1)} KB`
                  : 'Unsaved'
              }
            />
          </div>

          <div className="p-2.5 rounded-lg bg-zinc-900 border border-zinc-800 space-y-2">
            <div className="text-[10px] uppercase tracking-wider text-zinc-500 font-semibold">
              Metadata Properties
            </div>
            <label className="block">
              <span className="text-[11px] text-zinc-400">Title</span>
              <input
                type="text"
                value={metaDraft ? metaDraft.title : activeDoc.metadata.title}
                onChange={(e) =>
                  setMetaDraft({
                    title: e.target.value,
                    author: metaDraft ? metaDraft.author : activeDoc.metadata.author,
                    subject: metaDraft ? metaDraft.subject : activeDoc.metadata.subject,
                  })
                }
                className="mt-0.5 w-full h-7 px-2 rounded bg-zinc-950 border border-zinc-800 text-zinc-200 focus:outline-none focus:border-indigo-500"
              />
            </label>
            <label className="block">
              <span className="text-[11px] text-zinc-400">Author</span>
              <input
                type="text"
                value={metaDraft ? metaDraft.author : activeDoc.metadata.author}
                onChange={(e) =>
                  setMetaDraft({
                    title: metaDraft ? metaDraft.title : activeDoc.metadata.title,
                    author: e.target.value,
                    subject: metaDraft ? metaDraft.subject : activeDoc.metadata.subject,
                  })
                }
                className="mt-0.5 w-full h-7 px-2 rounded bg-zinc-950 border border-zinc-800 text-zinc-200 focus:outline-none focus:border-indigo-500"
              />
            </label>
            <label className="block">
              <span className="text-[11px] text-zinc-400">Subject</span>
              <input
                type="text"
                value={metaDraft ? metaDraft.subject : activeDoc.metadata.subject}
                onChange={(e) =>
                  setMetaDraft({
                    title: metaDraft ? metaDraft.title : activeDoc.metadata.title,
                    author: metaDraft ? metaDraft.author : activeDoc.metadata.author,
                    subject: e.target.value,
                  })
                }
                className="mt-0.5 w-full h-7 px-2 rounded bg-zinc-950 border border-zinc-800 text-zinc-200 focus:outline-none focus:border-indigo-500"
              />
            </label>

            {metaDraft && (
              <button
                onClick={() => void handleSaveMetadata()}
                className="w-full h-7 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white font-medium"
              >
                Save Metadata
              </button>
            )}

            <button
              onClick={() => void handleSanitizeMetadata()}
              className="w-full h-7 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 flex items-center justify-center gap-1.5"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              Scrub Hidden Metadata
            </button>
          </div>
        </div>
      )}
    </aside>
  );
};

const InfoRow: React.FC<{ label: string; value: string }> = ({ label, value }) => (
  <div className="flex items-center justify-between">
    <span className="text-zinc-500">{label}</span>
    <span className="text-zinc-200 font-medium">{value}</span>
  </div>
);
