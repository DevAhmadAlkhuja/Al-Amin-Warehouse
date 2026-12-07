const assert = require('node:assert/strict');
const { existsSync, mkdtempSync, rmSync } = require('node:fs');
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
  } finally {
    try {
      await desktop?.close();
    } finally {
      rmSync(profile, { recursive: true, force: true });
    }
  }
});
