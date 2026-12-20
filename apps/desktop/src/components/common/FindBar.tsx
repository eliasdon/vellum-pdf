import React, { useEffect, useRef } from 'react';
import { ChevronDown, ChevronUp, Search, ShieldAlert, X } from 'lucide-react';
import { engineClient } from '@/api/engineClient';
import { useAppStore } from '@/store/useAppStore';

export const FindBar: React.FC = () => {
  const {
    documents,
    activeDocId,
    rightSidebarOpen,
    findBarOpen,
    searchQuery,
    searchMatches,
    activeSearchIndex,
    runSearch,
    stepSearchMatch,
    clearSearch,
    upsertDocument,
    pushToast,
  } = useAppStore();

  const activeDoc = documents.find((d) => d.doc_id === activeDocId) ?? null;
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (findBarOpen) {
      inputRef.current?.focus();
      inputRef.current?.select();
    }
  }, [findBarOpen]);

  // Re-evaluate search matches automatically after Undo/Redo/Redaction/Inline Edit
  useEffect(() => {
    if (findBarOpen && activeDocId && searchQuery.trim()) {
      void runSearch(searchQuery);
    }
  }, [activeDoc?.version]);

  if (!findBarOpen || !activeDocId) return null;

  const handleRedactMatches = async () => {
    if (!searchQuery.trim() || searchMatches.length === 0) return;
    try {
      const res = await engineClient.searchAndRedact(activeDocId, {
        query: searchQuery,
        case_sensitive: false,
      });
      upsertDocument(res.document, true);
      clearSearch();
      pushToast({
        kind: 'success',
        title: `Redacted ${res.redacted_count} occurrence${res.redacted_count === 1 ? '' : 's'}`,
        detail: `"${searchQuery}" permanently blacked out and stripped from PDF text.`,
      });
    } catch (err) {
      pushToast({
        kind: 'error',
        title: 'Search & Redact failed',
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  };

  return (
    <div
      className={`fixed top-24 z-40 rounded-xl bg-zinc-900/95 backdrop-blur-md border border-zinc-700/80 shadow-2xl p-1.5 flex items-center gap-1.5 text-xs transition-all ${
        rightSidebarOpen ? 'right-[21rem]' : 'right-6'
      }`}
    >
      <Search className="w-3.5 h-3.5 text-zinc-400 ml-1.5" />
      <input
        ref={inputRef}
        type="text"
        value={searchQuery}
        onChange={(e) => void runSearch(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') stepSearchMatch(e.shiftKey ? -1 : 1);
          if (e.key === 'Escape') clearSearch();
        }}
        placeholder="Find in PDF..."
        className="w-48 h-7 px-1.5 bg-transparent text-zinc-100 placeholder:text-zinc-500 focus:outline-none"
      />
      <span className="text-[11px] text-zinc-400 tabular-nums px-1">
        {searchMatches.length > 0 ? `${activeSearchIndex + 1} / ${searchMatches.length}` : '0 / 0'}
      </span>
      <button
        onClick={() => stepSearchMatch(-1)}
        disabled={searchMatches.length === 0}
        className="h-6 w-6 rounded hover:bg-zinc-800 flex items-center justify-center disabled:opacity-30"
      >
        <ChevronUp className="w-3.5 h-3.5" />
      </button>
      <button
        onClick={() => stepSearchMatch(1)}
        disabled={searchMatches.length === 0}
        className="h-6 w-6 rounded hover:bg-zinc-800 flex items-center justify-center disabled:opacity-30"
      >
        <ChevronDown className="w-3.5 h-3.5" />
      </button>
      {searchMatches.length > 0 && (
        <button
          onClick={() => void handleRedactMatches()}
          title="Permanently blackout & remove all matches of this term"
          className="h-6 px-2 rounded bg-rose-600/90 hover:bg-rose-500 text-white font-medium flex items-center gap-1 ml-1"
        >
          <ShieldAlert className="w-3 h-3" />
          Redact All
        </button>
      )}
      <button
        onClick={clearSearch}
        className="h-6 w-6 rounded hover:bg-zinc-800 flex items-center justify-center text-zinc-400 hover:text-white"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
