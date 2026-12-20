import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowUpRight,
  Circle,
  Edit3,
  Eraser,
  FilePlus2,
  Hand,
  Highlighter,
  ImageDown,
  ImagePlus,
  Layers,
  LayoutGrid,
  MessageSquarePlus,
  Minus,
  MousePointer2,
  PanelLeft,
  PanelRight,
  PenTool,
  ScanText,
  Search,
  ShieldAlert,
  ShieldCheck,
  Signature,
  Square,
  Stamp,
  Strikethrough,
  Type,
  Underline,
  Wrench,
  ChevronDown,
  Loader2,
  SlidersHorizontal,
} from 'lucide-react';
import { engineClient } from '@/api/engineClient';
import { useAppStore } from '@/store/useAppStore';
import type { ToolId } from '@/types/pdf';

interface AnchorPos {
  top: number;
  left: number;
}

export const PrimaryToolbar: React.FC = () => {
  const {
    documents,
    activeDocId,
    currentPage,
    activeTool,
    setActiveTool,
    leftSidebarOpen,
    toggleLeftSidebar,
    rightSidebarOpen,
    rightTab,
    toggleRightSidebar,
    setActiveModal,
    setFindBarOpen,
    piiRedacting,
    runOneClickRedactAllPii,
    scanActivePii,
    upsertDocument,
    pushToast,
  } = useAppStore();

  const [shapesMenu, setShapesMenu] = useState<AnchorPos | null>(null);
  const [redactMenu, setRedactMenu] = useState<AnchorPos | null>(null);

  const shapesBtnRef = useRef<HTMLButtonElement>(null);
  const redactBtnRef = useRef<HTMLButtonElement>(null);
  const portalMenuRef = useRef<HTMLDivElement>(null);

  const activeDoc = documents.find((d) => d.doc_id === activeDocId) ?? null;
  const disabled = !activeDoc;

  // Close floating portal dropdowns on outside click, Escape, or window resize
  useEffect(() => {
    if (!shapesMenu && !redactMenu) return;

    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (portalMenuRef.current?.contains(target)) return;
      if (shapesBtnRef.current?.contains(target)) return;
      if (redactBtnRef.current?.contains(target)) return;
      setShapesMenu(null);
      setRedactMenu(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShapesMenu(null);
        setRedactMenu(null);
      }
    };
    const onResize = () => {
      setShapesMenu(null);
      setRedactMenu(null);
    };

    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onResize);
    };
  }, [shapesMenu, redactMenu]);

  const computeMenuAnchor = (el: HTMLElement | null, menuWidth: number): AnchorPos | null => {
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    const maxLeft = Math.max(8, window.innerWidth - menuWidth - 12);
    return {
      top: Math.round(rect.bottom + 6),
      left: Math.round(Math.min(rect.left, maxLeft)),
    };
  };

  const handleInsertImage = async () => {
    if (!activeDoc || !window.vellumDesktop) return;
    const paths = await window.vellumDesktop.openImagesDialog();
    if (!paths.length) return;
    try {
      const dataUrl = await window.vellumDesktop.readImageAsDataUrl(paths[0]);
      const page = activeDoc.pages[currentPage] ?? activeDoc.pages[0];
      const w = Math.min(240, page.width * 0.45);
      const h = Math.min(180, page.height * 0.3);
      const x0 = Math.max(48, (page.width - w) / 2);
      const y0 = Math.max(72, (page.height - h) / 3);
      const updated = await engineClient.insertImage(
        activeDoc.doc_id,
        currentPage,
        { x0, y0, x1: x0 + w, y1: y0 + h },
        dataUrl,
      );
      upsertDocument(updated, true);
      setActiveTool('edit');
      pushToast({
        kind: 'success',
        title: 'Image inserted',
        detail: 'Drag or resize it directly in Edit PDF mode.',
      });
    } catch (err) {
      pushToast({
        kind: 'error',
        title: 'Failed to insert image',
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const isShapeActive = ['rectangle', 'ellipse', 'arrow', 'line', 'freetext'].includes(activeTool);

  return (
    <div className="h-12 bg-zinc-900/95 border-b border-zinc-800/80 flex items-center justify-between px-2.5 gap-2 shrink-0 z-30">
      {/* Left Sidebar Toggle + Browse & Edit */}
      <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
        <ToolBtn
          icon={<PanelLeft className="w-4 h-4" />}
          title="Toggle Thumbnails & Outline"
          active={leftSidebarOpen}
          disabled={disabled}
          onClick={() => toggleLeftSidebar()}
        />

        <Divider />

        {/* Browse */}
        <ToolBtn
          icon={<MousePointer2 className="w-4 h-4" />}
          title="Select Text (V)"
          active={activeTool === 'select'}
          disabled={disabled}
          onClick={() => setActiveTool('select')}
        />
        <ToolBtn
          icon={<Hand className="w-4 h-4" />}
          title="Hand / Pan Tool (H)"
          active={activeTool === 'hand'}
          disabled={disabled}
          onClick={() => setActiveTool('hand')}
        />

        <Divider />

        {/* Inline Edit PDF Cluster */}
        <ToolBtn
          icon={<Edit3 className="w-4 h-4" />}
          label="Edit PDF"
          title="Inline Edit existing PDF text & images (E)"
          active={activeTool === 'edit'}
          accent="indigo"
          disabled={disabled}
          onClick={() => setActiveTool(activeTool === 'edit' ? 'select' : 'edit')}
        />
        <ToolBtn
          icon={<Type className="w-4 h-4" />}
          label="Text"
          title="Add Text Box anywhere on page (T)"
          active={activeTool === 'add-text'}
          disabled={disabled}
          onClick={() => setActiveTool('add-text')}
        />
        <ToolBtn
          icon={<ImagePlus className="w-4 h-4" />}
          title="Insert Image onto Page"
          disabled={disabled}
          onClick={() => void handleInsertImage()}
        />

        <Divider />

        {/* Draw, Annotate & Comment Cluster */}
        <ToolBtn
          icon={<PenTool className="w-4 h-4" />}
          label="Pen"
          title="Freehand Pen Drawing (P)"
          active={activeTool === 'pen'}
          disabled={disabled}
          onClick={() => setActiveTool('pen')}
        />
        <ToolBtn
          icon={<Highlighter className="w-4 h-4" />}
          title="Highlight Text / Area (M)"
          active={activeTool === 'highlight'}
          disabled={disabled}
          onClick={() => setActiveTool('highlight')}
        />
        <ToolBtn
          icon={<Underline className="w-4 h-4" />}
          title="Underline"
          active={activeTool === 'underline'}
          disabled={disabled}
          onClick={() => setActiveTool('underline')}
        />
        <ToolBtn
          icon={<Strikethrough className="w-4 h-4" />}
          title="Strikethrough"
          active={activeTool === 'strikeout'}
          disabled={disabled}
          onClick={() => setActiveTool('strikeout')}
        />
        <ToolBtn
          icon={<MessageSquarePlus className="w-4 h-4" />}
          label="Comment"
          title="Add Sticky Note Comment (C)"
          active={activeTool === 'note'}
          disabled={disabled}
          onClick={() => setActiveTool('note')}
        />

        {/* Shapes Dropdown Trigger (Menu rendered in portal so it is NEVER clipped!) */}
        <button
          ref={shapesBtnRef}
          disabled={disabled}
          onClick={() => {
            setRedactMenu(null);
            setShapesMenu((cur) => (cur ? null : computeMenuAnchor(shapesBtnRef.current, 192)));
          }}
          title="Shapes & Callouts"
          className={`h-8 px-2 rounded-lg flex items-center gap-1 text-xs font-medium shrink-0 transition-colors disabled:opacity-35 disabled:pointer-events-none ${
            isShapeActive || shapesMenu
              ? 'bg-indigo-600 text-white'
              : 'text-zinc-300 hover:text-white hover:bg-zinc-800'
          }`}
        >
          <Square className="w-3.5 h-3.5" />
          <ChevronDown className="w-3 h-3 opacity-75" />
        </button>

        <ToolBtn
          icon={<Stamp className="w-4 h-4" />}
          title="Rubber Stamp (Approved, Confidential, Draft...)"
          active={activeTool === 'stamp'}
          disabled={disabled}
          onClick={() => setActiveTool('stamp')}
        />
        <ToolBtn
          icon={<Signature className="w-4 h-4" />}
          label="Sign"
          title="Sign PDF (Draw, Type, or Upload Signature)"
          active={activeTool === 'signature'}
          disabled={disabled}
          onClick={() => setActiveModal('signature')}
        />

        <Divider />

        {/* HIGHLIGHTED 1-CLICK PII REDACTION SPLIT BUTTON */}
        <div className="flex items-center gap-0.5 bg-rose-950/35 border border-rose-500/35 rounded-lg p-0.5 shrink-0">
          <button
            disabled={disabled || piiRedacting}
            onClick={() => void runOneClickRedactAllPii()}
            title="1-Click Auto-Redact ALL Personal Info (SIN, SSN, Names, Addresses, Emails, Phones, IDs, DOB) — Permanently strips text & blacks out"
            className="h-7 px-2.5 rounded-md bg-rose-600 hover:bg-rose-500 active:bg-rose-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-sm shadow-rose-900/40 disabled:opacity-40 disabled:pointer-events-none transition-colors"
          >
            {piiRedacting ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <ShieldAlert className="w-3.5 h-3.5" />
            )}
            <span>Redact PII</span>
          </button>

          <button
            ref={redactBtnRef}
            disabled={disabled}
            data-testid="redact-menu-trigger"
            onClick={() => {
              setShapesMenu(null);
              setRedactMenu((cur) => (cur ? null : computeMenuAnchor(redactBtnRef.current, 272)));
            }}
            title="More Redaction Options (Scan & Preview, Manual Blackout Box, Studio)"
            className={`h-7 px-1.5 rounded-md flex items-center gap-0.5 text-xs text-rose-200 hover:bg-rose-900/70 disabled:opacity-35 disabled:pointer-events-none transition-colors ${
              activeTool === 'redact-box' || redactMenu ? 'bg-rose-800 text-white' : ''
            }`}
          >
            <ChevronDown className={`w-3.5 h-3.5 transition-transform ${redactMenu ? 'rotate-180' : ''}`} />
          </button>
        </div>

        <Divider />

        {/* Page Organization, OCR & Conversion Cluster */}
        <ToolBtn
          icon={<ScanText className="w-4 h-4 text-sky-400" />}
          label="OCR"
          title="OCR — Recognize Text on Scans & Images (Make Searchable & Highlightable)"
          disabled={disabled}
          onClick={() => setActiveModal('ocr')}
        />
        <ToolBtn
          icon={<LayoutGrid className="w-4 h-4" />}
          label="Organize"
          title="Organize Pages (Reorder, Rotate, Split, Delete, Insert)"
          disabled={disabled}
          onClick={() => setActiveModal('organizer')}
        />
        <ToolBtn
          icon={<Layers className="w-4 h-4" />}
          title="Combine / Merge PDFs"
          onClick={() => setActiveModal('combine')}
        />
        <ToolBtn
          icon={<ImageDown className="w-4 h-4" />}
          title="Export PDF to Images (PNG, JPG, WebP, TIFF)"
          disabled={disabled}
          onClick={() => setActiveModal('export-images')}
        />
        <ToolBtn
          icon={<Wrench className="w-4 h-4" />}
          title="Optimize, Watermark, Page Numbers & Password Protect"
          disabled={disabled}
          onClick={() => setActiveModal('security-tools')}
        />
        <ToolBtn
          icon={<FilePlus2 className="w-4 h-4" />}
          title="Create New Blank PDF (Ctrl+N)"
          onClick={() => setActiveModal('new-blank')}
        />
      </div>

      {/* Right: Find & Inspector Toggle */}
      <div className="flex items-center gap-1 shrink-0">
        <ToolBtn
          icon={<Search className="w-4 h-4" />}
          title="Find in Document (Ctrl+F)"
          disabled={disabled}
          onClick={() => setFindBarOpen(true)}
        />
        <ToolBtn
          icon={<PanelRight className="w-4 h-4" />}
          title="Toggle Comments & Redaction Inspector"
          active={rightSidebarOpen}
          disabled={disabled}
          onClick={() => toggleRightSidebar(rightTab)}
        />
      </div>

      {/* Portal: Shapes & Callouts Dropdown */}
      {shapesMenu &&
        !disabled &&
        createPortal(
          <div
            ref={portalMenuRef}
            data-testid="shapes-dropdown-menu"
            style={{ top: shapesMenu.top, left: shapesMenu.left }}
            className="fixed w-48 rounded-xl bg-zinc-900 border border-zinc-700/90 shadow-2xl py-1.5 z-50 text-xs"
          >
            <div className="px-3 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              Shapes & Callouts
            </div>
            {(
              [
                ['rectangle', 'Rectangle', Square],
                ['ellipse', 'Circle / Ellipse', Circle],
                ['arrow', 'Arrow', ArrowUpRight],
                ['line', 'Line', Minus],
                ['freetext', 'Text Callout Box', MessageSquarePlus],
              ] as Array<[ToolId, string, React.FC<{ className?: string }>]>
            ).map(([id, name, Icon]) => (
              <button
                key={id}
                onClick={() => {
                  setActiveTool(id);
                  setShapesMenu(null);
                }}
                className={`w-full px-3 py-2 flex items-center gap-2.5 hover:bg-indigo-600 hover:text-white transition-colors ${
                  activeTool === id ? 'text-indigo-400 font-semibold' : 'text-zinc-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {name}
              </button>
            ))}
          </div>,
          document.body,
        )}

      {/* Portal: Redact PII Dropdown (Floats crisply above canvas — zero clipping/scrollbars) */}
      {redactMenu &&
        !disabled &&
        createPortal(
          <div
            ref={portalMenuRef}
            data-testid="redact-dropdown-menu"
            style={{ top: redactMenu.top, left: redactMenu.left }}
            className="fixed w-72 rounded-xl bg-zinc-900 border border-zinc-700/90 shadow-2xl p-1.5 z-50 text-xs space-y-0.5"
          >
            <div className="px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
              PII & Blackout Redaction
            </div>

            <button
              onClick={() => {
                setRedactMenu(null);
                void runOneClickRedactAllPii();
              }}
              className="w-full px-2.5 py-2 rounded-lg flex items-start gap-2.5 text-left hover:bg-rose-600/90 hover:text-white text-zinc-100 transition-colors group"
            >
              <ShieldAlert className="w-4 h-4 text-rose-400 group-hover:text-white shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">Auto-Redact All PII Now</div>
                <div className="text-[11px] text-zinc-400 group-hover:text-rose-100">
                  Instantly strip & blackout names, SIN/SSN, IDs, emails, phones & addresses
                </div>
              </div>
            </button>

            <button
              onClick={() => {
                setRedactMenu(null);
                void scanActivePii();
              }}
              className="w-full px-2.5 py-2 rounded-lg flex items-start gap-2.5 text-left hover:bg-zinc-800 text-zinc-100 transition-colors"
            >
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">Scan & Preview PII First</div>
                <div className="text-[11px] text-zinc-400">
                  Highlight detected items & pick which ones to redact
                </div>
              </div>
            </button>

            <button
              onClick={() => {
                setRedactMenu(null);
                setActiveTool('redact-box');
              }}
              className="w-full px-2.5 py-2 rounded-lg flex items-start gap-2.5 text-left hover:bg-zinc-800 text-zinc-100 transition-colors"
            >
              <Eraser className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
              <div className="flex-1">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Draw Manual Blackout Box</span>
                  <kbd className="text-[10px] px-1.5 py-0.5 rounded bg-zinc-800 text-zinc-400">R</kbd>
                </div>
                <div className="text-[11px] text-zinc-400">
                  Drag a black box over any text or image region
                </div>
              </div>
            </button>

            <div className="my-1 border-t border-zinc-800" />

            <button
              onClick={() => {
                setRedactMenu(null);
                toggleRightSidebar('redaction');
              }}
              className="w-full px-2.5 py-2 rounded-lg flex items-center gap-2.5 text-left hover:bg-zinc-800 text-zinc-200 transition-colors"
            >
              <SlidersHorizontal className="w-3.5 h-3.5 text-zinc-400" />
              <span className="font-medium">Open Redaction Studio Settings...</span>
            </button>
          </div>,
          document.body,
        )}
    </div>
  );
};

const Divider: React.FC = () => <div className="h-5 w-px bg-zinc-800 mx-0.5 shrink-0" />;

interface ToolBtnProps {
  icon: React.ReactNode;
  label?: string;
  title: string;
  active?: boolean;
  accent?: 'indigo' | 'rose';
  disabled?: boolean;
  onClick: () => void;
}

const ToolBtn: React.FC<ToolBtnProps> = ({
  icon,
  label,
  title,
  active,
  accent,
  disabled,
  onClick,
}) => {
  const activeStyle =
    accent === 'rose'
      ? 'bg-rose-600 text-white shadow-sm'
      : 'bg-indigo-600 text-white shadow-sm shadow-indigo-900/40';

  return (
    <button
      onClick={onClick}
      disabled={disabled}
      title={title}
      className={`h-8 ${label ? 'px-2.5' : 'w-8'} rounded-lg flex items-center justify-center gap-1.5 text-xs font-medium shrink-0 transition-all disabled:opacity-35 disabled:pointer-events-none ${
        active
          ? activeStyle
          : 'text-zinc-300 hover:text-white hover:bg-zinc-800/90'
      }`}
    >
      {icon}
      {label && <span className="hidden xl:inline">{label}</span>}
    </button>
  );
};
