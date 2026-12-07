import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import Excel from 'exceljs';
import { initializeDatabase } from '../electron/main/db';
import { previewInventoryReport, readInventoryReport } from '../electron/main/report-data';
import { renderReportDocument } from '../electron/main/report-document';
import { buildReportWorkbook } from '../electron/main/report-workbook';
import { parseReportFilters, parseReportRequest } from '../shared/reports';

const seed = (file: string) => readFileSync(join('resources', 'seed', file), 'utf8');
const date = new Date('2026-12-07T12:00:00Z');

function fixture(t: { after: (fn: () => void) => void }) {
  const dir = mkdtempSync(join(tmpdir(), 'warehouse-report-'));
  const db = initializeDatabase(dir, {
    schema: seed('schema.sql'), searchMigration: seed('search-v1.sql'),
    connectorCatalog: seed('connectors_42.json'), roomLayout: seed('room_layout.json'),
    loansAuditMigration: seed('loans-audit-v2.sql'),
  });
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  const add = db.prepare(`INSERT INTO items
    (id, inventory_code, item_type, name, status, quantity, length_m, location_id, is_archived)
    VALUES (?, ?, 'cable', ?, ?, ?, ?, 'sample_cabinet_1', ?)`);
  db.transaction(() => {
    for (let i = 0; i < 105; i++) {
      const code = 'TEST-' + String(i).padStart(3, '0');
      add.run(code, code, i === 0 ? '=SUM(1,2) <img src=x>' : 'كابل شاشة', 'working', 2, i === 0 ? 0 : null, 0);
    }
    add.run('archive', 'ARCHIVED', 'كابل شاشة', 'faulty', 20, 2, 1);
    add.run('faulty', 'FAULTY', 'كابل متعطّل', 'faulty', 3, 5, 0);
  })();
  return db;
}

test('reports read full stable SQLite snapshot, keep filters including descendant locations, and count beyond preview/page', (t) => {
  const db = fixture(t);
  const scope = { page: 4, pageSize: 1, status: 'working', locationId: 'sample_cabinet', sort: 'code' };
  const report = readInventoryReport(db, parseReportFilters(scope), date);
  assert.equal(report.rowCount, 105);
  assert.equal(report.rows.length, 105);
  assert.equal(report.totalQuantity, 210);
  assert.deepEqual(report.byStatus, { working: 210, needs_check: 0, faulty: 0 });
  assert.equal(report.rows[0]?.code, 'TEST-000');
  assert.equal(report.rows[0]?.lengthMeters, 0);
  assert.equal(report.rows[1]?.lengthMeters, null);
  assert.match(report.rows[0].location, /خزانة التجربة \/ رف 1/);
  const preview = previewInventoryReport(db, scope);
  assert.equal(preview.rowCount, 105);
  assert.equal(preview.rows.length, 10);
  assert.equal(preview.totalQuantity, 210);
  const unfiltered = readInventoryReport(db, parseReportFilters({}), date);
  assert.equal(unfiltered.rowCount, 106);
  assert.equal(unfiltered.totalQuantity, 213);
  assert.equal(unfiltered.rows.some(row => row.code === 'ARCHIVED'), false);
  assert.deepEqual(unfiltered.byStatus, { working: 210, needs_check: 0, faulty: 3 });
});

test('rejects invalid format and unsupported location/scope shape; renders Arabic A4 report with escaped fields', (t) => {
  const db = fixture(t);
  assert.throws(() => parseReportRequest({ format: 'html', filters: {} }), /غير مدعومة/);
  assert.throws(() => parseReportRequest({ format: 'pdf', filters: null }), /غير صالحة/);
  assert.throws(() => parseReportRequest({ format: 'pdf', filters: { locationId: ' x ' } }), /غير صالح/);
  const report = readInventoryReport(db, parseReportFilters({}), date);
  const html = renderReportDocument(report, {
    logoUrl: 'data:image/png;base64,abc="><script>alert()</script>', fontUrl: 'https://unsafe.example/font.woff2',
  }, 'data:font/woff2;base64,d09GMg==');
  assert.match(html, /<html dir="rtl" lang="ar">/);
  assert.match(html, /@page\{size:A4/);
  assert.match(html, /font-src data:/);
  assert.match(html, /ReportArabic;src:url\("data:font\/woff2/);
  assert.match(html, /&lt;img src=x&gt;/);
  assert.doesNotMatch(html, /<script|unsafe\.example|<img src=x>/);
  assert.match(html, /TEST-104/);
  const empty = readInventoryReport(db, parseReportFilters({ status: 'needs_check' }), date);
  assert.match(renderReportDocument(empty, { logoUrl: null, fontUrl: null }, ''), /لا توجد مواد ضمن نطاق التقرير/);
});

test('ExcelJS output round-trips with RTL, formula-backed totals and inert cell strings', async (t) => {
  const db = fixture(t);
  const report = readInventoryReport(db, parseReportFilters({ sort: 'code' }), date);
  const output = buildReportWorkbook(report);
  const loaded = new Excel.Workbook();
  await loaded.xlsx.load(await output.xlsx.writeBuffer());
  const sheet = loaded.getWorksheet('الجرد')!;
  const summary = loaded.getWorksheet('الملخص')!;
  assert.equal(sheet.views[0].rightToLeft, true);
  assert.equal(sheet.views[0].state, 'frozen');
  assert.equal(summary.views[0].rightToLeft, true);
  assert.equal(sheet.getCell('B3').value, '=SUM(1,2) <img src=x>');
  assert.equal(sheet.getCell('F3').value, 2);
  assert.equal(sheet.getCell('G3').value, 0);
  assert.equal(sheet.getCell('G4').value, null);
  assert.equal(summary.getCell('B5').formula, "SUM('الجرد'!F2:F107)");
  assert.equal(summary.getCell('B5').result, 213);
  assert.equal(summary.getCell('B8').result, 3);
});

test('fault descriptions are opt-in, bounded, and inert in report HTML and spreadsheets', async (t) => {
  const db = fixture(t);
  const marker = '=SUM(44,55)\u202e <script>خاص</script>\n';
  const saveFault = db.prepare('INSERT INTO item_fault_details (item_id, description) VALUES (?, ?)');
  saveFault.run('faulty', marker);
  saveFault.run('TEST-000', 'و'.repeat(1200));
  const html = (report: ReturnType<typeof readInventoryReport>) =>
    renderReportDocument(report, { logoUrl: null, fontUrl: null }, '');
  const filtered = { status: 'faulty' };
  const without = readInventoryReport(db, parseReportFilters(filtered), date);
  assert.equal(without.includesFaultDescriptions, undefined);
  assert.equal(without.rows[0]?.faultDescription, undefined);
  assert.doesNotMatch(html(without), /SUM\(44,55\)|وصف العطل/);
  assert.equal(buildReportWorkbook(without).getWorksheet('الجرد')!.columnCount, 11);

  assert.throws(() => parseReportFilters({ includeFaultDescriptions: 'true' }), /غير صالح/);
  const withFaults = previewInventoryReport(db, { ...filtered, includeFaultDescriptions: true });
  assert.equal(withFaults.includesFaultDescriptions, true);
  assert.equal(withFaults.rowCount, 1);
  assert.equal(withFaults.totalQuantity, 3);
  assert.equal(withFaults.rows[0]?.faultDescription, '=SUM(44,55) <script>خاص</script>');
  assert.doesNotMatch(html(withFaults), /<script>|\u202e/);
  assert.match(html(withFaults), /وصف العطل.*&lt;script&gt;خاص&lt;\/script&gt;/);
  const workbook = new Excel.Workbook();
  await workbook.xlsx.load(await buildReportWorkbook(withFaults).xlsx.writeBuffer());
  const sheet = workbook.getWorksheet('الجرد')!;
  assert.equal(sheet.getCell('L1').value, 'وصف العطل');
  assert.equal(sheet.getCell('L2').value, withFaults.rows[0]?.faultDescription);
  const full = readInventoryReport(db, parseReportFilters({ includeFaultDescriptions: true }), date);
  assert.equal(full.rows.find(row => row.code === 'TEST-000')?.faultDescription?.length, 1200);
});
