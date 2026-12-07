import { dialog, ipcMain, nativeImage, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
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
  function checkSender(event: IpcMainInvokeEvent): void {
    const frame = event.senderFrame;
    if (!frame || !isTrustedFrame({
      windowMatches: event.sender === getWindow()?.webContents,
      mainFrame: frame === event.sender.mainFrame,
      url: frame.url,
    }, expectedUrl)) {
      throw new Error('هذا المصدر غير مخوّل بطلب بيانات الجرد.');
    }
  }

  registerWorkflows(db, dataDirectory, checkSender, getWindow, cutoutUrl);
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
    checkSender(event);
    const window = getWindow();
    if (!window) return null;
    const result = await dialog.showOpenDialog(window, {
      title: 'اختيار شعار الجرد',
      properties: ['openFile'],
      filters: [{ name: 'PNG', extensions: ['png'] }],
    });
    if (result.canceled || !result.filePaths[0]) return null;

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
