const assert = require('node:assert/strict');

async function verifyCustodyWorkflow(window) {
  const name = 'محوّل اختبار الجرد';
  const borrower = 'مستلم تجربة العهد';
  const navigation = window.getByRole('navigation', { name: 'أقسام الجرد' });
  await navigation.getByRole('button', { name: 'العهد والإعارات', exact: true }).click();
  await window.getByRole('heading', { name: 'الإعارات والعهد', exact: true }).waitFor();
  await window.getByRole('button', { name: 'تسجيل إعارة', exact: true }).click();
  const dialog = window.getByRole('dialog', { name: 'تسجيل إعارة أو عهدة' });
  await dialog.getByLabel('ابحث باسم المادة أو رمزها').fill('TEST-PHASE-3');
  const select = dialog.getByLabel('المادة المتاحة للإعارة');
  await select.getByRole('option', { name: /TEST-PHASE-3/ }).waitFor({ state: 'attached' });
  const selected = await select.getByRole('option', { name: /TEST-PHASE-3/ }).getAttribute('value');
  assert.ok(selected);
  await select.selectOption(selected);
  await dialog.getByLabel('الكمية').fill('2');
  await dialog.getByLabel('اسم المستلم').fill(borrower);
  await dialog.getByLabel('الوجهة / القسم').fill('قسم اختباري');
  await dialog.getByRole('button', { name: 'تأكيد التسليم' }).click();
  await window.getByText('سُجلت الإعارة وحُجزت الكمية.').waitFor();
  let assets = await window.evaluate(() => window.api.custody.available('TEST-PHASE-3'));
  // The earlier split left six working units on this SKU, two now reserved.
  assert.equal(assets[0]?.available, 4);
  assert.equal(assets[0]?.total, 6);

  await window.reload();
  await window.getByText('قاعدة البيانات المحلية جاهزة').waitFor();
  await navigation.getByRole('button', { name: 'العهد والإعارات', exact: true }).click();
  await window.getByRole('row').filter({ hasText: borrower }).getByRole('button', { name: 'إرجاع', exact: true }).click();
  await window.getByLabel('حالة الوحدات المستردة').selectOption('working');
  await window.getByRole('button', { name: 'تأكيد الإرجاع' }).click();
  await window.getByText('سُجل إرجاع العهدة.').waitFor();
  await window.getByLabel('عرض', { exact: true }).selectOption('returned');
  await window.getByRole('row').filter({ hasText: borrower }).waitFor();

  assets = await window.evaluate(() => window.api.custody.available('TEST-PHASE-3'));
  assert.equal(assets[0]?.available, 6);
  await navigation.getByRole('button', { name: 'سجل العمليات', exact: true }).click();
  await window.getByRole('heading', { name: 'سجل التدقيق', exact: true }).waitFor();
  await window.getByLabel('نوع السجل').selectOption('loan');
  await window.getByRole('row').filter({hasText: name}).getByText('إرجاع عهدة', { exact: true }).waitFor();
  await window.getByRole('row').filter({hasText: name}).getByText('تسليم عهدة', { exact: true }).waitFor();
}

module.exports = { verifyCustodyWorkflow };
