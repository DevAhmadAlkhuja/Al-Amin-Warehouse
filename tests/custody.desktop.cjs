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

  const firstBorrower = 'مرتجع اختبار العطل';
  const secondBorrower = 'عهدة اختبار ما زالت مفتوحة';
  const pair = await window.evaluate(async ([id, firstBorrower, secondBorrower]) => {
    const draft = { itemId: id, quantity: 1, destination: 'قسم اختباري', notes: '', expectedReturn: null };
    return [
      await window.api.custody.checkout({ ...draft, borrowerName: firstBorrower }),
      await window.api.custody.checkout({ ...draft, borrowerName: secondBorrower }),
    ];
  }, [selected, firstBorrower, secondBorrower]);
  await navigation.getByRole('button', { name: 'العهد والإعارات', exact: true }).click();
  await window.getByLabel('عرض', { exact: true }).selectOption('active');
  await window.getByRole('row').filter({ hasText: firstBorrower }).getByRole('button', { name: 'إرجاع', exact: true }).click();
  const returnDialog = window.getByRole('dialog', { name: 'إرجاع العهدة' });
  await returnDialog.getByLabel('حالة الوحدات المستردة').selectOption('faulty');
  assert.equal(await returnDialog.getByRole('button', { name: 'تأكيد الإرجاع' }).isEnabled(), false);
  const marker = 'اختبار انقطاع الإشارة عند الإرجاع';
  await returnDialog.getByLabel('وصف العطل أو سبب الفحص').fill(marker);
  await returnDialog.getByRole('button', { name: 'تأكيد الإرجاع' }).click();
  await window.getByRole('status').getByText('سُجل الإرجاع وعُزلت القطعة من دون تغيير حالة البقية.').waitFor();
  await window.reload();
  await window.getByText('قاعدة البيانات المحلية جاهزة').waitFor();
  await navigation.getByRole('button', { name: 'العهد والإعارات', exact: true }).click();
  await window.getByRole('row').filter({ hasText: secondBorrower }).waitFor();
  await window.getByLabel('عرض', { exact: true }).selectOption('returned');
  const returnedRow = window.getByRole('row').filter({ hasText: firstBorrower });
  await returnedRow.getByText('وصف الاستلام', { exact: true }).click();
  await returnedRow.getByText(marker, { exact: true }).waitFor();

  const outcome = await window.evaluate(async ([first, second, name]) => ({
    active: (await window.api.custody.list({ offset: 0, status: 'active' })).records.find(x => x.id === second),
    returned: (await window.api.custody.list({ offset: 0, status: 'returned' })).records.find(x => x.id === first),
    available: (await window.api.custody.available('TEST-PHASE-3'))[0],
    report: await window.api.reports.previewInventory({ text: name, includeFaultDescriptions: true }),
    audit: (await window.api.audit.list({ offset: 0, entity: 'loan' })).records.find(x => x.action === 'return_inspection'),
  }), [pair[0].id, pair[1].id, name]);
  assert.equal(outcome.active.itemId, selected);
  assert.equal(outcome.returned.itemId, selected);
  assert.equal(outcome.available.total, 5);
  assert.equal(outcome.available.available, 4);
  assert.equal(outcome.report.totalQuantity, 7);
  assert.equal(outcome.report.rows.find(x => x.code === outcome.returned.returnItemCode)?.faultDescription, marker);
  assert.equal(outcome.audit.details.returnedItemCode, outcome.returned.returnItemCode);
}

module.exports = { verifyCustodyWorkflow };
