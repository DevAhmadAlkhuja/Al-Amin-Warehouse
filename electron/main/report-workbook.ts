import Excel from 'exceljs';
import { itemStatuses } from '../../shared/inventory';
import type { ReportPreview } from '../../shared/reports';
import { statusLabels } from '../../src/inventoryLabels';

const green = 'FF0B7567';
const ivory = 'FFF7FAF8';
const decoration = {
  working: { background: 'FFE2F5EF', text: 'FF075B4A' },
  needs_check: { background: 'FFFFF1D2', text: 'FF774000' },
  faulty: { background: 'FFFCE5E6', text: 'FF982333' },
};

export function buildReportWorkbook(report: ReportPreview): Excel.Workbook {
  const workbook = new Excel.Workbook();
  workbook.title = 'تقرير جرد قسم تقنية المعلومات';
  workbook.creator = 'جرد تقنية المعلومات';
  workbook.created = new Date(report.generatedAt);
  workbook.calcProperties.fullCalcOnLoad = true;

  const summary = workbook.addWorksheet('الملخص', { views: [{ rightToLeft: true }] });
  const inventory = workbook.addWorksheet('الجرد', { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] });
  const headers = ['رمز الجرد', 'المادة', 'الفئة', 'الموقع', 'الحالة', 'الكمية', 'الطول (م)', 'المعيار',
    'الطرف الأول', 'الطرف الثاني', 'اتجاه الإشارة'];
  const widths = [18, 30, 14, 33, 16, 11, 12, 16, 27, 27, 32];
  if (report.includesFaultDescriptions) {
    headers.push('وصف العطل');
    widths.push(64);
  }
  inventory.columns = widths.map(width => ({ width }));
  inventory.addRow(headers).height = 25;
  inventory.autoFilter = { from: 'A1', to: (report.includesFaultDescriptions ? 'L' : 'K') + Math.max(1, report.rows.length + 1) };
  inventory.getColumn(6).numFmt = '0';
  inventory.getColumn(7).numFmt = '0.##';

  for (const entry of report.rows) {
    // Strings are passed as plain cell values, never parsed as formulas or links.
    const row = inventory.addRow([entry.code, entry.name, entry.type, entry.location, statusLabels[entry.status],
      entry.quantity, entry.lengthMeters, entry.standard, entry.first, entry.second, entry.signal,
      ...(report.includesFaultDescriptions ? [entry.faultDescription ?? ''] : [])]);
    row.alignment = { vertical: 'middle', wrapText: true, readingOrder: 'rtl' };
    row.font = { name: 'Cairo', size: 11, color: { argb: 'FF172A27' } };
    row.height = entry.faultDescription && report.includesFaultDescriptions
      ? Math.max(31, 16 * (1 + Math.ceil(entry.faultDescription.length / 52))) : 31;
    if (row.number % 2 === 0) {
      row.eachCell({ includeEmpty: true }, cell => {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ivory } };
      });
    }
    const colors = decoration[entry.status];
    row.getCell(5).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: colors.background } };
    row.getCell(5).font = { name: 'Cairo', size: 11, color: { argb: colors.text }, bold: true };
  }

  summary.columns = [{ width: 28 }, { width: 43 }];
  summary.addRow(['تقرير جرد قسم تقنية المعلومات']);
  summary.mergeCells('A1:B1');
  summary.getRow(1).height = 28;
  summary.addRow(['وقت إعداد التقرير', new Intl.DateTimeFormat('ar-SY', {
    dateStyle: 'medium', timeStyle: 'short',
  }).format(new Date(report.generatedAt))]);
  const filterRow = summary.addRow(['نطاق التقرير', report.filterDescriptions.join(' · ') || 'الجرد الكامل']);
  filterRow.height = report.filterDescriptions.length ? 70 : 25;
  const last = Math.max(2, report.rows.length + 1);
  summary.addRow(['عدد المواد', {
    formula: `COUNTA('الجرد'!A2:A${last})`, result: report.rowCount,
  }]);
  summary.addRow(['إجمالي القطع', {
    formula: `SUM('الجرد'!F2:F${last})`, result: report.totalQuantity,
  }]);
  for (const status of itemStatuses) {
    const row = summary.addRow([statusLabels[status], undefined]);
    row.getCell(2).value = {
      formula: `SUMIF('الجرد'!E2:E${last},A${row.number},'الجرد'!F2:F${last})`,
      result: report.byStatus[status],
    };
  }
  summary.eachRow(row => {
    row.font = { name: 'Cairo', size: 11, color: { argb: 'FF172A27' } };
    row.alignment = { vertical: 'middle', wrapText: true, readingOrder: 'rtl' };
  });
  for (const sheet of [inventory, summary]) {
    const heading = sheet.getRow(1);
    heading.font = { name: 'Cairo', color: { argb: 'FFFFFFFF' }, bold: true, size: 12 };
    heading.alignment = { vertical: 'middle', horizontal: 'right', readingOrder: 'rtl', wrapText: true };
    heading.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: green } };
  }
  return workbook;
}
