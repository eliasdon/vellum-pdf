import React, { useState } from 'react';
import { ArrowDown, ArrowUp, ImagePlus, Images, Trash2, X } from 'lucide-react';
import { engineClient } from '@/api/engineClient';
import { useAppStore } from '@/store/useAppStore';

export const ImagesToPdfModal: React.FC = () => {
  const { activeModal, setActiveModal, upsertDocument, pushToast } = useAppStore();
  const [imagePaths, setImagePaths] = useState<string[]>([]);
  const [pageSize, setPageSize] = useState<'fit' | 'letter' | 'a4'>('fit');
  const [marginPt, setMarginPt] = useState(18);
  const [title, setTitle] = useState('Images.pdf');
  const [converting, setConverting] = useState(false);

  if (activeModal !== 'images-to-pdf') return null;

  const handleAddImages = async () => {
    if (!window.vellumDesktop) return;
    const picked = await window.vellumDesktop.openImagesDialog();
    if (picked.length) setImagePaths((prev) => [...prev, ...picked]);
  };

  const move = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= imagePaths.length) return;
    const copy = [...imagePaths];
    const [item] = copy.splice(idx, 1);
    copy.splice(target, 0, item);
    setImagePaths(copy);
  };

  const handleConvert = async () => {
    if (imagePaths.length === 0) return;
    setConverting(true);
    try {
      const summary = await engineClient.imagesToPdf({
        image_paths: imagePaths,
        page_size: pageSize,
        margin_pt: marginPt,
        title: title.trim() || 'Images.pdf',
        open_in_workspace: true,
      });
      upsertDocument(summary, true);
      setImagePaths([]);
      setActiveModal(null);
      pushToast({
        kind: 'success',
        title: `Created PDF from ${summary.page_count} image${summary.page_count === 1 ? '' : 's'}`,
      });
    } catch (err) {
      pushToast({ kind: 'error', title: 'Conversion failed', detail: String(err) });
    } finally {
      setConverting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl bg-zinc-900 border border-zinc-700/80 shadow-2xl overflow-hidden text-xs">
        <div className="px-5 py-3.5 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Images className="w-4 h-4 text-amber-400" />
            <h2 className="text-sm font-semibold text-white">Convert Images to PDF</h2>
          </div>
          <button
            onClick={() => setActiveModal(null)}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-3 gap-2">
            <label className="col-span-2 block">
              <span className="text-zinc-400">PDF Name</span>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="mt-1 w-full h-8 px-2.5 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-100"
              />
            </label>
            <label className="block">
              <span className="text-zinc-400">Page Fit</span>
              <select
                value={pageSize}
                onChange={(e) => setPageSize(e.target.value as typeof pageSize)}
                className="mt-1 w-full h-8 px-2 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-100"
              >
                <option value="fit">Fit to Image</option>
                <option value="letter">US Letter</option>
                <option value="a4">A4</option>
              </select>
            </label>
          </div>

          <div className="flex items-center justify-between">
            <label className="flex items-center gap-2 text-zinc-400">
              Margin ({marginPt}pt)
              <input
                type="range"
                min={0}
                max={72}
                step={6}
                value={marginPt}
                onChange={(e) => setMarginPt(Number(e.target.value))}
                className="w-28 accent-indigo-500"
              />
            </label>
            <button
              onClick={() => void handleAddImages()}
              className="h-8 px-3 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-100 font-medium flex items-center gap-1.5"
            >
              <ImagePlus className="w-3.5 h-3.5 text-amber-400" />
              Add Images...
            </button>
          </div>

          <div className="min-h-[140px] max-h-56 overflow-y-auto rounded-xl bg-zinc-950 border border-zinc-800 p-2 space-y-1.5">
            {imagePaths.length === 0 ? (
              <div className="h-32 flex items-center justify-center text-zinc-500">
                Select PNG, JPG, WebP, BMP, or TIFF images to combine into a PDF.
              </div>
            ) : (
              imagePaths.map((p, idx) => (
                <div
                  key={`${p}_${idx}`}
                  className="p-2 rounded-lg bg-zinc-900 border border-zinc-800 flex items-center gap-2"
                >
                  <span className="w-5 text-center font-mono text-zinc-500">{idx + 1}</span>
                  <span className="flex-1 truncate text-zinc-200">{p.split(/[\\/]/).pop()}</span>
                  <button
                    onClick={() => move(idx, -1)}
                    disabled={idx === 0}
                    className="p-1 rounded hover:bg-zinc-800 disabled:opacity-30"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => move(idx, 1)}
                    disabled={idx === imagePaths.length - 1}
                    className="p-1 rounded hover:bg-zinc-800 disabled:opacity-30"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setImagePaths((prev) => prev.filter((_, i) => i !== idx))}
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
              disabled={imagePaths.length === 0 || converting}
              onClick={() => void handleConvert()}
              className="h-8 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold disabled:opacity-40"
            >
              {converting ? 'Converting...' : 'Create PDF'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
