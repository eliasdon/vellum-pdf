import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Check, MessageSquare, X } from 'lucide-react';
import { engineClient } from '@/api/engineClient';
import { useAppStore } from '@/store/useAppStore';
import type { AnnotationType, PageTextLayer, PointModel, RectModel } from '@/types/pdf';

interface Props {
  docId: string;
  pageIndex: number;
  pageWidth: number;
  pageHeight: number;
  zoom: number;
  textLayer: PageTextLayer | null;
}

function buildSmoothSvgPath(points: PointModel[], zoom: number): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    return `M ${points[0].x * zoom} ${points[0].y * zoom}`;
  }
  let d = `M ${points[0].x * zoom} ${points[0].y * zoom}`;
  for (let i = 1; i < points.length - 1; i++) {
    const midX = ((points[i].x + points[i + 1].x) / 2) * zoom;
    const midY = ((points[i].y + points[i + 1].y) / 2) * zoom;
    d += ` Q ${points[i].x * zoom} ${points[i].y * zoom}, ${midX} ${midY}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x * zoom} ${last.y * zoom}`;
  return d;
}

export const AnnotationLayer: React.FC<Props> = ({
  docId,
  pageIndex,
  pageWidth,
  pageHeight,
  zoom,
  textLayer,
}) => {
  const {
    activeTool,
    setActiveTool,
    toolOptions,
    annotations,
    selectedAnnotId,
    setSelectedAnnotId,
    toggleRightSidebar,
    activeSignature,
    signatureSignerName,
    signatureIncludeTimestamp,
    upsertDocument,
    refreshAnnotations,
    pushToast,
  } = useAppStore();

  const containerRef = useRef<HTMLDivElement>(null);
  const noteInputRef = useRef<HTMLTextAreaElement>(null);
  const newTextInputRef = useRef<HTMLTextAreaElement>(null);

  // Live drawing states
  const [inkPoints, setInkPoints] = useState<PointModel[] | null>(null);
  const [dragStart, setDragStart] = useState<PointModel | null>(null);
  const [dragCurrent, setDragCurrent] = useState<PointModel | null>(null);
  const [hoverPoint, setHoverPoint] = useState<PointModel | null>(null);

  // Inline popovers for Note / Callout / Add Text
  const [pendingNote, setPendingNote] = useState<{ pt: PointModel; text: string } | null>(null);
  const [pendingNewText, setPendingNewText] = useState<{
    rect: RectModel;
    text: string;
    isCallout: boolean;
  } | null>(null);

  const hasPendingNewText = pendingNewText !== null;
  const hasPendingNote = pendingNote !== null;

  useEffect(() => {
    if (!hasPendingNewText) return;
    const focusInput = () => {
      const el = newTextInputRef.current;
      if (el && document.activeElement !== el) {
        el.focus({ preventScroll: true });
      }
    };
    focusInput();
    const raf = requestAnimationFrame(focusInput);
    return () => cancelAnimationFrame(raf);
  }, [hasPendingNewText]);

  // Auto-grow Add Text textarea vertically as user types/pastes long text
  useLayoutEffect(() => {
    const el = newTextInputRef.current;
    if (!el || !pendingNewText) return;
    el.style.height = 'auto';
    const minH = Math.max(44, Math.round((pendingNewText.rect.y1 - pendingNewText.rect.y0) * zoom));
    el.style.height = `${Math.min(360, Math.max(minH, el.scrollHeight))}px`;
  }, [
    pendingNewText?.text,
    pendingNewText?.rect.x0,
    pendingNewText?.rect.x1,
    pendingNewText?.rect.y0,
    pendingNewText?.rect.y1,
    zoom,
    toolOptions.fontSize,
    toolOptions.fontFamily,
  ]);

  // Support right-click "Add Text Here" / "Add Comment Here" quick placement
  useEffect(() => {
    const onQuickPlace = (ev: Event) => {
      const detail = (ev as CustomEvent<{ tool: 'add-text' | 'note'; pageIndex: number; x: number; y: number }>).detail;
      if (!detail || detail.pageIndex !== pageIndex) return;
      if (detail.tool === 'add-text') {
        const boxW = Math.max(140, Math.min(260, pageWidth - detail.x - 16));
        setPendingNewText({
          rect: { x0: detail.x, y0: detail.y, x1: detail.x + boxW, y1: detail.y + 44 },
          text: '',
          isCallout: false,
        });
      } else if (detail.tool === 'note') {
        setPendingNote({ pt: { x: detail.x, y: detail.y }, text: '' });
      }
    };
    window.addEventListener('vellum:quick-place', onQuickPlace);
    return () => window.removeEventListener('vellum:quick-place', onQuickPlace);
  }, [pageIndex, pageWidth]);

  useEffect(() => {
    if (!hasPendingNote) return;
    const focusInput = () => {
      const el = noteInputRef.current;
      if (el && document.activeElement !== el) {
        el.focus({ preventScroll: true });
      }
    };
    focusInput();
    const raf = requestAnimationFrame(focusInput);
    return () => cancelAnimationFrame(raf);
  }, [hasPendingNote]);

  const isInteractiveTool = [
    'pen',
    'highlight',
    'underline',
    'strikeout',
    'note',
    'freetext',
    'rectangle',
    'ellipse',
    'line',
    'arrow',
    'stamp',
    'signature',
    'redact-box',
    'add-text',
  ].includes(activeTool);

  const toPdfPoint = (e: React.PointerEvent | React.MouseEvent): PointModel => {
    const bounds = containerRef.current!.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(pageWidth, (e.clientX - bounds.left) / zoom)),
      y: Math.max(0, Math.min(pageHeight, (e.clientY - bounds.top) / zoom)),
    };
  };

  const handlePointerDown = async (e: React.PointerEvent) => {
    if (!isInteractiveTool || e.button !== 0) return;
    if (pendingNote || pendingNewText) return;
    e.stopPropagation();

    const pt = toPdfPoint(e);

    if (activeTool === 'note') {
      e.preventDefault();
      setPendingNote({ pt, text: '' });
      return;
    }

    if (activeTool === 'add-text') {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setDragStart(pt);
      setDragCurrent(pt);
      return;
    }

    if (activeTool === 'stamp') {
      const stampW = 148;
      const stampH = 38;
      const rect: RectModel = {
        x0: Math.max(8, pt.x - stampW / 2),
        y0: Math.max(8, pt.y - stampH / 2),
        x1: Math.min(pageWidth - 8, pt.x + stampW / 2),
        y1: Math.min(pageHeight - 8, pt.y + stampH / 2),
      };
      try {
        const res = await engineClient.createAnnotation(docId, {
          page_index: pageIndex,
          type: 'stamp',
          rect,
          color: toolOptions.stampColor,
          stamp_text: toolOptions.stampText || 'APPROVED',
          author: toolOptions.authorName,
        });
        upsertDocument(res.document, true);
        await refreshAnnotations(docId);
      } catch (err) {
        pushToast({ kind: 'error', title: 'Stamp failed', detail: String(err) });
      }
      return;
    }

    if (activeTool === 'signature') {
      if (!activeSignature) {
        pushToast({ kind: 'warning', title: 'Select or draw a signature first' });
        return;
      }
      const sigW = 165;
      const sigH = 54;
      const rect: RectModel = {
        x0: Math.max(8, pt.x - sigW / 2),
        y0: Math.max(8, pt.y - sigH / 2),
        x1: Math.min(pageWidth - 8, pt.x + sigW / 2),
        y1: Math.min(pageHeight - 8, pt.y + sigH / 2),
      };
      try {
        const updated = await engineClient.placeSignature(docId, {
          page_index: pageIndex,
          rect,
          image_base64: activeSignature.dataUrl,
          signer_name: signatureSignerName,
          include_timestamp: signatureIncludeTimestamp,
        });
        upsertDocument(updated, true);
        setActiveTool('select');
        pushToast({ kind: 'success', title: 'Signature applied to page' });
      } catch (err) {
        pushToast({ kind: 'error', title: 'Signature placement failed', detail: String(err) });
      }
      return;
    }

    if (activeTool === 'pen') {
      e.currentTarget.setPointerCapture(e.pointerId);
      setInkPoints([pt]);
      return;
    }

    // Drag-based tools: highlight, underline, strikeout, shapes, freetext, redact-box
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragStart(pt);
    setDragCurrent(pt);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (activeTool === 'signature' || activeTool === 'stamp') {
      setHoverPoint(toPdfPoint(e));
    }
    if (inkPoints) {
      const pt = toPdfPoint(e);
      const prev = inkPoints[inkPoints.length - 1];
      if (Math.hypot(pt.x - prev.x, pt.y - prev.y) >= 1.5) {
        setInkPoints([...inkPoints, pt]);
      }
      return;
    }
    if (dragStart) {
      setDragCurrent(toPdfPoint(e));
    }
  };

  const handlePointerUp = async () => {
    if (inkPoints) {
      const finished = inkPoints;
      setInkPoints(null);
      if (finished.length >= 2) {
        try {
          const res = await engineClient.createInkStroke(docId, {
            page_index: pageIndex,
            strokes: [finished],
            color: toolOptions.penColor,
            stroke_width: toolOptions.penWidth,
            opacity: toolOptions.penOpacity,
            author: toolOptions.authorName,
          });
          upsertDocument(res.document, true);
          await refreshAnnotations(docId);
        } catch (err) {
          pushToast({ kind: 'error', title: 'Pen stroke failed', detail: String(err) });
        }
      }
      return;
    }

    if (!dragStart || !dragCurrent) return;
    const start = dragStart;
    const end = dragCurrent;
    setDragStart(null);
    setDragCurrent(null);

    const rect: RectModel = {
      x0: Math.min(start.x, end.x),
      y0: Math.min(start.y, end.y),
      x1: Math.max(start.x, end.x),
      y1: Math.max(start.y, end.y),
    };

    // Add Text: single click opens default-width box; drag defines exact horizontal/vertical boundary!
    if (activeTool === 'add-text') {
      const isDraggedBoundary = rect.x1 - rect.x0 >= 12 || rect.y1 - rect.y0 >= 12;
      if (isDraggedBoundary) {
        setPendingNewText({
          rect: {
            x0: rect.x0,
            y0: rect.y0,
            x1: Math.min(pageWidth - 8, Math.max(rect.x1, rect.x0 + 80)),
            y1: Math.min(pageHeight - 8, Math.max(rect.y1, rect.y0 + 36)),
          },
          text: '',
          isCallout: false,
        });
      } else {
        const boxW = Math.max(140, Math.min(260, pageWidth - start.x - 16));
        setPendingNewText({
          rect: {
            x0: start.x,
            y0: start.y,
            x1: Math.min(pageWidth - 8, start.x + boxW),
            y1: Math.min(pageHeight - 8, start.y + 44),
          },
          text: '',
          isCallout: false,
        });
      }
      return;
    }

    if (rect.x1 - rect.x0 < 4 && rect.y1 - rect.y0 < 4) return;

    // Manual Blackout Redaction Box
    if (activeTool === 'redact-box') {
      try {
        const res = await engineClient.applyRedactions(docId, {
          boxes: [{ page_index: pageIndex, rect, label: 'MANUAL' }],
          fill_color: '#000000',
          sanitize_metadata: false,
        });
        upsertDocument(res.document, true);
        pushToast({
          kind: 'success',
          title: 'Region permanently blacked out',
          detail: 'Underlying text & image pixels stripped (Ctrl+Z to undo).',
        });
      } catch (err) {
        pushToast({ kind: 'error', title: 'Redaction failed', detail: String(err) });
      }
      return;
    }

    if (activeTool === 'freetext') {
      setPendingNewText({
        rect: {
          x0: rect.x0,
          y0: rect.y0,
          x1: Math.max(rect.x1, rect.x0 + 140),
          y1: Math.max(rect.y1, rect.y0 + 44),
        },
        text: '',
        isCallout: true,
      });
      return;
    }

    // Snap highlight / underline / strikeout cleanly to intersecting text spans if available
    let quads: RectModel[] | undefined;
    if (['highlight', 'underline', 'strikeout'].includes(activeTool) && textLayer) {
      const hits = textLayer.spans
        .filter(
          (sp) =>
            sp.bbox.x1 >= rect.x0 &&
            sp.bbox.x0 <= rect.x1 &&
            sp.bbox.y1 >= rect.y0 &&
            sp.bbox.y0 <= rect.y1,
        )
        .map((sp) => ({
          x0: Math.max(sp.bbox.x0, rect.x0),
          y0: sp.bbox.y0,
          x1: Math.min(sp.bbox.x1, rect.x1),
          y1: sp.bbox.y1,
        }))
        .filter((r) => r.x1 - r.x0 > 2);
      if (hits.length > 0) {
        quads = hits;
      }
    }

    try {
      const res = await engineClient.createAnnotation(docId, {
        page_index: pageIndex,
        type: activeTool as AnnotationType,
        rect,
        quads,
        points: activeTool === 'line' || activeTool === 'arrow' ? [start, end] : undefined,
        color: toolOptions.annotColor,
        opacity: toolOptions.annotOpacity,
        stroke_width: toolOptions.annotStrokeWidth,
        author: toolOptions.authorName,
      });
      upsertDocument(res.document, true);
      await refreshAnnotations(docId);
    } catch (err) {
      pushToast({ kind: 'error', title: 'Annotation failed', detail: String(err) });
    }
  };

  const commitStickyNote = async () => {
    if (!pendingNote) return;
    const { pt, text } = pendingNote;
    setPendingNote(null);
    if (!text.trim()) return;
    try {
      const res = await engineClient.createAnnotation(docId, {
        page_index: pageIndex,
        type: 'note',
        rect: { x0: pt.x, y0: pt.y, x1: pt.x + 22, y1: pt.y + 22 },
        color: toolOptions.annotColor,
        author: toolOptions.authorName,
        content: text.trim(),
      });
      upsertDocument(res.document, true);
      await refreshAnnotations(docId);
      setSelectedAnnotId(res.annotation.annot_id);
      toggleRightSidebar('comments');
    } catch (err) {
      pushToast({ kind: 'error', title: 'Comment failed', detail: String(err) });
    }
  };

  const commitNewText = async () => {
    if (!pendingNewText) return;
    const { rect, text, isCallout } = pendingNewText;
    const measuredH = newTextInputRef.current
      ? Math.max(rect.y1 - rect.y0, newTextInputRef.current.scrollHeight / zoom + 6)
      : rect.y1 - rect.y0;
    const finalRect: RectModel = {
      x0: rect.x0,
      y0: rect.y0,
      x1: rect.x1,
      y1: Math.min(pageHeight - 8, rect.y0 + measuredH),
    };
    setPendingNewText(null);
    if (!text.trim()) return;
    try {
      if (isCallout) {
        const res = await engineClient.createAnnotation(docId, {
          page_index: pageIndex,
          type: 'freetext',
          rect: finalRect,
          color: toolOptions.annotColor,
          author: toolOptions.authorName,
          content: text.trim(),
          font_size: toolOptions.fontSize,
        });
        upsertDocument(res.document, true);
        await refreshAnnotations(docId);
      } else {
        const updated = await engineClient.addTextBlock(docId, pageIndex, {
          bbox: finalRect,
          text: text.trim(),
          font_family: toolOptions.fontFamily,
          font_size: toolOptions.fontSize,
          bold: toolOptions.fontBold,
          italic: toolOptions.fontItalic,
          color: toolOptions.fontColor,
          align: toolOptions.textAlign,
        });
        upsertDocument(updated, true);
      }
    } catch (err) {
      pushToast({ kind: 'error', title: 'Insert text failed', detail: String(err) });
    }
  };

  const pageNotes = annotations.filter((a) => a.page_index === pageIndex && a.type === 'note');

  const previewRect =
    dragStart && dragCurrent
      ? {
          x: Math.min(dragStart.x, dragCurrent.x) * zoom,
          y: Math.min(dragStart.y, dragCurrent.y) * zoom,
          w: Math.abs(dragCurrent.x - dragStart.x) * zoom,
          h: Math.abs(dragCurrent.y - dragStart.y) * zoom,
        }
      : null;

  return (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerLeave={() => setHoverPoint(null)}
      className={`absolute inset-0 ${
        isInteractiveTool ? 'pointer-events-auto' : 'pointer-events-none'
      }`}
      style={{
        cursor:
          activeTool === 'pen' || activeTool === 'redact-box' || activeTool === 'add-text'
            ? 'crosshair'
            : activeTool === 'note'
              ? 'copy'
              : isInteractiveTool
                ? 'crosshair'
                : 'default',
      }}
    >
      {/* Live SVG Vector Preview (Pen, Shapes, Redact Box) */}
      <svg className="absolute inset-0 w-full h-full pointer-events-none overflow-visible">
        {inkPoints && inkPoints.length >= 2 && (
          <path
            d={buildSmoothSvgPath(inkPoints, zoom)}
            fill="none"
            stroke={toolOptions.penColor}
            strokeWidth={toolOptions.penWidth * zoom}
            strokeOpacity={toolOptions.penOpacity}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}

        {previewRect && activeTool === 'redact-box' && (
          <rect
            x={previewRect.x}
            y={previewRect.y}
            width={previewRect.w}
            height={previewRect.h}
            fill="rgba(0, 0, 0, 0.85)"
            stroke="#f43f5e"
            strokeWidth={2}
            strokeDasharray="4 2"
          />
        )}

        {previewRect && activeTool === 'add-text' && (previewRect.w > 8 || previewRect.h > 8) && (
          <rect
            data-testid="add-text-boundary-preview"
            x={previewRect.x}
            y={previewRect.y}
            width={previewRect.w}
            height={previewRect.h}
            fill="rgba(99, 102, 241, 0.12)"
            stroke="#6366f1"
            strokeWidth={1.75}
            strokeDasharray="5 3"
          />
        )}

        {previewRect && ['highlight', 'underline', 'strikeout', 'freetext'].includes(activeTool) && (
          <rect
            x={previewRect.x}
            y={previewRect.y}
            width={previewRect.w}
            height={previewRect.h}
            fill={`${toolOptions.annotColor}45`}
            stroke={toolOptions.annotColor}
            strokeWidth={1.5}
          />
        )}

        {previewRect && activeTool === 'rectangle' && (
          <rect
            x={previewRect.x}
            y={previewRect.y}
            width={previewRect.w}
            height={previewRect.h}
            fill="none"
            stroke={toolOptions.annotColor}
            strokeWidth={toolOptions.annotStrokeWidth * zoom}
          />
        )}

        {previewRect && activeTool === 'ellipse' && (
          <ellipse
            cx={previewRect.x + previewRect.w / 2}
            cy={previewRect.y + previewRect.h / 2}
            rx={previewRect.w / 2}
            ry={previewRect.h / 2}
            fill="none"
            stroke={toolOptions.annotColor}
            strokeWidth={toolOptions.annotStrokeWidth * zoom}
          />
        )}

        {dragStart && dragCurrent && (activeTool === 'line' || activeTool === 'arrow') && (
          <line
            x1={dragStart.x * zoom}
            y1={dragStart.y * zoom}
            x2={dragCurrent.x * zoom}
            y2={dragCurrent.y * zoom}
            stroke={toolOptions.annotColor}
            strokeWidth={toolOptions.annotStrokeWidth * zoom}
            strokeLinecap="round"
          />
        )}
      </svg>

      {/* Signature Placement Hover Ghost */}
      {activeTool === 'signature' && activeSignature && hoverPoint && (
        <div
          className="absolute pointer-events-none border border-dashed border-indigo-500 bg-indigo-500/10 rounded p-1"
          style={{
            left: (hoverPoint.x - 82) * zoom,
            top: (hoverPoint.y - 27) * zoom,
            width: 165 * zoom,
            height: 54 * zoom,
          }}
        >
          <img
            src={activeSignature.dataUrl}
            alt="Signature ghost"
            className="w-full h-full object-contain opacity-80"
          />
        </div>
      )}

      {/* Stamp Hover Ghost */}
      {activeTool === 'stamp' && hoverPoint && (
        <div
          className="absolute pointer-events-none border-2 rounded flex items-center justify-center font-black tracking-wider opacity-75"
          style={{
            left: (hoverPoint.x - 74) * zoom,
            top: (hoverPoint.y - 19) * zoom,
            width: 148 * zoom,
            height: 38 * zoom,
            borderColor: toolOptions.stampColor,
            color: toolOptions.stampColor,
            fontSize: Math.max(10, 14 * zoom),
          }}
        >
          {(toolOptions.stampText || 'APPROVED').toUpperCase()}
        </div>
      )}

      {/* Clickable Sticky Note Comment Pins */}
      {pageNotes.map((note) => {
        const isSelected = selectedAnnotId === note.annot_id;
        return (
          <button
            key={note.annot_id}
            onClick={(e) => {
              e.stopPropagation();
              setSelectedAnnotId(note.annot_id);
              toggleRightSidebar('comments');
            }}
            title={`${note.author}: ${note.content}`}
            className={`pointer-events-auto absolute -translate-x-1/2 -translate-y-1/2 w-6 h-6 rounded-full shadow-lg flex items-center justify-center border-2 transition-transform hover:scale-110 ${
              isSelected ? 'ring-2 ring-indigo-400 scale-110' : ''
            }`}
            style={{
              left: (note.rect.x0 + 10) * zoom,
              top: (note.rect.y0 + 10) * zoom,
              backgroundColor: note.color || '#f59e0b',
              borderColor: '#ffffff',
            }}
          >
            <MessageSquare className="w-3 h-3 text-zinc-950" />
          </button>
        );
      })}

      {/* Floating Sticky Note Composer */}
      {pendingNote && (
        <div
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          className="pointer-events-auto absolute z-30 w-64 rounded-xl bg-zinc-900 border border-zinc-700 shadow-2xl p-2.5 text-xs"
          style={{
            left: Math.min(pageWidth * zoom - 270, Math.max(8, pendingNote.pt.x * zoom)),
            top: Math.min(pageHeight * zoom - 140, Math.max(8, pendingNote.pt.y * zoom)),
          }}
        >
          <div className="font-semibold text-zinc-200 mb-1.5">Add Comment</div>
          <textarea
            ref={noteInputRef}
            autoFocus
            rows={3}
            value={pendingNote.text}
            onChange={(e) => setPendingNote({ ...pendingNote, text: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void commitStickyNote();
              if (e.key === 'Escape') setPendingNote(null);
            }}
            placeholder="Write a comment... (Ctrl+Enter to post)"
            className="w-full p-2 rounded-lg bg-zinc-950 border border-zinc-700 text-zinc-100 focus:outline-none focus:border-indigo-500 resize-none"
          />
          <div className="mt-2 flex items-center justify-end gap-1.5">
            <button
              onClick={() => setPendingNote(null)}
              className="h-7 px-2.5 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-300"
            >
              Cancel
            </button>
            <button
              onClick={() => void commitStickyNote()}
              className="h-7 px-2.5 rounded-md bg-indigo-600 hover:bg-indigo-500 text-white font-medium"
            >
              Post Note
            </button>
          </div>
        </div>
      )}

      {/* Floating Inline New Text / Callout Composer */}
      {pendingNewText && (
        <div
          data-testid="add-text-composer"
          onClick={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          className="pointer-events-auto absolute z-30 rounded-lg border-2 border-indigo-500 bg-white/95 shadow-xl p-1"
          style={{
            left: pendingNewText.rect.x0 * zoom,
            top: pendingNewText.rect.y0 * zoom,
            width: Math.max(96, (pendingNewText.rect.x1 - pendingNewText.rect.x0) * zoom),
          }}
        >
          <textarea
            ref={newTextInputRef}
            data-testid="add-text-textarea"
            autoFocus
            rows={2}
            value={pendingNewText.text}
            onChange={(e) => setPendingNewText({ ...pendingNewText, text: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                e.preventDefault();
                void commitNewText();
              }
              if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setPendingNewText(null);
              }
            }}
            placeholder="Type or paste text here..."
            className="w-full bg-transparent focus:outline-none resize-y leading-snug overflow-y-auto"
            style={{
              fontFamily: toolOptions.fontFamily,
              fontSize: Math.max(10, toolOptions.fontSize * zoom),
              fontWeight: toolOptions.fontBold ? 700 : 400,
              fontStyle: toolOptions.fontItalic ? 'italic' : 'normal',
              color: pendingNewText.isCallout ? '#111827' : toolOptions.fontColor,
              textAlign: toolOptions.textAlign,
              maxHeight: 360,
            }}
          />
          <div className="flex items-center justify-between pt-1 border-t border-zinc-200 text-[11px]">
            <span className="text-zinc-500 px-1">Ctrl+Enter to insert</span>
            <div className="flex items-center gap-1">
              <button
                onClick={() => setPendingNewText(null)}
                className="h-6 px-2 rounded bg-zinc-200 hover:bg-zinc-300 text-zinc-700 flex items-center gap-1"
              >
                <X className="w-3 h-3" />
              </button>
              <button
                onClick={() => void commitNewText()}
                className="h-6 px-2.5 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-medium flex items-center gap-1"
              >
                <Check className="w-3 h-3" />
                Add
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
