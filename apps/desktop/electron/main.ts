import fs from 'node:fs';
import path from 'node:path';
import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, nativeTheme, shell } from 'electron';
import { EngineManager } from './engineManager';

type ThemePreference = 'system' | 'light' | 'dark';

interface LocalStoreData {
  recentFiles: Array<{ path: string; name: string; openedAt: string }>;
  signatures: Array<{ id: string; label: string; dataUrl: string; createdAt: string }>;
  themePreference?: ThemePreference;
}

function resolveThemeState(pref?: ThemePreference): {
  preference: ThemePreference;
  effectiveTheme: 'light' | 'dark';
} {
  const preference: ThemePreference =
    pref === 'light' || pref === 'dark' || pref === 'system' ? pref : 'system';
  const effectiveTheme: 'light' | 'dark' =
    preference === 'system' ? (nativeTheme.shouldUseDarkColors ? 'dark' : 'light') : preference;
  return { preference, effectiveTheme };
}

const engineManager = new EngineManager();
let mainWindow: BrowserWindow | null = null;
let pendingLaunchFile: string | null = null;

function getStorePath(): string {
  return path.join(app.getPath('userData'), 'vellum-store.json');
}

function readLocalStore(): LocalStoreData {
  try {
    const raw = fs.readFileSync(getStorePath(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<LocalStoreData>;
    return {
      recentFiles: Array.isArray(parsed.recentFiles) ? parsed.recentFiles : [],
      signatures: Array.isArray(parsed.signatures) ? parsed.signatures : [],
      themePreference:
        parsed.themePreference === 'light' ||
        parsed.themePreference === 'dark' ||
        parsed.themePreference === 'system'
          ? parsed.themePreference
          : 'system',
    };
  } catch {
    return { recentFiles: [], signatures: [], themePreference: 'system' };
  }
}

function writeLocalStore(data: LocalStoreData): void {
  try {
    fs.mkdirSync(path.dirname(getStorePath()), { recursive: true });
    fs.writeFileSync(getStorePath(), JSON.stringify(data, null, 2), 'utf8');
  } catch {
    // Non-fatal persistence error
  }
}

function extractPdfArg(argv: string[]): string | null {
  for (const arg of argv.slice(1)) {
    if (arg.startsWith('-')) continue;
    if (arg.toLowerCase().endsWith('.pdf') && fs.existsSync(arg)) {
      return path.resolve(arg);
    }
  }
  return null;
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', (_event, commandLine) => {
    const pdfArg = extractPdfArg(commandLine);
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
      if (pdfArg) {
        mainWindow.webContents.send('os:open-file', pdfArg);
      }
    }
  });
}

async function createMainWindow(): Promise<void> {
  const iconCandidates = [
    path.join(process.resourcesPath || '', 'icon.ico'),
    path.join(__dirname, '..', 'build', 'icon.ico'),
    path.join(__dirname, '..', 'public', 'icon.png'),
  ];
  const windowIcon = iconCandidates.find((p) => p && fs.existsSync(p));

  const initialTheme = resolveThemeState(readLocalStore().themePreference).effectiveTheme;

  mainWindow = new BrowserWindow({
    width: 1460,
    height: 920,
    minWidth: 1080,
    minHeight: 680,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: initialTheme === 'light' ? '#f8fafc' : '#09090b',
    icon: windowIcon,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  Menu.setApplicationMenu(null);

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('window:maximized-changed', true);
  });
  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('window:maximized-changed', false);
  });
  mainWindow.on('ready-to-show', () => {
    mainWindow?.maximize();
    mainWindow?.show();
  });
  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    await mainWindow.loadURL(devUrl);
  } else {
    await mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }
}

function registerIpcHandlers(): void {
  ipcMain.handle('engine:get-info', () => engineManager.getInfo());
  ipcMain.handle('app:consume-pending-file', () => {
    const file = pendingLaunchFile;
    pendingLaunchFile = null;
    return file;
  });

  ipcMain.handle('dialog:open-pdf', async (_event, multi: boolean) => {
    if (!mainWindow) return [];
    const res = await dialog.showOpenDialog(mainWindow, {
      title: multi ? 'Open PDF Document(s)' : 'Select PDF Document',
      filters: [{ name: 'PDF Documents', extensions: ['pdf'] }],
      properties: multi ? ['openFile', 'multiSelections'] : ['openFile'],
    });
    return res.canceled ? [] : res.filePaths;
  });

  ipcMain.handle('dialog:open-images', async () => {
    if (!mainWindow) return [];
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Image File(s)',
      filters: [
        { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'tif', 'tiff'] },
      ],
      properties: ['openFile', 'multiSelections'],
    });
    return res.canceled ? [] : res.filePaths;
  });

  ipcMain.handle('dialog:save-pdf', async (_event, defaultName?: string) => {
    if (!mainWindow) return null;
    const res = await dialog.showSaveDialog(mainWindow, {
      title: 'Save PDF Document',
      defaultPath: defaultName || 'document.pdf',
      filters: [{ name: 'PDF Document', extensions: ['pdf'] }],
    });
    return res.canceled ? null : (res.filePath ?? null);
  });

  ipcMain.handle(
    'dialog:save-text',
    async (_event, defaultName?: string, format: 'txt' | 'md' = 'txt') => {
      if (!mainWindow) return null;
      const res = await dialog.showSaveDialog(mainWindow, {
        title: format === 'md' ? 'Export as Markdown' : 'Export as Plain Text',
        defaultPath: defaultName || `document.${format}`,
        filters: [
          format === 'md'
            ? { name: 'Markdown', extensions: ['md'] }
            : { name: 'Plain Text', extensions: ['txt'] },
        ],
      });
      return res.canceled ? null : (res.filePath ?? null);
    },
  );

  ipcMain.handle('dialog:select-folder', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Output Folder',
      properties: ['openDirectory', 'createDirectory'],
    });
    return res.canceled ? null : (res.filePaths[0] ?? null);
  });

  ipcMain.handle('fs:read-image-data-url', async (_event, filePath: string) => {
    const ext = path.extname(filePath).toLowerCase().replace('.', '') || 'png';
    const mime = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
    const buf = fs.readFileSync(filePath);
    return `data:${mime};base64,${buf.toString('base64')}`;
  });

  ipcMain.handle('shell:open-path', async (_event, targetPath: string) => {
    await shell.openPath(targetPath);
  });

  ipcMain.handle('pdf:print', async (_event, pdfUrl: string) => {
    const printWin = new BrowserWindow({ show: false, width: 900, height: 1100 });
    try {
      await printWin.loadURL(pdfUrl);
      await new Promise((r) => setTimeout(r, 450));
      return await new Promise<boolean>((resolve) => {
        printWin.webContents.print({ silent: false, printBackground: true }, (success) => {
          printWin.close();
          resolve(success);
        });
      });
    } catch {
      printWin.close();
      return false;
    }
  });

  ipcMain.handle('store:get-recent', () => {
    const store = readLocalStore();
    return store.recentFiles.filter((f) => fs.existsSync(f.path));
  });

  ipcMain.handle('store:add-recent', (_event, filePath: string) => {
    const store = readLocalStore();
    const resolved = path.resolve(filePath);
    const filtered = store.recentFiles.filter(
      (f) => f.path.toLowerCase() !== resolved.toLowerCase(),
    );
    const updated = [
      { path: resolved, name: path.basename(resolved), openedAt: new Date().toISOString() },
      ...filtered,
    ].slice(0, 15);
    store.recentFiles = updated;
    writeLocalStore(store);
    return updated;
  });

  ipcMain.handle('store:clear-recent', () => {
    const store = readLocalStore();
    store.recentFiles = [];
    writeLocalStore(store);
    return [];
  });

  ipcMain.handle('store:get-signatures', () => readLocalStore().signatures);
  ipcMain.handle('store:save-signatures', (_event, items) => {
    const store = readLocalStore();
    store.signatures = Array.isArray(items) ? items : [];
    writeLocalStore(store);
    return store.signatures;
  });

  ipcMain.handle('window:minimize', () => mainWindow?.minimize());
  ipcMain.handle('window:maximize-toggle', () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.handle('window:close', () => mainWindow?.close());
  ipcMain.handle('window:is-maximized', () => mainWindow?.isMaximized() ?? false);

  ipcMain.handle('clipboard:write-text', (_event, text: string) => {
    clipboard.writeText(String(text ?? ''));
  });
  ipcMain.handle('clipboard:read-text', () => clipboard.readText());

  ipcMain.handle('edit:cut', () => mainWindow?.webContents.cut());
  ipcMain.handle('edit:copy', () => mainWindow?.webContents.copy());
  ipcMain.handle('edit:paste', () => mainWindow?.webContents.paste());
  ipcMain.handle('edit:select-all', () => mainWindow?.webContents.selectAll());

  ipcMain.handle('theme:get-state', () => resolveThemeState(readLocalStore().themePreference));
  ipcMain.handle('theme:set-preference', (_event, pref: ThemePreference) => {
    const store = readLocalStore();
    const next: ThemePreference =
      pref === 'light' || pref === 'dark' || pref === 'system' ? pref : 'system';
    store.themePreference = next;
    writeLocalStore(store);
    const state = resolveThemeState(next);
    if (mainWindow) {
      mainWindow.setBackgroundColor(state.effectiveTheme === 'light' ? '#f8fafc' : '#09090b');
    }
    return state;
  });

  nativeTheme.on('updated', () => {
    const state = resolveThemeState(readLocalStore().themePreference);
    if (state.preference === 'system' && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setBackgroundColor(state.effectiveTheme === 'light' ? '#f8fafc' : '#09090b');
      mainWindow.webContents.send('theme:system-changed', state.effectiveTheme);
    }
  });
}

app.whenReady().then(async () => {
  pendingLaunchFile = extractPdfArg(process.argv);
  registerIpcHandlers();
  await engineManager.start();
  await createMainWindow();
});

app.on('before-quit', () => {
  engineManager.stop();
});

app.on('window-all-closed', () => {
  engineManager.stop();
  app.quit();
});
