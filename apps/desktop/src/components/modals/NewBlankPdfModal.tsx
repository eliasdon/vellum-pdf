import React, { useState } from 'react';
import { FilePlus2, X } from 'lucide-react';
import { engineClient } from '@/api/engineClient';
import { useAppStore } from '@/store/useAppStore';

export const NewBlankPdfModal: React.FC = () => {
  const { activeModal, setActiveModal, upsertDocument, setActiveTool, pushToast } = useAppStore();

  const [title, setTitle] = useState('Untitled.pdf');
  const [pageSize, setPageSize] = useState<'letter' | 'a4' | 'legal' | 'tabloid'>('letter');
  const [orientation, setOrientation] = useState<'portrait' | 'landscape'>('portrait');
  const [pageCount, setPageCount] = useState(1);
  const [template, setTemplate] = useState<'blank' | 'ruled' | 'grid' | 'dot'>('blank');
  const [creating, setCreating] = useState(false);

  if (activeModal !== 'new-blank') return null;

  const handleCreate = async () => {
    setCreating(true);
    try {
      const summary = await engineClient.createBlankDocument({
        title: title.trim() || 'Untitled.pdf',
        page_size: pageSize,
        orientation,
        page_count: Math.max(1, Math.min(200, pageCount)),
        template,
      });
      upsertDocument(summary, true);
      setActiveModal(null);
      setActiveTool('add-text');
      pushToast({
        kind: 'success',
        title: `Created ${summary.title}`,
        detail: 'Ready to type with Text tool or draw with Pen tool.',
      });
    } catch (err) {
      pushToast({ kind: 'error', title: 'Could not create blank PDF', detail: String(err) });
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-zinc-900 border border-zinc-700/80 shadow-2xl overflow-hidden text-xs">
        <div className="px-5 py-3.5 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FilePlus2 className="w-4 h-4 text-emerald-400" />
            <h2 className="text-sm font-semibold text-white">New Blank PDF</h2>
          </div>
          <button
            onClick={() => setActiveModal(null)}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <label className="block">
            <span className="text-zinc-400">Document Name</span>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="mt-1 w-full h-9 px-3 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-100 focus:outline-none focus:border-indigo-500"
            />
          </label>

          <div className="grid grid-cols-3 gap-2.5">
            <label className="block">
              <span className="text-zinc-400">Page Size</span>
              <select
                value={pageSize}
                onChange={(e) => setPageSize(e.target.value as typeof pageSize)}
                className="mt-1 w-full h-8 px-2 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-200"
              >
                <option value="letter">US Letter</option>
                <option value="a4">A4</option>
                <option value="legal">Legal</option>
                <option value="tabloid">Tabloid</option>
              </select>
            </label>

            <label className="block">
              <span className="text-zinc-400">Orientation</span>
              <select
                value={orientation}
                onChange={(e) => setOrientation(e.target.value as typeof orientation)}
                className="mt-1 w-full h-8 px-2 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-200"
              >
                <option value="portrait">Portrait</option>
                <option value="landscape">Landscape</option>
              </select>
            </label>

            <label className="block">
              <span className="text-zinc-400">Pages</span>
              <input
                type="number"
                min={1}
                max={200}
                value={pageCount}
                onChange={(e) => setPageCount(Number(e.target.value) || 1)}
                className="mt-1 w-full h-8 px-2 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-200"
              />
            </label>
          </div>

          <div>
            <span className="text-zinc-400 block mb-1.5">Paper Style</span>
            <div className="grid grid-cols-4 gap-2">
              {(
                [
                  ['blank', 'Plain White'],
                  ['ruled', 'Ruled'],
                  ['grid', 'Grid'],
                  ['dot', 'Dot Grid'],
                ] as const
              ).map(([id, lbl]) => (
                <button
                  key={id}
                  onClick={() => setTemplate(id)}
                  className={`py-2.5 px-2 rounded-xl border text-center font-medium transition-all ${
                    template === id
                      ? 'bg-indigo-600/20 border-indigo-500 text-indigo-200'
                      : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:border-zinc-700'
                  }`}
                >
                  {lbl}
                </button>
              ))}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <button
              onClick={() => setActiveModal(null)}
              className="h-8 px-3.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200"
            >
              Cancel
            </button>
            <button
              disabled={creating}
              onClick={() => void handleCreate()}
              className="h-8 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold"
            >
              {creating ? 'Creating...' : 'Create PDF'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
