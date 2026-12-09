import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { initializeDatabase } from '../electron/main/db';
import { checkoutAsset, listAudit, listAvailableAssets, listLoans, returnAsset } from '../electron/main/custody';
import { getItemDetails } from '../electron/main/item-workflows';
import { readInventoryReport } from '../electron/main/report-data';
import { renderReportDocument } from '../electron/main/report-document';
import { buildReportWorkbook } from '../electron/main/report-workbook';
import { parseReportFilters } from '../shared/reports';
import { parseAuditRequest, parseCheckout, parseLoanRequest, parseReturn } from '../shared/custody';

const seed = (file: string) => readFileSync(join('resources','seed',file),'utf8');
const seeds = {
  schema: seed('schema.sql'), searchMigration: seed('search-v1.sql'),
  connectorCatalog: seed('connectors_42.json'), roomLayout: seed('room_layout.json'),
};
const create = (itemId = 'demo-asset', quantity = 2) => parseCheckout({
  itemId, quantity, borrowerName: 'مستلم تجريبي', destination: 'قسم تجريبي', notes: 'بيانات اختبار', expectedReturn: null,
});
function fixture(t: { after: (fn: () => void) => void }) {
  const dir = mkdtempSync(join(tmpdir(),'inventory-custody-'));
  const db = initializeDatabase(dir,{...seeds,loansAuditMigration:seed('loans-audit-v2.sql')});
  db.function('inventory_actor',() => null);
  db.prepare("INSERT INTO items(id,inventory_code,name,item_type,quantity) VALUES(?,?,?,'device',?)")
    .run('demo-asset','IT-A1','شَاشة تجريبية',3);
  t.after(() => { db.close(); rmSync(dir,{recursive:true,force:true}); });
  return db;
}

test('reserves only available stock, rejects oversubscription and guards destructive edits', (t) => {
  const db = fixture(t);
  const initial = listAvailableAssets(db,'شاشه');
  assert.equal(initial[0]?.available,3);
  const loan = checkoutAsset(db,create());
  assert.equal(loan.returnedAt,null);
  assert.equal(loan.expectedReturn,null);
  assert.equal(listAvailableAssets(db,'it-a1')[0]?.available,1);
  assert.equal(listAvailableAssets(db,'it-a1')[0]?.total,3);
  assert.throws(() => checkoutAsset(db,create()), /أكبر من المتاح/);
  assert.throws(() => db.prepare("INSERT INTO loans(id,item_id,quantity,borrower_name,destination) VALUES('invalid','demo-asset',2,'x','y')").run(), /أكبر من المتاح/);
  assert.throws(() => db.prepare("UPDATE items SET quantity=1 WHERE id='demo-asset'").run(), /الوحدات المعارة/);
  assert.throws(() => db.prepare("UPDATE items SET is_archived=1 WHERE id='demo-asset'").run(), /أرشفة المادة/);
  const returned = returnAsset(db,{id:loan.id,condition:'working'});
  assert.equal(returned.returnCondition,'working');
  assert.equal(listLoans(db,{offset:0,status:'active'}).records.length,0);
  assert.equal(listLoans(db,{offset:0,status:'returned'}).records[0]?.id,loan.id);
  assert.equal(listAvailableAssets(db,'')[0]?.available,3);
  assert.throws(() => returnAsset(db,{id:loan.id,condition:'faulty',faultDescription:'طرف مكسور'}), /سابقاً/);
  assert.throws(() => db.prepare('UPDATE loans SET returned_at=NULL WHERE id=?').run(loan.id), /مرة واحدة/);
});

test('ambiguous multi-unit return keeps the batch under inspection and the note on the loan', (t) => {
  const db = fixture(t);
  const loan = checkoutAsset(db,create('demo-asset',2));
  const result = returnAsset(db,{id:loan.id,condition:'faulty',faultDescription:'طرف مكسور'});
  assert.equal(result.returnCondition,'faulty');
  assert.equal(result.returnItemCode,null);
  assert.equal(result.returnFaultDescription,'طرف مكسور');
  assert.deepEqual(db.prepare("SELECT status,quantity FROM items WHERE id='demo-asset'").get(),{status:'needs_check',quantity:3});
  assert.equal(getItemDetails(db,'demo-asset')?.faultDescription,'');
  assert.equal(listAvailableAssets(db,'').length,0);
  assert.throws(() => checkoutAsset(db,create()), /فحص المادة/);
  const audit = listAudit(db,{offset:0,entity:'all'});
  assert.deepEqual(audit.records.map(x => x.action),['return_inspection','update','return','checkout','create']);
  const onlyLoans = listAudit(db,{offset:0,entity:'loan'});
  assert.deepEqual(onlyLoans.records[0]?.details,{quantity:2,returnCondition:'faulty'});
  assert.equal(onlyLoans.records[0]?.entityLabel,'شَاشة تجريبية');
  assert.ok(!JSON.stringify(onlyLoans).includes('مستلم تجريبي'));
  assert.ok(!JSON.stringify(onlyLoans).includes('طرف مكسور'));
});

test('filters and bounds IPC data, rejecting invalid dates and empty borrowers', (t) => {
  const draft = create();
  assert.throws(() => parseCheckout({...draft,expectedReturn:'2026-02-29'}), /غير صالحة/);
  assert.throws(() => parseCheckout({...draft,quantity:1.45}), /غير صالحة/);
  assert.throws(() => parseCheckout({...draft,borrowerName:'  '}), /غير صالحة/);
  assert.throws(() => parseReturn({id:'demo-asset',condition:'unknown'}), /غير صالحة/);
  assert.throws(() => parseReturn({id:'demo-asset',condition:'faulty',faultDescription:'   '}), /غير صالحة/);
  assert.throws(() => parseReturn({id:'demo-asset',condition:'needs_check',faultDescription:'x'.repeat(1201)}), /غير صالحة/);
  assert.deepEqual(parseReturn({id:'demo-asset',condition:'faulty',faultDescription:' طرف مكسور  '}),
    {id:'demo-asset',condition:'faulty',faultDescription:'طرف مكسور'});
  assert.throws(() => parseAuditRequest({offset:0,entity:'loan OR 1'}), /غير صالحة/);
  assert.throws(() => parseLoanRequest({offset:-1,status:'all'}), /غير صالحة/);
  const db = fixture(t);
  assert.throws(() => checkoutAsset(db,{...draft,expectedReturn:'2020-01-01'}), /يسبق تاريخ التسليم/);
});

test('v2 upgrades an existing v1 database without changing its items or creating retrospective audit entries', (t) => {
  const dir = mkdtempSync(join(tmpdir(),'inventory-custody-upgrade-'));
  t.after(() => rmSync(dir,{recursive:true,force:true}));
  const old = initializeDatabase(dir,seeds);
  old.prepare("INSERT INTO items(id,inventory_code,name,item_type,quantity) VALUES('demo-asset','IT-A1','شاشة قديمة','device',2)").run();
  assert.equal(old.pragma('user_version',{simple:true}),1);
  old.close();
  const currentSeeds = { ...seeds,loansAuditMigration:seed('loans-audit-v2.sql') };
  const migrated = initializeDatabase(dir,currentSeeds);
  try {
    migrated.function('inventory_actor',() => null);
    assert.equal(migrated.pragma('user_version',{simple:true}),4);
    assert.equal(listAvailableAssets(migrated,'')[0]?.total,2);
    assert.equal(listAudit(migrated,{offset:0,entity:'all'}).records.length,0);
    checkoutAsset(migrated,create('demo-asset',1));
  } finally { migrated.close(); }
  const reopened = initializeDatabase(dir,currentSeeds);
  try {
    assert.equal(listAvailableAssets(reopened,'')[0]?.available,1);
    assert.equal(listAudit(reopened,{offset:0,entity:'loan'}).records[0]?.action,'checkout');
    assert.equal(listLoans(reopened,{offset:0,status:'active'}).records[0]?.quantity,1);
  } finally { reopened.close(); }
});

test('checkout and return attribute the event to the current signed-in operator', (t) => {
  const db = fixture(t);
  const operator = db.prepare("INSERT INTO users(id,full_name,username,password_hash,role) VALUES(?,?,?,'fixture','admin')");
  operator.run('issuer','مسلّم الاختبار','issuer');
  operator.run('receiver','مستلم الإرجاع','receiver');
  let actor = 'issuer';
  db.function('inventory_actor',() => actor);
  const loan = checkoutAsset(db,create());
  actor = 'receiver';
  returnAsset(db,{id:loan.id,condition:'working'});
  const audit = listAudit(db,{offset:0,entity:'loan'});
  assert.deepEqual(audit.records.map(x => [x.action,x.actorName]), [
    ['return','مستلم الإرجاع'], ['checkout','مسلّم الاختبار'],
  ]);
  assert.deepEqual(db.prepare('SELECT created_by FROM loans WHERE id=?').get(loan.id),{created_by:'issuer'});
});

test('one faulty unit returns into quarantine; other loans, original QR and totals remain', (t) => {
  const db = fixture(t);
  db.prepare("UPDATE items SET quantity=5 WHERE id='demo-asset'").run();
  const first = checkoutAsset(db,create('demo-asset',1));
  const second = checkoutAsset(db,create('demo-asset',1));
  const request = parseReturn({id:first.id,condition:'faulty',faultDescription:'  خلل في المدخل  '});
  const result = returnAsset(db,request);
  assert.equal(result.itemId,'demo-asset');
  assert.equal(result.inventoryCode,'IT-A1');
  assert.ok(result.returnItemCode && result.returnItemCode !== 'IT-A1');
  assert.equal(result.returnFaultDescription,'خلل في المدخل');
  const source = getItemDetails(db,'demo-asset')!;
  assert.equal(source.inventoryCode,'IT-A1');
  assert.equal(source.status,'working');
  assert.equal(source.quantity,4);
  assert.equal(source.faultDescription,'');
  assert.equal(listAvailableAssets(db,'')[0]?.available,3);
  assert.equal(listLoans(db,{offset:0,status:'active'}).records[0]?.id,second.id);
  assert.equal(listLoans(db,{offset:0,status:'returned'}).records[0]?.returnFaultDescription,'خلل في المدخل');
  const audit = listAudit(db,{offset:0,entity:'loan'}).records;
  assert.equal(audit[0]?.entityId,first.id);
  assert.equal(audit[0]?.action,'return_inspection');
  assert.equal(audit[0]?.details?.returnedItemCode,result.returnItemCode);
  assert.equal(typeof audit[0]?.details?.returnedItemId,'string');
  assert.equal(audit[1]?.action,'return');
  assert.throws(() => returnAsset(db,request), /سابقاً/);
  assert.equal(listAvailableAssets(db,'')[0]?.total,4);

  const defaultReport = readInventoryReport(db,parseReportFilters({}));
  assert.equal(defaultReport.totalQuantity,5);
  assert.deepEqual(defaultReport.byStatus,{working:4,needs_check:0,faulty:1});
  assert.doesNotMatch(renderReportDocument(defaultReport,{logoUrl:null,fontUrl:null},''),/خلل في المدخل/);
  const report = readInventoryReport(db,parseReportFilters({includeFaultDescriptions:true,sort:'code'}));
  const faulty = report.rows.find(row => row.code === result.returnItemCode);
  assert.equal(faulty?.quantity,1);
  assert.equal(faulty?.faultDescription,'خلل في المدخل');
  assert.match(renderReportDocument(report,{logoUrl:null,fontUrl:null},''),/خلل في المدخل/);
  const workbook = buildReportWorkbook(report);
  assert.equal(workbook.getWorksheet('الملخص')?.getCell('B5').result,5);
  assert.equal(workbook.getWorksheet('الجرد')?.getCell('L'+(report.rows.indexOf(faulty!)+2)).value,'خلل في المدخل');
});

test('a single registered unit keeps its code and an already held batch is not released', (t) => {
  const db = fixture(t);
  db.prepare("UPDATE items SET quantity=1 WHERE id='demo-asset'").run();
  const lone = checkoutAsset(db,create('demo-asset',1));
  const returned = returnAsset(db,{id:lone.id,condition:'needs_check',faultDescription:'تلف الغطاء'});
  assert.equal(returned.returnItemCode,'IT-A1');
  assert.deepEqual(db.prepare("SELECT status,quantity FROM items WHERE id='demo-asset'").get(),{status:'needs_check',quantity:1});
  assert.equal(getItemDetails(db,'demo-asset')?.faultDescription,'تلف الغطاء');

  db.prepare("INSERT INTO items(id,inventory_code,name,item_type,quantity) VALUES('batch','TEST-BATCH','دفعة أخرى','device',3)").run();
  const loan = checkoutAsset(db,create('batch',1));
  db.prepare("UPDATE items SET status='needs_check' WHERE id='batch'").run();
  const stillHeld = returnAsset(db,{id:loan.id,condition:'faulty',faultDescription:'أحد الموصلات لا يعمل'});
  assert.equal(stillHeld.returnItemCode,null);
  assert.equal(stillHeld.returnFaultDescription,'أحد الموصلات لا يعمل');
  assert.equal(getItemDetails(db,'batch')?.quantity,3);
  assert.equal(getItemDetails(db,'batch')?.status,'needs_check');
  assert.equal(listAvailableAssets(db,'').length,0);
});

test('if saving the return inspection fails, loan, split and audit all roll back', (t) => {
  const db = fixture(t);
  const loan = checkoutAsset(db,create('demo-asset',1));
  const original = getItemDetails(db,'demo-asset');
  const before = listAudit(db,{offset:0,entity:'all'});
  db.exec("CREATE TRIGGER stop_inspection BEFORE INSERT ON loan_return_inspections BEGIN SELECT RAISE(ABORT, 'fixture inspection failure'); END");
  assert.throws(() => returnAsset(db,{id:loan.id,condition:'faulty',faultDescription:'عطل اختباري'}),/fixture inspection failure/);
  assert.deepEqual(getItemDetails(db,'demo-asset'),original);
  assert.equal(listLoans(db,{offset:0,status:'active'}).records[0]?.id,loan.id);
  assert.equal(listLoans(db,{offset:0,status:'returned'}).records.length,0);
  assert.equal(db.prepare('SELECT count(*) FROM items').pluck().get(),1);
  assert.deepEqual(listAudit(db,{offset:0,entity:'all'}),before);
});
