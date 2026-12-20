import React, { useState } from 'react';
import { Droplets, Hash, Lock, Minimize2, Shield, X } from 'lucide-react';
import { engineClient } from '@/api/engineClient';
import { useAppStore } from '@/store/useAppStore';

export const SecurityOptimizeModal: React.FC = () => {
  const { activeModal, setActiveModal, documents, activeDocId, upsertDocument, pushToast } = useAppStore();

  const [tab, setTab] = useState<'watermark' | 'numbers' | 'compress' | 'encrypt'>('watermark');

  // Watermark
  const [wmText, setWmText] = useState('CONFIDENTIAL');
  const [wmOpacity, setWmOpacity] = useState(0.2);
  const [wmSize, setWmSize] = useState(52);
  const [wmColor, setWmColor] = useState('#64748b');

  // Page Numbers
  const [pnPos, setPnPos] = useState<'bottom-center' | 'bottom-right' | 'bottom-left' | 'top-right'>('bottom-center');
  const [pnFormat, setPnFormat] = useState('Page {page} of {total}');

  // Compress
  const [downsampleDpi, setDownsampleDpi] = useState<number>(150);

  // Encrypt
  const [userPassword, setUserPassword] = useState('');
  const [allowPrint, setAllowPrint] = useState(true);
  const [allowCopy, setAllowCopy] = useState(false);

  const [busy, setBusy] = useState(false);

  const activeDoc = documents.find((d) => d.doc_id === activeDocId) ?? null;
  if (activeModal !== 'security-tools' || !activeDoc) return null;

  const applyWatermark = async () => {
    setBusy(true);
    try {
      const updated = await engineClient.addWatermark(activeDoc.doc_id, {
        text: wmText,
        opacity: wmOpacity,
        font_size: wmSize,
        color: wmColor,
      });
      upsertDocument(updated, true);
      setActiveModal(null);
      pushToast({ kind: 'success', title: 'Watermark applied to all pages' });
    } catch (err) {
      pushToast({ kind: 'error', title: 'Watermark failed', detail: String(err) });
    } finally {
      setBusy(false);
    }
  };

  const applyPageNumbers = async () => {
    setBusy(true);
    try {
      const updated = await engineClient.addPageNumbers(activeDoc.doc_id, {
        position: pnPos,
        format_template: pnFormat,
      });
      upsertDocument(updated, true);
      setActiveModal(null);
      pushToast({ kind: 'success', title: 'Page numbers stamped on all pages' });
    } catch (err) {
      pushToast({ kind: 'error', title: 'Page numbers failed', detail: String(err) });
    } finally {
      setBusy(false);
    }
  };

  const applyCompress = async () => {
    setBusy(true);
    try {
      const res = await engineClient.compressPdf(activeDoc.doc_id, {
        downsample_images_dpi: downsampleDpi > 0 ? downsampleDpi : null,
      });
      upsertDocument(res.document, true);
      setActiveModal(null);
      pushToast({
        kind: 'success',
        title: `PDF optimized (${res.saved_percent}% smaller)`,
        detail: `${(res.original_bytes / 1024).toFixed(0)} KB → ${(res.compressed_bytes / 1024).toFixed(0)} KB`,
      });
    } catch (err) {
      pushToast({ kind: 'error', title: 'Optimization failed', detail: String(err) });
    } finally {
      setBusy(false);
    }
  };

  const applyEncrypt = async () => {
    if (!userPassword.trim()) {
      pushToast({ kind: 'warning', title: 'Enter a password first' });
      return;
    }
    if (!window.vellumDesktop) return;
    const outPath = await window.vellumDesktop.savePdfDialog(
      activeDoc.title.replace(/\.pdf$/i, '_protected.pdf'),
    );
    if (!outPath) return;

    setBusy(true);
    try {
      await engineClient.encryptPdf(activeDoc.doc_id, {
        output_path: outPath,
        user_password: userPassword,
        allow_print: allowPrint,
        allow_copy: allowCopy,
        allow_modify: false,
      });
      setUserPassword('');
      setActiveModal(null);
      pushToast({
        kind: 'success',
        title: 'AES-256 encrypted PDF saved',
        detail: outPath,
      });
    } catch (err) {
      pushToast({ kind: 'error', title: 'Encryption failed', detail: String(err) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-lg rounded-2xl bg-zinc-900 border border-zinc-700/80 shadow-2xl overflow-hidden text-xs">
        <div className="px-5 py-3.5 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-amber-400" />
            <h2 className="text-sm font-semibold text-white">Document Tools & Security</h2>
          </div>
          <button
            onClick={() => setActiveModal(null)}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="grid grid-cols-4 gap-1 bg-zinc-950 p-1 rounded-xl border border-zinc-800">
            {(
              [
                ['watermark', 'Watermark', Droplets],
                ['numbers', 'Page #', Hash],
                ['compress', 'Optimize', Minimize2],
                ['encrypt', 'Encrypt', Lock],
              ] as const
            ).map(([id, lbl, Icon]) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`h-8 rounded-lg font-medium flex items-center justify-center gap-1.5 ${
                  tab === id ? 'bg-indigo-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {lbl}
              </button>
            ))}
          </div>

          {tab === 'watermark' && (
            <div className="space-y-3">
              <label className="block">
                <span className="text-zinc-400">Watermark Text</span>
                <input
                  type="text"
                  value={wmText}
                  onChange={(e) => setWmText(e.target.value)}
                  className="mt-1 w-full h-9 px-3 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-100"
                />
              </label>
              <div className="grid grid-cols-3 gap-3">
                <label className="block">
                  <span className="text-zinc-400">Size ({wmSize}pt)</span>
                  <input
                    type="range"
                    min={20}
                    max={96}
                    value={wmSize}
                    onChange={(e) => setWmSize(Number(e.target.value))}
                    className="w-full mt-2 accent-indigo-500"
                  />
                </label>
                <label className="block">
                  <span className="text-zinc-400">Opacity ({Math.round(wmOpacity * 100)}%)</span>
                  <input
                    type="range"
                    min={0.08}
                    max={0.65}
                    step={0.02}
                    value={wmOpacity}
                    onChange={(e) => setWmOpacity(Number(e.target.value))}
                    className="w-full mt-2 accent-indigo-500"
                  />
                </label>
                <label className="block">
                  <span className="text-zinc-400">Color</span>
                  <input
                    type="color"
                    value={wmColor}
                    onChange={(e) => setWmColor(e.target.value)}
                    className="mt-1 w-full h-8 rounded bg-transparent cursor-pointer"
                  />
                </label>
              </div>
              <div className="flex justify-end">
                <button
                  disabled={busy}
                  onClick={() => void applyWatermark()}
                  className="h-8 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold"
                >
                  Apply Watermark
                </button>
              </div>
            </div>
          )}

          {tab === 'numbers' && (
            <div className="space-y-3">
              <label className="block">
                <span className="text-zinc-400">Format Template</span>
                <input
                  type="text"
                  value={pnFormat}
                  onChange={(e) => setPnFormat(e.target.value)}
                  className="mt-1 w-full h-9 px-3 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-100"
                />
              </label>
              <label className="block">
                <span className="text-zinc-400">Position</span>
                <select
                  value={pnPos}
                  onChange={(e) => setPnPos(e.target.value as typeof pnPos)}
                  className="mt-1 w-full h-8 px-2 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-100"
                >
                  <option value="bottom-center">Bottom Center</option>
                  <option value="bottom-right">Bottom Right</option>
                  <option value="bottom-left">Bottom Left</option>
                  <option value="top-right">Top Right</option>
                </select>
              </label>
              <div className="flex justify-end">
                <button
                  disabled={busy}
                  onClick={() => void applyPageNumbers()}
                  className="h-8 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold"
                >
                  Stamp Page Numbers
                </button>
              </div>
            </div>
          )}

          {tab === 'compress' && (
            <div className="space-y-3">
              <p className="text-zinc-400 leading-relaxed">
                Deduplicates PDF objects, compresses streams, and optionally downsamples high-resolution embedded images.
              </p>
              <label className="block">
                <span className="text-zinc-400">Image Downsampling</span>
                <select
                  value={downsampleDpi}
                  onChange={(e) => setDownsampleDpi(Number(e.target.value))}
                  className="mt-1 w-full h-8 px-2 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-100"
                >
                  <option value={0}>Lossless Stream Optimization Only</option>
                  <option value={200}>Balanced (200 DPI Images)</option>
                  <option value={150}>Compact (150 DPI Images)</option>
                  <option value={96}>Web / Email (96 DPI Images)</option>
                </select>
              </label>
              <div className="flex justify-end">
                <button
                  disabled={busy}
                  onClick={() => void applyCompress()}
                  className="h-8 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold"
                >
                  Optimize PDF Now
                </button>
              </div>
            </div>
          )}

          {tab === 'encrypt' && (
            <div className="space-y-3">
              <p className="text-zinc-400">
                Saves a password-protected copy encrypted with AES-256.
              </p>
              <label className="block">
                <span className="text-zinc-400">Document Open Password</span>
                <input
                  type="password"
                  value={userPassword}
                  onChange={(e) => setUserPassword(e.target.value)}
                  placeholder="Enter strong password..."
                  className="mt-1 w-full h-9 px-3 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-100"
                />
              </label>
              <div className="flex items-center gap-4">
                <label className="flex items-center gap-2 text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowPrint}
                    onChange={(e) => setAllowPrint(e.target.checked)}
                    className="accent-indigo-500"
                  />
                  Allow Printing
                </label>
                <label className="flex items-center gap-2 text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={allowCopy}
                    onChange={(e) => setAllowCopy(e.target.checked)}
                    className="accent-indigo-500"
                  />
                  Allow Text Copy
                </label>
              </div>
              <div className="flex justify-end">
                <button
                  disabled={busy || !userPassword.trim()}
                  onClick={() => void applyEncrypt()}
                  className="h-8 px-4 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-semibold disabled:opacity-40"
                >
                  Save Encrypted Copy...
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
