import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import type { Database } from 'better-sqlite3';
import { channels, parseSearch } from '../../../shared/ipc';
import { getStatus, searchConnectors, searchItems } from '../queries';
import { isTrustedFrame } from './trusted-frame';

export function registerInventoryIpc(
  db: Database,
  getWindow: () => BrowserWindow | null,
  expectedUrl: string,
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
}
