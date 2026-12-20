import React, { useState } from 'react';
import { Loader2, ScanText, Sparkles, X } from 'lucide-react';
import { engineClient } from '@/api/engineClient';
import { useAppStore } from '@/store/useAppStore';

export const OcrModal: React.FC = () => {
  const {
    activeModal,
    setActiveModal,
    documents,
    activeDocId,
    currentPage,
    upsertDocument,
    setActiveTool,
    setBusyMessage,
    pushToast,
  } = useAppStore();

  const [scope, setScope] = useState<'all' | 'current'>('all');
  const [mode, setMode] = useState<'auto' | 'scanned_only' | 'force_all'>('auto');
  const [dpi, setDpi] = useState<number>(200);
  const [running, setRunning] = useState(false);

  const activeDoc = documents.find((d) => d.doc_id === activeDocId) ?? null;
  if (activeModal !== 'ocr' || !activeDoc) return null;

  const handleRunOcr = async () => {
    setRunning(true);
    setBusyMessage('Running offline OCR (recognizing text)...');
    try {
      const res = await engineClient.runOcr(activeDoc.doc_id, {
        page_indices: scope === 'current' ? [currentPage] : undefined,
        dpi,
        mode,
      });
      upsertDocument(res.document, true);
      setActiveModal(null);
      setActiveTool('select');

      if (res.words_recognized === 0) {
        pushToast({
          kind: 'info',
          title: 'No new image/scanned text found',
          detail:
            mode === 'scanned_only'
              ? 'Pages already contain selectable text. Switch to Smart or Full Page Re-OCR to scan embedded images.'
              : 'All readable text on these pages is already selectable.',
        });
      } else {
        pushToast({
          kind: 'success',
          title: `OCR complete: ${res.words_recognized} words recognized`,
          detail: `Embedded searchable & highlightable text across ${res.pages_processed.length} page${res.pages_processed.length === 1 ? '' : 's'} (Ctrl+F, Highlight, Copy & PII Redact ready).`,
        });
      }
    } catch (err) {
      pushToast({
        kind: 'error',
        title: 'OCR failed',
        detail: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setRunning(false);
      setBusyMessage(null);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
      <div
        data-testid="ocr-modal"
        className="w-full max-w-lg rounded-2xl bg-zinc-900 border border-zinc-700/80 shadow-2xl overflow-hidden text-xs"
      >
        <div className="px-5 py-3.5 border-b border-zinc-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ScanText className="w-4 h-4 text-sky-400" />
            <h2 className="text-sm font-semibold text-white">OCR — Recognize Text</h2>
          </div>
          <button
            disabled={running}
            onClick={() => setActiveModal(null)}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800 disabled:opacity-35"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          <div className="rounded-xl bg-sky-950/35 border border-sky-500/30 p-3 flex items-start gap-2.5 text-zinc-300 leading-relaxed">
            <Sparkles className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
            <div>
              Runs <strong className="text-white">100% offline</strong> (RapidOCR ONNX). Embeds a pixel-aligned invisible text layer so scanned PDFs and embedded images become selectable, highlightable, <kbd className="px-1 rounded bg-zinc-800 text-zinc-200">Ctrl+F</kbd> searchable, and PII-redactable without altering page visuals.
            </div>
          </div>

          {/* Scope */}
          <div>
            <span className="text-zinc-400 block mb-1.5 font-medium">Pages to Recognize</span>
            <div className="grid grid-cols-2 gap-2">
              <button
                onClick={() => setScope('all')}
                className={`h-8 rounded-lg border font-medium transition-colors ${
                  scope === 'all'
                    ? 'bg-indigo-600/20 border-indigo-500 text-indigo-200'
                    : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:border-zinc-700'
                }`}
              >
                All Pages ({activeDoc.page_count})
              </button>
              <button
                onClick={() => setScope('current')}
                className={`h-8 rounded-lg border font-medium transition-colors ${
                  scope === 'current'
                    ? 'bg-indigo-600/20 border-indigo-500 text-indigo-200'
                    : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:border-zinc-700'
                }`}
              >
                Current Page (p.{currentPage + 1})
              </button>
            </div>
          </div>

          {/* Mode */}
          <div>
            <span className="text-zinc-400 block mb-1.5 font-medium">Recognition Mode</span>
            <div className="space-y-1.5">
              {(
                [
                  [
                    'auto',
                    'Smart (Scans + Embedded Images) — Recommended',
                    'Preserves existing digital text; adds searchable text to scans & embedded images',
                  ],
                  [
                    'scanned_only',
                    'Scanned Pages Only',
                    'Fastest — skips pages that already contain selectable text',
                  ],
                  [
                    'force_all',
                    'Full Page Re-OCR',
                    'Recognizes all text across the entire rendered page image',
                  ],
                ] as const
              ).map(([id, title, desc]) => (
                <button
                  key={id}
                  onClick={() => setMode(id)}
                  className={`w-full text-left p-2.5 rounded-xl border transition-all ${
                    mode === id
                      ? 'bg-indigo-600/15 border-indigo-500 text-zinc-100'
                      : 'bg-zinc-950/70 border-zinc-800 text-zinc-300 hover:border-zinc-700'
                  }`}
                >
                  <div className="font-semibold">{title}</div>
                  <div className="text-[11px] text-zinc-400 mt-0.5">{desc}</div>
                </button>
              ))}
            </div>
          </div>

          {/* DPI */}
          <label className="block">
            <span className="text-zinc-400 font-medium">Scan Resolution (DPI)</span>
            <select
              value={dpi}
              onChange={(e) => setDpi(Number(e.target.value))}
              className="mt-1 w-full h-8 px-2.5 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-100"
            >
              <option value={150}>150 DPI — Fast (Large clean text)</option>
              <option value={200}>200 DPI — Balanced (Recommended)</option>
              <option value={300}>300 DPI — High Accuracy (Small print / dense scans)</option>
            </select>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              disabled={running}
              onClick={() => setActiveModal(null)}
              className="h-8 px-3.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              disabled={running}
              onClick={() => void handleRunOcr()}
              className="h-8 px-4 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-semibold flex items-center gap-1.5 disabled:opacity-50"
            >
              {running ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Recognizing Text...
                </>
              ) : (
                <>
                  <ScanText className="w-3.5 h-3.5" />
                  Run OCR Now
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
