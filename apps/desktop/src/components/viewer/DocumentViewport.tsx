import React, { useEffect, useRef, useState } from 'react';
import { ShieldAlert, UploadCloud, X } from 'lucide-react';
import { PageCanvas } from '@/components/viewer/PageCanvas';
import { useAppStore } from '@/store/useAppStore';

export const DocumentViewport: React.FC = () => {
  const {
    documents,
    activeDocId,
    currentPage,
    setCurrentPage,
    scrollTargetPage,
    zoom,
    setZoom,
    viewMode,
    activeTool,
    openPdfPath,
    openPdfFileObject,
    pushToast,
    piiMatches,
    piiSelectedIds,
    piiRedacting,
    applySelectedPiiMatches,
    clearPiiReview,
  } = useAppStore();

  const containerRef = useRef<HTMLDivElement>(null);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [panState, setPanState] = useState<{
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);

  const activeDoc = documents.find((d) => d.doc_id === activeDocId) ?? null;

  // Scroll smoothly when user clicks thumbnail / bookmark / search match / page arrow
  useEffect(() => {
    if (!scrollTargetPage || !containerRef.current) return;
    const targetEl = containerRef.current.querySelector(
      `[data-page-index="${scrollTargetPage.page}"]`,
    );
    if (targetEl) {
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [scrollTargetPage]);

  // Track visible page in continuous/spread mode
  useEffect(() => {
    const root = containerRef.current;
    if (!root || !activeDoc || viewMode === 'single') return;

    const observer = new IntersectionObserver(
      (entries) => {
        let bestIdx = -1;
        let bestRatio = 0;
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio > bestRatio) {
            bestRatio = entry.intersectionRatio;
            bestIdx = Number((entry.target as HTMLElement).dataset.pageIndex ?? -1);
          }
        }
        if (bestIdx >= 0) {
          setCurrentPage(bestIdx);
        }
      },
      { root, threshold: [0.25, 0.5, 0.75] },
    );

    const nodes = root.querySelectorAll('[data-page-index]');
    nodes.forEach((n) => observer.observe(n));
    return () => observer.disconnect();
  }, [activeDoc?.doc_id, activeDoc?.page_count, viewMode, zoom]);

  // Ctrl + MouseWheel Smooth Zoom
  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey) {
        e.preventDefault();
        const delta = e.deltaY < 0 ? 0.12 : -0.12;
        setZoom(useAppStore.getState().zoom + delta);
      }
    };
    root.addEventListener('wheel', onWheel, { passive: false });
    return () => root.removeEventListener('wheel', onWheel);
  }, [setZoom]);

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const files = Array.from(e.dataTransfer.files);
    const pdfs = files.filter((f) => f.name.toLowerCase().endsWith('.pdf'));
    if (pdfs.length === 0) {
      pushToast({ kind: 'warning', title: 'Drop a .pdf file to open it' });
      return;
    }
    for (const file of pdfs) {
      const resolvedPath = window.vellumDesktop?.getDroppedFilePath(file) || '';
      if (resolvedPath) {
        await openPdfPath(resolvedPath);
      } else {
        await openPdfFileObject(file);
      }
    }
  };

  if (!activeDoc) return null;

  const visiblePages =
    viewMode === 'single'
      ? activeDoc.pages.filter((p) => p.index === currentPage)
      : activeDoc.pages;

  return (
    <main
      ref={containerRef}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={() => setIsDraggingFile(false)}
      onDrop={(e) => void handleDrop(e)}
      onMouseDown={(e) => {
        if (activeTool === 'hand' && containerRef.current) {
          setPanState({
            startX: e.clientX,
            startY: e.clientY,
            scrollLeft: containerRef.current.scrollLeft,
            scrollTop: containerRef.current.scrollTop,
          });
        }
      }}
      onMouseMove={(e) => {
        if (panState && containerRef.current) {
          containerRef.current.scrollLeft = panState.scrollLeft - (e.clientX - panState.startX);
          containerRef.current.scrollTop = panState.scrollTop - (e.clientY - panState.startY);
        }
      }}
      onMouseUp={() => setPanState(null)}
      onMouseLeave={() => setPanState(null)}
      className={`relative flex-1 overflow-auto bg-[#14151a] dark:bg-[#14151a] light:bg-zinc-200/80 ${
        activeTool === 'hand' ? (panState ? 'cursor-grabbing' : 'cursor-grab') : ''
      }`}
    >
      {/* Floating PII Redaction Review Banner — clear exit & quick apply even if sidebar is closed */}
      {piiMatches.length > 0 && (
        <div
          data-testid="pii-review-banner"
          className="sticky top-2 z-30 mx-auto w-fit max-w-[95%] px-3 py-1.5 rounded-xl bg-zinc-900/95 border border-rose-500/50 shadow-xl backdrop-blur-md flex items-center gap-3 text-xs select-none"
        >
          <span className="flex items-center gap-1.5 text-rose-300 font-semibold">
            <ShieldAlert className="w-3.5 h-3.5 text-rose-400 shrink-0" />
            PII Review: {piiSelectedIds.length} / {piiMatches.length} marked
          </span>
          <span className="text-[11px] text-zinc-400 hidden lg:inline">
            Hover a red box &amp; click × or right-click to dismiss false positives
          </span>
          <div className="flex items-center gap-1.5">
            <button
              disabled={piiSelectedIds.length === 0 || piiRedacting}
              onClick={() => void applySelectedPiiMatches()}
              className="h-6 px-2.5 rounded-md bg-rose-600 hover:bg-rose-500 text-white font-semibold disabled:opacity-40 transition-colors"
            >
              Blackout ({piiSelectedIds.length})
            </button>
            <button
              data-testid="exit-pii-review-banner-btn"
              onClick={() => clearPiiReview()}
              className="h-6 px-2 rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-medium flex items-center gap-1 transition-colors"
            >
              <X className="w-3 h-3" />
              Exit Review
            </button>
          </div>
        </div>
      )}

      <div
        className={`min-h-full py-8 px-8 flex ${
          viewMode === 'spread'
            ? 'flex-row flex-wrap justify-center items-start gap-6'
            : 'flex-col items-center gap-6'
        }`}
      >
        {visiblePages.map((page) => (
          <PageCanvas
            key={`${activeDoc.doc_id}_${page.index}`}
            docId={activeDoc.doc_id}
            page={page}
            version={activeDoc.version}
            zoom={zoom}
          />
        ))}
      </div>

      {/* Drag & Drop File Overlay */}
      {isDraggingFile && (
        <div className="fixed inset-0 z-50 bg-indigo-950/75 backdrop-blur-sm flex items-center justify-center pointer-events-none">
          <div className="rounded-2xl border-2 border-dashed border-indigo-400 bg-zinc-900/90 px-12 py-10 text-center shadow-2xl">
            <UploadCloud className="w-12 h-12 text-indigo-400 mx-auto mb-3" />
            <div className="text-lg font-semibold text-white">Drop PDF to open in Vellum</div>
            <div className="text-xs text-zinc-400 mt-1">Opens in a new tab immediately</div>
          </div>
        </div>
      )}
    </main>
  );
};
