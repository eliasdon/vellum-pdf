import React, { useEffect, useRef, useState } from 'react';
import { Check, Eraser, PenTool, Trash2, Type, Upload, X } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';

const TYPED_STYLES = [
  { id: 'script1', label: 'Classic Script', font: 'italic 44px "Brush Script MT", "Segoe Script", cursive' },
  { id: 'script2', label: 'Executive', font: 'italic 38px "Lucida Handwriting", Georgia, serif' },
  { id: 'script3', label: 'Modern Cursive', font: 'italic 40px "Segoe Script", "Comic Sans MS", cursive' },
  { id: 'script4', label: 'Formal Serif', font: 'italic 36px Georgia, "Times New Roman", serif' },
];

export const SignatureModal: React.FC = () => {
  const {
    activeModal,
    setActiveModal,
    savedSignatures,
    addSavedSignature,
    deleteSavedSignature,
    armSignatureForPlacement,
    pushToast,
  } = useAppStore();

  const [tab, setTab] = useState<'draw' | 'type' | 'upload'>('draw');
  const [inkColor, setInkColor] = useState('#0f172a');
  const [label, setLabel] = useState('My Signature');
  const [typedName, setTypedName] = useState('');
  const [typedStyleIdx, setTypedStyleIdx] = useState(0);
  const [uploadedUrl, setUploadedUrl] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);
  const hasStrokeRef = useRef(false);

  useEffect(() => {
    if (activeModal === 'signature' && tab === 'draw') {
      clearCanvas();
    }
  }, [activeModal, tab]);

  if (activeModal !== 'signature') return null;

  const clearCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    hasStrokeRef.current = false;
  };

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * canvas.width,
      y: ((e.clientY - rect.top) / rect.height) * canvas.height,
    };
  };

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    canvas.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    hasStrokeRef.current = true;
    const pt = getCanvasPoint(e);
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    ctx.strokeStyle = inkColor;
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const pt = getCanvasPoint(e);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
  };

  const onPointerUp = () => {
    drawingRef.current = false;
  };

  const renderTypedToDataUrl = (): string | null => {
    if (!typedName.trim()) return null;
    const canvas = document.createElement('canvas');
    canvas.width = 520;
    canvas.height = 150;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = inkColor;
    ctx.font = TYPED_STYLES[typedStyleIdx].font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(typedName.trim(), canvas.width / 2, canvas.height / 2 + 4);
    return canvas.toDataURL('image/png');
  };

  const handleUploadImage = async () => {
    if (!window.vellumDesktop) return;
    const paths = await window.vellumDesktop.openImagesDialog();
    if (!paths.length) return;
    const dataUrl = await window.vellumDesktop.readImageAsDataUrl(paths[0]);
    setUploadedUrl(dataUrl);
  };

  const handleCreateAndPlace = async () => {
    let dataUrl: string | null = null;
    if (tab === 'draw') {
      if (!hasStrokeRef.current || !canvasRef.current) {
        pushToast({ kind: 'warning', title: 'Draw your signature first' });
        return;
      }
      dataUrl = canvasRef.current.toDataURL('image/png');
    } else if (tab === 'type') {
      dataUrl = renderTypedToDataUrl();
      if (!dataUrl) {
        pushToast({ kind: 'warning', title: 'Type your name to generate a signature' });
        return;
      }
    } else if (tab === 'upload') {
      dataUrl = uploadedUrl;
      if (!dataUrl) {
        pushToast({ kind: 'warning', title: 'Choose a signature PNG image first' });
        return;
      }
    }

    if (!dataUrl) return;
    const saved = await addSavedSignature(label || typedName || 'Signature', dataUrl);
    armSignatureForPlacement(saved);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-xl rounded-2xl bg-zinc-900 border border-zinc-700/80 shadow-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-zinc-800 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-white">Signature Studio</h2>
            <p className="text-xs text-zinc-400">Draw, type, upload, or reuse a saved signature.</p>
          </div>
          <button
            onClick={() => setActiveModal(null)}
            className="p-1.5 rounded-lg text-zinc-400 hover:text-white hover:bg-zinc-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          {/* Saved Signatures Vault */}
          {savedSignatures.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] uppercase tracking-wider text-zinc-500 font-semibold">
                Saved Signatures (Click to Place)
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {savedSignatures.map((sig) => (
                  <div
                    key={sig.id}
                    onClick={() => armSignatureForPlacement(sig)}
                    className="group relative rounded-xl bg-white p-2 border-2 border-transparent hover:border-indigo-500 cursor-pointer flex flex-col items-center shadow-sm"
                  >
                    <img src={sig.dataUrl} alt={sig.label} className="h-11 object-contain" />
                    <span className="text-[10px] text-zinc-600 font-medium mt-1 truncate max-w-full">
                      {sig.label}
                    </span>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        void deleteSavedSignature(sig.id);
                      }}
                      className="absolute top-1 right-1 p-1 rounded bg-zinc-900/80 text-zinc-300 hover:text-rose-400 opacity-0 group-hover:opacity-100"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Create Mode Tabs */}
          <div className="grid grid-cols-3 gap-1 bg-zinc-950 p-1 rounded-xl border border-zinc-800">
            {(
              [
                ['draw', 'Draw', PenTool],
                ['type', 'Type', Type],
                ['upload', 'Upload PNG', Upload],
              ] as const
            ).map(([id, name, Icon]) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`h-8 rounded-lg font-medium flex items-center justify-center gap-1.5 transition-colors ${
                  tab === id ? 'bg-indigo-600 text-white' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {name}
              </button>
            ))}
          </div>

          {/* Draw Pad */}
          {tab === 'draw' && (
            <div className="space-y-2">
              <div className="relative rounded-xl bg-white border border-zinc-700 overflow-hidden">
                <canvas
                  ref={canvasRef}
                  width={520}
                  height={160}
                  onPointerDown={onPointerDown}
                  onPointerMove={onPointerMove}
                  onPointerUp={onPointerUp}
                  className="w-full h-40 touch-none cursor-crosshair block"
                />
                <div className="absolute bottom-3 left-6 right-6 border-b border-dashed border-zinc-300 pointer-events-none" />
                <button
                  onClick={clearCanvas}
                  className="absolute top-2 right-2 px-2 py-1 rounded-md bg-zinc-900/80 hover:bg-zinc-900 text-zinc-200 text-[11px] flex items-center gap-1"
                >
                  <Eraser className="w-3 h-3" />
                  Clear
                </button>
              </div>
            </div>
          )}

          {/* Typed Signature */}
          {tab === 'type' && (
            <div className="space-y-2.5">
              <input
                type="text"
                value={typedName}
                onChange={(e) => setTypedName(e.target.value)}
                placeholder="Type your full name..."
                className="w-full h-9 px-3 rounded-lg bg-zinc-950 border border-zinc-700 text-sm text-white focus:outline-none focus:border-indigo-500"
              />
              <div className="grid grid-cols-2 gap-2">
                {TYPED_STYLES.map((st, idx) => (
                  <button
                    key={st.id}
                    onClick={() => setTypedStyleIdx(idx)}
                    className={`h-16 rounded-xl bg-white px-3 flex items-center justify-center border-2 transition-all overflow-hidden ${
                      typedStyleIdx === idx ? 'border-indigo-500 ring-2 ring-indigo-500/30' : 'border-zinc-700'
                    }`}
                  >
                    <span
                      style={{
                        color: inkColor,
                        fontFamily: st.font.replace(/^italic\s+\d+px\s+/, ''),
                        fontStyle: 'italic',
                        fontSize: '24px',
                      }}
                      className="truncate"
                    >
                      {typedName || 'Your Name'}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Upload PNG */}
          {tab === 'upload' && (
            <div className="rounded-xl border border-dashed border-zinc-700 bg-zinc-950 p-6 text-center space-y-3">
              {uploadedUrl ? (
                <div className="bg-white rounded-lg p-3 inline-block">
                  <img src={uploadedUrl} alt="Uploaded signature" className="h-20 object-contain" />
                </div>
              ) : (
                <div className="text-zinc-400">Select a transparent PNG or scan of your signature</div>
              )}
              <div>
                <button
                  onClick={() => void handleUploadImage()}
                  className="h-8 px-4 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-medium"
                >
                  Choose Signature Image...
                </button>
              </div>
            </div>
          )}

          {/* Color & Label Footer */}
          <div className="flex items-center justify-between gap-3 pt-1">
            <div className="flex items-center gap-2">
              <span className="text-zinc-400">Ink:</span>
              {['#0f172a', '#1d4ed8', '#047857'].map((c) => (
                <button
                  key={c}
                  onClick={() => setInkColor(c)}
                  className={`w-5 h-5 rounded-full border-2 ${
                    inkColor === c ? 'border-white scale-110' : 'border-zinc-700'
                  }`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
            <input
              type="text"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Signature label"
              className="flex-1 h-8 px-2.5 rounded-lg bg-zinc-950 border border-zinc-800 text-zinc-200 focus:outline-none focus:border-indigo-500"
            />
            <button
              onClick={() => void handleCreateAndPlace()}
              className="h-8 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-semibold flex items-center gap-1.5"
            >
              <Check className="w-3.5 h-3.5" />
              Save & Place
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
