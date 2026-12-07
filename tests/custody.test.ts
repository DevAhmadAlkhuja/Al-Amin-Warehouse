import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { initializeDatabase } from '../electron/main/db';
import { checkoutAsset, listAudit, listAvailableAssets, listLoans, returnAsset } from '../electron/main/custody';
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
  const db = initializeDatabase(dir,seeds);
  db.function('inventory_actor',() => null);
  db.exec(seed('loans-audit-v2.sql'));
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
  assert.throws(() => returnAsset(db,{id:loan.id,condition:'faulty'}), /سابقاً/);
  assert.throws(() => db.prepare('UPDATE loans SET returned_at=NULL WHERE id=?').run(loan.id), /مرة واحدة/);
});

test('bad return flags batch for review and emits atomic audit entries with limited details', (t) => {
  const db = fixture(t);
  const loan = checkoutAsset(db,create('demo-asset',1));
  assert.equal(returnAsset(db,{id:loan.id,condition:'faulty'}).returnCondition,'faulty');
  assert.deepEqual(db.prepare("SELECT status,quantity FROM items WHERE id='demo-asset'").get(),{status:'needs_check',quantity:3});
  assert.equal(listAvailableAssets(db,'').length,0);
  assert.throws(() => checkoutAsset(db,create()), /فحص المادة/);
  const audit = listAudit(db,{offset:0,entity:'all'});
  assert.deepEqual(audit.records.map(x => x.action),['update','return','checkout','create']);
  const onlyLoans = listAudit(db,{offset:0,entity:'loan'});
  assert.deepEqual(onlyLoans.records[0]?.details,{quantity:1,returnCondition:'faulty'});
  assert.equal(onlyLoans.records[0]?.entityLabel,'شَاشة تجريبية');
  assert.ok(!JSON.stringify(onlyLoans).includes('مستلم تجريبي'));
});

test('filters and bounds IPC data, rejecting invalid dates and empty borrowers', (t) => {
  const draft = create();
  assert.throws(() => parseCheckout({...draft,expectedReturn:'2026-02-29'}), /غير صالحة/);
  assert.throws(() => parseCheckout({...draft,quantity:1.45}), /غير صالحة/);
  assert.throws(() => parseCheckout({...draft,borrowerName:'  '}), /غير صالحة/);
  assert.throws(() => parseReturn({id:'demo-asset',condition:'unknown'}), /غير صالحة/);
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
    assert.equal(migrated.pragma('user_version',{simple:true}),3);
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
