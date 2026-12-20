import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CheckSquare,
  Clipboard,
  Copy,
  Edit3,
  Eraser,
  Highlighter,
  MessageSquarePlus,
  MousePointer2,
  ScanText,
  Scissors,
  Search,
  ShieldAlert,
  ShieldOff,
  Trash2,
  Type,
  X,
  ZoomIn,
  ZoomOut,
  RotateCcw,
} from 'lucide-react';
import { engineClient } from '@/api/engineClient';
import { useAppStore } from '@/store/useAppStore';
import type { RectModel } from '@/types/pdf';

interface MenuItemDef {
  id: string;
  label: string;
  shortcut?: string;
  icon?: React.ReactNode;
  danger?: boolean;
  disabled?: boolean;
  dividerBefore?: boolean;
  onSelect: () => void | Promise<void>;
}

interface MenuState {
  x: number;
  y: number;
  header?: string;
  items: MenuItemDef[];
}

function getSelectedPdfRects(pageEl: HTMLElement, zoom: number): RectModel[] {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0 || sel.isCollapsed) return [];
  const pageRect = pageEl.getBoundingClientRect();
  const range = sel.getRangeAt(0);
  const clientRects = Array.from(range.getClientRects());
  const pdfRects: RectModel[] = [];

  for (const r of clientRects) {
    if (r.width < 2 || r.height < 2) continue;
    const x0 = Math.max(0, (r.left - pageRect.left) / zoom);
    const y0 = Math.max(0, (r.top - pageRect.top) / zoom);
    const x1 = Math.min(pageRect.width / zoom, (r.right - pageRect.left) / zoom);
    const y1 = Math.min(pageRect.height / zoom, (r.bottom - pageRect.top) / zoom);
    if (x1 - x0 > 1.5 && y1 - y0 > 1.5) {
      pdfRects.push({ x0, y0, x1, y1 });
    }
  }
  return pdfRects;
}

function writeTextToClipboard(text: string): void {
  if (window.vellumDesktop?.writeClipboardText) {
    void window.vellumDesktop.writeClipboardText(text);
  } else {
    void navigator.clipboard?.writeText(text).catch(() => {});
  }
}

export const ContextMenu: React.FC = () => {
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });
  const menuRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    if (!menu || !menuRef.current) return;
    const rect = menuRef.current.getBoundingClientRect();
    const pad = 8;
    const left = Math.max(pad, Math.min(menu.x, window.innerWidth - rect.width - pad));
    const top = Math.max(pad, Math.min(menu.y, window.innerHeight - rect.height - pad));
    setPos({ left, top });
  }, [menu]);

  useEffect(() => {
    const close = () => setMenu(null);

    const onContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      const target = e.target as HTMLElement | null;
      const state = useAppStore.getState();

      // 1. Inside any text input / textarea / contenteditable -> Cut / Copy / Paste / Select All
      const editableEl = target?.closest(
        'input, textarea, [contenteditable="true"]',
      ) as HTMLInputElement | HTMLTextAreaElement | HTMLElement | null;

      if (editableEl) {
        const isInput =
          editableEl.tagName === 'INPUT' || editableEl.tagName === 'TEXTAREA';
        const hasEditableSelection = isInput
          ? ((editableEl as HTMLInputElement).selectionStart ?? 0) !==
            ((editableEl as HTMLInputElement).selectionEnd ?? 0)
          : Boolean(window.getSelection()?.toString());
        const isReadOnly =
          isInput &&
          ((editableEl as HTMLInputElement).readOnly ||
            (editableEl as HTMLInputElement).disabled);

        const runEditableCmd = async (cmd: 'cut' | 'copy' | 'paste' | 'selectAll') => {
          editableEl.focus();
          if (window.vellumDesktop) {
            if (cmd === 'cut') await window.vellumDesktop.editCut();
            if (cmd === 'copy') await window.vellumDesktop.editCopy();
            if (cmd === 'paste') await window.vellumDesktop.editPaste();
            if (cmd === 'selectAll') await window.vellumDesktop.editSelectAll();
            return;
          }
          if (cmd === 'selectAll' && isInput) {
            (editableEl as HTMLInputElement).select();
            return;
          }
          try {
            document.execCommand(cmd);
          } catch {
            // Fallback ignored
          }
        };

        setPos({ left: e.clientX, top: e.clientY });
        setMenu({
          x: e.clientX,
          y: e.clientY,
          items: [
            {
              id: 'cut',
              label: 'Cut',
              shortcut: 'Ctrl+X',
              icon: <Scissors className="w-3.5 h-3.5" />,
              disabled: !hasEditableSelection || isReadOnly,
              onSelect: () => runEditableCmd('cut'),
            },
            {
              id: 'copy',
              label: 'Copy',
              shortcut: 'Ctrl+C',
              icon: <Copy className="w-3.5 h-3.5" />,
              disabled: !hasEditableSelection,
              onSelect: () => runEditableCmd('copy'),
            },
            {
              id: 'paste',
              label: 'Paste',
              shortcut: 'Ctrl+V',
              icon: <Clipboard className="w-3.5 h-3.5" />,
              disabled: isReadOnly,
              onSelect: () => runEditableCmd('paste'),
            },
            {
              id: 'select-all',
              label: 'Select All',
              shortcut: 'Ctrl+A',
              icon: <CheckSquare className="w-3.5 h-3.5" />,
              dividerBefore: true,
              onSelect: () => runEditableCmd('selectAll'),
            },
          ],
        });
        return;
      }

      // 2. Staged PII Redaction Red Box -> Dismiss false positive / Toggle / Blackout / Exit Review
      const piiBoxEl = target?.closest('[data-pii-match-id]') as HTMLElement | null;
      if (piiBoxEl) {
        const matchId = piiBoxEl.dataset.piiMatchId || '';
        const match = state.piiMatches.find((m) => m.match_id === matchId);
        if (match) {
          const isChecked = state.piiSelectedIds.includes(matchId);
          setPos({ left: e.clientX, top: e.clientY });
          setMenu({
            x: e.clientX,
            y: e.clientY,
            header: `${match.category.replace(/_/g, ' ')} · ${match.masked_preview}`,
            items: [
              {
                id: 'pii-dismiss',
                label: 'Dismiss False Positive (Remove Box)',
                icon: <X className="w-3.5 h-3.5 text-rose-400" />,
                onSelect: () => state.dismissPiiMatch(matchId),
              },
              {
                id: 'pii-toggle',
                label: isChecked ? 'Uncheck from Batch Redaction' : 'Check for Batch Redaction',
                icon: <CheckSquare className="w-3.5 h-3.5" />,
                onSelect: () => state.togglePiiMatchSelection(matchId),
              },
              {
                id: 'pii-redact-now',
                label: 'Permanently Blackout This Item',
                icon: <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />,
                danger: true,
                dividerBefore: true,
                onSelect: () => state.redactSinglePiiMatch(matchId),
              },
              {
                id: 'pii-exit',
                label: 'Exit Redaction Review (Clear All Boxes)',
                icon: <ShieldOff className="w-3.5 h-3.5" />,
                dividerBefore: true,
                onSelect: () => state.clearPiiReview(),
              },
            ],
          });
          return;
        }
      }

      // 3. Edit PDF Mode element context menu (text block, image, or multi-selection)
      const editLayerEl = target?.closest('[data-testid="inline-edit-layer"]') as HTMLElement | null;
      const pageEl = target?.closest('[data-page-index]') as HTMLElement | null;
      const pageIndex = pageEl ? Number(pageEl.dataset.pageIndex ?? 0) : state.currentPage;

      if (editLayerEl && state.activeTool === 'edit' && state.activeDocId) {
        const blockEl = target?.closest('[data-edit-block-id]') as HTMLElement | null;
        const imgEl = target?.closest('[data-edit-image-xref]') as HTMLElement | null;
        const blockId = blockEl?.dataset.editBlockId;
        const imageId = imgEl?.dataset.editImageId;
        const multiSelectedEls = editLayerEl.querySelectorAll('[data-selected="true"]');
        const hasMulti = multiSelectedEls.length > 1;

        const dispatchEdit = (action: string) => {
          window.dispatchEvent(
            new CustomEvent('vellum:edit-context-action', {
              detail: { action, pageIndex, blockId, imageId },
            }),
          );
        };

        const items: MenuItemDef[] = [];
        if (blockId) {
          items.push(
            {
              id: 'edit-inline',
              label: 'Edit Text Inline',
              icon: <Edit3 className="w-3.5 h-3.5" />,
              onSelect: () => dispatchEdit('edit-block'),
            },
            {
              id: 'copy-block-text',
              label: 'Copy Text',
              shortcut: 'Ctrl+C',
              icon: <Copy className="w-3.5 h-3.5" />,
              onSelect: () => dispatchEdit('copy-block'),
            },
            {
              id: 'delete-block',
              label: 'Delete Text Block',
              icon: <Trash2 className="w-3.5 h-3.5" />,
              danger: true,
              dividerBefore: true,
              onSelect: () => dispatchEdit('delete-block'),
            },
          );
        } else if (imageId) {
          items.push({
            id: 'delete-image',
            label: 'Delete Image',
            icon: <Trash2 className="w-3.5 h-3.5" />,
            danger: true,
            onSelect: () => dispatchEdit('delete-image'),
          });
        }

        if (hasMulti) {
          items.push(
            {
              id: 'delete-multi',
              label: `Delete ${multiSelectedEls.length} Selected Items`,
              shortcut: 'Del',
              icon: <Trash2 className="w-3.5 h-3.5" />,
              danger: true,
              dividerBefore: items.length > 0,
              onSelect: () => dispatchEdit('delete-multi'),
            },
            {
              id: 'clear-multi',
              label: 'Clear Selection',
              shortcut: 'Esc',
              icon: <X className="w-3.5 h-3.5" />,
              onSelect: () => dispatchEdit('clear-multi'),
            },
          );
        }

        items.push({
          id: 'exit-edit',
          label: 'Done Editing (Select Tool)',
          shortcut: 'Esc',
          icon: <MousePointer2 className="w-3.5 h-3.5" />,
          dividerBefore: items.length > 0,
          onSelect: () => state.setActiveTool('select'),
        });

        setPos({ left: e.clientX, top: e.clientY });
        setMenu({ x: e.clientX, y: e.clientY, items });
        return;
      }

      // 4. PDF Page / Document Workspace Context Menu
      const activeDocId = state.activeDocId;
      const selectedText = window.getSelection()?.toString().trim() ?? '';
      const items: MenuItemDef[] = [];

      if (selectedText.length > 0) {
        const selectedRects = pageEl ? getSelectedPdfRects(pageEl, state.zoom) : [];
        items.push({
          id: 'copy-selection',
          label: 'Copy Selected Text',
          shortcut: 'Ctrl+C',
          icon: <Copy className="w-3.5 h-3.5" />,
          onSelect: () => writeTextToClipboard(selectedText),
        });

        if (activeDocId && selectedRects.length > 0) {
          items.push(
            {
              id: 'highlight-selection',
              label: 'Highlight Selection',
              icon: <Highlighter className="w-3.5 h-3.5 text-amber-400" />,
              onSelect: async () => {
                try {
                  const unionRect: RectModel = {
                    x0: Math.min(...selectedRects.map((r) => r.x0)),
                    y0: Math.min(...selectedRects.map((r) => r.y0)),
                    x1: Math.max(...selectedRects.map((r) => r.x1)),
                    y1: Math.max(...selectedRects.map((r) => r.y1)),
                  };
                  const res = await engineClient.createAnnotation(activeDocId, {
                    page_index: pageIndex,
                    type: 'highlight',
                    rect: unionRect,
                    quads: selectedRects,
                    color: state.toolOptions.annotColor || '#facc15',
                    opacity: state.toolOptions.annotOpacity,
                    author: state.toolOptions.authorName,
                  });
                  state.upsertDocument(res.document, true);
                  await state.refreshAnnotations(activeDocId);
                  window.getSelection()?.removeAllRanges();
                } catch (err) {
                  state.pushToast({ kind: 'error', title: 'Highlight failed', detail: String(err) });
                }
              },
            },
            {
              id: 'redact-selection',
              label: 'Redact Selection (Blackout)',
              icon: <Eraser className="w-3.5 h-3.5 text-rose-400" />,
              danger: true,
              onSelect: async () => {
                try {
                  const res = await engineClient.applyRedactions(activeDocId, {
                    boxes: selectedRects.map((rect) => ({
                      page_index: pageIndex,
                      rect,
                      label: 'SELECTION',
                    })),
                    fill_color: '#000000',
                    sanitize_metadata: false,
                  });
                  state.upsertDocument(res.document, true);
                  window.getSelection()?.removeAllRanges();
                  state.pushToast({
                    kind: 'success',
                    title: 'Selection permanently blacked out',
                    detail: 'Press Ctrl+Z to undo.',
                  });
                } catch (err) {
                  state.pushToast({ kind: 'error', title: 'Redaction failed', detail: String(err) });
                }
              },
            },
          );
        }

        if (activeDocId) {
          items.push({
            id: 'find-selection',
            label: `Find "${selectedText.length > 22 ? `${selectedText.slice(0, 22)}…` : selectedText}"`,
            shortcut: 'Ctrl+F',
            icon: <Search className="w-3.5 h-3.5" />,
            onSelect: () => {
              state.setFindBarOpen(true);
              void state.runSearch(selectedText);
            },
          });
        }
      }

      if (activeDocId && pageEl) {
        const bounds = pageEl.getBoundingClientRect();
        const pdfX = Math.max(8, (e.clientX - bounds.left) / state.zoom);
        const pdfY = Math.max(8, (e.clientY - bounds.top) / state.zoom);

        items.push(
          {
            id: 'add-text-here',
            label: 'Add Text Here',
            shortcut: 'T',
            icon: <Type className="w-3.5 h-3.5" />,
            dividerBefore: items.length > 0,
            onSelect: () => {
              state.setActiveTool('add-text');
              setTimeout(() => {
                window.dispatchEvent(
                  new CustomEvent('vellum:quick-place', {
                    detail: { tool: 'add-text', pageIndex, x: pdfX, y: pdfY },
                  }),
                );
              }, 20);
            },
          },
          {
            id: 'add-note-here',
            label: 'Add Comment Here',
            shortcut: 'C',
            icon: <MessageSquarePlus className="w-3.5 h-3.5" />,
            onSelect: () => {
              state.setActiveTool('note');
              setTimeout(() => {
                window.dispatchEvent(
                  new CustomEvent('vellum:quick-place', {
                    detail: { tool: 'note', pageIndex, x: pdfX, y: pdfY },
                  }),
                );
              }, 20);
            },
          },
          {
            id: 'toggle-edit-pdf',
            label: 'Edit PDF Mode',
            shortcut: 'E',
            icon: <Edit3 className="w-3.5 h-3.5" />,
            onSelect: () => state.setActiveTool('edit'),
          },
        );
      }

      if (activeDocId) {
        items.push(
          {
            id: 'scan-pii',
            label: 'Scan & Review PII',
            icon: <ShieldAlert className="w-3.5 h-3.5 text-rose-400" />,
            dividerBefore: items.length > 0,
            onSelect: () => state.scanActivePii(),
          },
          {
            id: 'run-ocr',
            label: 'OCR — Recognize Text',
            icon: <ScanText className="w-3.5 h-3.5 text-sky-400" />,
            onSelect: () => state.setActiveModal('ocr'),
          },
        );

        if (state.piiMatches.length > 0) {
          items.push({
            id: 'clear-pii-review',
            label: 'Exit PII Review (Clear Red Boxes)',
            icon: <ShieldOff className="w-3.5 h-3.5" />,
            onSelect: () => state.clearPiiReview(),
          });
        }

        items.push(
          {
            id: 'zoom-in',
            label: 'Zoom In',
            shortcut: 'Ctrl++',
            icon: <ZoomIn className="w-3.5 h-3.5" />,
            dividerBefore: true,
            onSelect: () => state.setZoom(state.zoom + 0.15),
          },
          {
            id: 'zoom-out',
            label: 'Zoom Out',
            shortcut: 'Ctrl+-',
            icon: <ZoomOut className="w-3.5 h-3.5" />,
            onSelect: () => state.setZoom(state.zoom - 0.15),
          },
          {
            id: 'zoom-reset',
            label: 'Reset Zoom (100%)',
            shortcut: 'Ctrl+0',
            icon: <RotateCcw className="w-3.5 h-3.5" />,
            onSelect: () => state.setZoom(1.0),
          },
        );
      } else {
        items.push(
          {
            id: 'open-pdf',
            label: 'Open PDF...',
            shortcut: 'Ctrl+O',
            onSelect: () => state.openPdfViaDialog(),
          },
          {
            id: 'new-blank',
            label: 'New Blank PDF...',
            shortcut: 'Ctrl+N',
            onSelect: () => state.setActiveModal('new-blank'),
          },
        );
      }

      if (items.length === 0) return;
      setPos({ left: e.clientX, top: e.clientY });
      setMenu({ x: e.clientX, y: e.clientY, items });
    };

    const onMouseDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        close();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenu((cur) => {
          if (cur) {
            e.preventDefault();
            e.stopPropagation();
          }
          return null;
        });
      }
    };

    window.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', close);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', close);
      window.removeEventListener('blur', close);
    };
  }, []);

  if (!menu) return null;

  return createPortal(
    <div
      ref={menuRef}
      data-testid="vellum-context-menu"
      onContextMenu={(e) => e.preventDefault()}
      style={{ position: 'fixed', left: pos.left, top: pos.top, zIndex: 9999 }}
      className="vellum-context-menu min-w-[228px] max-w-[300px] rounded-xl bg-zinc-900 border border-zinc-700/90 shadow-2xl py-1.5 text-xs select-none"
    >
      {menu.header && (
        <div className="px-3 py-1 mb-1 text-[10px] font-semibold uppercase tracking-wide text-zinc-400 border-b border-zinc-800 truncate">
          {menu.header}
        </div>
      )}
      {menu.items.map((item) => (
        <React.Fragment key={item.id}>
          {item.dividerBefore && <div className="my-1 border-t border-zinc-800" />}
          <button
            type="button"
            disabled={item.disabled}
            onMouseDown={(e) => {
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => {
              setMenu(null);
              void item.onSelect();
            }}
            className={`w-full px-3 py-1.5 flex items-center justify-between gap-4 text-left transition-colors disabled:opacity-35 disabled:pointer-events-none ${
              item.danger
                ? 'text-rose-300 hover:bg-rose-600 hover:text-white'
                : 'text-zinc-200 hover:bg-indigo-600 hover:text-white'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              {item.icon && <span className="shrink-0 opacity-85">{item.icon}</span>}
              <span className="truncate">{item.label}</span>
            </span>
            {item.shortcut && (
              <span className="text-[10px] opacity-60 shrink-0 font-mono">{item.shortcut}</span>
            )}
          </button>
        </React.Fragment>
      ))}
    </div>,
    document.body,
  );
};
