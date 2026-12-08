import { writeFile } from 'node:fs/promises';
import { app, BrowserWindow, dialog, ipcMain, type IpcMainInvokeEvent } from 'electron';
import type { Database } from 'better-sqlite3';
import { channels } from '../../../shared/ipc';
import { parseConnectorDraft, parseItemDraft, parseItemId, parseLabelRequest, parseStockSplit } from '../../../shared/item-workflows';
import { createConnector, getItemDetails, saveItem, splitStockUnit } from '../item-workflows';
import { renderLabelDocument, renderLabelSvg } from '../labels';
import { readMedia } from '../media';
import { makePhotoCutout } from '../photo-cutout';
import { readBranding } from '../branding';
import cairoFont from '@fontsource-variable/cairo/files/cairo-arabic-wght-normal.woff2?inline';

export function registerWorkflows(
  db: Database,
  directory: string,
  checkSender: (event: IpcMainInvokeEvent) => void,
  getWindow: () => BrowserWindow | null,
  cutoutUrl: string,
  checkWrite: (event: IpcMainInvokeEvent) => void,
) {
  function item(id: string) {
    const result = getItemDetails(db, id);
    if (!result) throw new Error('المادة غير موجودة في الجرد.');
    return result;
  }

  ipcMain.handle(channels.getItem, (event, id: unknown) => {
    checkSender(event);
    return getItemDetails(db, parseItemId(id));
  });
  ipcMain.handle(channels.saveItem, (event, raw: unknown) => {
    checkWrite(event);
    return saveItem(db, directory, parseItemDraft(raw));
  });
  ipcMain.handle(channels.splitStockUnit, (event, raw: unknown) => {
    checkWrite(event);
    return splitStockUnit(db, parseStockSplit(raw));
  });
  ipcMain.handle(channels.createConnector, (event, raw: unknown) => {
    checkWrite(event);
    return createConnector(db, directory, parseConnectorDraft(raw));
  });
  ipcMain.handle(channels.readMedia, (event, raw: unknown) => {
    checkSender(event);
    return typeof raw === 'string' && raw.length <= 180 ? readMedia(directory, raw) : null;
  });
  const cutout = makePhotoCutout(cutoutUrl, app.getAppPath());
  ipcMain.handle(channels.cutoutPhoto, (event, raw: unknown) => {
    checkWrite(event);
    return cutout(raw);
  });
  ipcMain.handle(channels.labelSvg, async (event, id: unknown) => {
    checkSender(event);
    const svg = await renderLabelSvg(item(parseItemId(id)));
    return 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64');
  });
  ipcMain.handle(channels.saveLabels, async (event, raw: unknown) => {
    checkSender(event);
    const { id, format, copies } = parseLabelRequest(raw);
    const material = item(id);
    const parent = getWindow();
    if (!parent) return false;
    const destination = await dialog.showSaveDialog(parent, {
      title: 'حفظ ملصقات QR',
      defaultPath: material.inventoryCode.replace(/[^\p{L}\p{N}_-]/gu, '_') + '-QR.pdf',
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (destination.canceled || !destination.filePath) return false;

    const window = new BrowserWindow({ show: false, webPreferences: {
      contextIsolation: true, sandbox: true, nodeIntegration: false,
    } });
    try {
      window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
      window.webContents.on('will-navigate', event => event.preventDefault());
      const html = await renderLabelDocument(material, format, copies, readBranding(directory).fontUrl ?? cairoFont);
      await window.loadURL('data:text/html;base64,' + Buffer.from(html).toString('base64'));
      await window.webContents.executeJavaScript('document.fonts.ready.then(() => true)');
      const pdf = await window.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true });
      await writeFile(destination.filePath, pdf);
      return true;
    } catch {
      throw new Error('تعذّر حفظ ملف PDF للملصقات.');
    } finally {
      if (!window.isDestroyed()) window.destroy();
    }
  });
}
