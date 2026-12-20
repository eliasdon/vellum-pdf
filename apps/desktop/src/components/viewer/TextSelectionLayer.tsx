import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { engineClient } from '@/api/engineClient';
import { useAppStore } from '@/store/useAppStore';
import type { PageTextLayer } from '@/types/pdf';

let measureCtx: CanvasRenderingContext2D | null = null;

function formatCssFontFamily(family: string): string {
  const trimmed = (family || 'Helvetica').trim();
  if (trimmed.includes(',') || trimmed.includes('"') || trimmed.includes("'")) {
    return trimmed;
  }
  return `"${trimmed}", Arial, sans-serif`;
}

function measureTextWidth(text: string, fontSizePx: number, cssFontFamily: string): number {
  if (typeof document === 'undefined' || !text) return 0;
  if (!measureCtx) {
    const canvas = document.createElement('canvas');
    measureCtx = canvas.getContext('2d');
  }
  if (!measureCtx) return 0;
  measureCtx.font = `${fontSizePx}px ${cssFontFamily}`;
  return measureCtx.measureText(text).width;
}

interface Props {
  docId: string;
  pageIndex: number;
  version: number;
  zoom: number;
  onTextLayerLoaded?: (layer: PageTextLayer) => void;
}

export const TextSelectionLayer: React.FC<Props> = ({
  docId,
  pageIndex,
  version,
  zoom,
  onTextLayerLoaded,
}) => {
  const {
    activeTool,
    searchMatches,
    activeSearchIndex,
    piiMatches,
    piiSelectedIds,
    togglePiiMatchSelection,
    dismissPiiMatch,
  } = useAppStore();
  const [layer, setLayer] = useState<PageTextLayer | null>(null);

  useEffect(() => {
    let cancelled = false;
    engineClient
      .getTextLayer(docId, pageIndex)
      .then((res) => {
        if (!cancelled) {
          setLayer(res);
          onTextLayerLoaded?.(res);
        }
      })
      .catch(() => {
        if (!cancelled) setLayer(null);
      });
    return () => {
      cancelled = true;
    };
  }, [docId, pageIndex, version]);

  const pageSearchMatches = searchMatches
    .map((m, idx) => ({ match: m, globalIdx: idx }))
    .filter((entry) => entry.match.page_index === pageIndex);

  const pagePiiMatches = piiMatches.filter((m) => m.page_index === pageIndex);

  const allowTextSelect = activeTool === 'select';

  return (
    <div
      className={`absolute inset-0 overflow-hidden ${
        allowTextSelect ? 'pointer-events-auto' : 'pointer-events-none'
      }`}
    >
      {/* Search Result Highlights */}
      {pageSearchMatches.map(({ match, globalIdx }) => {
        const isCurrent = globalIdx === activeSearchIndex;
        return (
          <div
            key={`sr_${globalIdx}`}
            className={`absolute pointer-events-none rounded-[2px] ${
              isCurrent
                ? 'bg-amber-400/55 ring-2 ring-orange-500'
                : 'bg-yellow-300/40'
            }`}
            style={{
              left: match.rect.x0 * zoom,
              top: match.rect.y0 * zoom,
              width: Math.max(4, (match.rect.x1 - match.rect.x0) * zoom),
              height: Math.max(4, (match.rect.y1 - match.rect.y0) * zoom),
            }}
          />
        );
      })}

      {/* Interactive Staged PII Preview Overlays (Click box to toggle, click × or right-click to dismiss) */}
      {pagePiiMatches.map((m) => {
        const selected = piiSelectedIds.includes(m.match_id);
        return m.rects.map((r, rIdx) => (
          <div
            key={`pii_${m.match_id}_${rIdx}`}
            data-pii-match-id={m.match_id}
            data-pii-category={m.category}
            data-testid="pii-preview-box"
            title={`${m.category.replace(/_/g, ' ')}: ${m.masked_preview} — Click × or right-click to dismiss false positive`}
            onClick={(e) => {
              e.stopPropagation();
              togglePiiMatchSelection(m.match_id);
            }}
            className={`group ${activeTool === 'edit' ? 'pointer-events-none' : 'pointer-events-auto cursor-pointer'} select-none absolute z-20 rounded-[2px] transition-all ${
              selected
                ? 'bg-rose-600/30 border border-rose-500 hover:bg-rose-600/40 shadow-sm'
                : 'bg-zinc-500/20 border border-dashed border-zinc-400 hover:border-rose-400'
            }`}
            style={{
              left: r.x0 * zoom - 1,
              top: r.y0 * zoom - 1,
              width: Math.max(6, (r.x1 - r.x0) * zoom + 2),
              height: Math.max(6, (r.y1 - r.y0) * zoom + 2),
            }}
          >
            {rIdx === 0 && (
              <button
                type="button"
                data-testid="pii-dismiss-btn"
                title="Dismiss false positive (remove red box)"
                aria-label="Dismiss false positive"
                onMouseDown={(e) => {
                  e.stopPropagation();
                  e.preventDefault();
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  dismissPiiMatch(m.match_id);
                }}
                className="opacity-0 group-hover:opacity-100 focus:opacity-100 absolute -top-2.5 -right-2.5 w-4 h-4 rounded-full bg-rose-600 hover:bg-rose-500 text-white shadow-md flex items-center justify-center transition-opacity z-30"
              >
                <X className="w-2.5 h-2.5" strokeWidth={2.75} />
              </button>
            )}
          </div>
        ));
      })}

      {/* Selectable Transparent Text Spans (horizontally scaleX-matched to exact PDF glyph bbox) */}
      {allowTextSelect &&
        layer?.spans.map((sp, i) => {
          const boxW = Math.max(4, (sp.bbox.x1 - sp.bbox.x0) * zoom);
          const boxH = Math.max(6, (sp.bbox.y1 - sp.bbox.y0) * zoom);
          const fontPx = Math.max(1, sp.font_size * zoom);
          const cssFamily = formatCssFontFamily(sp.font_family);
          const naturalW = measureTextWidth(sp.text, fontPx, cssFamily);
          const scaleX = naturalW > 0.5 ? Math.max(0.25, Math.min(4.0, boxW / naturalW)) : 1;
          return (
            <span
              key={i}
              className="selectable-text pdf-text-span absolute whitespace-pre leading-none select-text"
              style={{
                left: sp.bbox.x0 * zoom,
                top: sp.bbox.y0 * zoom,
                fontSize: fontPx,
                height: boxH,
                lineHeight: `${boxH}px`,
                fontFamily: cssFamily,
                transform: `scaleX(${scaleX})`,
                transformOrigin: '0 0',
              }}
            >
              {sp.text}
            </span>
          );
        })}
    </div>
  );
};
