import React from 'react';
import {
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Columns2,
  File,
  Maximize,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { TOOL_BY_ID } from '@/registry/toolRegistry';
import { useAppStore } from '@/store/useAppStore';

export const StatusBar: React.FC = () => {
  const {
    engineInfo,
    documents,
    activeDocId,
    currentPage,
    jumpToPage,
    zoom,
    setZoom,
    viewMode,
    setViewMode,
    activeTool,
    busyMessage,
  } = useAppStore();

  const activeDoc = documents.find((d) => d.doc_id === activeDocId) ?? null;
  const toolDef = TOOL_BY_ID[activeTool];

  return (
    <footer className="h-7 bg-zinc-950 border-t border-zinc-800/80 px-3 flex items-center justify-between text-[11px] text-zinc-400 select-none shrink-0 z-30">
      {/* Left: Engine Health & Active Tool */}
      <div className="flex items-center gap-3">
        <span className="flex items-center gap-1.5">
          <span
            className={`w-2 h-2 rounded-full ${
              engineInfo.status === 'ready'
                ? 'bg-emerald-500'
                : engineInfo.status === 'starting'
                  ? 'bg-amber-400 animate-pulse'
                  : 'bg-rose-500'
            }`}
          />
          <span className="text-zinc-400">
            {engineInfo.status === 'ready'
              ? 'Local Engine Ready'
              : engineInfo.status === 'starting'
                ? 'Starting PDF Engine...'
                : 'Engine Offline'}
          </span>
        </span>

        {busyMessage && (
          <span className="text-indigo-400 font-medium animate-pulse">{busyMessage}</span>
        )}
        {!busyMessage && activeDoc && (
          <span className="hidden md:inline text-zinc-500">
            Tool: <strong className="text-zinc-300 font-medium">{toolDef.label}</strong>
          </span>
        )}
      </div>

      {/* Center: Page Navigator */}
      {activeDoc && (
        <div className="flex items-center gap-1">
          <button
            onClick={() => jumpToPage(currentPage - 1)}
            disabled={currentPage <= 0}
            className="p-0.5 rounded hover:bg-zinc-800 disabled:opacity-30"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <span className="px-1.5 text-zinc-200 font-medium tabular-nums">
            Page {currentPage + 1} / {activeDoc.page_count}
          </span>
          <button
            onClick={() => jumpToPage(currentPage + 1)}
            disabled={currentPage >= activeDoc.page_count - 1}
            className="p-0.5 rounded hover:bg-zinc-800 disabled:opacity-30"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Right: View Modes & Zoom Controls */}
      {activeDoc ? (
        <div className="flex items-center gap-2">
          <div className="flex items-center bg-zinc-900 rounded border border-zinc-800 p-0.5">
            <button
              onClick={() => setViewMode('continuous')}
              title="Continuous Scroll"
              className={`p-0.5 rounded ${viewMode === 'continuous' ? 'bg-zinc-700 text-white' : 'hover:text-white'}`}
            >
              <BookOpen className="w-3 h-3" />
            </button>
            <button
              onClick={() => setViewMode('single')}
              title="Single Page"
              className={`p-0.5 rounded ${viewMode === 'single' ? 'bg-zinc-700 text-white' : 'hover:text-white'}`}
            >
              <File className="w-3 h-3" />
            </button>
            <button
              onClick={() => setViewMode('spread')}
              title="Two-Page Spread"
              className={`p-0.5 rounded ${viewMode === 'spread' ? 'bg-zinc-700 text-white' : 'hover:text-white'}`}
            >
              <Columns2 className="w-3 h-3" />
            </button>
          </div>

          <div className="flex items-center gap-1">
            <button
              onClick={() => setZoom(zoom - 0.15)}
              title="Zoom Out (Ctrl+-)"
              className="p-0.5 rounded hover:bg-zinc-800 hover:text-white"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setZoom(1.0)}
              title="Reset Zoom to 100%"
              className="w-11 text-center font-medium text-zinc-200 hover:bg-zinc-800 rounded tabular-nums"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              onClick={() => setZoom(zoom + 0.15)}
              title="Zoom In (Ctrl++)"
              className="p-0.5 rounded hover:bg-zinc-800 hover:text-white"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => setZoom(1.3)}
              title="Fit Comfortable Width"
              className="p-0.5 rounded hover:bg-zinc-800 hover:text-white ml-0.5"
            >
              <Maximize className="w-3 h-3" />
            </button>
          </div>
        </div>
      ) : (
        <span className="text-zinc-500">Vellum PDF Studio v1.0</span>
      )}
    </footer>
  );
};
