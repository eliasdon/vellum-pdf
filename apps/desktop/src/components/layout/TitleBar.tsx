import React, { useEffect, useRef, useState } from 'react';
import {
  Command,
  FilePlus2,
  FolderOpen,
  ImageDown,
  Images,
  Layers,
  Moon,
  Plus,
  Printer,
  Redo2,
  Save,
  Shield,
  Sun,
  Undo2,
  X,
  FileText,
  ChevronDown,
} from 'lucide-react';
import { engineClient } from '@/api/engineClient';
import { VellumLogo } from '@/components/common/VellumLogo';
import { useAppStore } from '@/store/useAppStore';

export const TitleBar: React.FC = () => {
  const {
    documents,
    activeDocId,
    setActiveDocId,
    closeTab,
    openPdfViaDialog,
    saveActiveDocument,
    undoActive,
    redoActive,
    setActiveModal,
    theme,
    toggleTheme,
    isMaximized,
    pushToast,
  } = useAppStore();

  const [fileMenuOpen, setFileMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const activeDoc = documents.find((d) => d.doc_id === activeDocId) ?? null;

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setFileMenuOpen(false);
      }
    };
    window.addEventListener('mousedown', onDocClick);
    return () => window.removeEventListener('mousedown', onDocClick);
  }, []);

  const handlePrint = async () => {
    setFileMenuOpen(false);
    if (!activeDoc) return;
    if (window.vellumDesktop) {
      const pdfUrl = engineClient.getDocumentPdfUrl(activeDoc.doc_id, activeDoc.version);
      await window.vellumDesktop.printPdfUrl(pdfUrl);
    } else {
      window.print();
    }
  };

  const handleExportText = async (format: 'txt' | 'md') => {
    setFileMenuOpen(false);
    if (!activeDoc || !window.vellumDesktop) return;
    const baseName = activeDoc.title.replace(/\.pdf$/i, '');
    const outPath = await window.vellumDesktop.saveTextDialog(`${baseName}.${format}`, format);
    if (!outPath) return;
    try {
      await engineClient.exportText(activeDoc.doc_id, outPath, format);
      pushToast({ kind: 'success', title: `Exported ${format.toUpperCase()}`, detail: outPath });
    } catch (err) {
      pushToast({
        kind: 'error',
        title: 'Export failed',
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  };

  return (
    <header className="titlebar-drag h-10 bg-zinc-950 dark:bg-zinc-950 light:bg-zinc-100 border-b border-zinc-800/80 flex items-center justify-between px-2 select-none shrink-0 z-40">
      {/* Left: Brand + File Menu + Quick History */}
      <div className="titlebar-no-drag flex items-center gap-1 shrink-0">
        <div className="flex items-center gap-2 pl-1.5 pr-2">
          <VellumLogo size={22} className="shrink-0 drop-shadow-sm" />
          <span className="text-xs font-semibold tracking-tight text-zinc-100 hidden sm:inline">
            Vellum
          </span>
        </div>

        {/* File Menu */}
        <div className="relative" ref={menuRef}>
          <button
            onClick={() => setFileMenuOpen((v) => !v)}
            className="h-7 px-2 rounded-md text-xs font-medium text-zinc-300 hover:text-white hover:bg-zinc-800/90 flex items-center gap-1 transition-colors"
          >
            File
            <ChevronDown className="w-3 h-3 opacity-70" />
          </button>

          {fileMenuOpen && (
            <div className="absolute left-0 top-8 w-60 rounded-xl bg-zinc-900 border border-zinc-700/80 shadow-2xl py-1.5 z-50 text-xs">
              <MenuItem
                icon={<FolderOpen className="w-3.5 h-3.5" />}
                label="Open PDF..."
                shortcut="Ctrl+O"
                onClick={() => {
                  setFileMenuOpen(false);
                  void openPdfViaDialog();
                }}
              />
              <MenuItem
                icon={<FilePlus2 className="w-3.5 h-3.5" />}
                label="New Blank PDF..."
                shortcut="Ctrl+N"
                onClick={() => {
                  setFileMenuOpen(false);
                  setActiveModal('new-blank');
                }}
              />
              <div className="my-1 border-t border-zinc-800" />
              <MenuItem
                icon={<Save className="w-3.5 h-3.5" />}
                label="Save"
                shortcut="Ctrl+S"
                disabled={!activeDoc}
                onClick={() => {
                  setFileMenuOpen(false);
                  void saveActiveDocument(false);
                }}
              />
              <MenuItem
                icon={<Save className="w-3.5 h-3.5" />}
                label="Save As..."
                shortcut="Ctrl+Shift+S"
                disabled={!activeDoc}
                onClick={() => {
                  setFileMenuOpen(false);
                  void saveActiveDocument(true);
                }}
              />
              <div className="my-1 border-t border-zinc-800" />
              <MenuItem
                icon={<Layers className="w-3.5 h-3.5" />}
                label="Combine / Merge PDFs..."
                onClick={() => {
                  setFileMenuOpen(false);
                  setActiveModal('combine');
                }}
              />
              <MenuItem
                icon={<Images className="w-3.5 h-3.5" />}
                label="Convert Images to PDF..."
                onClick={() => {
                  setFileMenuOpen(false);
                  setActiveModal('images-to-pdf');
                }}
              />
              <MenuItem
                icon={<ImageDown className="w-3.5 h-3.5" />}
                label="Export PDF to Images..."
                disabled={!activeDoc}
                onClick={() => {
                  setFileMenuOpen(false);
                  setActiveModal('export-images');
                }}
              />
              <MenuItem
                icon={<FileText className="w-3.5 h-3.5" />}
                label="Export to Plain Text (.txt)..."
                disabled={!activeDoc}
                onClick={() => void handleExportText('txt')}
              />
              <MenuItem
                icon={<FileText className="w-3.5 h-3.5" />}
                label="Export to Markdown (.md)..."
                disabled={!activeDoc}
                onClick={() => void handleExportText('md')}
              />
              <div className="my-1 border-t border-zinc-800" />
              <MenuItem
                icon={<Shield className="w-3.5 h-3.5" />}
                label="Optimize, Watermark & Encrypt..."
                disabled={!activeDoc}
                onClick={() => {
                  setFileMenuOpen(false);
                  setActiveModal('security-tools');
                }}
              />
              <MenuItem
                icon={<Printer className="w-3.5 h-3.5" />}
                label="Print..."
                shortcut="Ctrl+P"
                disabled={!activeDoc}
                onClick={() => void handlePrint()}
              />
            </div>
          )}
        </div>

        <div className="h-4 w-px bg-zinc-800 mx-0.5" />

        <button
          onClick={() => void saveActiveDocument(false)}
          disabled={!activeDoc}
          title="Save (Ctrl+S)"
          className="h-7 w-7 rounded-md flex items-center justify-center text-zinc-400 hover:text-white hover:bg-zinc-800 disabled:opacity-30 disabled:pointer-events-none transition-colors"
        >
          <Save className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => void undoActive()}
          disabled={!activeDoc?.can_undo}
          title="Undo (Ctrl+Z)"
          className="h-7 w-7 rounded-md flex items-center justify-center text-zinc-400 hover:text-white hover:bg-zinc-800 disabled:opacity-30 disabled:pointer-events-none transition-colors"
        >
          <Undo2 className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={() => void redoActive()}
          disabled={!activeDoc?.can_redo}
          title="Redo (Ctrl+Y)"
          className="h-7 w-7 rounded-md flex items-center justify-center text-zinc-400 hover:text-white hover:bg-zinc-800 disabled:opacity-30 disabled:pointer-events-none transition-colors"
        >
          <Redo2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Center: Multi-Document Tab Strip */}
      <div className="flex-1 flex items-center gap-1 px-3 overflow-x-auto min-w-0">
        {documents.map((doc) => {
          const isActive = doc.doc_id === activeDocId;
          return (
            <div
              key={doc.doc_id}
              onClick={() => setActiveDocId(doc.doc_id)}
              className={`titlebar-no-drag group h-7 max-w-[210px] min-w-[110px] px-2.5 rounded-md flex items-center gap-1.5 text-xs cursor-pointer transition-all border ${
                isActive
                  ? 'bg-zinc-800/95 border-zinc-700/80 text-zinc-100 shadow-sm'
                  : 'bg-transparent border-transparent text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200'
              }`}
            >
              <FileText className="w-3.5 h-3.5 shrink-0 text-indigo-400" />
              <span className="truncate flex-1 font-medium">{doc.title}</span>
              {doc.dirty && (
                <span
                  title="Unsaved changes"
                  className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0"
                />
              )}
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  void closeTab(doc.doc_id);
                }}
                title="Close Tab"
                className="w-4 h-4 rounded hover:bg-zinc-700 flex items-center justify-center opacity-60 group-hover:opacity-100 shrink-0"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          );
        })}

        <button
          onClick={() => setActiveModal('new-blank')}
          title="New Blank PDF (Ctrl+N)"
          className="titlebar-no-drag h-7 w-7 rounded-md flex items-center justify-center text-zinc-400 hover:text-white hover:bg-zinc-800 transition-colors shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Right: Command Palette, Theme, Native Windows Controls */}
      <div className="titlebar-no-drag flex items-center gap-1 shrink-0">
        <button
          onClick={() => setActiveModal('command-palette')}
          title="Command Palette (Ctrl+K)"
          className="h-6 px-2 rounded-md bg-zinc-900 border border-zinc-800 text-[11px] text-zinc-400 hover:text-zinc-200 hover:border-zinc-700 flex items-center gap-1.5 mr-1 transition-colors"
        >
          <Command className="w-3 h-3" />
          <span className="hidden md:inline">Commands</span>
          <kbd className="text-[10px] px-1 rounded bg-zinc-800 text-zinc-400">Ctrl+K</kbd>
        </button>

        <button
          data-testid="theme-toggle-btn"
          onClick={toggleTheme}
          title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
          className="h-7 w-7 rounded-md flex items-center justify-center text-zinc-300 hover:text-white hover:bg-zinc-800 transition-colors"
        >
          {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
        </button>

        {window.vellumDesktop && (
          <div className="flex items-center ml-1 h-10 -mr-2">
            <button
              onClick={() => void window.vellumDesktop?.windowMinimize()}
              title="Minimize"
              aria-label="Minimize"
              className="h-full w-11 flex items-center justify-center text-zinc-300 hover:bg-zinc-800 hover:text-white transition-colors"
            >
              <svg width="11" height="11" viewBox="0 0 11 11" fill="none" aria-hidden="true">
                <path d="M1 5.5H10" stroke="currentColor" strokeWidth="1.15" />
              </svg>
            </button>
            <button
              onClick={() => void window.vellumDesktop?.windowMaximizeToggle()}
              title={isMaximized ? 'Restore Down' : 'Maximize'}
              aria-label={isMaximized ? 'Restore Down' : 'Maximize'}
              data-testid="window-maximize-btn"
              className="h-full w-11 flex items-center justify-center text-zinc-300 hover:bg-zinc-800 hover:text-white transition-colors"
            >
              {isMaximized ? (
                <svg width="11" height="11" viewBox="0 0 11 11" fill="none" aria-hidden="true">
                  <rect x="1.5" y="3" width="6.5" height="6.5" rx="0.5" stroke="currentColor" strokeWidth="1.15" />
                  <path d="M3.5 3V1.5H9.5V7.5H8" stroke="currentColor" strokeWidth="1.15" />
                </svg>
              ) : (
                <svg width="11" height="11" viewBox="0 0 11 11" fill="none" aria-hidden="true">
                  <rect x="1.5" y="1.5" width="8" height="8" rx="0.5" stroke="currentColor" strokeWidth="1.15" />
                </svg>
              )}
            </button>
            <button
              onClick={() => void window.vellumDesktop?.windowClose()}
              title="Close"
              aria-label="Close"
              className="h-full w-11 flex items-center justify-center text-zinc-300 hover:bg-rose-600 hover:text-white transition-colors"
            >
              <svg width="11" height="11" viewBox="0 0 11 11" fill="none" aria-hidden="true">
                <path d="M1.5 1.5L9.5 9.5M9.5 1.5L1.5 9.5" stroke="currentColor" strokeWidth="1.2" />
              </svg>
            </button>
          </div>
        )}
      </div>
    </header>
  );
};

interface MenuItemProps {
  icon: React.ReactNode;
  label: string;
  shortcut?: string;
  disabled?: boolean;
  onClick: () => void;
}

const MenuItem: React.FC<MenuItemProps> = ({ icon, label, shortcut, disabled, onClick }) => (
  <button
    disabled={disabled}
    onClick={onClick}
    className="w-full px-3 py-1.5 flex items-center justify-between text-left text-zinc-200 hover:bg-indigo-600 hover:text-white disabled:opacity-35 disabled:pointer-events-none transition-colors"
  >
    <span className="flex items-center gap-2.5">
      {icon}
      <span>{label}</span>
    </span>
    {shortcut && <span className="text-[10px] opacity-65">{shortcut}</span>}
  </button>
);
