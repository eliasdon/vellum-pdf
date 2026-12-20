import React from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Italic,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import { AVAILABLE_FONTS, PRESET_STAMPS } from '@/registry/toolRegistry';
import { useAppStore } from '@/store/useAppStore';

const INK_SWATCHES = ['#111827', '#1d4ed8', '#dc2626', '#16a34a', '#7c3aed', '#ea580c'];
const ANNOT_SWATCHES = ['#facc15', '#4ade80', '#38bdf8', '#fb7185', '#c084fc', '#f97316'];

export const ToolOptionsBar: React.FC = () => {
  const {
    activeDocId,
    activeTool,
    setActiveTool,
    toolOptions,
    updateToolOptions,
    activeSignature,
    signatureSignerName,
    signatureIncludeTimestamp,
    setSignatureMeta,
    runOneClickRedactAllPii,
    scanActivePii,
  } = useAppStore();

  if (!activeDocId) return null;
  if (activeTool === 'select' || activeTool === 'hand') return null;

  return (
    <div className="h-10 bg-zinc-900/75 border-b border-zinc-800/80 px-3 flex items-center justify-between gap-3 text-xs shrink-0 z-20 overflow-x-auto">
      {/* Inline Edit & Add Text Controls */}
      {(activeTool === 'edit' || activeTool === 'add-text') && (
        <div className="flex items-center gap-2">
          <span className="px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 font-semibold border border-indigo-500/30">
            {activeTool === 'edit' ? 'Edit PDF Mode' : 'Add Text Mode'}
          </span>

          <select
            value={toolOptions.fontFamily}
            onChange={(e) => updateToolOptions({ fontFamily: e.target.value })}
            className="h-7 px-2 rounded-md bg-zinc-950 border border-zinc-700 text-zinc-200 focus:outline-none focus:border-indigo-500"
          >
            {AVAILABLE_FONTS.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>

          <select
            value={toolOptions.fontSize}
            onChange={(e) => updateToolOptions({ fontSize: Number(e.target.value) })}
            className="h-7 px-1.5 rounded-md bg-zinc-950 border border-zinc-700 text-zinc-200 focus:outline-none focus:border-indigo-500"
          >
            {[8, 9, 10, 11, 12, 13, 14, 16, 18, 20, 24, 28, 36, 48].map((sz) => (
              <option key={sz} value={sz}>
                {sz} pt
              </option>
            ))}
          </select>

          <button
            onClick={() => updateToolOptions({ fontBold: !toolOptions.fontBold })}
            title="Bold"
            className={`h-7 w-7 rounded-md flex items-center justify-center ${
              toolOptions.fontBold ? 'bg-indigo-600 text-white' : 'bg-zinc-800 text-zinc-300 hover:text-white'
            }`}
          >
            <Bold className="w-3.5 h-3.5" />
          </button>
          <button
            onClick={() => updateToolOptions({ fontItalic: !toolOptions.fontItalic })}
            title="Italic"
            className={`h-7 w-7 rounded-md flex items-center justify-center ${
              toolOptions.fontItalic ? 'bg-indigo-600 text-white' : 'bg-zinc-800 text-zinc-300 hover:text-white'
            }`}
          >
            <Italic className="w-3.5 h-3.5" />
          </button>

          <div className="flex items-center bg-zinc-950 rounded-md border border-zinc-800 p-0.5">
            {(
              [
                ['left', AlignLeft],
                ['center', AlignCenter],
                ['right', AlignRight],
              ] as const
            ).map(([align, Icon]) => (
              <button
                key={align}
                onClick={() => updateToolOptions({ textAlign: align })}
                className={`h-6 w-6 rounded flex items-center justify-center ${
                  toolOptions.textAlign === align ? 'bg-zinc-700 text-white' : 'text-zinc-400 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
              </button>
            ))}
          </div>

          <label className="flex items-center gap-1.5 text-zinc-400">
            Color
            <input
              type="color"
              value={toolOptions.fontColor}
              onChange={(e) => updateToolOptions({ fontColor: e.target.value })}
              className="w-6 h-6 rounded border border-zinc-700 bg-transparent cursor-pointer"
            />
          </label>

          <span className="text-zinc-400 hidden lg:inline ml-2">
            {activeTool === 'edit'
              ? 'Click text to edit • Drag items to move • Drag empty area to multi-select.'
              : 'Click anywhere on a page to insert a new editable text box.'}
          </span>
        </div>
      )}

      {/* Freehand Pen Controls */}
      {activeTool === 'pen' && (
        <div className="flex items-center gap-3">
          <span className="px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 font-semibold border border-indigo-500/30">
            Freehand Pen
          </span>
          <div className="flex items-center gap-1.5">
            {INK_SWATCHES.map((c) => (
              <button
                key={c}
                onClick={() => updateToolOptions({ penColor: c })}
                className={`w-5 h-5 rounded-full border-2 transition-transform ${
                  toolOptions.penColor === c ? 'border-white scale-110' : 'border-zinc-700'
                }`}
                style={{ backgroundColor: c }}
              />
            ))}
            <input
              type="color"
              value={toolOptions.penColor}
              onChange={(e) => updateToolOptions({ penColor: e.target.value })}
              className="w-6 h-6 rounded bg-transparent cursor-pointer"
            />
          </div>
          <label className="flex items-center gap-2 text-zinc-300">
            Size ({toolOptions.penWidth.toFixed(1)}pt)
            <input
              type="range"
              min={1}
              max={18}
              step={0.5}
              value={toolOptions.penWidth}
              onChange={(e) => updateToolOptions({ penWidth: Number(e.target.value) })}
              className="w-24 accent-indigo-500"
            />
          </label>
          <label className="flex items-center gap-2 text-zinc-300">
            Opacity ({Math.round(toolOptions.penOpacity * 100)}%)
            <input
              type="range"
              min={0.2}
              max={1}
              step={0.05}
              value={toolOptions.penOpacity}
              onChange={(e) => updateToolOptions({ penOpacity: Number(e.target.value) })}
              className="w-20 accent-indigo-500"
            />
          </label>
        </div>
      )}

      {/* Highlight / Shapes / Note / Callout Controls */}
      {['highlight', 'underline', 'strikeout', 'note', 'freetext', 'rectangle', 'ellipse', 'line', 'arrow'].includes(
        activeTool,
      ) && (
        <div className="flex items-center gap-3">
          <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 font-semibold border border-amber-500/30 capitalize">
            {activeTool} Tool
          </span>
          <div className="flex items-center gap-1.5">
            {ANNOT_SWATCHES.map((c) => (
              <button
                key={c}
                onClick={() => updateToolOptions({ annotColor: c })}
                className={`w-5 h-5 rounded-full border-2 ${
                  toolOptions.annotColor === c ? 'border-white scale-110' : 'border-zinc-700'
                }`}
                style={{ backgroundColor: c }}
              />
            ))}
            <input
              type="color"
              value={toolOptions.annotColor}
              onChange={(e) => updateToolOptions({ annotColor: e.target.value })}
              className="w-6 h-6 rounded bg-transparent cursor-pointer"
            />
          </div>
          {['rectangle', 'ellipse', 'line', 'arrow'].includes(activeTool) && (
            <label className="flex items-center gap-2 text-zinc-300">
              Stroke ({toolOptions.annotStrokeWidth}pt)
              <input
                type="range"
                min={1}
                max={12}
                step={0.5}
                value={toolOptions.annotStrokeWidth}
                onChange={(e) => updateToolOptions({ annotStrokeWidth: Number(e.target.value) })}
                className="w-20 accent-indigo-500"
              />
            </label>
          )}
          <label className="flex items-center gap-1.5 text-zinc-400">
            Author:
            <input
              type="text"
              value={toolOptions.authorName}
              onChange={(e) => updateToolOptions({ authorName: e.target.value })}
              className="h-6 w-28 px-2 rounded bg-zinc-950 border border-zinc-700 text-zinc-200 focus:outline-none focus:border-indigo-500"
            />
          </label>
        </div>
      )}

      {/* Rubber Stamp Controls */}
      {activeTool === 'stamp' && (
        <div className="flex items-center gap-2">
          <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 font-semibold border border-emerald-500/30">
            Stamp Tool
          </span>
          {PRESET_STAMPS.map((st) => (
            <button
              key={st.label}
              onClick={() => updateToolOptions({ stampText: st.label, stampColor: st.color })}
              className={`h-6 px-2 rounded border text-[11px] font-bold tracking-wide transition-all ${
                toolOptions.stampText === st.label
                  ? 'ring-2 ring-white/80'
                  : 'opacity-80 hover:opacity-100'
              }`}
              style={{
                borderColor: st.color,
                color: st.color,
                backgroundColor: `${st.color}18`,
              }}
            >
              {st.label}
            </button>
          ))}
          <input
            type="text"
            value={toolOptions.stampText}
            onChange={(e) => updateToolOptions({ stampText: e.target.value })}
            placeholder="Custom stamp..."
            className="h-7 w-32 px-2 rounded bg-zinc-950 border border-zinc-700 text-zinc-200 focus:outline-none focus:border-indigo-500"
          />
          <span className="text-zinc-400 hidden xl:inline">Click anywhere on a page to stamp.</span>
        </div>
      )}

      {/* Signature Placement Mode */}
      {activeTool === 'signature' && (
        <div className="flex items-center gap-3">
          <span className="px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 font-semibold border border-indigo-500/30">
            Signature Placement
          </span>
          {activeSignature ? (
            <>
              <img
                src={activeSignature.dataUrl}
                alt={activeSignature.label}
                className="h-7 px-2 py-0.5 rounded bg-white border border-zinc-700 object-contain"
              />
              <input
                type="text"
                value={signatureSignerName}
                onChange={(e) => setSignatureMeta(e.target.value, signatureIncludeTimestamp)}
                placeholder="Signer name (optional)"
                className="h-7 w-40 px-2 rounded bg-zinc-950 border border-zinc-700 text-zinc-200 focus:outline-none focus:border-indigo-500"
              />
              <label className="flex items-center gap-1.5 text-zinc-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={signatureIncludeTimestamp}
                  onChange={(e) => setSignatureMeta(signatureSignerName, e.target.checked)}
                  className="accent-indigo-500"
                />
                Add timestamp
              </label>
              <span className="text-zinc-400">Click anywhere on page to place signature.</span>
            </>
          ) : (
            <span className="text-amber-300">Open Sign modal to draw, type, or upload a signature first.</span>
          )}
        </div>
      )}

      {/* Manual Blackout Redact Mode */}
      {activeTool === 'redact-box' && (
        <div className="flex items-center gap-3">
          <span className="px-2 py-0.5 rounded bg-rose-600/25 text-rose-300 font-semibold border border-rose-500/40">
            Manual Blackout Redaction
          </span>
          <span className="text-zinc-300">
            Drag a box over any sensitive text or image to permanently strip & black it out.
          </span>
          <button
            onClick={() => void runOneClickRedactAllPii()}
            className="h-6 px-2.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-semibold flex items-center gap-1"
          >
            <ShieldAlert className="w-3 h-3" />
            Auto-Redact All PII
          </button>
          <button
            onClick={() => void scanActivePii()}
            className="h-6 px-2.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-200 flex items-center gap-1"
          >
            <ShieldCheck className="w-3 h-3" />
            Scan & Preview
          </button>
        </div>
      )}

      {/* Return to Select */}
      <button
        onClick={() => setActiveTool('select')}
        title="Exit Tool (Esc)"
        className="h-6 px-2 rounded text-zinc-400 hover:text-white hover:bg-zinc-800 flex items-center gap-1 shrink-0"
      >
        <X className="w-3.5 h-3.5" />
        Done
      </button>
    </div>
  );
};
