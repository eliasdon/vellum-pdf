import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, Move, Trash2, X } from 'lucide-react';
import { engineClient } from '@/api/engineClient';
import { useAppStore } from '@/store/useAppStore';
import type { EditableImageItem, EditableTextBlock, PageEditData, RectModel } from '@/types/pdf';

interface Props {
  docId: string;
  pageIndex: number;
  pageWidth: number;
  pageHeight: number;
  version: number;
  zoom: number;
}

function rectsIntersect(a: RectModel, b: RectModel): boolean {
  return a.x0 <= b.x1 && a.x1 >= b.x0 && a.y0 <= b.y1 && a.y1 >= b.y0;
}

function unionRects(rects: RectModel[]): RectModel | null {
  if (rects.length === 0) return null;
  return {
    x0: Math.min(...rects.map((r) => r.x0)),
    y0: Math.min(...rects.map((r) => r.y0)),
    x1: Math.max(...rects.map((r) => r.x1)),
    y1: Math.max(...rects.map((r) => r.y1)),
  };
}

let measureCanvasCtx: CanvasRenderingContext2D | null = null;
function measureMaxLineWidthPt(
  text: string,
  fontFamily: string,
  fontSize: number,
  bold: boolean,
  italic: boolean,
): number {
  if (typeof document === 'undefined') return text.length * fontSize * 0.55;
  if (!measureCanvasCtx) {
    const c = document.createElement('canvas');
    measureCanvasCtx = c.getContext('2d');
  }
  if (!measureCanvasCtx) return text.length * fontSize * 0.55;
  measureCanvasCtx.font = `${italic ? 'italic ' : ''}${bold ? '700 ' : '400 '}${fontSize}px "${fontFamily}", serif`;
  let maxW = 0;
  for (const line of text.split('\n')) {
    const w = measureCanvasCtx.measureText(line).width;
    if (w > maxW) maxW = w;
  }
  return maxW;
}

export const InlineEditLayer: React.FC<Props> = ({
  docId,
  pageIndex,
  pageWidth,
  pageHeight,
  version,
  zoom,
}) => {
  const { activeTool, toolOptions, updateToolOptions, upsertDocument, pushToast } = useAppStore();

  const containerRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const [editData, setEditData] = useState<PageEditData | null>(null);

  // Active inline single text block editor
  const [selectedBlock, setSelectedBlock] = useState<EditableTextBlock | null>(null);
  const [draftText, setDraftText] = useState('');
  const [draftRect, setDraftRect] = useState<RectModel | null>(null);
  const [manualResizedWidth, setManualResizedWidth] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

  const setSavingState = (val: boolean) => {
    savingRef.current = val;
    setSaving(val);
  };

  // Single-item drag states (text block or image)
  const [draggingTextBlock, setDraggingTextBlock] = useState<{
    block: EditableTextBlock;
    rect: RectModel;
  } | null>(null);

  const [selectedImage, setSelectedImage] = useState<EditableImageItem | null>(null);
  const [imageRect, setImageRect] = useState<RectModel | null>(null);
  const [isDraggingImage, setIsDraggingImage] = useState(false);

  // Marquee multi-selection states
  const [marqueeRect, setMarqueeRect] = useState<RectModel | null>(null);
  const [multiBlockIds, setMultiBlockIds] = useState<string[]>([]);
  const [multiImageIds, setMultiImageIds] = useState<string[]>([]);
  const [groupDragDelta, setGroupDragDelta] = useState<{ dx: number; dy: number } | null>(null);

  // Suppress trailing clicks after a drag/marquee finishes
  const suppressClickRef = useRef(false);

  // Preserve multi-selection cleanly across batchMoveItems reloads (PDF reloads re-index block_id!)
  const pendingReselectRef = useRef<{
    blocks: Array<{ text: string; cx: number; cy: number }>;
    images: Array<{ xref: number; cx: number; cy: number }>;
  } | null>(null);

  const clearMultiSelection = () => {
    pendingReselectRef.current = null;
    setMultiBlockIds([]);
    setMultiImageIds([]);
    setGroupDragDelta(null);
  };

  const applyFreshEditData = (data: PageEditData) => {
    setEditData(data);

    // Strictly re-select ONLY moved items whose text/xref genuinely matches (NEVER hijack nearby background blocks!)
    const pending = pendingReselectRef.current;
    if (pending) {
      pendingReselectRef.current = null;
      const usedBlockIds = new Set<string>();
      const matchedBlockIds: string[] = [];
      const norm = (s: string) => s.replace(/\s+/g, ' ').trim();

      for (const target of pending.blocks) {
        let best: EditableTextBlock | null = null;
        let bestDist = Infinity;
        const targetNorm = norm(target.text);
        const targetLines = target.text
          .split('\n')
          .map((l) => norm(l))
          .filter(Boolean);

        for (const cand of data.text_blocks) {
          if (usedBlockIds.has(cand.block_id)) continue;
          const candNorm = norm(cand.text);
          const candLines = cand.text
            .split('\n')
            .map((l) => norm(l))
            .filter(Boolean);

          const exactMatch = candNorm === targetNorm;
          const lineHits = targetLines.filter((tl) => candLines.includes(tl)).length;
          const highLineMatch =
            targetLines.length > 0 &&
            candLines.length > 0 &&
            lineHits >= Math.ceil(Math.max(targetLines.length, candLines.length) * 0.75);

          if (!exactMatch && !highLineMatch) continue;

          const cx = (cand.bbox.x0 + cand.bbox.x1) / 2;
          const cy = (cand.bbox.y0 + cand.bbox.y1) / 2;
          const dist = Math.hypot(cx - target.cx, cy - target.cy);
          if (dist < 85 && dist < bestDist) {
            bestDist = dist;
            best = cand;
          }
        }
        if (best) {
          usedBlockIds.add(best.block_id);
          matchedBlockIds.push(best.block_id);
        }
      }

      const usedImgIds = new Set<string>();
      const matchedImgIds: string[] = [];
      for (const target of pending.images) {
        let best: EditableImageItem | null = null;
        let bestDist = Infinity;
        for (const cand of data.images) {
          if (usedImgIds.has(cand.image_id)) continue;
          if (cand.xref !== target.xref) continue;
          const cx = (cand.bbox.x0 + cand.bbox.x1) / 2;
          const cy = (cand.bbox.y0 + cand.bbox.y1) / 2;
          const dist = Math.hypot(cx - target.cx, cy - target.cy);
          if (dist < 85 && dist < bestDist) {
            bestDist = dist;
            best = cand;
          }
        }
        if (best) {
          usedImgIds.add(best.image_id);
          matchedImgIds.push(best.image_id);
        }
      }

      setMultiBlockIds(matchedBlockIds);
      setMultiImageIds(matchedImgIds);
      setGroupDragDelta(null);
    } else {
      // Prune any stale IDs after undo/redo or external edit
      setMultiBlockIds((prev) =>
        prev.filter((id) => data.text_blocks.some((b) => b.block_id === id)),
      );
      setMultiImageIds((prev) =>
        prev.filter((id) => data.images.some((im) => im.image_id === id)),
      );
      setGroupDragDelta(null);
    }
  };

  useEffect(() => {
    if (activeTool !== 'edit') {
      setSelectedBlock(null);
      setDraftRect(null);
      setSelectedImage(null);
      setImageRect(null);
      setDraggingTextBlock(null);
      setMarqueeRect(null);
      clearMultiSelection();
      return;
    }
    let cancelled = false;
    engineClient
      .getEditableElements(docId, pageIndex)
      .then((data) => {
        if (cancelled) return;
        applyFreshEditData(data);
      })
      .catch(() => {
        if (!cancelled) setEditData(null);
      });
    return () => {
      cancelled = true;
    };
  }, [activeTool, docId, pageIndex, version]);

  // Auto-expand textarea height dynamically so ALL typed text is ALWAYS visible (zero clipping!)
  useLayoutEffect(() => {
    const ta = textareaRef.current;
    if (!ta || !selectedBlock || !draftRect) return;
    ta.style.height = 'auto';
    const nextPxH = Math.max(ta.scrollHeight, Math.round(toolOptions.fontSize * zoom * 1.35));
    ta.style.height = `${nextPxH}px`;
  }, [
    draftText,
    draftRect?.x0,
    draftRect?.x1,
    zoom,
    toolOptions.fontFamily,
    toolOptions.fontSize,
    toolOptions.fontBold,
    toolOptions.fontItalic,
    selectedBlock?.block_id,
  ]);

  // Keyboard shortcuts for multi-selection (Delete to remove selected items, Esc to clear)
  useEffect(() => {
    if (activeTool !== 'edit') return;
    const totalMulti = multiBlockIds.length + multiImageIds.length;
    if (totalMulti === 0) return;

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT')) return;
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        void commitBatchDelete();
      } else if (e.key === 'Escape') {
        clearMultiSelection();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTool, multiBlockIds, multiImageIds, editData]);

  // Handle right-click context menu actions on edit blocks/images/multi-selection
  useEffect(() => {
    if (activeTool !== 'edit') return;
    const onCtxAction = (ev: Event) => {
      const detail = (
        ev as CustomEvent<{
          action: string;
          pageIndex: number;
          blockId?: string;
          imageId?: string;
        }>
      ).detail;
      if (!detail || detail.pageIndex !== pageIndex || !editData) return;

      if (detail.action === 'edit-block' && detail.blockId) {
        const blk = editData.text_blocks.find((b) => b.block_id === detail.blockId);
        if (blk) selectTextBlock(blk);
      } else if (detail.action === 'copy-block' && detail.blockId) {
        const blk = editData.text_blocks.find((b) => b.block_id === detail.blockId);
        if (blk) {
          if (window.vellumDesktop?.writeClipboardText) {
            void window.vellumDesktop.writeClipboardText(blk.text);
          } else {
            void navigator.clipboard?.writeText(blk.text).catch(() => {});
          }
        }
      } else if (detail.action === 'delete-block' && detail.blockId) {
        const blk = editData.text_blocks.find((b) => b.block_id === detail.blockId);
        if (blk && !savingRef.current) {
          setSavingState(true);
          engineClient
            .deleteRegion(docId, pageIndex, blk.bbox, blk.background_color, blk.text)
            .then((updated) => upsertDocument(updated, true))
            .catch((err) => pushToast({ kind: 'error', title: 'Delete block failed', detail: String(err) }))
            .finally(() => setSavingState(false));
        }
      } else if (detail.action === 'delete-image' && detail.imageId) {
        const img = editData.images.find((im) => im.image_id === detail.imageId);
        if (img) void commitImageTransform(img, img.bbox, true);
      } else if (detail.action === 'delete-multi') {
        void commitBatchDelete();
      } else if (detail.action === 'clear-multi') {
        clearMultiSelection();
      }
    };
    window.addEventListener('vellum:edit-context-action', onCtxAction);
    return () => window.removeEventListener('vellum:edit-context-action', onCtxAction);
  }, [activeTool, pageIndex, editData, multiBlockIds, multiImageIds]);

  if (activeTool !== 'edit' || !editData) return null;

  const selectedMultiBlocks = editData.text_blocks.filter((b) => multiBlockIds.includes(b.block_id));
  const selectedMultiImages = editData.images.filter((im) => multiImageIds.includes(im.image_id));
  const multiCount = selectedMultiBlocks.length + selectedMultiImages.length;

  const groupBounds =
    multiCount > 0
      ? unionRects([
          ...selectedMultiBlocks.map((b) => b.bbox),
          ...selectedMultiImages.map((im) => im.bbox),
        ])
      : null;

  const selectTextBlock = (blk: EditableTextBlock) => {
    clearMultiSelection();
    setSelectedImage(null);
    setImageRect(null);
    setSelectedBlock(blk);
    setDraftText(blk.text);
    setDraftRect({ ...blk.bbox });
    setManualResizedWidth(false);
    updateToolOptions({
      fontFamily: blk.font_family,
      fontSize: Math.round(blk.font_size),
      fontBold: blk.bold,
      fontItalic: blk.italic,
      fontColor: blk.color,
      textAlign: blk.align || 'left',
    });
  };

  // Auto-expand box width smoothly up to the right page margin as user types beyond original box
  const handleDraftTextChange = (nextText: string) => {
    setDraftText(nextText);
    if (!draftRect || !selectedBlock || manualResizedWidth) return;

    const measuredPt = measureMaxLineWidthPt(
      nextText,
      toolOptions.fontFamily,
      toolOptions.fontSize,
      toolOptions.fontBold,
      toolOptions.fontItalic,
    );
    const neededW = Math.max(selectedBlock.bbox.x1 - selectedBlock.bbox.x0, measuredPt + 14);
    const maxW = Math.max(80, pageWidth - draftRect.x0 - 16);
    const targetW = Math.min(neededW, maxW);
    if (Math.abs(targetW - (draftRect.x1 - draftRect.x0)) > 2) {
      setDraftRect({
        ...draftRect,
        x1: draftRect.x0 + targetW,
      });
    }
  };

  const commitTextEdit = async (
    blockOverride?: EditableTextBlock,
    rectOverride?: RectModel,
    textOverride?: string,
  ) => {
    const blk = blockOverride ?? selectedBlock;
    const rawRect = rectOverride ?? draftRect;
    const targetText = textOverride ?? draftText;
    if (!blk || !rawRect || savingRef.current) return;

    // Include auto-expanded textarea height so committed PDF matches WYSIWYG box
    let targetRect = { ...rawRect };
    if (!blockOverride && textareaRef.current) {
      const measuredH = textareaRef.current.scrollHeight / zoom;
      if (measuredH > targetRect.y1 - targetRect.y0) {
        targetRect = { ...targetRect, y1: Math.min(pageHeight - 6, targetRect.y0 + measuredH + 4) };
      }
    }

    const useBlockStyle = Boolean(blockOverride);
    setSavingState(true);
    try {
      const updated = await engineClient.updateTextBlock(docId, pageIndex, {
        original_bbox: blk.bbox,
        new_bbox: targetRect,
        text: targetText,
        original_text: blk.text,
        font_family: useBlockStyle ? blk.font_family : toolOptions.fontFamily,
        font_size: useBlockStyle ? blk.font_size : toolOptions.fontSize,
        bold: useBlockStyle ? blk.bold : toolOptions.fontBold,
        italic: useBlockStyle ? blk.italic : toolOptions.fontItalic,
        color: useBlockStyle ? blk.color : toolOptions.fontColor,
        background_color: blk.background_color,
        align: useBlockStyle ? blk.align : toolOptions.textAlign,
        origin_y: blk.origin_y,
        line_height: blk.line_height,
        original_line_count: blk.line_count,
        prefer_base14: blk.prefer_base14,
      });
      const fresh = await engineClient.getEditableElements(docId, pageIndex);
      setSelectedBlock(null);
      setDraftRect(null);
      setDraggingTextBlock(null);
      applyFreshEditData(fresh);
      upsertDocument(updated, true);
    } catch (err) {
      pushToast({
        kind: 'error',
        title: 'Inline text update failed',
        detail: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSavingState(false);
    }
  };

  const deleteTextBlock = async () => {
    if (!selectedBlock || savingRef.current) return;
    setSavingState(true);
    try {
      const updated = await engineClient.deleteRegion(
        docId,
        pageIndex,
        selectedBlock.bbox,
        selectedBlock.background_color,
        selectedBlock.text,
      );
      setSelectedBlock(null);
      setDraftRect(null);
      upsertDocument(updated, true);
    } catch (err) {
      pushToast({ kind: 'error', title: 'Delete block failed', detail: String(err) });
    } finally {
      setSavingState(false);
    }
  };

  const commitImageTransform = async (
    img: EditableImageItem,
    nextRect: RectModel,
    deleteOnly = false,
  ) => {
    if (savingRef.current) return;
    setSavingState(true);
    try {
      const updated = await engineClient.transformImage(docId, pageIndex, {
        xref: img.xref,
        original_bbox: img.bbox,
        new_bbox: nextRect,
        delete_only: deleteOnly,
      });
      const fresh = await engineClient.getEditableElements(docId, pageIndex);
      setSelectedImage(null);
      setImageRect(null);
      applyFreshEditData(fresh);
      upsertDocument(updated, true);
    } catch (err) {
      pushToast({
        kind: 'error',
        title: 'Image move/resize failed',
        detail: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSavingState(false);
    }
  };

  const commitBatchMove = async (dx: number, dy: number) => {
    if (savingRef.current || (Math.abs(dx) < 1 && Math.abs(dy) < 1)) return;
    setSavingState(true);

    // Clamp cleanly while ALWAYS preserving exact box width & height (never crushing boxes at page edges!)
    const margin = 6;
    const movedTextTargets = selectedMultiBlocks.map((b) => {
      const w = b.bbox.x1 - b.bbox.x0;
      const h = b.bbox.y1 - b.bbox.y0;
      const nx0 = Math.max(margin, Math.min(Math.max(margin, pageWidth - w - margin), b.bbox.x0 + dx));
      const ny0 = Math.max(margin, Math.min(Math.max(margin, pageHeight - h - margin), b.bbox.y0 + dy));
      return { blk: b, new_bbox: { x0: nx0, y0: ny0, x1: nx0 + w, y1: ny0 + h } };
    });
    const movedImageTargets = selectedMultiImages.map((im) => {
      const w = im.bbox.x1 - im.bbox.x0;
      const h = im.bbox.y1 - im.bbox.y0;
      const nx0 = Math.max(margin, Math.min(Math.max(margin, pageWidth - w - margin), im.bbox.x0 + dx));
      const ny0 = Math.max(margin, Math.min(Math.max(margin, pageHeight - h - margin), im.bbox.y0 + dy));
      return { img: im, new_bbox: { x0: nx0, y0: ny0, x1: nx0 + w, y1: ny0 + h } };
    });

    // Record expected post-move centers so multi-selection stays active after drop!
    pendingReselectRef.current = {
      blocks: movedTextTargets.map(({ blk, new_bbox }) => ({
        text: blk.text,
        cx: (new_bbox.x0 + new_bbox.x1) / 2,
        cy: (new_bbox.y0 + new_bbox.y1) / 2,
      })),
      images: movedImageTargets.map(({ img, new_bbox }) => ({
        xref: img.xref,
        cx: (new_bbox.x0 + new_bbox.x1) / 2,
        cy: (new_bbox.y0 + new_bbox.y1) / 2,
      })),
    };

    try {
      const updated = await engineClient.batchMoveItems(docId, pageIndex, {
        text_updates: movedTextTargets.map(({ blk: b, new_bbox }) => ({
          original_bbox: b.bbox,
          new_bbox,
          text: b.text,
          original_text: b.text,
          font_family: b.font_family,
          font_size: b.font_size,
          bold: b.bold,
          italic: b.italic,
          color: b.color,
          background_color: b.background_color,
          align: b.align,
          origin_y: b.origin_y,
          line_height: b.line_height,
          original_line_count: b.line_count,
          prefer_base14: b.prefer_base14,
        })),
        image_updates: movedImageTargets.map(({ img: im, new_bbox }) => ({
          xref: im.xref,
          original_bbox: im.bbox,
          new_bbox,
        })),
      });
      // Synchronously refresh editData BEFORE releasing savingRef so rapid subsequent drags NEVER use stale bboxes!
      const fresh = await engineClient.getEditableElements(docId, pageIndex);
      applyFreshEditData(fresh);
      upsertDocument(updated, true);
    } catch (err) {
      pendingReselectRef.current = null;
      setGroupDragDelta(null);
      pushToast({
        kind: 'error',
        title: 'Group move failed',
        detail: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSavingState(false);
    }
  };

  const commitBatchDelete = async () => {
    if (savingRef.current || multiCount === 0) return;
    setSavingState(true);
    try {
      const updated = await engineClient.batchDeleteItems(docId, pageIndex, {
        text_regions: selectedMultiBlocks.map((b) => ({
          bbox: b.bbox,
          background_color: b.background_color,
          original_text: b.text,
        })),
        image_xrefs: selectedMultiImages.map((im) => im.xref),
      });
      clearMultiSelection();
      upsertDocument(updated, true);
      pushToast({
        kind: 'success',
        title: `Deleted ${multiCount} selected item${multiCount === 1 ? '' : 's'}`,
        detail: 'Press Ctrl+Z to undo.',
      });
    } catch (err) {
      pushToast({
        kind: 'error',
        title: 'Group delete failed',
        detail: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setSavingState(false);
    }
  };

  const startDragBox = (
    e: React.MouseEvent,
    rect: RectModel,
    onUpdate: (next: RectModel) => void,
    mode: 'move' | 'resize',
    onFinish?: (finalRect: RectModel, didMove: boolean) => void,
  ) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const orig = { ...rect };
    let latest = { ...rect };
    let moved = false;

    const onMove = (ev: MouseEvent) => {
      const rawDx = ev.clientX - startX;
      const rawDy = ev.clientY - startY;
      if (!moved && Math.hypot(rawDx, rawDy) > 3) {
        moved = true;
      }
      if (!moved) return;

      const dx = rawDx / zoom;
      const dy = rawDy / zoom;
      if (mode === 'move') {
        const w = orig.x1 - orig.x0;
        const h = orig.y1 - orig.y0;
        const margin = 6;
        const minX = Math.min(orig.x0, margin);
        const maxX = Math.max(orig.x0, pageWidth - w - margin);
        const minY = Math.min(orig.y0, margin);
        const maxY = Math.max(orig.y0, pageHeight - h - margin);
        const nx0 = Math.max(minX, Math.min(maxX, orig.x0 + dx));
        const ny0 = Math.max(minY, Math.min(maxY, orig.y0 + dy));
        latest = { x0: nx0, y0: ny0, x1: nx0 + w, y1: ny0 + h };
      } else {
        latest = {
          x0: orig.x0,
          y0: orig.y0,
          x1: Math.min(pageWidth - 4, Math.max(orig.x0 + 36, orig.x1 + dx)),
          y1: Math.min(pageHeight - 4, Math.max(orig.y0 + 16, orig.y1 + dy)),
        };
      }
      onUpdate(latest);
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (moved) {
        suppressClickRef.current = true;
        setTimeout(() => {
          suppressClickRef.current = false;
        }, 60);
      }
      onFinish?.(latest, moved);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Start Marquee Drag Selection on empty page canvas
  const handleCanvasMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0 || !containerRef.current) return;
    // Only initiate marquee when clicking directly on the edit canvas background
    if (e.target !== containerRef.current) return;

    if (selectedBlock) {
      void commitTextEdit();
    }
    setSelectedImage(null);
    setImageRect(null);

    const bounds = containerRef.current.getBoundingClientRect();
    const startX = Math.max(0, Math.min(pageWidth, (e.clientX - bounds.left) / zoom));
    const startY = Math.max(0, Math.min(pageHeight, (e.clientY - bounds.top) / zoom));
    let moved = false;

    const onMove = (ev: MouseEvent) => {
      const curX = Math.max(0, Math.min(pageWidth, (ev.clientX - bounds.left) / zoom));
      const curY = Math.max(0, Math.min(pageHeight, (ev.clientY - bounds.top) / zoom));
      if (!moved && Math.hypot((curX - startX) * zoom, (curY - startY) * zoom) > 5) {
        moved = true;
      }
      if (!moved) return;

      const box: RectModel = {
        x0: Math.min(startX, curX),
        y0: Math.min(startY, curY),
        x1: Math.max(startX, curX),
        y1: Math.max(startY, curY),
      };
      setMarqueeRect(box);

      const hitBlocks = editData.text_blocks
        .filter((b) => rectsIntersect(b.bbox, box))
        .map((b) => b.block_id);
      const hitImgs = editData.images
        .filter((im) => rectsIntersect(im.bbox, box))
        .map((im) => im.image_id);
      setMultiBlockIds(hitBlocks);
      setMultiImageIds(hitImgs);
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      setMarqueeRect(null);
      if (moved) {
        suppressClickRef.current = true;
        setTimeout(() => {
          suppressClickRef.current = false;
        }, 60);
      } else {
        clearMultiSelection();
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Drag ALL multi-selected blocks & images together in one gesture
  const startGroupDrag = (e: React.MouseEvent) => {
    if (e.button !== 0 || !groupBounds || savingRef.current) return;
    e.stopPropagation();
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    let moved = false;
    let latestDx = 0;
    let latestDy = 0;

    const margin = 6;
    const onMove = (ev: MouseEvent) => {
      const rawDx = ev.clientX - startX;
      const rawDy = ev.clientY - startY;
      if (!moved && Math.hypot(rawDx, rawDy) > 3) moved = true;
      if (!moved) return;

      const minDx = Math.min(0, margin - groupBounds.x0);
      const maxDx = Math.max(0, pageWidth - margin - groupBounds.x1);
      const minDy = Math.min(0, margin - groupBounds.y0);
      const maxDy = Math.max(0, pageHeight - margin - groupBounds.y1);
      latestDx = Math.max(minDx, Math.min(maxDx, rawDx / zoom));
      latestDy = Math.max(minDy, Math.min(maxDy, rawDy / zoom));
      setGroupDragDelta({ dx: latestDx, dy: latestDy });
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
      if (moved) {
        suppressClickRef.current = true;
        setTimeout(() => {
          suppressClickRef.current = false;
        }, 60);
        void commitBatchMove(latestDx, latestDy);
      } else {
        setGroupDragDelta(null);
      }
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const handleImageMouseDown = (e: React.MouseEvent, img: EditableImageItem) => {
    if (e.button !== 0 || savingRef.current) return;

    // Shift+Click toggles item in multi-selection
    if (e.shiftKey) {
      e.stopPropagation();
      setSelectedBlock(null);
      setSelectedImage(null);
      setMultiImageIds((prev) =>
        prev.includes(img.image_id) ? prev.filter((id) => id !== img.image_id) : [...prev, img.image_id],
      );
      return;
    }

    // If part of active multi-selection (even a single marquee-selected item!), dragging moves the selection!
    if (multiImageIds.includes(img.image_id) && multiCount >= 1) {
      startGroupDrag(e);
      return;
    }

    clearMultiSelection();
    setSelectedBlock(null);
    setDraftRect(null);
    const startRect =
      selectedImage?.image_id === img.image_id && imageRect ? imageRect : { ...img.bbox };
    setSelectedImage(img);
    setImageRect(startRect);
    setIsDraggingImage(true);

    startDragBox(
      e,
      startRect,
      (next) => setImageRect(next),
      'move',
      (finalRect, didMove) => {
        setIsDraggingImage(false);
        if (didMove) {
          void commitImageTransform(img, finalRect, false);
        }
      },
    );
  };

  // Unified direct-drag for text blocks: click (<= 3px) opens inline editor; drag (> 3px) moves immediately!
  const handleTextDirectMouseDown = (e: React.MouseEvent, blk: EditableTextBlock) => {
    if (e.button !== 0 || e.shiftKey || savingRef.current) return;
    if (multiBlockIds.includes(blk.block_id) && multiCount >= 1) {
      startGroupDrag(e);
      return;
    }
    if (selectedBlock && selectedBlock.block_id !== blk.block_id) {
      void commitTextEdit();
    }
    clearMultiSelection();
    setSelectedImage(null);
    setImageRect(null);

    startDragBox(
      e,
      blk.bbox,
      (next) => {
        setSelectedBlock(null);
        setDraftRect(null);
        setDraggingTextBlock({ block: blk, rect: next });
      },
      'move',
      (finalRect, didMove) => {
        if (didMove) {
          void commitTextEdit(blk, finalRect, blk.text);
        } else {
          setDraggingTextBlock(null);
          selectTextBlock(blk);
        }
      },
    );
  };

  return (
    <div
      ref={containerRef}
      data-testid="inline-edit-layer"
      onMouseDown={handleCanvasMouseDown}
      onClick={() => {
        if (suppressClickRef.current) return;
        if (selectedBlock) void commitTextEdit();
        if (selectedImage) {
          setSelectedImage(null);
          setImageRect(null);
        }
      }}
      className="absolute inset-0 z-30 pointer-events-auto cursor-crosshair"
    >
      {/* Marquee Selection Box while dragging */}
      {marqueeRect && (
        <div
          data-testid="edit-marquee-box"
          className="absolute pointer-events-none z-50 border border-indigo-500 bg-indigo-500/15 rounded-[2px]"
          style={{
            left: marqueeRect.x0 * zoom,
            top: marqueeRect.y0 * zoom,
            width: Math.max(2, (marqueeRect.x1 - marqueeRect.x0) * zoom),
            height: Math.max(2, (marqueeRect.y1 - marqueeRect.y0) * zoom),
          }}
        />
      )}

      {/* Original-Position Faded Veils during Single-Text Drag OR Multi-Select Group Drag */}
      {draggingTextBlock && (
        <div
          data-testid="drag-origin-veil"
          className="absolute pointer-events-none border border-dashed border-zinc-400/70 rounded-[2px]"
          style={{
            left: draggingTextBlock.block.bbox.x0 * zoom - 1,
            top: draggingTextBlock.block.bbox.y0 * zoom - 1,
            width: Math.max(16, (draggingTextBlock.block.bbox.x1 - draggingTextBlock.block.bbox.x0) * zoom + 2),
            height: Math.max(12, (draggingTextBlock.block.bbox.y1 - draggingTextBlock.block.bbox.y0) * zoom + 2),
            backgroundColor: draggingTextBlock.block.background_color || '#ffffff',
            opacity: 0.72,
          }}
        />
      )}

      {groupDragDelta &&
        selectedMultiBlocks.map((b) => (
          <div
            key={`veil_blk_${b.block_id}`}
            data-testid="drag-origin-veil"
            className="absolute pointer-events-none border border-dashed border-zinc-400/60"
            style={{
              left: b.bbox.x0 * zoom - 1,
              top: b.bbox.y0 * zoom - 1,
              width: Math.max(16, (b.bbox.x1 - b.bbox.x0) * zoom + 2),
              height: Math.max(12, (b.bbox.y1 - b.bbox.y0) * zoom + 2),
              backgroundColor: b.background_color || '#ffffff',
              opacity: 0.72,
            }}
          />
        ))}

      {groupDragDelta &&
        selectedMultiImages.map((im) => (
          <div
            key={`veil_img_${im.image_id}`}
            data-testid="drag-origin-veil"
            className="absolute pointer-events-none border border-dashed border-zinc-400/60 bg-white"
            style={{
              left: im.bbox.x0 * zoom,
              top: im.bbox.y0 * zoom,
              width: Math.max(16, (im.bbox.x1 - im.bbox.x0) * zoom),
              height: Math.max(16, (im.bbox.y1 - im.bbox.y0) * zoom),
              opacity: 0.72,
            }}
          />
        ))}

      {/* Editable Text Block Frames */}
      {editData.text_blocks.map((blk) => {
        const isEditing = selectedBlock?.block_id === blk.block_id;
        const isDraggingThis = draggingTextBlock?.block.block_id === blk.block_id;
        const isInMulti = multiBlockIds.includes(blk.block_id);
        if (isEditing) return null;

        const baseBox = isDraggingThis && draggingTextBlock ? draggingTextBlock.rect : blk.bbox;
        const box: RectModel =
          isInMulti && groupDragDelta
            ? {
                x0: baseBox.x0 + groupDragDelta.dx,
                y0: baseBox.y0 + groupDragDelta.dy,
                x1: baseBox.x1 + groupDragDelta.dx,
                y1: baseBox.y1 + groupDragDelta.dy,
              }
            : baseBox;

        const showLiveTextGhost = isDraggingThis || (isInMulti && Boolean(groupDragDelta));

        return (
          <div
            key={blk.block_id}
            data-edit-block-id={blk.block_id}
            data-selected={isInMulti ? 'true' : 'false'}
            onMouseDown={(e) => {
              if (e.button !== 0) return;
              if (e.shiftKey) return;
              handleTextDirectMouseDown(e, blk);
            }}
            onClick={(e) => {
              e.stopPropagation();
              if (suppressClickRef.current) return;
              if (e.shiftKey) {
                setSelectedBlock(null);
                setSelectedImage(null);
                setMultiBlockIds((prev) =>
                  prev.includes(blk.block_id)
                    ? prev.filter((id) => id !== blk.block_id)
                    : [...prev, blk.block_id],
                );
                return;
              }
              if (selectedBlock?.block_id !== blk.block_id) {
                selectTextBlock(blk);
              }
            }}
            title="Click to edit text inline, drag directly to move, or Shift+Click to multi-select"
            className={`group absolute rounded-[2px] transition-colors ${
              showLiveTextGhost
                ? 'border-2 border-indigo-500 shadow-lg z-40 cursor-grabbing overflow-visible'
                : isInMulti
                  ? 'border-2 border-indigo-500 bg-indigo-500/18 z-20 cursor-grab'
                  : 'border border-dashed border-indigo-400/50 hover:border-indigo-500 hover:bg-indigo-500/10 cursor-grab'
            }`}
            style={{
              left: box.x0 * zoom - 2,
              top: box.y0 * zoom - 2,
              ...(showLiveTextGhost
                ? {
                    minWidth: Math.max(20, (box.x1 - box.x0) * zoom + 4),
                    minHeight: Math.max(14, (box.y1 - box.y0) * zoom + 4),
                  }
                : {
                    width: Math.max(20, (box.x1 - box.x0) * zoom + 4),
                    height: Math.max(14, (box.y1 - box.y0) * zoom + 4),
                  }),
              backgroundColor: showLiveTextGhost ? blk.background_color || '#ffffff' : undefined,
            }}
          >
            {/* Full unclipped live text preview while dragging this block or group */}
            {showLiveTextGhost && (
              <div
                data-testid="live-drag-text-ghost"
                className="px-0.5 py-0 whitespace-pre pointer-events-none"
                style={{
                  fontFamily: blk.font_family,
                  fontSize: Math.max(7, blk.font_size * zoom),
                  lineHeight: blk.line_height ? String(blk.line_height) : '1.18',
                  fontWeight: blk.bold ? 700 : 400,
                  fontStyle: blk.italic ? 'italic' : 'normal',
                  color: blk.color,
                  textAlign: blk.align,
                }}
              >
                {blk.text}
              </div>
            )}

            {/* Hover Drag-Move Handle on every text block */}
            {!showLiveTextGhost && !isInMulti && (
              <button
                type="button"
                onMouseDown={(e) => handleTextDirectMouseDown(e, blk)}
                onClick={(e) => e.stopPropagation()}
                title="Drag to move this text block"
                className="opacity-0 group-hover:opacity-100 absolute -top-5 left-0 h-4 px-1.5 rounded-t bg-indigo-600 text-white flex items-center gap-0.5 text-[9px] font-medium cursor-grab active:cursor-grabbing shadow"
              >
                <Move className="w-2.5 h-2.5" />
                Move
              </button>
            )}
          </div>
        );
      })}

      {/* Direct-Drag Embedded Images (Signatures, Logos, Photos) */}
      {editData.images.map((img) => {
        const isSel = selectedImage?.image_id === img.image_id;
        const isInMulti = multiImageIds.includes(img.image_id);
        const isDraggingThis = isSel && isDraggingImage;
        const isGroupDraggingThis = isInMulti && Boolean(groupDragDelta);

        const baseBox = isSel && imageRect ? imageRect : img.bbox;
        const box: RectModel =
          isInMulti && groupDragDelta
            ? {
                x0: baseBox.x0 + groupDragDelta.dx,
                y0: baseBox.y0 + groupDragDelta.dy,
                x1: baseBox.x1 + groupDragDelta.dx,
                y1: baseBox.y1 + groupDragDelta.dy,
              }
            : baseBox;

        const showLiveImgPreview = isDraggingThis || isGroupDraggingThis;

        return (
          <React.Fragment key={img.image_id}>
            {/* Faded Original Footprint Veil (~28% visible ghost at previous location!) */}
            {isDraggingThis && (
              <div
                data-testid="drag-origin-veil"
                className="absolute border border-dashed border-zinc-400/70 bg-white pointer-events-none"
                style={{
                  left: img.bbox.x0 * zoom,
                  top: img.bbox.y0 * zoom,
                  width: Math.max(16, (img.bbox.x1 - img.bbox.x0) * zoom),
                  height: Math.max(16, (img.bbox.y1 - img.bbox.y0) * zoom),
                  opacity: 0.72,
                }}
              />
            )}

            <div
              data-edit-image-xref={img.xref}
              data-edit-image-id={img.image_id}
              data-selected={isInMulti || isSel ? 'true' : 'false'}
              onMouseDown={(e) => handleImageMouseDown(e, img)}
              onClick={(e) => e.stopPropagation()}
              title="Drag to move image/signature immediately, Shift+Click to multi-select, or drag corner to resize"
              className={`absolute transition-shadow ${
                showLiveImgPreview
                  ? 'border-2 border-sky-500 bg-sky-500/10 shadow-xl cursor-grabbing z-40'
                  : isInMulti
                    ? 'border-2 border-indigo-500 bg-indigo-500/15 shadow-md cursor-grab z-25'
                    : isSel
                      ? 'border-2 border-sky-500 bg-sky-500/12 shadow-lg cursor-grab z-30'
                      : 'border border-dashed border-sky-400/65 hover:border-sky-500 hover:bg-sky-500/10 cursor-grab'
              }`}
              style={{
                left: box.x0 * zoom,
                top: box.y0 * zoom,
                width: Math.max(16, (box.x1 - box.x0) * zoom),
                height: Math.max(16, (box.y1 - box.y0) * zoom),
              }}
            >
              {/* Crisp live transparent image gliding under cursor while dragging! */}
              {showLiveImgPreview && (
                <img
                  src={engineClient.getEmbeddedImageUrl(docId, img.xref, version)}
                  alt=""
                  draggable={false}
                  className="w-full h-full object-fill pointer-events-none select-none opacity-95"
                />
              )}

              {isSel && imageRect && !isDraggingImage && (
                <>
                  <div className="absolute -top-8 left-0 flex items-center gap-1 bg-zinc-900 border border-zinc-700 rounded-lg px-1.5 py-1 shadow-xl text-[11px] whitespace-nowrap">
                    <span className="text-sky-300 px-1 flex items-center gap-1">
                      <Move className="w-3 h-3" />
                      Drag to move
                    </span>
                    <button
                      disabled={saving}
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        void commitImageTransform(img, imageRect, true);
                      }}
                      title="Delete Image"
                      className="px-1.5 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white flex items-center gap-1"
                    >
                      <Trash2 className="w-3 h-3" />
                      Delete
                    </button>
                    <button
                      onMouseDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        setSelectedImage(null);
                        setImageRect(null);
                      }}
                      className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>

                  {/* Auto-Committing Bottom-Right Resize Handle */}
                  <div
                    onMouseDown={(e) => {
                      setIsDraggingImage(true);
                      startDragBox(
                        e,
                        imageRect,
                        (next) => setImageRect(next),
                        'resize',
                        (finalRect, didMove) => {
                          setIsDraggingImage(false);
                          if (didMove) {
                            void commitImageTransform(img, finalRect, false);
                          }
                        },
                      );
                    }}
                    title="Drag to resize image"
                    className="absolute -right-2 -bottom-2 w-4 h-4 rounded-sm bg-sky-500 border-2 border-white cursor-nwse-resize shadow"
                  />
                </>
              )}
            </div>
          </React.Fragment>
        );
      })}

      {/* Floating Multi-Selection Group Bounding Box & Toolbar */}
      {multiCount > 0 && groupBounds && (
        <div
          data-testid="edit-group-toolbar"
          onClick={(e) => e.stopPropagation()}
          className="absolute z-45 pointer-events-none border-2 border-dashed border-indigo-500/80 rounded"
          style={{
            left: (groupBounds.x0 + (groupDragDelta?.dx ?? 0)) * zoom - 6,
            top: (groupBounds.y0 + (groupDragDelta?.dy ?? 0)) * zoom - 6,
            width: Math.max(32, (groupBounds.x1 - groupBounds.x0) * zoom + 12),
            height: Math.max(24, (groupBounds.y1 - groupBounds.y0) * zoom + 12),
          }}
        >
          {!groupDragDelta && (
            <div className="pointer-events-auto absolute -top-9 left-0 flex items-center gap-1.5 bg-zinc-900 border border-indigo-500/60 rounded-lg px-2 py-1 shadow-2xl text-[11px] whitespace-nowrap">
              <span
                onMouseDown={startGroupDrag}
                title="Drag to move all selected items together"
                className="text-indigo-300 font-semibold flex items-center gap-1 cursor-grab active:cursor-grabbing pr-1"
              >
                <Move className="w-3 h-3" />
                {multiCount} selected — Drag to move
              </span>
              <button
                disabled={saving}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={() => void commitBatchDelete()}
                title="Delete all selected items (Delete)"
                className="px-2 py-0.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-medium flex items-center gap-1"
              >
                <Trash2 className="w-3 h-3" />
                Delete All
              </button>
              <button
                onMouseDown={(e) => e.stopPropagation()}
                onClick={clearMultiSelection}
                title="Clear Selection (Esc)"
                className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>
      )}

      {/* Active WYSIWYG Auto-Expanding Inline Text Editor Box */}
      {selectedBlock && draftRect && (
        <>
          {/* Clean cover over original text footprint so old glyphs never peek behind while typing/moving */}
          <div
            className="absolute z-35 pointer-events-none"
            style={{
              left: selectedBlock.bbox.x0 * zoom - 1,
              top: selectedBlock.bbox.y0 * zoom - 1,
              width: Math.max(16, (selectedBlock.bbox.x1 - selectedBlock.bbox.x0) * zoom + 2),
              height: Math.max(14, (selectedBlock.bbox.y1 - selectedBlock.bbox.y0) * zoom + 2),
              backgroundColor: selectedBlock.background_color || '#ffffff',
              opacity:
                Math.abs(draftRect.x0 - selectedBlock.bbox.x0) > 2 ||
                Math.abs(draftRect.y0 - selectedBlock.bbox.y0) > 2
                  ? 0.72
                  : 1.0,
            }}
          />

          <div
            data-testid="active-inline-editor"
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            className="absolute z-40 rounded border-2 border-indigo-500 shadow-2xl"
            style={{
              left: draftRect.x0 * zoom - 2,
              top: draftRect.y0 * zoom - 2,
              width: Math.max(
                100,
                Math.min(
                  (pageWidth - draftRect.x0 - 8) * zoom,
                  (draftRect.x1 - draftRect.x0) * zoom + 18,
                ),
              ),
              backgroundColor: selectedBlock.background_color || '#ffffff',
            }}
          >
            {/* Floating Action Bar Above Active Text Box (unified four-arrow Move handle) */}
            <div className="absolute -top-8 left-0 flex items-center gap-1 bg-zinc-900 border border-zinc-700 rounded-lg px-1.5 py-1 shadow-xl text-[11px] whitespace-nowrap">
              <span
                data-testid="active-editor-move-handle"
                onMouseDown={(e) => startDragBox(e, draftRect, setDraftRect, 'move')}
                title="Drag to move text block"
                className="px-1.5 py-0.5 text-indigo-300 hover:text-white cursor-grab active:cursor-grabbing flex items-center gap-1 font-medium"
              >
                <Move className="w-3 h-3" />
                Move
              </span>
              <button
                disabled={saving}
                onClick={() => void commitTextEdit()}
                className="px-2 py-0.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-medium flex items-center gap-1"
              >
                <Check className="w-3 h-3" />
                {saving ? 'Saving...' : 'Apply'}
              </button>
              <button
                disabled={saving}
                onClick={() => void deleteTextBlock()}
                title="Delete Text Block"
                className="px-1.5 py-0.5 rounded bg-rose-600/90 hover:bg-rose-500 text-white"
              >
                <Trash2 className="w-3 h-3" />
              </button>
              <button
                onClick={() => {
                  setSelectedBlock(null);
                  setDraftRect(null);
                }}
                title="Cancel (Esc)"
                className="px-1.5 py-0.5 rounded bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
              >
                <X className="w-3 h-3" />
              </button>
            </div>

            <textarea
              ref={textareaRef}
              autoFocus
              value={draftText}
              onChange={(e) => handleDraftTextChange(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                  e.preventDefault();
                  void commitTextEdit();
                } else if (e.key === 'Escape') {
                  setSelectedBlock(null);
                  setDraftRect(null);
                }
              }}
              rows={1}
              className="w-full block px-0.5 py-0 bg-transparent focus:outline-none resize-none leading-tight overflow-hidden whitespace-pre-wrap break-words"
              style={{
                fontFamily: toolOptions.fontFamily,
                fontSize: Math.max(8, toolOptions.fontSize * zoom),
                fontWeight: toolOptions.fontBold ? 700 : 400,
                fontStyle: toolOptions.fontItalic ? 'italic' : 'normal',
                color: toolOptions.fontColor,
                textAlign: toolOptions.textAlign,
              }}
            />

            {/* Bottom-Right Resize Handle */}
            <div
              onMouseDown={(e) => {
                setManualResizedWidth(true);
                startDragBox(e, draftRect, setDraftRect, 'resize');
              }}
              title="Resize text box"
              className="absolute -right-1.5 -bottom-1.5 w-3.5 h-3.5 rounded-sm bg-indigo-500 border-2 border-white cursor-nwse-resize"
            />
          </div>
        </>
      )}
    </div>
  );
};
