import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import Database from 'better-sqlite3';
import { initializeDatabase, type Seeds } from '../electron/main/db';
import { getStatus, searchConnectors, searchItems } from '../electron/main/queries';
import { normalizeArabic, toFtsQuery } from '../src/utils/arabicNormalize';

const seedFile = (name: string) => readFileSync(join('resources', 'seed', name), 'utf8');
const seeds: Seeds = {
  schema: seedFile('schema.sql'),
  searchMigration: seedFile('search-v1.sql'),
  connectorCatalog: seedFile('connectors_42.json'),
  roomLayout: seedFile('room_layout.json'),
};

const count = (db: Database.Database, table: string) =>
  db.prepare(`SELECT count(*) FROM ${table}`).pluck().get();

test('normalizes Arabic variants, marks, tatweel, digits and whitespace', () => {
  assert.equal(normalizeArabic('  إِضَـاءَة  عَلَى  ١٢ / ۳۴  USB‑C '), 'اضاءه علي 12 / 34 usb‐c');
  assert.equal(toFtsQuery('USB-C ٢م'), '"usb"* AND "c"* AND "2م"*');
  assert.equal(toFtsQuery('"*:( )‏'), null);
});

test('initializes the exact schema, all catalog records and the bundled layout once', (context) => {
  const dir = mkdtempSync(join(tmpdir(), 'inventory-db-'));
  context.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = initializeDatabase(dir, seeds);
  try {
    assert.equal(db.pragma('journal_mode', { simple: true }), 'wal');
    assert.equal(db.pragma('foreign_keys', { simple: true }), 1);
    assert.deepEqual(getStatus(db), {
      database: 'ready', journalMode: 'wal', fullTextSearch: true,
      counts: { items: 0, connectors: 45, locations: 18 },
    });
    assert.ok(searchConnectors(db, 'ميكي', 20).some((entry) => entry.id === 'conn_c5'));
    assert.ok(searchConnectors(db, 'اصفر', 20).some((entry) => entry.id === 'conn_rca'));
    assert.ok(searchConnectors(db, 'طابعة', 20).some((entry) => entry.id === 'conn_usbb'));
    assert.ok(searchConnectors(db, 'سماعه', 20).some((entry) => entry.id === 'conn_aux35'));
    db.prepare("UPDATE connectors SET aliases_text = 'بديل محلي' WHERE id = 'conn_c5'").run();
  } finally {
    db.close();
  }
  const layout = join(dir, 'config', 'room_layout.json');
  assert.equal(readFileSync(layout, 'utf8'), seeds.roomLayout);
  writeFileSync(layout, '{"roomName":"تعديل محلي"}');
  const reopened = initializeDatabase(dir, seeds);
  try {
    assert.equal(count(reopened, 'connectors'), 45);
    assert.equal(count(reopened, 'locations'), 18);
    assert.equal(searchConnectors(reopened, 'بديل محلي', 20)[0]?.id, 'conn_c5');
    assert.equal(readFileSync(layout, 'utf8'), '{"roomName":"تعديل محلي"}');
  } finally {
    reopened.close();
  }
});

test('updates FTS on item changes, aliases, endpoint moves, archives and deletes', (context) => {
  const dir = mkdtempSync(join(tmpdir(), 'inventory-fts-'));
  const db = initializeDatabase(dir, seeds);
  context.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  const insert = db.prepare('INSERT INTO items (id, inventory_code, item_type, name, notes) VALUES (?, ?, ?, ?, ?)');
  insert.run('one', 'IT-C-١٢', 'cable', 'كَابِـل إضاءة', 'طول ٢ متر');
  insert.run('two', 'IT-D-23', 'device', 'جهاز مكتبي', '');
  const ids = (query: string) => searchItems(db, query, 20).map((item) => item.id);
  assert.deepEqual(ids('اضاءه متر'), ['one']);
  assert.deepEqual(ids('it-c-12'), ['one']);
  const attach = db.prepare('INSERT INTO item_connectors (id, item_id, connector_id, gender, side, end_quantity) VALUES (?, ?, ?, ?, ?, ?)');
  attach.run('head', 'one', 'conn_usbb', 'male', 'A', 2);
  assert.deepEqual(ids('طابعه'), ['one']);
  db.prepare("UPDATE item_connectors SET item_id = 'two' WHERE id = 'head'").run();
  assert.deepEqual(ids('طابعه'), ['two']);
  db.prepare("UPDATE connectors SET aliases_text = 'موصل مربع فقط' WHERE id = 'conn_usbb'").run();
  assert.deepEqual(ids('طابعه'), []);
  assert.deepEqual(ids('مربع'), ['two']);
  db.prepare("UPDATE items SET is_archived = 1 WHERE id = 'two'").run();
  assert.deepEqual(ids('مربع'), []);
  db.prepare("UPDATE items SET is_archived = 0 WHERE id = 'two'").run();
  assert.deepEqual(ids('مربع'), ['two']);
  db.prepare("DELETE FROM item_connectors WHERE id = 'head'").run();
  assert.deepEqual(ids('مربع'), []);
  db.prepare("UPDATE items SET name = 'وصلة جديدة' WHERE id = 'one'").run();
  assert.deepEqual(ids('اضاءه'), []);
  assert.deepEqual(ids('وصله'), ['one']);
  db.prepare("DELETE FROM items WHERE id = 'one'").run();
  assert.deepEqual(ids('وصله'), []);
  assert.deepEqual(ids('"*'), []);
  assert.equal(count(db, 'items_fts'), 1);
});

test('backfills existing inventory without duplicating FTS records', (context) => {
  const dir = mkdtempSync(join(tmpdir(), 'inventory-existing-'));
  const dbPath = join(dir, 'inventory.db');
  const existing = new Database(dbPath);
  existing.exec(seeds.schema);
  existing.prepare("INSERT INTO items(id, inventory_code, item_type, name) VALUES ('old', 'OLD-1', 'device', 'شَاشَة')").run();
  existing.prepare("INSERT INTO items_fts (item_id, normalized_name) VALUES ('old', 'old format'), ('old', 'duplicate')").run();
  existing.close();

  const db = initializeDatabase(dir, seeds);
  context.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  assert.equal(searchItems(db, 'شاشه', 10)[0]?.id, 'old');
  assert.equal(count(db, 'items_fts'), 1);
});

test('keeps the FTS index consistent when an inventory code is replaced or rolled back', (context) => {
  const dir = mkdtempSync(join(tmpdir(), 'inventory-replace-'));
  const db = initializeDatabase(dir, seeds);
  context.after(() => {
    db.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  const replace = db.prepare("INSERT OR REPLACE INTO items(id, inventory_code, item_type, name) VALUES (?, 'R-1', 'device', ?)");
  replace.run('old', 'شاشة');
  replace.run('new', 'حاسوب');
  assert.equal(count(db, 'items_fts'), 1);
  assert.throws(() => db.transaction(() => {
    replace.run('rolled-back', 'طابعة');
    throw new Error('Cancel inventory change');
  })(), /Cancel inventory change/);
  assert.equal(searchItems(db, 'حاسوب', 10)[0]?.id, 'new');
  assert.deepEqual(searchItems(db, 'طابعه', 10), []);
  assert.equal(count(db, 'items_fts'), 1);
});
