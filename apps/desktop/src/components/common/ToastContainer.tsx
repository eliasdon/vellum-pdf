import React from 'react';
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useAppStore } from '@/store/useAppStore';

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast, rightSidebarOpen, activeDocId } = useAppStore();

  if (toasts.length === 0) return null;

  return (
    <div
      className={`fixed bottom-10 z-50 flex flex-col gap-2 max-w-sm pointer-events-none transition-all ${
        rightSidebarOpen && activeDocId ? 'right-[21rem]' : 'right-4'
      }`}
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          className="pointer-events-auto rounded-xl bg-zinc-900/95 backdrop-blur-md border border-zinc-700/80 shadow-2xl p-3 flex items-start gap-2.5 text-xs"
        >
          {t.kind === 'success' && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />}
          {t.kind === 'error' && <XCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />}
          {t.kind === 'warning' && <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />}
          {t.kind === 'info' && <Info className="w-4 h-4 text-indigo-400 shrink-0 mt-0.5" />}
          <div className="flex-1 min-w-0">
            <div className="font-semibold text-zinc-100">{t.title}</div>
            {t.detail && <div className="text-zinc-400 mt-0.5 leading-relaxed">{t.detail}</div>}
          </div>
          <button
            onClick={() => dismissToast(t.id)}
            className="text-zinc-500 hover:text-zinc-200 p-0.5"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
};
