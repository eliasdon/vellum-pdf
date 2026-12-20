import React, { useState } from 'react';
import {
  Clock,
  Edit3,
  FilePlus2,
  FileText,
  FolderOpen,
  Images,
  Layers,
  PenTool,
  ShieldAlert,
  Trash2,
  UploadCloud,
} from 'lucide-react';
import { VellumLogo } from '@/components/common/VellumLogo';
import { useAppStore } from '@/store/useAppStore';

export const WelcomeScreen: React.FC = () => {
  const {
    openPdfViaDialog,
    openPdfPath,
    openPdfFileObject,
    setActiveModal,
    recentFiles,
    loadLocalPreferences,
    engineInfo,
    pushToast,
  } = useAppStore();

  const [dragging, setDragging] = useState(false);

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragging(false);
    const files = Array.from(e.dataTransfer.files).filter((f) =>
      f.name.toLowerCase().endsWith('.pdf'),
    );
    if (files.length === 0) {
      pushToast({ kind: 'warning', title: 'Drop one or more .pdf files to open' });
      return;
    }
    for (const f of files) {
      const p = window.vellumDesktop?.getDroppedFilePath(f) || '';
      if (p) {
        await openPdfPath(p);
      } else {
        await openPdfFileObject(f);
      }
    }
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => void handleDrop(e)}
      className="flex-1 overflow-y-auto bg-gradient-to-b from-[#0f1117] via-[#0c0d12] to-[#09090b] flex flex-col items-center justify-center px-6 py-10 relative"
    >
      <div className="w-full max-w-4xl space-y-8">
        {/* Browser Preview Helper Banner when opened outside Electron Desktop */}
        {!window.vellumDesktop && engineInfo.status === 'error' && (
          <div className="rounded-xl bg-amber-500/15 border border-amber-500/40 px-4 py-3 text-xs text-amber-200 flex items-center justify-between gap-3">
            <div>
              <strong className="font-semibold">Browser Dev Preview Detected (Engine Offline):</strong>{' '}
              Vellum PDF is a native Windows Electron desktop app. Use the Vellum PDF desktop window launched by{' '}
              <code className="px-1.5 py-0.5 rounded bg-zinc-900 text-amber-100">npm run dev</code> (localhost:5173 is only Vite&apos;s internal UI bundler).
            </div>
          </div>
        )}

        {/* Hero Brand Header */}
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
          <div className="flex items-center gap-4">
            <VellumLogo size={56} className="shrink-0 drop-shadow-xl" />
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-white">Vellum PDF Studio</h1>
              <p className="text-sm text-zinc-400 mt-0.5">
                Offline Windows PDF editor with inline editing, 1-click PII redaction, signing, pen & conversion.
              </p>
            </div>
          </div>

          <button
            onClick={() => void openPdfViaDialog()}
            className="h-10 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold flex items-center gap-2 shadow-lg shadow-indigo-900/40 self-start md:self-auto transition-colors"
          >
            <FolderOpen className="w-4 h-4" />
            Open PDF
          </button>
        </div>

        {/* Primary Action Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          <ActionCard
            icon={<FolderOpen className="w-5 h-5 text-indigo-400" />}
            title="Open PDF"
            desc="Browse, annotate, sign, redact PII, or inline edit any PDF"
            onClick={() => void openPdfViaDialog()}
          />
          <ActionCard
            icon={<FilePlus2 className="w-5 h-5 text-emerald-400" />}
            title="New Blank PDF"
            desc="Create a clean white, ruled, grid, or dotted page & draw or type"
            onClick={() => setActiveModal('new-blank')}
          />
          <ActionCard
            icon={<Layers className="w-5 h-5 text-sky-400" />}
            title="Combine PDFs"
            desc="Merge multiple PDFs with custom order & page ranges"
            onClick={() => setActiveModal('combine')}
          />
          <ActionCard
            icon={<Images className="w-5 h-5 text-amber-400" />}
            title="Images to PDF"
            desc="Convert PNG, JPEG, WebP, or TIFF images into a clean PDF"
            onClick={() => setActiveModal('images-to-pdf')}
          />
        </div>

        {/* Highlighted Capabilities Strip */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <FeatureBadge
            icon={<ShieldAlert className="w-4 h-4 text-rose-400" />}
            title="True 1-Click PII Redaction"
            desc="Detects SIN, SSN, names, addresses, emails, phones & IDs locally — strips text permanently & covers in solid black."
          />
          <FeatureBadge
            icon={<Edit3 className="w-4 h-4 text-indigo-400" />}
            title="Acrobat-Style Inline Edit"
            desc="Click Edit PDF to modify existing text blocks, fonts, colors, and move or resize embedded images right on the page."
          />
          <FeatureBadge
            icon={<PenTool className="w-4 h-4 text-emerald-400" />}
            title="Pen, Comments & Signatures"
            desc="Smooth freehand drawing, highlights, threaded comments, rubber stamps, and reusable drawn or typed signatures."
          />
        </div>

        {/* Recent Files or Dropzone */}
        <div className="rounded-2xl bg-zinc-900/55 border border-zinc-800/80 p-4">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2 text-xs font-semibold text-zinc-300 uppercase tracking-wider">
              <Clock className="w-3.5 h-3.5 text-zinc-500" />
              Recent Documents
            </div>
            {recentFiles.length > 0 && window.vellumDesktop && (
              <button
                onClick={async () => {
                  await window.vellumDesktop?.clearRecentFiles();
                  await loadLocalPreferences();
                }}
                className="text-[11px] text-zinc-500 hover:text-zinc-300 flex items-center gap-1"
              >
                <Trash2 className="w-3 h-3" />
                Clear
              </button>
            )}
          </div>

          {recentFiles.length === 0 ? (
            <div className="py-8 text-center border border-dashed border-zinc-800 rounded-xl">
              <UploadCloud className="w-7 h-7 text-zinc-600 mx-auto mb-2" />
              <div className="text-xs text-zinc-400">
                Drag & drop any PDF file anywhere in this window, or press <kbd className="px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-300">Ctrl+O</kbd>
              </div>
            </div>
          ) : (
            <div className="divide-y divide-zinc-800/60">
              {recentFiles.slice(0, 6).map((f) => (
                <button
                  key={f.path}
                  onClick={() => void openPdfPath(f.path)}
                  className="w-full py-2 px-2 rounded-lg hover:bg-zinc-800/70 flex items-center justify-between gap-3 text-left transition-colors"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <FileText className="w-4 h-4 text-indigo-400 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-zinc-200 truncate">{f.name}</div>
                      <div className="text-[11px] text-zinc-500 truncate">{f.path}</div>
                    </div>
                  </div>
                  <span className="text-[11px] text-zinc-500 shrink-0">
                    {new Date(f.openedAt).toLocaleDateString()}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {dragging && (
        <div className="fixed inset-0 z-50 bg-indigo-950/80 backdrop-blur-sm flex items-center justify-center pointer-events-none">
          <div className="rounded-2xl border-2 border-dashed border-indigo-400 bg-zinc-900 px-12 py-10 text-center shadow-2xl">
            <UploadCloud className="w-12 h-12 text-indigo-400 mx-auto mb-2" />
            <div className="text-lg font-semibold text-white">Drop PDF to open</div>
          </div>
        </div>
      )}
    </div>
  );
};

const ActionCard: React.FC<{
  icon: React.ReactNode;
  title: string;
  desc: string;
  onClick: () => void;
}> = ({ icon, title, desc, onClick }) => (
  <button
    onClick={onClick}
    className="group text-left p-4 rounded-2xl bg-zinc-900/80 hover:bg-zinc-800/90 border border-zinc-800 hover:border-indigo-500/50 transition-all shadow-sm hover:shadow-lg"
  >
    <div className="w-10 h-10 rounded-xl bg-zinc-950 border border-zinc-800 group-hover:border-zinc-700 flex items-center justify-center mb-3">
      {icon}
    </div>
    <div className="text-sm font-semibold text-zinc-100">{title}</div>
    <div className="text-xs text-zinc-400 mt-1 leading-relaxed">{desc}</div>
  </button>
);

const FeatureBadge: React.FC<{ icon: React.ReactNode; title: string; desc: string }> = ({
  icon,
  title,
  desc,
}) => (
  <div className="rounded-xl bg-zinc-900/45 border border-zinc-800/70 p-3 flex items-start gap-2.5">
    <div className="mt-0.5 shrink-0">{icon}</div>
    <div>
      <div className="font-semibold text-zinc-200">{title}</div>
      <div className="text-[11px] text-zinc-500 mt-0.5 leading-relaxed">{desc}</div>
    </div>
  </div>
);
