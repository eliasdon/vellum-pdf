import { contextBridge, ipcRenderer, webUtils } from 'electron';

export interface SavedSignature {
  id: string;
  label: string;
  dataUrl: string;
  createdAt: string;
}

export interface RecentFileEntry {
  path: string;
  name: string;
  openedAt: string;
}

const api = {
  getEngineInfo: () => ipcRenderer.invoke('engine:get-info'),

  // Native Windows File & Folder Dialogs
  openPdfDialog: (multi = true): Promise<string[]> =>
    ipcRenderer.invoke('dialog:open-pdf', multi),
  openImagesDialog: (): Promise<string[]> =>
    ipcRenderer.invoke('dialog:open-images'),
  savePdfDialog: (defaultName?: string): Promise<string | null> =>
    ipcRenderer.invoke('dialog:save-pdf', defaultName),
  saveTextDialog: (defaultName?: string, format: 'txt' | 'md' = 'txt'): Promise<string | null> =>
    ipcRenderer.invoke('dialog:save-text', defaultName, format),
  selectFolderDialog: (): Promise<string | null> =>
    ipcRenderer.invoke('dialog:select-folder'),

  // File & System Helpers
  readImageAsDataUrl: (filePath: string): Promise<string> =>
    ipcRenderer.invoke('fs:read-image-data-url', filePath),
  openPathInExplorer: (targetPath: string): Promise<void> =>
    ipcRenderer.invoke('shell:open-path', targetPath),
  printPdfUrl: (pdfUrl: string): Promise<boolean> =>
    ipcRenderer.invoke('pdf:print', pdfUrl),
  getDroppedFilePath: (file: File): string => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return '';
    }
  },

  // Persisted Local Preferences (Recent Files & Saved Signatures)
  getRecentFiles: (): Promise<RecentFileEntry[]> => ipcRenderer.invoke('store:get-recent'),
  addRecentFile: (filePath: string): Promise<RecentFileEntry[]> =>
    ipcRenderer.invoke('store:add-recent', filePath),
  clearRecentFiles: (): Promise<RecentFileEntry[]> => ipcRenderer.invoke('store:clear-recent'),

  getSavedSignatures: (): Promise<SavedSignature[]> => ipcRenderer.invoke('store:get-signatures'),
  saveSignatures: (items: SavedSignature[]): Promise<SavedSignature[]> =>
    ipcRenderer.invoke('store:save-signatures', items),

  // Custom Frameless Window Controls
  windowMinimize: () => ipcRenderer.invoke('window:minimize'),
  windowMaximizeToggle: () => ipcRenderer.invoke('window:maximize-toggle'),
  windowClose: () => ipcRenderer.invoke('window:close'),
  isWindowMaximized: (): Promise<boolean> => ipcRenderer.invoke('window:is-maximized'),
  onWindowStateChange: (callback: (maximized: boolean) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, maximized: boolean) => callback(maximized);
    ipcRenderer.on('window:maximized-changed', listener);
    return () => ipcRenderer.removeListener('window:maximized-changed', listener);
  },

  // OS File Association ("Open with Vellum PDF")
  consumePendingLaunchFile: (): Promise<string | null> =>
    ipcRenderer.invoke('app:consume-pending-file'),
  onOpenFileFromOS: (callback: (filePath: string) => void) => {
    const listener = (_event: Electron.IpcRendererEvent, filePath: string) => callback(filePath);
    ipcRenderer.on('os:open-file', listener);
    return () => ipcRenderer.removeListener('os:open-file', listener);
  },

  // Native Clipboard & Edit Actions
  writeClipboardText: (text: string): Promise<void> =>
    ipcRenderer.invoke('clipboard:write-text', text),
  readClipboardText: (): Promise<string> => ipcRenderer.invoke('clipboard:read-text'),
  editCut: (): Promise<void> => ipcRenderer.invoke('edit:cut'),
  editCopy: (): Promise<void> => ipcRenderer.invoke('edit:copy'),
  editPaste: (): Promise<void> => ipcRenderer.invoke('edit:paste'),
  editSelectAll: (): Promise<void> => ipcRenderer.invoke('edit:select-all'),

  // Theme Persistence + Windows System Dark/Light Detection
  getThemeState: (): Promise<{ preference: 'system' | 'light' | 'dark'; effectiveTheme: 'light' | 'dark' }> =>
    ipcRenderer.invoke('theme:get-state'),
  setThemePreference: (
    pref: 'system' | 'light' | 'dark',
  ): Promise<{ preference: 'system' | 'light' | 'dark'; effectiveTheme: 'light' | 'dark' }> =>
    ipcRenderer.invoke('theme:set-preference', pref),
  onSystemThemeChange: (callback: (effectiveTheme: 'light' | 'dark') => void) => {
    const listener = (_event: Electron.IpcRendererEvent, effective: 'light' | 'dark') =>
      callback(effective);
    ipcRenderer.on('theme:system-changed', listener);
    return () => ipcRenderer.removeListener('theme:system-changed', listener);
  },
};

contextBridge.exposeInMainWorld('vellumDesktop', api);
