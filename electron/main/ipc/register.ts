import { localAccounts, changeArchive } from '../accounts';
import { accountChannels } from '../../../shared/accounts';
import { registerRoom } from './register-room';
import { registerCustody } from './register-custody';
import { registerBackups } from './register-backups';
import { previewInventoryReport, saveInventoryReport } from '../reports';
import { writeFile } from 'node:fs/promises';
import { locationQrText, roomChannels } from '../../../shared/room';
import { renderLabelDocument } from '../labels';
import cairoLabelFont from '@fontsource-variable/cairo/files/cairo-arabic-wght-normal.woff2?inline';
import { dialog, ipcMain, nativeImage, BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import type { Database } from 'better-sqlite3';
import { channels, parseSearch } from '../../../shared/ipc';
import { getStatus, lookupConnectors, searchConnectors, searchItems } from '../queries';
import { registerWorkflows } from './register-workflows';
import { isTrustedFrame } from './trusted-frame';
import { parseItemId } from '../../../shared/item-workflows';
import { parseInventoryRequest } from '../../../shared/inventory';
import { listInventory, listLocations, readOverview } from '../inventory';
import { checkLogoPng, logoLimit, readBoundedFile, readBranding, saveLogoPng } from '../branding';

export function registerInventoryIpc(
  db: Database,
  getWindow: () => BrowserWindow | null,
  expectedUrl: string,
  dataDirectory: string,
  cutoutUrl: string,
): void {
  const accounts = localAccounts(db);
  function checkFrame(event: IpcMainInvokeEvent): void {
    const frame = event.senderFrame;
    if (!frame || !isTrustedFrame({
      windowMatches: event.sender === getWindow()?.webContents,
      mainFrame: frame === event.sender.mainFrame,
      url: frame.url,
    }, expectedUrl)) {
      throw new Error('هذا المصدر غير مخوّل بطلب بيانات الجرد.');
    }
  }

  function checkSender(event: IpcMainInvokeEvent) { checkFrame(event); accounts.requireRole(); }
  function checkWrite(event: IpcMainInvokeEvent) { checkFrame(event); accounts.requireRole('admin', 'technician'); }
  function checkAdmin(event: IpcMainInvokeEvent) { checkFrame(event); accounts.requireRole('admin'); }

  ipcMain.handle(accountChannels.state, event => { checkFrame(event); return accounts.state(); });
  ipcMain.handle(accountChannels.setup, (event, raw) => { checkFrame(event); return accounts.setup(raw); });
  ipcMain.handle(accountChannels.signIn, (event, raw) => { checkFrame(event); return accounts.signIn(raw); });
  ipcMain.handle(accountChannels.signOut, event => { checkFrame(event); return accounts.signOut(); });
  ipcMain.handle(accountChannels.list, event => { checkAdmin(event); return accounts.list(); });
  ipcMain.handle(accountChannels.create, (event, raw) => { checkAdmin(event); return accounts.create(raw); });
  ipcMain.handle(accountChannels.active, (event, id, active) => { checkAdmin(event); return accounts.setActive(id, active); });
  ipcMain.handle(accountChannels.password, (event, raw) => { checkSender(event); return accounts.setPassword(raw); });
  ipcMain.handle(accountChannels.archives, (event, offset) => {
    checkWrite(event);
    if (!Number.isInteger(offset) || offset < 0 || offset > 1_000_000) throw new Error('صفحة الأرشيف غير صالحة.');
    return db.prepare('SELECT id,name,inventory_code AS code FROM items WHERE is_archived = 1 ORDER BY name,id LIMIT 50 OFFSET ?').all(offset);
  });
  ipcMain.handle(accountChannels.archive, async (event, raw, action) => {
    checkWrite(event);
    const id = parseItemId(raw);
    if (action !== 'archive' && action !== 'restore' && action !== 'delete') throw new Error('إجراء الجرد غير صالح.');
    if (action === 'delete') checkAdmin(event);
    if (action !== 'restore') {
      const window = getWindow();
      if (!window) return false;
      const isDelete = action === 'delete';
      const result = await dialog.showMessageBox(window, {
        type: 'warning', buttons: ['إلغاء', isDelete ? 'حذف نهائي' : 'أرشفة'], defaultId: 0, cancelId: 0,
        message: isDelete ? 'هل تريد حذف المادة المؤرشفة نهائياً؟' : 'هل تريد أرشفة هذه المادة؟',
        detail: isDelete ? 'لا يمكن التراجع عن هذا الحذف من داخل التطبيق.' : 'تبقى المادة في الأرشيف ويمكن استعادتها لاحقاً.',
      });
      if (result.response !== 1) return false;
      if (isDelete) checkAdmin(event); else checkWrite(event);
    }
    return changeArchive(db, id, action);
  });

  registerRoom(db, checkSender, getWindow, checkWrite);
  ipcMain.handle(roomChannels.saveLabel, async (event, raw) => {
    checkSender(event);
    const id = parseItemId(raw);
    const location = db.prepare("SELECT name FROM locations WHERE id = ?").get(id) as { name: string } | undefined;
    const owner = getWindow();
    if (!location || !owner) throw new Error('موقع الجرد غير موجود.');
    const selection = await dialog.showSaveDialog(owner, {
      title: 'حفظ ملصق الموقع',
      defaultPath: 'warehouse-location-QR.pdf',
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (selection.canceled || !selection.filePath) return false;
    checkSender(event);
    const doc = await renderLabelDocument({ id, name: location.name, inventoryCode: 'موقع في المستودع' }, 'thermal', 1,
      readBranding(dataDirectory).fontUrl ?? cairoLabelFont, locationQrText(id));
    const printable = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
    try {
      printable.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      printable.webContents.on('will-navigate', e => e.preventDefault());
      await printable.loadURL('data:text/html;base64,' + Buffer.from(doc).toString('base64'));
      await printable.webContents.executeJavaScript('document.fonts.ready.then(() => true)');
      const pdf = await printable.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true });
      checkSender(event);
      await writeFile(selection.filePath, pdf);
      return true;
    } finally { if (!printable.isDestroyed()) printable.destroy(); }
  });
  registerCustody(db, checkWrite);
  registerBackups(db, dataDirectory, checkAdmin, getWindow);
  ipcMain.handle(channels.previewReport, (event, raw: unknown) => {
    checkSender(event);
    return previewInventoryReport(db, raw);
  });
  ipcMain.handle(channels.saveReport, (event, raw: unknown) => {
    checkSender(event);
    const window = getWindow();
    if (!window) throw new Error('نافذة الجرد غير متاحة.');
    return saveInventoryReport(db, dataDirectory, window, raw);
  });

  registerWorkflows(db, dataDirectory, checkSender, getWindow, cutoutUrl, checkWrite);
  ipcMain.handle(channels.status, (event) => {
    checkSender(event);
    return getStatus(db);
  });
  ipcMain.handle(channels.searchItems, (event, raw: unknown) => {
    checkSender(event);
    const { text, limit } = parseSearch(raw);
    return searchItems(db, text, limit);
  });
  ipcMain.handle(channels.searchConnectors, (event, raw: unknown) => {
    checkSender(event);
    const { text, limit } = parseSearch(raw);
    return searchConnectors(db, text, limit);
  });
  ipcMain.handle(channels.lookupConnectors, (event, raw: unknown) => {
    checkSender(event);
    if (!Array.isArray(raw) || raw.length > 12) throw new Error('طلب الموصلات غير صالح.');
    return lookupConnectors(db, raw.map(parseItemId));
  });
  ipcMain.handle(channels.listItems, (event, raw: unknown) => {
    checkSender(event);
    return listInventory(db, parseInventoryRequest(raw));
  });
  ipcMain.handle(channels.listLocations, (event) => {
    checkSender(event);
    return listLocations(db);
  });
  ipcMain.handle(channels.overview, (event) => {
    checkSender(event);
    return readOverview(db);
  });
  ipcMain.handle(channels.branding, (event) => {
    checkSender(event);
    return readBranding(dataDirectory);
  });
  ipcMain.handle(channels.pickLogo, async (event) => {
    checkWrite(event);
    const window = getWindow();
    if (!window) return null;
    const result = await dialog.showOpenDialog(window, {
      title: 'اختيار شعار الجرد',
      properties: ['openFile'],
      filters: [{ name: 'PNG', extensions: ['png'] }],
    });
    if (result.canceled || !result.filePaths[0]) return null;
    checkWrite(event);

    let image;
    try {
      const bytes = readBoundedFile(result.filePaths[0], logoLimit);
      checkLogoPng(bytes);
      image = nativeImage.createFromBuffer(bytes);
    } catch (error) {
      throw new Error(error instanceof Error && error.message.includes('PNG')
        ? error.message : 'تعذّرت قراءة الشعار. اختر ملف PNG صالحاً.');
    }
    if (image.isEmpty()) throw new Error('تعذّرت قراءة صورة الشعار.');
    const { width, height } = image.getSize();
    if (Math.max(width, height) > 512) {
      image = image.resize(width >= height ? { width: 512, quality: 'best' } : { height: 512, quality: 'best' });
    }
    return saveLogoPng(dataDirectory, image.toPNG());
  });
}
