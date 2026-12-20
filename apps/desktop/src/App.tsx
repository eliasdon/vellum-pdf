import React, { useEffect } from 'react';
import { ContextMenu } from '@/components/common/ContextMenu';
import { FindBar } from '@/components/common/FindBar';
import { ToastContainer } from '@/components/common/ToastContainer';
import { LeftSidebar } from '@/components/layout/LeftSidebar';
import { PrimaryToolbar } from '@/components/layout/PrimaryToolbar';
import { RightSidebar } from '@/components/layout/RightSidebar';
import { StatusBar } from '@/components/layout/StatusBar';
import { TitleBar } from '@/components/layout/TitleBar';
import { ToolOptionsBar } from '@/components/layout/ToolOptionsBar';
import { CombinePdfsModal } from '@/components/modals/CombinePdfsModal';
import { CommandPalette } from '@/components/modals/CommandPalette';
import { ExportImagesModal } from '@/components/modals/ExportImagesModal';
import { ImagesToPdfModal } from '@/components/modals/ImagesToPdfModal';
import { NewBlankPdfModal } from '@/components/modals/NewBlankPdfModal';
import { OcrModal } from '@/components/modals/OcrModal';
import { PageOrganizerModal } from '@/components/modals/PageOrganizerModal';
import { SecurityOptimizeModal } from '@/components/modals/SecurityOptimizeModal';
import { SignatureModal } from '@/components/modals/SignatureModal';
import { WelcomeScreen } from '@/components/modals/WelcomeScreen';
import { DocumentViewport } from '@/components/viewer/DocumentViewport';
import { engineClient } from '@/api/engineClient';
import { useAppStore } from '@/store/useAppStore';

export const App: React.FC = () => {
  const {
    activeDocId,
    setEngineInfo,
    initTheme,
    applyThemeValue,
    setMaximized,
    loadLocalPreferences,
    openPdfPath,
    openPdfViaDialog,
    saveActiveDocument,
    undoActive,
    redoActive,
    setActiveTool,
    setActiveModal,
    setFindBarOpen,
    setZoom,
    pushToast,
  } = useAppStore();

  // Bootstrap connection to Electron sidecar PDF engine + OS listeners
  useEffect(() => {
    let cleanupWindow: (() => void) | undefined;
    let cleanupOpenFile: (() => void) | undefined;
    let cleanupTheme: (() => void) | undefined;

    const init = async () => {
      await initTheme();
      if (window.vellumDesktop) {
        cleanupTheme = window.vellumDesktop.onSystemThemeChange((effective) => {
          if (useAppStore.getState().themePreference === 'system') {
            applyThemeValue(effective, 'system');
          }
        });
        const info = await window.vellumDesktop.getEngineInfo();
        setEngineInfo(info);
        if (info.status === 'error') {
          pushToast({
            kind: 'error',
            title: 'Local PDF Engine failed to start',
            detail: info.error,
          });
        }
        const max = await window.vellumDesktop.isWindowMaximized();
        setMaximized(max);
        cleanupWindow = window.vellumDesktop.onWindowStateChange(setMaximized);
        cleanupOpenFile = window.vellumDesktop.onOpenFileFromOS((filePath) => {
          void openPdfPath(filePath);
        });
        await loadLocalPreferences();
        try {
          const existing = await engineClient.listDocuments();
          for (const d of existing) {
            useAppStore.getState().upsertDocument(d, true);
          }
        } catch {
          // Ignore initial sync failure
        }
        const launchFile = await window.vellumDesktop.consumePendingLaunchFile();
        if (launchFile) {
          await openPdfPath(launchFile);
        }
      } else {
        // Standalone Vite browser preview fallback (connects to local dev engine if running)
        const devPort = Number(import.meta.env.VITE_ENGINE_PORT || 18421);
        const devToken = String(import.meta.env.VITE_ENGINE_TOKEN || '');
        const info = {
          baseUrl: `http://127.0.0.1:${devPort}`,
          token: devToken,
          port: devPort,
          status: 'starting' as const,
        };
        setEngineInfo(info);
        try {
          await engineClient.health();
          setEngineInfo({ ...info, status: 'ready' });
          const existing = await engineClient.listDocuments();
          for (const d of existing) {
            useAppStore.getState().upsertDocument(d, true);
          }
        } catch {
          setEngineInfo({ ...info, status: 'error', error: 'Engine not reachable on localhost' });
        }
      }
    };

    void init();

    return () => {
      cleanupWindow?.();
      cleanupOpenFile?.();
      cleanupTheme?.();
    };
  }, []);

  // Global Keyboard Shortcuts (Acrobat + Studio Ergonomics)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      const ctrl = e.ctrlKey || e.metaKey;

      if (ctrl && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setActiveModal('command-palette');
        return;
      }
      if (ctrl && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        void openPdfViaDialog();
        return;
      }
      if (ctrl && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setActiveModal('new-blank');
        return;
      }
      if (ctrl && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void saveActiveDocument(e.shiftKey);
        return;
      }
      if (ctrl && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        setFindBarOpen(true);
        return;
      }
      if (ctrl && !inInput && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) void redoActive();
        else void undoActive();
        return;
      }
      if (ctrl && !inInput && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        void redoActive();
        return;
      }
      if (ctrl && (e.key === '=' || e.key === '+')) {
        e.preventDefault();
        setZoom(useAppStore.getState().zoom + 0.15);
        return;
      }
      if (ctrl && e.key === '-') {
        e.preventDefault();
        setZoom(useAppStore.getState().zoom - 0.15);
        return;
      }
      if (ctrl && e.key === '0') {
        e.preventDefault();
        setZoom(1.0);
        return;
      }

      if (ctrl && !inInput && e.key.toLowerCase() === 'c') {
        const selected = window.getSelection()?.toString() ?? '';
        if (selected.length > 0) {
          e.preventDefault();
          if (window.vellumDesktop?.writeClipboardText) {
            void window.vellumDesktop.writeClipboardText(selected);
          } else {
            void navigator.clipboard?.writeText(selected).catch(() => {});
          }
        }
        return;
      }

      // Never trigger single-key tool shortcuts when any modifier key (Ctrl/Cmd/Alt) is pressed
      if (ctrl || e.altKey || inInput || !useAppStore.getState().activeDocId) return;

      switch (e.key.toLowerCase()) {
        case 'escape':
          setActiveTool('select');
          break;
        case 'v':
          setActiveTool('select');
          break;
        case 'h':
          setActiveTool('hand');
          break;
        case 'e':
          setActiveTool('edit');
          break;
        case 't':
          setActiveTool('add-text');
          break;
        case 'p':
          setActiveTool('pen');
          break;
        case 'm':
          setActiveTool('highlight');
          break;
        case 'c':
          setActiveTool('note');
          break;
        case 'r':
          setActiveTool('redact-box');
          break;
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="h-screen w-screen flex flex-col bg-zinc-950 text-zinc-100 overflow-hidden">
      <TitleBar />
      <PrimaryToolbar />
      <ToolOptionsBar />

      <div className="flex-1 flex min-h-0 relative overflow-hidden">
        {activeDocId ? (
          <>
            <LeftSidebar />
            <DocumentViewport />
            <RightSidebar />
          </>
        ) : (
          <WelcomeScreen />
        )}
      </div>

      <StatusBar />

      {/* Overlays & Studio Modals */}
      <FindBar />
      <NewBlankPdfModal />
      <CombinePdfsModal />
      <ExportImagesModal />
      <ImagesToPdfModal />
      <SignatureModal />
      <PageOrganizerModal />
      <SecurityOptimizeModal />
      <OcrModal />
      <CommandPalette />
      <ContextMenu />
      <ToastContainer />
    </div>
  );
};
