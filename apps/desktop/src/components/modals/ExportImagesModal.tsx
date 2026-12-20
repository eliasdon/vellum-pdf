import React, { useState } from 'react';
import { FolderOpen, ImageDown, X } from 'lucide-react';
import { engineClient } from '@/api/engineClient';
import { useAppStore } from '@/store/useAppStore';

export const ExportImagesModal: React.FC = () => {
  const { activeModal, setActiveModal, documents, activeDocId, currentPage, pushToast } = useAppStore();

  const [format, setFormat] = useState<'png' | 'jpeg' | 'webp' | 'tiff'>('png');
  const [dpi, setDpi] = useState(200);
  const [scope, setScope] = useState<'all' | 'current'>('all');
  const [outputDir, setOutputDir] = useState('');
  const [exporting, setExporting] = useState(false);

  const activeDoc = documents.find((d) => d.doc_id === activeDocId) ?? null;
  if (activeModal !== 'export-images' || !activeDoc) return null;

  const chooseFolder = async () => {
    if (!window.vellumDesktop) return;
    const dir = await window.vellumDesktop.selectFolderDialog();
    if (dir) setOutputDir(dir);
  };

  const handleExport = async () => {
    let targetDir = outputDir;
    if (!targetDir && window.vellumDesktop) {
      targetDir = (await window.vellumDesktop.selectFolderDialog()) || '';
      setOutputDir(targetDir);
    }
    if (!targetDir) return;

    setExporting(true);
    try {
      const res = await engineClient.exportImages(activeDoc.doc_id, {
        output_dir: targetDir,
        format,
        dpi,
        page_indices: scope === 'current' ? [currentPage] : undefined,
      });
      setActiveModal(null);
      pushToast({
        kind: 'success',
        title: `Exported ${res.count} ${format.toUpperCase()} file${res.count === 1 ? '' : 's'}`,
        detail: res.output_dir,
      });
      if (window.vellumDesktop) {
        await window.vellumDesktop.openPathInExplorer(res.output_dir);
      }
    } catch (err) {
      pushToast({ kind: 'error', title: 'Export failed', detail: String(err) });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-zinc-900 border border-zinc-700/80 shadow-2xl overflow-hidden text-xs">
        <div className="px-5 py-3.5 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ImageDown className="w-4 h-4 text-emerald-400" />
            <h2 className="text-sm font-semibold text-white">Export PDF to Images</h2>
          </div>
          <button
            onClick={() => setActiveModal(null)}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-zinc-400">Image Format</span>
              <select
                value={format}
                onChange={(e) => setFormat(e.target.value as typeof format)}
                className="mt-1 w-full h-8 px-2 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-100"
              >
                <option value="png">PNG (Lossless)</option>
                <option value="jpeg">JPEG (Compact)</option>
                <option value="webp">WebP (Modern)</option>
                <option value="tiff">Multi-Page TIFF</option>
              </select>
            </label>

            <label className="block">
              <span className="text-zinc-400">Resolution (DPI)</span>
              <select
                value={dpi}
                onChange={(e) => setDpi(Number(e.target.value))}
                className="mt-1 w-full h-8 px-2 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-100"
              >
                <option value={96}>96 DPI (Screen)</option>
                <option value={150}>150 DPI (Standard)</option>
                <option value={200}>200 DPI (Crisp)</option>
                <option value={300}>300 DPI (Print Quality)</option>
                <option value={600}>600 DPI (Ultra High)</option>
              </select>
            </label>
          </div>

          <div>
            <span className="text-zinc-400 block mb-1.5">Pages to Export</span>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setScope('all')}
                className={`h-8 rounded-lg border font-medium ${
                  scope === 'all'
                    ? 'bg-indigo-600/20 border-indigo-500 text-indigo-200'
                    : 'bg-zinc-950 border-zinc-800 text-zinc-400'
                }`}
              >
                All Pages ({activeDoc.page_count})
              </button>
              <button
                onClick={() => setScope('current')}
                className={`h-8 rounded-lg border font-medium ${
                  scope === 'current'
                    ? 'bg-indigo-600/20 border-indigo-500 text-indigo-200'
                    : 'bg-zinc-950 border-zinc-800 text-zinc-400'
                }`}
              >
                Current Page (p.{currentPage + 1})
              </button>
            </div>
          </div>

          <div>
            <span className="text-zinc-400 block mb-1">Output Folder</span>
            <div className="flex gap-2">
              <input
                type="text"
                value={outputDir}
                onChange={(e) => setOutputDir(e.target.value)}
                placeholder="Choose destination folder..."
                className="flex-1 h-8 px-2.5 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-200"
              />
              <button
                onClick={() => void chooseFolder()}
                className="h-8 px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 flex items-center gap-1"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                Browse
              </button>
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
              disabled={exporting}
              onClick={() => void handleExport()}
              className="h-8 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold"
            >
              {exporting ? 'Exporting...' : 'Export Images'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
