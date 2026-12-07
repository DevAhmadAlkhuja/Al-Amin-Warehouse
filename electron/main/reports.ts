import { randomUUID } from 'node:crypto';
import { rename, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, join } from 'node:path';
import type { Database } from 'better-sqlite3';
import { BrowserWindow, dialog } from 'electron';
import cairoFont from '@fontsource-variable/cairo/files/cairo-arabic-wght-normal.woff2?inline';
import { parseReportRequest, type ReportResult } from '../../shared/reports';
import { readBranding } from './branding';
import { readInventoryReport } from './report-data';
import { renderReportDocument } from './report-document';
import { buildReportWorkbook } from './report-workbook';

export { previewInventoryReport } from './report-data';

let saving = false;
const localFileDate = (time: Date) => [time.getFullYear(), time.getMonth() + 1, time.getDate()]
  .map(part => String(part).padStart(2, '0')).join('-');

export async function printReportDocument(html: string): Promise<Buffer> {
  const window = new BrowserWindow({ show: false, webPreferences: {
    contextIsolation: true, sandbox: true, nodeIntegration: false, webSecurity: true,
  } });
  try {
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', event => event.preventDefault());
    await window.loadURL('data:text/html;base64,' + Buffer.from(html).toString('base64'));
    await window.webContents.executeJavaScript('document.fonts.ready.then(() => true)');
    return await window.webContents.printToPDF({ printBackground: true, preferCSSPageSize: true });
  } finally {
    if (!window.isDestroyed()) window.destroy();
  }
}

async function saveBytes(path: string, bytes: Buffer) {
  const temp = join(dirname(path), '.inventory-report-' + randomUUID() + '.tmp');
  try {
    await writeFile(temp, bytes, { mode: 0o600, flag: 'wx', flush: true });
    await rename(temp, path);
  } finally {
    await rm(temp, { force: true });
  }
}

export async function saveInventoryReport(
  db: Database,
  directory: string,
  owner: BrowserWindow | null,
  input: unknown,
): Promise<ReportResult> {
  const { format, filters } = parseReportRequest(input);
  if (!owner || owner.isDestroyed()) return { saved: false, rowCount: 0 };
  if (saving) throw new Error('يوجد ملف قيد التصدير حالياً.');
  saving = true;
  try {
    const requestedAt = new Date();
    const destination = await dialog.showSaveDialog(owner, {
      title: format === 'pdf' ? 'حفظ تقرير الجرد PDF' : 'حفظ تقرير الجرد Excel',
      defaultPath: 'جرد-تقنية-المعلومات-' + localFileDate(requestedAt) + '.' + format,
      filters: [{ name: format === 'pdf' ? 'PDF' : 'Excel', extensions: [format] }],
    });
    if (destination.canceled || !destination.filePath) return { saved: false, rowCount: 0 };
    const extension = extname(basename(destination.filePath)).toLowerCase();
    if (extension && extension !== '.' + format) throw new Error('امتداد اسم الملف لا يطابق صيغة التصدير.');
    const path = extension ? destination.filePath : destination.filePath + '.' + format;
    const report = readInventoryReport(db, filters, requestedAt);
    try {
      const bytes = format === 'pdf'
        ? await printReportDocument(renderReportDocument(report, readBranding(directory), cairoFont))
        : Buffer.from(await buildReportWorkbook(report).xlsx.writeBuffer());
      await saveBytes(path, bytes);
    } catch (error) {
      console.error('Inventory report rendering or save failed', error instanceof Error ? error.name : '');
      throw new Error('تعذّر حفظ التقرير. تحقّق من مساحة التخزين وأن الملف ليس مفتوحاً.');
    }
    return { saved: true, rowCount: report.rowCount };
  } finally {
    saving = false;
  }
}
