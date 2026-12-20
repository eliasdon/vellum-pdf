import React, { useEffect, useRef, useState } from 'react';
import { Command, Search } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';

interface CmdItem {
  id: string;
  label: string;
  category: string;
  shortcut?: string;
  needsDoc?: boolean;
  run: () => void;
}

export const CommandPalette: React.FC = () => {
  const store = useAppStore();
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (store.activeModal === 'command-palette') {
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [store.activeModal]);

  if (store.activeModal !== 'command-palette') return null;

  const hasDoc = Boolean(store.activeDocId);

  const commands: CmdItem[] = [
    {
      id: 'open',
      label: 'Open PDF Document...',
      category: 'File',
      shortcut: 'Ctrl+O',
      run: () => void store.openPdfViaDialog(),
    },
    {
      id: 'blank',
      label: 'Create New Blank PDF',
      category: 'File',
      shortcut: 'Ctrl+N',
      run: () => store.setActiveModal('new-blank'),
    },
    {
      id: 'save',
      label: 'Save Active PDF',
      category: 'File',
      shortcut: 'Ctrl+S',
      needsDoc: true,
      run: () => void store.saveActiveDocument(false),
    },
    {
      id: 'redact-all',
      label: 'Auto-Redact All Personal Info (1-Click PII)',
      category: 'Privacy',
      needsDoc: true,
      run: () => void store.runOneClickRedactAllPii(),
    },
    {
      id: 'scan-pii',
      label: 'Scan & Preview PII Before Redacting',
      category: 'Privacy',
      needsDoc: true,
      run: () => void store.scanActivePii(),
    },
    {
      id: 'redact-box',
      label: 'Draw Manual Blackout Redaction Box',
      category: 'Privacy',
      shortcut: 'R',
      needsDoc: true,
      run: () => store.setActiveTool('redact-box'),
    },
    {
      id: 'edit-pdf',
      label: 'Inline Edit Existing PDF Text & Images',
      category: 'Edit',
      shortcut: 'E',
      needsDoc: true,
      run: () => store.setActiveTool('edit'),
    },
    {
      id: 'add-text',
      label: 'Add New Text Box',
      category: 'Edit',
      shortcut: 'T',
      needsDoc: true,
      run: () => store.setActiveTool('add-text'),
    },
    {
      id: 'pen',
      label: 'Freehand Pen Drawing Tool',
      category: 'Annotate',
      shortcut: 'P',
      needsDoc: true,
      run: () => store.setActiveTool('pen'),
    },
    {
      id: 'sign',
      label: 'Sign PDF (Signature Studio)',
      category: 'Annotate',
      needsDoc: true,
      run: () => store.setActiveModal('signature'),
    },
    {
      id: 'combine',
      label: 'Combine / Merge Multiple PDFs',
      category: 'Convert',
      run: () => store.setActiveModal('combine'),
    },
    {
      id: 'export-img',
      label: 'Export PDF Pages to Images (PNG/JPG/WebP/TIFF)',
      category: 'Convert',
      needsDoc: true,
      run: () => store.setActiveModal('export-images'),
    },
    {
      id: 'img-to-pdf',
      label: 'Convert Images to PDF',
      category: 'Convert',
      run: () => store.setActiveModal('images-to-pdf'),
    },
    {
      id: 'organizer',
      label: 'Organize, Reorder, Rotate & Split Pages',
      category: 'Pages',
      needsDoc: true,
      run: () => store.setActiveModal('organizer'),
    },
    {
      id: 'ocr',
      label: 'OCR — Recognize Text (Make Scanned PDFs & Images Searchable)',
      category: 'Tools',
      needsDoc: true,
      run: () => store.setActiveModal('ocr'),
    },
    {
      id: 'security',
      label: 'Watermark, Page Numbers, Compress & AES-256 Encrypt',
      category: 'Tools',
      needsDoc: true,
      run: () => store.setActiveModal('security-tools'),
    },
    {
      id: 'find',
      label: 'Find Text in Document',
      category: 'Browse',
      shortcut: 'Ctrl+F',
      needsDoc: true,
      run: () => store.setFindBarOpen(true),
    },
  ];

  const filtered = commands.filter((c) => {
    if (c.needsDoc && !hasDoc) return false;
    if (!query.trim()) return true;
    const q = query.toLowerCase();
    return c.label.toLowerCase().includes(q) || c.category.toLowerCase().includes(q);
  });

  return (
    <div
      onClick={() => store.setActiveModal(null)}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-start justify-center pt-20 p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg rounded-2xl bg-zinc-900 border border-zinc-700/80 shadow-2xl overflow-hidden"
      >
        <div className="px-4 py-3 border-b border-zinc-800 flex items-center gap-2.5">
          <Search className="w-4 h-4 text-zinc-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') store.setActiveModal(null);
              if (e.key === 'Enter' && filtered[0]) {
                store.setActiveModal(null);
                filtered[0].run();
              }
            }}
            placeholder="Type a command (e.g. redact, edit, pen, combine, export)..."
            className="flex-1 bg-transparent text-sm text-white placeholder:text-zinc-500 focus:outline-none"
          />
          <Command className="w-4 h-4 text-zinc-600" />
        </div>

        <div className="max-h-80 overflow-y-auto py-1.5">
          {filtered.map((cmd) => (
            <button
              key={cmd.id}
              onClick={() => {
                store.setActiveModal(null);
                cmd.run();
              }}
              className="w-full px-4 py-2 text-left text-xs hover:bg-indigo-600/90 hover:text-white flex items-center justify-between transition-colors"
            >
              <span className="flex items-center gap-2.5">
                <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400 w-16 text-center">
                  {cmd.category}
                </span>
                <span className="text-zinc-100 font-medium">{cmd.label}</span>
              </span>
              {cmd.shortcut && <kbd className="text-[10px] text-zinc-400">{cmd.shortcut}</kbd>}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
