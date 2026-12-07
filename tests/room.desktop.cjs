const assert = require('node:assert/strict');
const { mkdtempSync, readFileSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const test = require('node:test');
const { _electron: electron } = require('playwright');

test('offline room editor and inspector persist data through the installed Electron bridge', { timeout: 90000 }, async () => {
  const profile = mkdtempSync(join(tmpdir(), 'warehouse-room-desktop-'));
  const fixture = join(profile, 'demo-map.json');
  writeFileSync(fixture, JSON.stringify({
    roomName: 'مختبر استيراد تجريبي', widthMeters: 5.6, depthMeters: 5,
    units: [{ type: 'cabinet_glass', name: 'خزانة مستوردة', x: 8, y: 25, w: 100, h: 85,
      sublocations: [{ name: 'رف مستورد' }] }],
  }));
  let desktop;
  try {
    desktop = await electron.launch({
      executablePath: require('electron'),
      args: [`--user-data-dir=${profile}`, '--enable-unsafe-swiftshader',
        ...(process.env.IT_INVENTORY_TEST_HEADLESS === '1' ? ['--ozone-platform=headless'] : []), resolve('.')],
      chromiumSandbox: process.env.IT_INVENTORY_TEST_NO_SANDBOX !== '1',
    });
    const window = await desktop.firstWindow();
    await window.evaluate(async () => window.api.accounts.setup({
      name: 'مدير الاختبار', username: 'fixture-admin', password: 'only-fixture-password-42',
    }));
    await window.reload();
    await window.getByText('قاعدة البيانات المحلية جاهزة').waitFor();
    await window.context().setOffline(true);
    await window.getByRole('button', { name: 'خريطة الغرفة', exact: true }).click();
    await window.getByRole('heading', { name: 'خريطة الغرفة', exact: true }).waitFor();
    await window.getByRole('button', { name: 'ثلاثي الأبعاد' }).click();
    if (process.env.IT_INVENTORY_TEST_REQUIRE_3D === '1') await window.locator('.room-stage canvas').waitFor();
    await window.getByRole('button', { name: 'المسقط', exact: true }).click();
    await window.getByRole('button', { name: 'خزانة التجربة', exact: true }).click();
    await window.getByRole('region', { name: 'مواد الموقع' }).getByRole('button', { name: 'تعديل', exact: true }).click();
    await window.getByLabel('اسم الموقع').fill('خزانة فحص المتانة');
    await window.getByLabel('من الحافة اليسرى (سم)').fill('87');
    await window.getByLabel('اتجاه العنصر قرب الحائط').selectOption('west');
    await window.getByRole('button', { name: 'حفظ المخطط' }).click();
    await window.getByRole('heading', { name: 'خزانة فحص المتانة' }).waitFor();
    await window.reload();
    await window.getByRole('button', { name: 'خريطة الغرفة', exact: true }).click();
    assert.equal(await window.evaluate(async () => (await window.api.room.read()).locations.find(
      row => row.id === 'sample_cabinet',
    ).footprint.x), 87);
    assert.equal(await window.evaluate(async () => (await window.api.room.read()).locations.find(
      row => row.id === 'sample_cabinet',
    ).footprint.wall), 'west');
    await desktop.evaluate(({ dialog }, path) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] });
    }, fixture);
    await window.getByRole('button', { name: 'استيراد مخطط محلي' }).click();
    await window.getByRole('option', { name: 'مختبر استيراد تجريبي' }).waitFor({ state: 'attached' });
    const roomChoice = window.getByLabel('الغرفة', { exact: true });
    const realRoom = await window.getByRole('option', { name: 'مختبر استيراد تجريبي' }).getAttribute('value');
    assert.ok(realRoom && realRoom !== 'sample_room');
    assert.equal(await roomChoice.inputValue(), realRoom);
    await window.getByRole('button', { name: 'النظرة العامة', exact: true }).click();
    await window.getByRole('button', { name: 'خريطة الغرفة', exact: true }).click();
    await roomChoice.locator('option[value="' + realRoom + '"]').waitFor({ state: 'attached' });
    assert.equal(await roomChoice.inputValue(), realRoom);
    await window.reload();
    await window.getByRole('button', { name: 'خريطة الغرفة', exact: true }).click();
    await roomChoice.locator('option[value="' + realRoom + '"]').waitFor({ state: 'attached' });
    assert.equal(await roomChoice.inputValue(), realRoom);
    await window.getByRole('complementary', { name: 'محرّر وبيانات الموقع' }).getByRole('button', { name: 'خزانة مستوردة' }).click();
    await window.getByRole('button', { name: 'رف مستورد' }).click();
    await window.getByRole('heading', { name: 'رف مستورد', exact: true }).waitFor();
    assert.equal(await roomChoice.inputValue(), realRoom);
    await window.getByRole('button', { name: 'النظرة العامة', exact: true }).click();
    await window.getByRole('button', { name: 'خريطة الغرفة', exact: true }).click();
    await roomChoice.locator('option[value="sample_room"]').waitFor({ state: 'attached' });
    assert.equal(await roomChoice.inputValue(), 'sample_room');
    const label = join(profile, 'rack-label.pdf');
    await desktop.evaluate(({ dialog }, path) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath: path });
    }, label);
    const locationId = await window.evaluate(async () => (await window.api.room.read()).locations.find(
      row => row.name === 'رف مستورد',
    ).id);
    assert.equal(await window.evaluate(id => window.api.room.saveLabel(id), locationId), true);
    assert.equal(readFileSync(label).subarray(0, 5).toString(), '%PDF-');
    await window.getByRole('button', { name: 'عرض الجرد في هذا الموقع' }).click();
    await window.getByRole('heading', { name: 'الجرد والبحث بالكابلات' }).waitFor();
    await window.getByRole('button', { name: 'خريطة الغرفة', exact: true }).click();
    await roomChoice.selectOption('sample_room');
    await window.getByRole('button', { name: 'النظرة العامة', exact: true }).click();
    await window.evaluate(id => {
      document.activeElement?.blur();
      const token = 'warehouse:location:' + encodeURIComponent(id);
      for (const key of [...token, 'Enter']) {
        document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
      }
    }, locationId);
    await window.getByRole('heading', { name: 'رف مستورد', exact: true }).waitFor();
    assert.equal(await roomChoice.inputValue(), realRoom);
    await window.getByRole('button', { name: 'النظرة العامة', exact: true }).click();
    await window.getByRole('button', { name: 'خريطة الغرفة', exact: true }).click();
    await roomChoice.locator('option[value="sample_room"]').waitFor({ state: 'attached' });
    assert.equal(await roomChoice.inputValue(), 'sample_room');
  } finally {
    try { await desktop?.close(); } finally { rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 100 }); }
  }
});
