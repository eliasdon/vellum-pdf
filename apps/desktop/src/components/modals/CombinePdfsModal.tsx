import React, { useState } from 'react';
import { ArrowDown, ArrowUp, FilePlus, Layers, Trash2, X } from 'lucide-react';
import { engineClient } from '@/api/engineClient';
import { useAppStore } from '@/store/useAppStore';

interface FileRow {
  path: string;
  name: string;
  pageRange: string;
}

export const CombinePdfsModal: React.FC = () => {
  const { activeModal, setActiveModal, upsertDocument, pushToast } = useAppStore();
  const [files, setFiles] = useState<FileRow[]>([]);
  const [title, setTitle] = useState('Combined.pdf');
  const [merging, setMerging] = useState(false);

  if (activeModal !== 'combine') return null;

  const handleAddFiles = async () => {
    if (!window.vellumDesktop) return;
    const paths = await window.vellumDesktop.openPdfDialog(true);
    if (!paths.length) return;
    setFiles((prev) => [
      ...prev,
      ...paths.map((p) => ({
        path: p,
        name: p.split(/[\\/]/).pop() || p,
        pageRange: '',
      })),
    ]);
  };

  const move = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= files.length) return;
    const copy = [...files];
    const [item] = copy.splice(idx, 1);
    copy.splice(target, 0, item);
    setFiles(copy);
  };

  const handleMerge = async () => {
    if (files.length < 1) return;
    setMerging(true);
    try {
      const summary = await engineClient.mergePdfs({
        files: files.map((f) => ({
          file_path: f.path,
          page_range: f.pageRange.trim() || null,
        })),
        title: title.trim() || 'Combined.pdf',
        open_in_workspace: true,
      });
      upsertDocument(summary, true);
      setFiles([]);
      setActiveModal(null);
      pushToast({
        kind: 'success',
        title: `Combined ${files.length} PDF${files.length === 1 ? '' : 's'}`,
        detail: `${summary.page_count} total pages opened in workspace.`,
      });
    } catch (err) {
      pushToast({
        kind: 'error',
        title: 'Combine PDFs failed',
        detail: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setMerging(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-xl rounded-2xl bg-zinc-900 border border-zinc-700/80 shadow-2xl overflow-hidden text-xs">
        <div className="px-5 py-3.5 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-white">Combine / Merge PDFs</h2>
          </div>
          <button
            onClick={() => setActiveModal(null)}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Output title (e.g. Combined.pdf)"
              className="flex-1 h-8 px-3 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-100 focus:outline-none focus:border-indigo-500"
            />
            <button
              onClick={() => void handleAddFiles()}
              className="h-8 px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 font-medium flex items-center gap-1.5"
            >
              <FilePlus className="w-3.5 h-3.5 text-sky-400" />
              Add PDF Files...
            </button>
          </div>

          <div className="min-h-[160px] max-h-64 overflow-y-auto rounded-xl bg-zinc-950 border border-zinc-800 p-2 space-y-1.5">
            {files.length === 0 ? (
              <div className="h-36 flex flex-col items-center justify-center text-zinc-500 gap-2">
                <Layers className="w-7 h-7 opacity-35" />
                <span>Add two or more PDF files to combine in order.</span>
              </div>
            ) : (
              files.map((f, idx) => (
                <div
                  key={`${f.path}_${idx}`}
                  className="p-2 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center gap-2"
                >
                  <span className="w-5 text-center font-mono text-zinc-500">{idx + 1}</span>
                  <div className="flex-1 min-w-0">
                    <div className="font-medium text-zinc-200 truncate">{f.name}</div>
                    <div className="text-[10px] text-zinc-500 truncate">{f.path}</div>
                  </div>
                  <input
                    type="text"
                    value={f.pageRange}
                    onChange={(e) => {
                      const val = e.target.value;
                      setFiles((prev) =>
                        prev.map((row, i) => (i === idx ? { ...row, pageRange: val } : row)),
                      );
                    }}
                    placeholder="All (or 1-3,5)"
                    className="w-24 h-7 px-2 rounded bg-zinc-950 border border-zinc-800 text-[11px] text-zinc-200"
                  />
                  <button
                    onClick={() => move(idx, -1)}
                    disabled={idx === 0}
                    className="p-1 rounded hover:bg-zinc-800 disabled:opacity-30"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => move(idx, 1)}
                    disabled={idx === files.length - 1}
                    className="p-1 rounded hover:bg-zinc-800 disabled:opacity-30"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-1 rounded hover:bg-rose-600/80 text-zinc-400 hover:text-white"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="flex justify-end gap-2">
            <button
              onClick={() => setActiveModal(null)}
              className="h-8 px-3.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
            >
              Cancel
            </button>
            <button
              disabled={files.length === 0 || merging}
              onClick={() => void handleMerge()}
              className="h-8 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold disabled:opacity-40"
            >
              {merging ? 'Combining...' : `Combine ${files.length} PDF${files.length === 1 ? '' : 's'}`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
