import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, BrowserWindow, dialog, protocol, session } from 'electron';
import type { Database } from 'better-sqlite3';
import loansAuditMigration from '../../resources/seed/loans-audit-v2.sql?raw';
import schema from '../../resources/seed/schema.sql?raw';
import searchMigration from '../../resources/seed/search-v1.sql?raw';
import connectorCatalog from '../../resources/seed/connectors_42.json?raw';
import roomLayout from '../../resources/seed/room_layout.json?raw';
import { initializeDatabase } from './db';
import { openWithPendingRestore } from './backups';
import { startDailyBackups } from './daily-backups';
import { mlProtocol, serveMlAssets } from './ml-assets';
import { registerInventoryIpc } from './ipc/register';

protocol.registerSchemesAsPrivileged([{
  scheme: mlProtocol, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
}]);

// Keep source and installed builds on the same established profile.
app.setName('it-inventory-desktop');
const title = 'جرد تقنية المعلومات';
const rendererPath = join(__dirname, '../renderer/index.html');
const devOrigin = 'http://127.0.0.1:5173';
const devUrl = devOrigin + '/';
const rendererEnvironmentUrl = process.env.ELECTRON_RENDERER_URL;
const usingDevServer = !app.isPackaged &&
  (rendererEnvironmentUrl === devOrigin || rendererEnvironmentUrl === devUrl);
const rendererUrl = usingDevServer ? devUrl : pathToFileURL(rendererPath).href;
const cutoutUrl = new URL('cutout.html', rendererUrl).href;

let mainWindow: BrowserWindow | null = null;
let db: Database | null = null;
let exiting = false;
let stopDailyBackups: (() => void) | undefined;

function setupSession(): void {
  const localSession = session.defaultSession;
  serveMlAssets(localSession.protocol, app.getAppPath());
  localSession.setPermissionRequestHandler((contents, permission, respond, details) => {
    respond(permission === 'media' && contents === mainWindow?.webContents &&
      contents.mainFrame.url === rendererUrl && details.isMainFrame === true &&
      'mediaTypes' in details && details.mediaTypes?.length === 1 && details.mediaTypes[0] === 'video');
  });
  localSession.setPermissionCheckHandler((contents, permission, _origin, details) =>
    permission === 'media' && Boolean(contents) && contents === mainWindow?.webContents &&
    contents?.mainFrame.url === rendererUrl && details.isMainFrame === true &&
    'mediaType' in details && details.mediaType === 'video');
  localSession.setDisplayMediaRequestHandler((_request, reply) => reply({}));
  localSession.webRequest.onBeforeRequest(
    { urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    ({ url }, respond) => {
      const origin = new URL(url).origin;
      const isDevRequest = usingDevServer &&
        (origin === devOrigin || origin === 'ws://127.0.0.1:5173');
      respond({ cancel: !isDevRequest });
    },
  );
}

async function openWindow(): Promise<void> {
  const window = new BrowserWindow({
    title,
    width: 1440,
    height: 1024,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#FAF8F5',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });
  mainWindow = window;
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (event, url) => {
    if (url !== rendererUrl) event.preventDefault();
  });
  window.once('ready-to-show', () => window.show());
  window.on('closed', () => {
    if (mainWindow === window) mainWindow = null;
  });

  if (usingDevServer) {
    await window.loadURL(rendererUrl);
  } else {
    await window.loadFile(rendererPath);
  }
}

function handleStartupError(error: unknown): void {
  if (exiting) return;
  console.error(error);
  dialog.showErrorBox(title, 'تعذّر تشغيل نظام الجرد المحلي. تحقق من صلاحيات الكتابة في مجلد بيانات التطبيق.');
  app.quit();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow?.isMinimized()) mainWindow.restore();
    mainWindow?.focus();
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
  app.on('before-quit', () => {
    exiting = true;
    stopDailyBackups?.();
    db?.close();
    db = null;
  });
  app.on('activate', () => {
    if (!mainWindow && db && !exiting) void openWindow().catch(handleStartupError);
  });

  void app.whenReady().then(async () => {
    const dataDirectory = join(app.getPath('userData'), 'IT-Inventory-Data');
    db = openWithPendingRestore(dataDirectory, () => initializeDatabase(dataDirectory, {
      schema, searchMigration, connectorCatalog, roomLayout, loansAuditMigration,
    }), () => dialog.showErrorBox(title, 'تعذّرت الاستعادة. بقيت بيانات المستودع السابقة دون تغيير.'));
    setupSession();
    registerInventoryIpc(db, () => mainWindow, rendererUrl, dataDirectory, cutoutUrl);
    await openWindow();
    stopDailyBackups = startDailyBackups(db, dataDirectory);
  }).catch(handleStartupError);
}
