import React, { useState } from 'react';
import {
  FileOutput,
  FilePlus,
  FolderPlus,
  LayoutGrid,
  RotateCcw,
  RotateCw,
  Trash2,
  X,
} from 'lucide-react';
import { engineClient } from '@/api/engineClient';
import { useAppStore } from '@/store/useAppStore';

export const PageOrganizerModal: React.FC = () => {
  const { activeModal, setActiveModal, documents, activeDocId, upsertDocument, pushToast } = useAppStore();
  const [selected, setSelected] = useState<number[]>([]);
  const [dragFrom, setDragFrom] = useState<number | null>(null);

  const activeDoc = documents.find((d) => d.doc_id === activeDocId) ?? null;
  if (activeModal !== 'organizer' || !activeDoc) return null;

  const toggleSelect = (idx: number) => {
    setSelected((prev) =>
      prev.includes(idx) ? prev.filter((i) => i !== idx) : [...prev, idx].sort((a, b) => a - b),
    );
  };

  const handleDropReorder = async (targetIdx: number) => {
    if (dragFrom === null || dragFrom === targetIdx) {
      setDragFrom(null);
      return;
    }
    const order = activeDoc.pages.map((p) => p.index);
    const [moved] = order.splice(dragFrom, 1);
    order.splice(targetIdx, 0, moved);
    setDragFrom(null);
    const updated = await engineClient.reorderPages(activeDoc.doc_id, order);
    upsertDocument(updated, true);
    setSelected([]);
  };

  const runRotate = async (angle: 90 | -90) => {
    const targets = selected.length > 0 ? selected : activeDoc.pages.map((p) => p.index);
    const updated = await engineClient.rotatePages(activeDoc.doc_id, targets, angle);
    upsertDocument(updated, true);
  };

  const runDelete = async () => {
    if (selected.length === 0) return;
    if (selected.length >= activeDoc.page_count) {
      pushToast({ kind: 'warning', title: 'Cannot delete every page in the PDF' });
      return;
    }
    const updated = await engineClient.deletePages(activeDoc.doc_id, selected);
    upsertDocument(updated, true);
    setSelected([]);
  };

  const runExtract = async () => {
    if (selected.length === 0) return;
    const extracted = await engineClient.splitPages(
      activeDoc.doc_id,
      selected,
      `${activeDoc.title.replace(/\.pdf$/i, '')}_extracted.pdf`,
    );
    upsertDocument(extracted, true);
    setActiveModal(null);
    pushToast({
      kind: 'success',
      title: `Extracted ${selected.length} page${selected.length === 1 ? '' : 's'} into new tab`,
    });
  };

  const runInsertPdf = async () => {
    if (!window.vellumDesktop) return;
    const picked = await window.vellumDesktop.openPdfDialog(false);
    if (!picked.length) return;
    const insertAt = selected.length > 0 ? selected[selected.length - 1] + 1 : activeDoc.page_count;
    const updated = await engineClient.insertPdfPages(activeDoc.doc_id, picked[0], insertAt);
    upsertDocument(updated, true);
    pushToast({ kind: 'success', title: 'Inserted pages from PDF' });
  };

  const runInsertBlank = async () => {
    const after = selected.length > 0 ? selected[selected.length - 1] : activeDoc.page_count - 1;
    const updated = await engineClient.insertBlankPage(activeDoc.doc_id, after, 'blank', 'same');
    upsertDocument(updated, true);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-6">
      <div className="w-full max-w-5xl h-[82vh] rounded-2xl bg-zinc-900 border border-zinc-700/80 shadow-2xl flex flex-col overflow-hidden text-xs">
        <div className="px-5 py-3.5 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <LayoutGrid className="w-4 h-4 text-indigo-400" />
            <h2 className="text-sm font-semibold text-white">
              Organize Pages — {activeDoc.title} ({activeDoc.page_count} {activeDoc.page_count === 1 ? 'page' : 'pages'})
            </h2>
          </div>
          <button
            onClick={() => setActiveModal(null)}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Organizer Action Bar */}
        <div className="px-5 py-2.5 bg-zinc-950/70 border-b border-zinc-800 flex items-center justify-between flex-wrap gap-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              onClick={() => void runRotate(-90)}
              className="h-7 px-2.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Rotate Left
            </button>
            <button
              onClick={() => void runRotate(90)}
              className="h-7 px-2.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 flex items-center gap-1.5"
            >
              <RotateCw className="w-3.5 h-3.5" />
              Rotate Right
            </button>
            <button
              onClick={() => void runInsertBlank()}
              className="h-7 px-2.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 flex items-center gap-1.5"
            >
              <FilePlus className="w-3.5 h-3.5 text-emerald-400" />
              Insert Blank
            </button>
            <button
              onClick={() => void runInsertPdf()}
              className="h-7 px-2.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 flex items-center gap-1.5"
            >
              <FolderPlus className="w-3.5 h-3.5 text-sky-400" />
              Insert PDF...
            </button>
            <button
              disabled={selected.length === 0}
              onClick={() => void runExtract()}
              className="h-7 px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-medium flex items-center gap-1.5 disabled:opacity-45"
            >
              <FileOutput className="w-3.5 h-3.5" />
              Extract Selected ({selected.length})
            </button>
            <button
              disabled={selected.length === 0}
              onClick={() => void runDelete()}
              className="h-7 px-2.5 rounded-lg bg-rose-600/90 hover:bg-rose-500 text-white font-medium flex items-center gap-1.5 disabled:opacity-45"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete ({selected.length})
            </button>
          </div>
          <span className="text-zinc-400">Drag pages to reorder • Click to select</span>
        </div>

        {/* Page Thumbnail Grid */}
        <div className="flex-1 overflow-y-auto p-5 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
          {activeDoc.pages.map((p) => {
            const isSel = selected.includes(p.index);
            return (
              <div
                key={`${activeDoc.doc_id}_${p.index}`}
                draggable
                onDragStart={() => setDragFrom(p.index)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => void handleDropReorder(p.index)}
                onClick={() => toggleSelect(p.index)}
                className={`rounded-xl p-2.5 border-2 cursor-pointer transition-all flex flex-col items-center ${
                  isSel
                    ? 'bg-indigo-600/20 border-indigo-500 shadow-lg'
                    : 'bg-zinc-950/70 border-zinc-800 hover:border-zinc-600'
                }`}
              >
                <div className="w-full bg-white rounded overflow-hidden shadow-md">
                  <img
                    src={engineClient.getThumbnailUrl(activeDoc.doc_id, p.index, activeDoc.version, 220)}
                    alt={`Page ${p.index + 1}`}
                    className="w-full h-auto block pointer-events-none"
                  />
                </div>
                <div className="mt-2 flex items-center justify-between w-full text-[11px]">
                  <span className={isSel ? 'text-indigo-200 font-semibold' : 'text-zinc-400'}>
                    Page {p.index + 1}
                  </span>
                  {p.rotation !== 0 && (
                    <span className="text-[10px] text-zinc-500">{p.rotation}°</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
