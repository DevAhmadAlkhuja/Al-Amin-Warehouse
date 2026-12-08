const assert = require('node:assert/strict');
const { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { spawnSync } = require('node:child_process');
const { tmpdir } = require('node:os');
const { join, resolve, relative, isAbsolute } = require('node:path');
const test = require('node:test');
const { _electron: electron } = require('playwright');
const { verifyCustodyWorkflow } = require('./custody.desktop.cjs');

test('built desktop window renders RTL and runs inventory workflows offline through the sandboxed bridge', { timeout: 120_000 }, async () => {
  const profile = mkdtempSync(join(tmpdir(), 'it-inventory-desktop-'));
  let desktop;
  const camera = process.env.IT_INVENTORY_TEST_CAMERA === '1' ? ['--use-fake-device-for-media-stream'] : [];
  try {
    desktop = await electron.launch({
      executablePath: require('electron'),
      args: [`--user-data-dir=${profile}`, ...camera, ...(process.env.IT_INVENTORY_TEST_HEADLESS === '1' ? ['--ozone-platform=headless'] : []), resolve('.')],
      chromiumSandbox: process.env.IT_INVENTORY_TEST_NO_SANDBOX !== '1',
    });
    const window = await desktop.firstWindow();
    await window.getByRole('heading', { name: 'إنشاء حساب المدير' }).waitFor();
    await window.getByLabel('الاسم الكامل').fill('مدير الاختبار');
    await window.getByLabel('اسم المستخدم').fill('fixture-admin');
    await window.getByLabel('كلمة المرور', { exact: true }).fill('only-fixture-password-42');
    await window.getByRole('button', { name: 'إنشاء المدير' }).click();
    await window.getByText('قاعدة البيانات المحلية جاهزة').waitFor();
    assert.equal(await window.locator('html').getAttribute('dir'), 'rtl');
    assert.equal(await window.title(), 'جرد تقنية المعلومات');
    const navigation = window.getByRole('navigation', { name: 'أقسام الجرد' });
    await navigation.getByRole('group', { name: 'المستودع', exact: true })
      .getByRole('button', { name: 'خريطة الغرفة', exact: true }).waitFor();
    await navigation.getByRole('group', { name: 'إدارة النظام', exact: true })
      .getByRole('button', { name: 'النسخ الاحتياطي', exact: true }).waitFor();
    await navigation.getByText('مدير الاختبار', { exact: true }).waitFor();
    const requests = [];
    window.on('request', (request) => requests.push(request.url()));
    await window.context().setOffline(true);
    await window.reload();
    await window.getByText('قاعدة البيانات المحلية جاهزة').waitFor();

    const result = await window.evaluate(async () => ({
      status: await window.api.app.status(),
      items: await window.api.items.search({ text: 'جهاز' }),
      connectors: (await window.api.connectors.search({ text: 'ميكي' })).map(({ id, hasMale, hasFemale }) => ({ id, hasMale, hasFemale })),
      hasRequire: typeof window.require !== 'undefined',
      hasIpc: typeof window.api.invoke !== 'undefined',
    }));
    assert.equal(result.status.counts.connectors, 65);
    assert.equal(result.status.journalMode, 'wal');
    assert.equal(result.status.fullTextSearch, true);
    assert.deepEqual(result.items, []);
    assert.ok(result.connectors.some(connector => connector.id === 'conn_c5')); // Preserve existing item links.
    assert.deepEqual(result.connectors.find(connector => connector.id === 'conn_iec_c5'),
      { id: 'conn_iec_c5', hasMale: false, hasFemale: true });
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
    const setup = spawnSync(require('electron'), ['--import', 'tsx', '-e', `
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
    `, dataDir], { encoding: 'utf8', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' } });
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
    await verifyCableQuickPick(window);
    await verifyItemWorkflow(desktop, window, profile);
    await verifyCustodyWorkflow(window);
    const roles = await window.evaluate(async () => {
      const fixture = { name: 'مشاهد تجريبي', username: 'fixture-viewer', password: 'viewer-fixture-only-42', role: 'viewer' };
      await window.api.accounts.create(fixture);
      await window.api.accounts.signOut();
      const session = await window.api.accounts.signIn(fixture);
      const failures = await Promise.allSettled([
        window.api.items.save({}), window.api.items.splitStockUnit({}), window.api.room.save({}), window.api.backups.restore(), window.api.custody.checkout({}),
      ]);
      return { role: session.user.role, denied: failures.map(result => result.status === 'rejected' && String(result.reason).includes('صلاحيات')) };
    });
    assert.deepEqual(roles, { role: 'viewer', denied: [true, true, true, true, true] });
    await window.reload();
    await window.getByText('قاعدة البيانات المحلية جاهزة').waitFor();
    assert.equal(await window.getByRole('navigation').getByRole('button', { name: 'إضافة مادة', exact: true }).count(), 0);

    assert.deepEqual(requests.filter((url) => /^(https?|wss?):/i.test(url)), []);

  } finally {
    try {
      await desktop?.close();
    } finally {
      rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 });
    }
  }
});

async function verifyItemWorkflow(desktop, window, profile) {
  const name = 'محوّل اختبار الجرد';
  const connector = 'رأس اختبار محلي';
  const fixture = join(profile, 'connector.png');
  const data = await window.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 160;
    const context = canvas.getContext('2d');
    context.fillStyle = '#ecebdf';
    context.fillRect(0, 0, 160, 160);
    context.fillStyle = '#29364a';
    context.fillRect(36, 36, 88, 88);
    context.fillStyle = '#b69743';
    context.fillRect(58, 60, 44, 37);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  writeFileSync(fixture, Buffer.from(data, 'base64'));

  await window.getByRole('navigation').getByRole('button', { name: 'إضافة مادة', exact: true }).click();
  await window.getByLabel('اسم المادة').fill(name);
  await window.getByLabel('رمز الجرد').fill('TEST-PHASE-3');
  await window.getByRole('button', { name: 'متعطّل', exact: true }).click();
  await window.getByLabel('وصف العطل أو سبب الفحص').fill('انقطاع الإشارة عند الطرف الأول');
  await window.getByRole('button', { name: /^محوّل/ }).click();
  await window.getByLabel('الطول (م)', { exact: true }).fill('2.5');
  await window.getByLabel('اتجاه الإشارة').selectOption('unidirectional');
  await window.getByRole('button', { name: 'الطرف الأول', exact: true }).click();
  await window.getByRole('button', { name: 'إضافة نوع موصل جديد' }).click();
  await window.getByLabel('اسم الموصل بالعربية').fill(connector);
  await window.getByRole('checkbox', { name: 'أنثى' }).uncheck();
  const image = window.getByAltText('صورة وجه الموصل الذكر');
  if (process.env.IT_INVENTORY_TEST_CAMERA === '1') {
    await window.getByRole('button', { name: 'الكاميرا', exact: true }).click();
    await window.getByRole('button', { name: 'التقاط الصورة' }).click();
    await image.waitFor();
  }
  await window.getByLabel('صورة وجه الموصل الذكر').setInputFiles(fixture);
  await window.getByText('جارٍ تجهيز الصورة…').waitFor({ state: 'hidden' });
  await image.waitFor();
  if (process.env.IT_INVENTORY_TEST_CUTOUT === '1') {
    const original = await image.getAttribute('src');
    await window.getByRole('button', { name: 'إزالة الخلفية' }).click();
    await window.getByText('جارٍ فصل الخلفية محلياً…').waitFor();
    await window.getByText('جارٍ فصل الخلفية محلياً…').waitFor({ state: 'hidden', timeout: 85_000 });
    const error = await window.getByRole('alert').allTextContents();
    assert.ok(await image.getAttribute('src') !== original, error.join(' / '));
    const hasTransparency = await image.evaluate(async element => {
      await element.decode();
      const canvas = document.createElement('canvas');
      canvas.width = element.naturalWidth;
      canvas.height = element.naturalHeight;
      const context = canvas.getContext('2d');
      context.drawImage(element, 0, 0);
      return context.getImageData(0, 0, 1, 1).data[3] < 128;
    });
    assert.equal(hasTransparency, true);
  }
  await window.getByRole('button', { name: 'حفظ وإضافة إلى المكتبة' }).click();
  const firstEnd = window.locator('.end-editor-card').filter({ hasText: connector });
  await firstEnd.waitFor();
  await firstEnd.getByLabel('عدد الرؤوس').fill('3');
  await firstEnd.getByRole('button', { name: 'صورة مقرّبة للطرف' }).click();
  await firstEnd.getByLabel('صورة مقرّبة للطرف').setInputFiles(fixture);
  await firstEnd.getByAltText('صورة مقرّبة للطرف').waitFor();
  await window.getByRole('button', { name: 'الطرف الثاني', exact: true }).click();
  await window.getByRole('searchbox', { name: 'ابحث عن موصل' }).fill('HDMI');
  await window.getByRole('button', { name: /^HDMI قياسي/ }).click();
  await window.getByRole('button', { name: 'حفظ المادة' }).click();
  await window.getByRole('heading', { name, exact: true }).waitFor();
  await window.getByText('انقطاع الإشارة عند الطرف الأول', { exact: true }).waitFor();

  await window.getByRole('button', { name: /تكبير .*رأس اختبار محلي/ }).click();
  await window.getByRole('dialog').getByRole('img').waitFor();
  await window.getByRole('dialog').getByRole('button', { name: 'إغلاق', exact: true }).click();

  const pdfPath = join(profile, 'labels.pdf');
  await desktop.evaluate(({ dialog }, path) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
  }, pdfPath);
  await window.getByRole('button', { name: 'ملصق QR' }).click();
  await window.getByAltText('رمز QR للمادة').waitFor();
  await window.getByLabel('حجم ورق الملصق').selectOption('thermal');
  await window.getByLabel('عدد النسخ').fill('2');
  await window.getByRole('button', { name: 'حفظ PDF للطباعة' }).click();
  await window.getByText('تم حفظ ملف الملصقات.').waitFor();
  const pdf = readFileSync(pdfPath).toString('latin1');
  assert.ok(pdf.startsWith('%PDF-'));
  assert.equal([...pdf.matchAll(/\/Type\s*\/Page\b/g)].length, 2);
  await window.getByLabel('حجم ورق الملصق').selectOption('a4');
  await window.getByRole('button', { name: 'حفظ PDF للطباعة' }).click();
  await window.getByText('تم حفظ ملف الملصقات.').waitFor();
  assert.equal([...readFileSync(pdfPath).toString('latin1').matchAll(/\/Type\s*\/Page\b/g)].length, 1);
  await window.getByRole('dialog').getByRole('button', { name: 'إغلاق', exact: true }).click();

  await window.getByRole('button', { name: 'تعديل المادة' }).click();
  await window.getByLabel('الكمية').fill('7');
  await window.getByRole('button', { name: 'شغّال', exact: true }).click();
  await window.getByRole('button', { name: 'حفظ المادة' }).click();
  await window.getByRole('heading', { name, exact: true }).waitFor();
  const item = await window.evaluate(async name => (await window.api.items.list({ text: name })).rows[0], name);
  assert.equal(item.quantity, 7);
  assert.equal(item.status, 'working');
  await window.getByText('انقطاع الإشارة عند الطرف الأول', { exact: true }).waitFor();
  const nav = window.getByRole('navigation');
  await nav.getByRole('button', { name: 'الجرد والبحث', exact: true }).click();
  await window.getByRole('heading', { name: 'الجرد والبحث بالكابلات' }).waitFor();
  await window.evaluate(token => {
    document.activeElement?.blur();
    for (const key of [...token, 'Enter']) {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    }
  }, 'AL-AMIN:ITEM:' + encodeURIComponent(item.id));
  await window.getByRole('heading', { name, exact: true }).waitFor();

  const splitLabel = 'فصل قطعة معطّلة أو للفحص';
  await window.getByRole('button', { name: splitLabel }).click();
  let dialog = window.getByRole('dialog', { name: 'فصل قطعة من المخزون' });
  assert.equal(await dialog.getByRole('button', { name: 'فصل وحفظ القطعة' }).isEnabled(), false);
  await dialog.getByRole('button', { name: 'إلغاء', exact: true }).click();
  assert.equal(await window.evaluate(async id => (await window.api.items.details(id)).quantity, item.id), 7);
  await window.getByRole('button', { name: splitLabel }).click();
  dialog = window.getByRole('dialog', { name: 'فصل قطعة من المخزون' });
  await dialog.getByLabel('حالة القطعة').selectOption('needs_check');
  const fault = 'فحص قطعة واحدة بسبب صوت متقطع';
  await dialog.getByLabel('وصف العطل أو سبب الفحص').fill(fault);
  await dialog.getByRole('button', { name: 'فصل وحفظ القطعة' }).click();
  await window.getByText(fault, { exact: true }).waitFor();
  assert.equal(await window.getByRole('button', { name: splitLabel }).count(), 0);
  const stock = await window.evaluate(async ({ id, name }) => {
    const original = await window.api.items.details(id);
    const rows = (await window.api.items.list({ text: name })).rows;
    const split = rows.find(row => row.id !== id);
    const report = await window.api.reports.previewInventory({ text: name, includeFaultDescriptions: true });
    const audit = (await window.api.audit.list({ offset: 0, entity: 'item' })).records.find(entry => entry.action === 'split_unit');
    return { original, split, report, audit };
  }, { id: item.id, name });
  assert.equal(stock.original.quantity, 6);
  assert.equal(stock.original.inventoryCode, 'TEST-PHASE-3');
  assert.equal(stock.split.quantity, 1);
  assert.equal(stock.split.status, 'needs_check');
  assert.equal(stock.audit.actorName, 'مدير الاختبار');
  assert.equal(stock.audit.details.splitCode, stock.split.inventoryCode);
  assert.deepEqual(stock.report.rows.filter(row => row.name === name).map(row => row.quantity).sort(), [1, 6]);
  assert.equal(stock.report.rows.find(row => row.code === stock.split.inventoryCode).faultDescription, fault);
}

async function verifyCableQuickPick(window) {
  const nav = window.getByRole('navigation');
  await nav.getByRole('button', { name: 'إضافة مادة', exact: true }).click();
  await window.getByRole('button', { name: 'تمديد HDMI', exact: true }).click();
  await window.getByLabel('رمز الجرد').fill('TEST-HDMI-SOCKET');
  await window.getByRole('button', { name: 'حفظ المادة' }).click();
  await window.getByRole('heading', { name: 'تمديد HDMI', exact: true }).waitFor();
  const ends = await window.evaluate(async () => {
    const row = (await window.api.items.list({ text: 'TEST-HDMI-SOCKET' })).rows[0];
    return (await window.api.items.details(row.id)).ends.map(end => [end.side, end.connectorId, end.gender]);
  });
  assert.deepEqual(ends, [['A', 'conn_hdmi', 'male'], ['B', 'conn_hdmi', 'female']]);
}
