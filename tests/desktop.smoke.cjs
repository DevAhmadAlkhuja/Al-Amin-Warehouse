const assert = require('node:assert/strict');
const { existsSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { spawnSync } = require('node:child_process');
const { tmpdir } = require('node:os');
const { join, resolve, relative, isAbsolute } = require('node:path');
const test = require('node:test');
const { _electron: electron } = require('playwright');

test('built desktop window renders RTL and reads SQLite through the sandboxed bridge offline', { timeout: 40_000 }, async () => {
  const profile = mkdtempSync(join(tmpdir(), 'it-inventory-desktop-'));
  let desktop;
  try {
    desktop = await electron.launch({
      executablePath: require('electron'),
      args: [`--user-data-dir=${profile}`, resolve('.')],
      chromiumSandbox: process.env.IT_INVENTORY_TEST_NO_SANDBOX !== '1',
    });
    const window = await desktop.firstWindow();
    await window.getByText('قاعدة البيانات المحلية جاهزة').waitFor();
    assert.equal(await window.locator('html').getAttribute('dir'), 'rtl');
    assert.equal(await window.title(), 'جرد تقنية المعلومات');
    const requests = [];
    window.on('request', (request) => requests.push(request.url()));
    await window.context().setOffline(true);
    await window.reload();
    await window.getByText('قاعدة البيانات المحلية جاهزة').waitFor();

    const result = await window.evaluate(async () => ({
      status: await window.api.app.status(),
      items: await window.api.items.search({ text: 'جهاز' }),
      connector: (await window.api.connectors.search({ text: 'ميكي' }))[0]?.id,
      hasRequire: typeof window.require !== 'undefined',
      hasIpc: typeof window.api.invoke !== 'undefined',
    }));
    assert.equal(result.status.counts.connectors, 45);
    assert.equal(result.status.journalMode, 'wal');
    assert.equal(result.status.fullTextSearch, true);
    assert.deepEqual(result.items, []);
    assert.equal(result.connector, 'conn_c5');
    assert.equal(result.hasRequire, false);
    assert.equal(result.hasIpc, false);
    assert.deepEqual(requests.filter((url) => /^(https?|wss?):/i.test(url)), []);
    const invalidSearchError = await window.evaluate(async () => {
      try {
        await window.api.items.search({ limit: 500, text: 'جهاز' });
      } catch (error) {
        return error.message;
      }
    });
    assert.match(invalidSearchError, /طلب البحث غير صالح/);

    const data = await desktop.evaluate(({ app, BrowserWindow }) => {
      const current = BrowserWindow.getAllWindows()[0].webContents.getLastWebPreferences();
      return {
        userData: app.getPath('userData'),
        isolation: current.contextIsolation,
        sandbox: current.sandbox,
        nodeIntegration: current.nodeIntegration,
      };
    });
    const profileRelative = relative(profile, data.userData);
    assert.ok(!profileRelative.startsWith('..') && !isAbsolute(profileRelative));
    assert.deepEqual([data.isolation, data.sandbox, data.nodeIntegration], [true, true, false]);

    assert.ok(existsSync(join(data.userData, 'IT-Inventory-Data', 'inventory.db')));

    const dataDir = join(data.userData, 'IT-Inventory-Data');
    const setup = spawnSync(process.execPath, ['--import', 'tsx', '-e', `
      const fs = require('node:fs');
      const { initializeDatabase } = require('./electron/main/db.ts');
      const seed = name => fs.readFileSync('resources/seed/' + name, 'utf8');
      const db = initializeDatabase(process.argv[1], {
        schema: seed('schema.sql'), searchMigration: seed('search-v1.sql'),
        connectorCatalog: seed('connectors_42.json'), roomLayout: seed('room_layout.json'),
      });
      const item = db.prepare("INSERT INTO items (id, inventory_code, name, item_type, status, quantity, length_m, signal_direction, signal_note, location_id) VALUES (?, ?, ?, 'cable', ?, 2, ?, 'unidirectional', 'USB-C → HDMI', 'sample_cabinet_1')");
      const end = db.prepare("INSERT INTO item_connectors (id, item_id, connector_id, gender, side, end_quantity) VALUES (?, ?, ?, 'male', ?, ?)");
      for (const [id, length, status, first, second, side] of [
        ['TEST-FWD', 3, 'working', 'conn_usbc', 'conn_hdmi', 'B'],
        ['TEST-REV', 2, 'working', 'conn_hdmi', 'conn_usbc', 'B'],
        ['TEST-SAME', 3, 'working', 'conn_usbc', 'conn_hdmi', 'A'],
        ['TEST-SHORT', 1, 'working', 'conn_usbc', 'conn_hdmi', 'B'],
        ['TEST-FAULTY', 3, 'faulty', 'conn_usbc', 'conn_hdmi', 'B'],
      ]) {
        item.run(id, id, 'كابل شاشة', status, length);
        end.run(id + '-a', id, first, 'A', 1);
        end.run(id + '-b', id, second, side, 2);
      }
      db.close();
    `, dataDir], { encoding: 'utf8' });
    assert.equal(setup.status, 0, setup.stderr);

    const logoPath = join(profile, 'test-logo.png');
    writeFileSync(logoPath, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgzY/5DwADHQHQiaQYKQAAAABJRU5ErkJggg==', 'base64'));
    await desktop.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
    }, logoPath);
    await window.getByRole('button', { name: 'اختيار شعار الجرد' }).click();
    await window.getByAltText('الشعار المحلي').waitFor();
    assert.ok(existsSync(join(dataDir, 'media', 'logo.png')));

    await window.getByRole('button', { name: 'الجرد والبحث', exact: true }).click();
    await window.getByRole('heading', { name: 'الجرد والبحث بالكابلات' }).waitFor();
    await window.getByText('TEST-FWD', { exact: true }).waitFor();
    if (process.env.IT_INVENTORY_REQUIRE_WEBGL2 === '1') {
      await window.getByText('اسحب لتدوير المعاينة').waitFor();
      assert.equal(await window.locator('.cable-stage canvas').evaluate(canvas => Boolean(canvas.getContext('webgl2'))), true);
    }
    await window.getByRole('button', { name: 'الطرف الأول', exact: true }).click();
    await window.getByRole('searchbox', { name: 'ابحث عن موصل' }).fill('USB-C');
    await window.getByRole('button', { name: 'ذكر', exact: true }).click();
    await window.getByRole('button', { name: /^USB-C/ }).click();
    await window.getByRole('button', { name: 'الطرف الثاني', exact: true }).click();
    await window.getByRole('searchbox', { name: 'ابحث عن موصل' }).fill('HDMI');
    await window.getByRole('button', { name: 'ذكر', exact: true }).click();
    await window.getByRole('button', { name: /^HDMI قياسي/ }).click();
    await window.getByLabel('الحد الأدنى للطول (م)').fill('2');
    await window.getByLabel('الحالة', { exact: true }).selectOption('working');
    await window.getByText('TEST-REV', { exact: true }).waitFor();
    await window.getByText('TEST-FAULTY', { exact: true }).waitFor({ state: 'hidden' });
    const filteredRows = await window.locator('tbody tr').allTextContents();
    assert.equal(filteredRows.length, 2);
    assert.ok(filteredRows.some(text => text.includes('TEST-FWD') && text.includes('×٢')));
    assert.ok(filteredRows.some(text => text.includes('TEST-REV') && text.includes('USB-C → HDMI')));
    await window.getByRole('button', { name: 'مسح الفلاتر' }).click();
    await window.getByText('TEST-SAME', { exact: true }).waitFor();
    await window.getByRole('button', { name: 'النظرة العامة', exact: true }).click();
    await window.getByRole('heading', { name: 'الفحص والصيانة' }).waitFor();
    await window.locator('.inspection-list').getByText('متعطّل', { exact: true }).waitFor();

  } finally {
    try {
      await desktop?.close();
    } finally {
      rmSync(profile, { recursive: true, force: true });
    }
  }
});
