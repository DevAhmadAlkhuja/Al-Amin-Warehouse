const assert = require('node:assert/strict');
const { existsSync, mkdtempSync, readFileSync, rmSync } = require('node:fs');
const { spawnSync } = require('node:child_process');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const test = require('node:test');
const Excel = require('exceljs');
const { _electron: electron } = require('playwright');

test('offline Reports screen exports actual Arabic A4 PDF and RTL Excel from SQLite filters', { timeout: 70_000 }, async () => {
  const profile = mkdtempSync(join(tmpdir(), 'warehouse-report-ui-'));
  let desktop;
  try {
    desktop = await electron.launch({
      executablePath: require('electron'),
      args: [`--user-data-dir=${profile}`, ...(process.platform === 'linux' && !process.env.DISPLAY
        ? ['--ozone-platform=headless'] : []), resolve(process.env.IT_INVENTORY_TEST_APP || '.')],
      chromiumSandbox: process.env.IT_INVENTORY_TEST_NO_SANDBOX !== '1',
    });
    const window = await desktop.firstWindow();
    await window.evaluate(() => window.api.accounts.setup({
      name: 'مدير الاختبار', username: 'fixture-admin', password: 'only-fixture-password-42',
    }));
    await window.reload();
    await window.getByText('قاعدة البيانات المحلية جاهزة').waitFor();
    await window.context().setOffline(true);

    const dataDir = join(await desktop.evaluate(({ app }) => app.getPath('userData')), 'IT-Inventory-Data');
    const setup = spawnSync(process.execPath, ['--import', 'tsx', '-e', `
      const fs = require('node:fs');
      const { initializeDatabase } = require('./electron/main/db.ts');
      const seed = name => fs.readFileSync('resources/seed/' + name, 'utf8');
      const db = initializeDatabase(process.argv[1], {
        schema: seed('schema.sql'), searchMigration: seed('search-v1.sql'),
        connectorCatalog: seed('connectors_42.json'), roomLayout: seed('room_layout.json'),
      });
      const add = db.prepare("INSERT INTO items(id, inventory_code, item_type, name, status, quantity, location_id) VALUES (?, ?, 'cable', ?, ?, ?, 'sample_cabinet_1')");
      add.run('REPORT-WORKING', 'REPORT-WORKING', 'كابل صالح للاختبار', 'working', 4);
      add.run('REPORT-FAULTY', 'REPORT-FAULTY', 'كابل متعطّل للاختبار', 'faulty', 2);
      const descriptions = db.prepare("INSERT INTO item_fault_details (item_id, description) VALUES (?, ?)");
      descriptions.run('REPORT-WORKING', 'TEST-FAULT-DESCRIPTION');
      descriptions.run('REPORT-FAULTY', 'OTHER-FAULT-DESCRIPTION');
      db.close();
    `, dataDir], { encoding: 'utf8' });
    assert.equal(setup.status, 0, setup.stderr);
    const inventory = await window.evaluate(() => window.api.items.list({}));
    assert.equal(inventory.total, 2);

    await window.getByRole('button', { name: 'الجرد والبحث', exact: true }).click();
    await window.getByLabel('الحالة', { exact: true }).selectOption('working');
    await window.getByText('REPORT-WORKING', { exact: true }).waitFor();
    await window.getByRole('navigation').getByRole('button', { name: 'التقارير', exact: true }).click();
    await window.getByRole('heading', { name: 'التقارير وتصدير الجرد' }).waitFor();
    const paper = window.getByRole('region', { name: 'معاينة التقرير' });
    await paper.getByText('REPORT-FAULTY', { exact: true }).waitFor();
    await window.getByRole('radio', { name: /نتائج البحث الحالية/ }).check();
    await paper.getByText('REPORT-WORKING', { exact: true }).waitFor();
    await paper.getByText('REPORT-FAULTY', { exact: true }).waitFor({ state: 'hidden' });
    assert.equal(await paper.locator('tbody tr').count(), 1);
    const faults = window.getByRole('checkbox', { name: /تضمين وصف الأعطال/ });
    assert.equal(await faults.isChecked(), false);
    assert.equal(await paper.getByText('TEST-FAULT-DESCRIPTION', { exact: true }).count(), 0);
    await faults.check();
    await paper.getByText('TEST-FAULT-DESCRIPTION', { exact: true }).waitFor();
    assert.equal(await paper.getByText('OTHER-FAULT-DESCRIPTION', { exact: true }).count(), 0);
    assert.equal(await window.locator('html').getAttribute('dir'), 'rtl');

    await desktop.evaluate(({ dialog }, output) => {
      dialog.showSaveDialog = async (_window, options) => {
        const ext = options.filters[0].extensions[0];
        return { canceled: false, filePath: output + '.' + ext };
      };
    }, join(profile, 'warehouse-report'));
    await window.getByRole('button', { name: 'تصدير PDF' }).click();
    await window.getByText(/تم حفظ التقرير/).waitFor();
    const pdf = join(profile, 'warehouse-report.pdf');
    assert.ok(existsSync(pdf));
    assert.equal(readFileSync(pdf).subarray(0, 5).toString('ascii'), '%PDF-');

    // Poppler is optional. When installed, verify a real A4 document and actual rendered filtered content.
    const info = spawnSync('pdfinfo', [pdf], { encoding: 'utf8' });
    if (info.status === 0) assert.match(info.stdout, /Page size:\s*59\d.*84\d.*\(A4\)/);
    const text = spawnSync('pdftotext', ['-enc', 'UTF-8', '-raw', pdf, '-'], { encoding: 'utf8' });
    if (text.status === 0) {
      assert.match(text.stdout.replace(/[\u200e\u200f\u202a-\u202e\s]/gu, ''), /REPORT-WORKING/);
      assert.match(text.stdout, /[\u0600-\u06ff]/u);
      assert.match(text.stdout.replace(/[\u200e\u200f\u202a-\u202e\s]/gu, ''), /TEST-FAULT-DESCRIPTION/);
      assert.doesNotMatch(text.stdout.replace(/[\u200e\u200f\u202a-\u202e\s]/gu, ''), /OTHER-FAULT-DESCRIPTION/);
      assert.doesNotMatch(text.stdout.replace(/[\u200e\u200f\u202a-\u202e\s]/gu, ''), /REPORT-FAULTY/);
    }

    await window.getByRole('button', { name: 'تصدير Excel' }).click();
    await window.getByText(/تم حفظ التقرير/).waitFor();
    const parsed = new Excel.Workbook();
    await parsed.xlsx.readFile(join(profile, 'warehouse-report.xlsx'));
    assert.equal(parsed.getWorksheet('الجرد').getCell('A2').value, 'REPORT-WORKING');
    assert.equal(parsed.getWorksheet('الجرد').getCell('L2').value, 'TEST-FAULT-DESCRIPTION');
    assert.equal(parsed.getWorksheet('الجرد').actualRowCount, 2);
    assert.equal(parsed.getWorksheet('الجرد').views[0].rightToLeft, true);
    assert.equal(parsed.getWorksheet('الملخص').getCell('B5').result, 4);
  } finally {
    try { await desktop?.close(); }
    finally { rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 }); }
  }
});
