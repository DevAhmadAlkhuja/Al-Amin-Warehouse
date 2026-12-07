import { app, dialog, ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from 'electron';
import type { Database } from 'better-sqlite3';
import { backupChannels } from '../../../shared/backups';
import { existsSync } from 'node:fs';
import { createBackup, stageRestore } from '../backups';
import { dailyBackupDirectory } from '../daily-backups';

export function registerBackups(db: Database, dataDirectory: string,
  checkSender: (event: IpcMainInvokeEvent) => void, getWindow: () => BrowserWindow | null): void {
  let busy = false;
  let restart = false;

  async function exclusive(event: IpcMainInvokeEvent,
    action: (window: BrowserWindow) => Promise<boolean>, failure: string): Promise<boolean> {
    checkSender(event);
    const window = getWindow();
    if (!window) return false;
    if (busy || restart) throw new Error('هناك عملية نسخ احتياطي أو استعادة قيد التنفيذ.');
    busy = true;
    try {
      return await action(window);
    } catch (error) {
      // Avoid leaking local paths or details of untrusted archive parsing to the renderer.
      console.error(failure, error);
      throw new Error(failure);
    } finally {
      busy = false;
    }
  }

  ipcMain.handle(backupChannels.create, event => exclusive(event, async (window) => {
    const check = () => checkSender(event);
    const selection = await dialog.showSaveDialog(window, {
      title: 'حفظ نسخة احتياطية من المستودع',
      defaultPath: `Al-Amin-Backup-${new Date().toISOString().slice(0, 10)}.zip`,
      filters: [{ name: 'ZIP', extensions: ['zip'] }],
    });
    if (selection.canceled || !selection.filePath) return false;
    check();
    await createBackup(db, dataDirectory, selection.filePath, check);
    return true;
  }, 'تعذّر إنشاء النسخة الاحتياطية. اختر مكاناً قابلاً للكتابة خارج مجلد بيانات التطبيق.'));

  ipcMain.handle(backupChannels.restore, event => exclusive(event, async (window) => {
    const check = () => checkSender(event);
    const daily = dailyBackupDirectory(dataDirectory);
    const selection = await dialog.showOpenDialog(window, {
      title: 'اختيار نسخة احتياطية للاستعادة',
      defaultPath: existsSync(daily) ? daily : undefined,
      properties: ['openFile'],
      filters: [{ name: 'ZIP', extensions: ['zip'] }],
    });
    if (selection.canceled || !selection.filePaths[0]) return false;
    check();
    const confirmation = await dialog.showMessageBox(window, {
      type: 'warning',
      title: 'تأكيد استعادة المستودع',
      message: 'استبدال بيانات المستودع والحسابات المحلية الحالية؟',
      detail: 'سيُفحص الأرشيف أولاً. إذا كان سليماً، سيُعاد فتح التطبيق بالبيانات المستعادة مع إبقاء نسخة محلية من بياناتك الحالية.',
      buttons: ['إلغاء', 'استعادة وإعادة التشغيل'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });
    if (confirmation.response !== 1) return false;
    check();
    await stageRestore(db, dataDirectory, selection.filePaths[0], check);
    restart = true;
    setTimeout(() => {
      app.relaunch();
      app.quit();
    }, 350);
    return true;
  }, 'تعذّرت استعادة النسخة. تحقّق من ملف ZIP وإصدار التطبيق. لم تُستبدل بياناتك الحالية.'));
}
