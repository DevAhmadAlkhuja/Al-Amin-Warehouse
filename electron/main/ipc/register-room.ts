import { dialog, ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import type { Database } from 'better-sqlite3';
import { roomChannels } from '../../../shared/room';
import { readBoundedFile } from '../branding';
import { importRoom, readRoom, saveRoom } from '../room';

export function registerRoom(db: Database, checkSender: (event: IpcMainInvokeEvent) => void,
  getWindow: () => BrowserWindow | null,
  checkWrite: (event: IpcMainInvokeEvent) => void): void {
  ipcMain.handle(roomChannels.read, (event) => {
    checkSender(event);
    return readRoom(db);
  });
  ipcMain.handle(roomChannels.save, (event, draft: unknown) => {
    checkWrite(event);
    return saveRoom(db, draft);
  });
  ipcMain.handle(roomChannels.importLayout, async (event) => {
    checkWrite(event);
    const window = getWindow();
    if (!window) return null;
    const selected = await dialog.showOpenDialog(window, {
      title: 'استيراد مخطط غرفة محلي (لا يستبدل المواقع الحالية)',
      properties: ['openFile'], filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (selected.canceled || !selected.filePaths[0]) return null;
    checkWrite(event);
    let input: unknown;
    try {
      input = JSON.parse(readBoundedFile(selected.filePaths[0], 1024 * 1024).toString('utf8').replace(/^\uFEFF/u, ''));
    } catch { throw new Error('تعذّرت قراءة ملف المخطط. اختر ملف JSON صالحاً لا يتجاوز ميغابايت واحداً.'); }
    return importRoom(db, input);
  });
}
