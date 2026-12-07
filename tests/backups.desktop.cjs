const assert = require('node:assert/strict');
const { existsSync, mkdtempSync, readdirSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const test = require('node:test');
const { _electron: electron } = require('playwright');

test('offline desktop confirms restoration, reloads the snapshot, and retains the former data', { timeout: 80_000 }, async () => {
  const profile = mkdtempSync(join(tmpdir(), 'al-amin-backup-desktop-'));
  const archive = join(profile, 'backup.zip');
  let session;
  const launch = () => electron.launch({
    executablePath: require('electron'),
    args: [`--user-data-dir=${profile}`, ...(process.env.IT_INVENTORY_TEST_HEADLESS === '1' ? ['--ozone-platform=headless'] : []), resolve('.')],
    chromiumSandbox: process.env.IT_INVENTORY_TEST_NO_SANDBOX !== '1',
  });

  try {
    session = await launch();
    const page = await session.firstWindow();
    await page.context().setOffline(true);
    const credentials = { username: 'fixture-admin', password: 'only-fixture-password-42' };
    await page.waitForFunction(() => Boolean(window.api?.accounts));
    await page.evaluate(async (auth) => window.api.accounts.setup({ ...auth, name: 'مدير الاختبار' }), credentials);
    await page.reload();
    await page.getByText('قاعدة البيانات المحلية جاهزة').waitFor();
    await page.getByRole('button', { name: 'النسخ الاحتياطي', exact: true }).click();

    await session.evaluate(({ dialog, app }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
      dialog.showMessageBox = async () => ({ response: 0 });
      app.relaunch = () => {};
    }, archive);
    const createItem = name => page.evaluate(async (name) => window.api.items.save({
      name, itemType: 'device', quantity: 1, status: 'working', signalDirection: null,
      photo: { kind: 'keep' }, ends: [], locationId: null, lengthMeters: null, conversionType: null,
      standard: '', signalNote: '', maxSpec: '', brand: '', model: '', version: '', formFactor: '',
      serialNumber: '', assetNumber: '', notes: '', inventoryCode: '',
    }).then(item => item.id), name);
    const firstItem = await createItem('نسخة أولى');
    await page.getByRole('button', { name: 'إنشاء نسخة احتياطية' }).click();
    await page.getByRole('status').getByText('حُفظت النسخة الاحتياطية بنجاح.').waitFor();
    assert.ok(existsSync(archive));

    const secondItem = await createItem('إضافة لاحقة');
    await page.getByRole('button', { name: 'استعادة نسخة' }).click();
    await page.getByRole('button', { name: 'استعادة نسخة' }).and(page.locator(':enabled')).waitFor();
    assert.equal(await page.evaluate(async (id) => (await window.api.items.details(id))?.name, secondItem), 'إضافة لاحقة');

    await session.evaluate(({ dialog }) => { dialog.showMessageBox = async () => ({ response: 1 }); });
    const closing = session.waitForEvent('close');
    await page.getByRole('button', { name: 'استعادة نسخة' }).click();
    await closing;
    session = undefined;

    session = await launch();
    const restored = await session.firstWindow();
    await restored.waitForFunction(() => Boolean(window.api?.accounts));
    await restored.evaluate(async (auth) => window.api.accounts.signIn(auth), credentials);
    await restored.reload();
    await restored.getByText('قاعدة البيانات المحلية جاهزة').waitFor();
    assert.deepEqual(await restored.evaluate(async ([first, second]) => [
      (await window.api.items.details(first))?.name, await window.api.items.details(second),
    ], [firstItem, secondItem]), ['نسخة أولى', null]);
    const userData = await session.evaluate(({ app }) => app.getPath('userData'));
    assert.ok(readdirSync(userData).some(name => name.startsWith('IT-Inventory-Data.before-restore.')));
  } finally {
    await session?.close();
    rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
  }
});
