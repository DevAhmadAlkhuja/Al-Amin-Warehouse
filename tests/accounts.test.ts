import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { initializeDatabase } from '../electron/main/db';
import { changeArchive, localAccounts } from '../electron/main/accounts';

const seed = (file: string) => readFileSync(join('resources', 'seed', file), 'utf8');
test('creates only one local first-run admin, protects writes, and stores salted password verifiers', () => {
  const temp = mkdtempSync(join(tmpdir(), 'warehouse-accounts-'));
  const db = initializeDatabase(temp, { schema: seed('schema.sql'), searchMigration: seed('search-v1.sql'),
    connectorCatalog: seed('connectors_42.json'), roomLayout: seed('room_layout.json'),
    loansAuditMigration: seed('loans-audit-v2.sql') });
  try {
    const accounts = localAccounts(db);
    const secret = 'fixture-password-only';
    const manager = { name: 'مدير اختبار', username: 'admin-fixture', password: secret };
    assert.deepEqual(accounts.state(), { firstRun: true, user: null });
    assert.throws(() => accounts.requireRole(), /سجّل/);
    const admin = accounts.setup(manager).user!;
    assert.equal(admin.role, 'admin');
    assert.throws(() => accounts.setup(manager), /مسبقاً/);
    const person = accounts.create({ name: 'حساب مشاهد', username: 'viewer-fixture', password: secret, role: 'viewer' });
    const hashes = db.prepare('SELECT password_hash AS hash FROM users').all() as { hash: string }[];
    assert.equal(new Set(hashes.map(x => x.hash)).size, 2);
    assert.ok(hashes.every(x => x.hash.startsWith('scrypt1$') && !x.hash.includes(secret)));
    db.prepare(`INSERT INTO items (id,inventory_code,name,item_type,status,location_id)
      VALUES ('fixture-by-admin','CODE-A','مادة اختبار','device','working','sample_cabinet')`).run();
    const actor = db.prepare("SELECT user_id AS id FROM audit_logs WHERE entity_id='fixture-by-admin'").get();
    assert.deepEqual(actor, { id: admin.id });
    assert.throws(() => changeArchive(db, 'fixture-by-admin', 'delete'), /مؤرشفة/);
    assert.equal(changeArchive(db, 'fixture-by-admin', 'archive'), true);
    assert.equal(changeArchive(db, 'fixture-by-admin', 'restore'), true);
    assert.equal(changeArchive(db, 'fixture-by-admin', 'archive'), true);
    assert.equal(changeArchive(db, 'fixture-by-admin', 'delete'), true);
    accounts.signOut();
    assert.equal(accounts.signIn({ username: person.username, password: secret }).user?.role, 'viewer');
    assert.throws(() => accounts.requireRole('admin','technician'), /صلاحيات/);
    accounts.signOut();
    accounts.signIn(manager);
    accounts.setActive(person.id, false);
    assert.throws(() => accounts.setActive(admin.id, false), /حسابك الحالي/);
    accounts.signOut();
    assert.throws(() => accounts.signIn({ username: person.username, password: secret }), /غير صحيحة/);
  } finally { db.close(); rmSync(temp, { recursive: true, force: true }); }
});
