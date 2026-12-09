import assert from 'node:assert/strict';
import { createWriteStream } from 'node:fs';
import { existsSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import test from 'node:test';
import { ZipFile as ZipWriter } from 'yazl';
import { createBackup, openWithPendingRestore, stageRestore } from '../electron/main/backups';
import { initializeDatabase } from '../electron/main/db';
import { getItemDetails, saveItem } from '../electron/main/item-workflows';
import { readMedia } from '../electron/main/media';
import { emptyItem, parseItemDraft } from '../shared/item-workflows';

const seed = (file: string) => readFileSync(join('resources', 'seed', file), 'utf8');
const seeds = {
  schema: seed('schema.sql'), searchMigration: seed('search-v1.sql'), loansAuditMigration: seed('loans-audit-v2.sql'),
  connectorCatalog: seed('connectors_42.json'), roomLayout: seed('room_layout.json'),
};
const photo = { kind: 'replace', dataUrl: 'data:image/webp;base64,UklGRjIAAABXRUJQVlA4ICYAAABwAQCdASoBAAEAAgA0JaACdAFAAAD+9FD1FFH//xaH9vP+DW0oAA==' } as const;

test('captures current WAL entries, media and local layout; restores on restart and keeps prior data', async t => {
  const parent = mkdtempSync(join(tmpdir(), 'al-amin-backup-'));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const dir = join(parent, 'data');
  const db = initializeDatabase(dir, seeds);
  const zip = join(parent, 'snapshot.zip');
  const layout = join(dir, 'config', 'room_layout.json');
  let first = '';
  let second = '';
  try {
    db.pragma('wal_autocheckpoint = 0');
    const original = saveItem(db, dir, parseItemDraft({ ...emptyItem, name: 'مادة في النسخة', photo }));
    first = original.id;
    assert.ok(existsSync(join(dir, 'inventory.db-wal')));
    assert.equal(readMedia(dir, original.imagePath), photo.dataUrl);
    writeFileSync(layout, '{"roomName":"مخطط وقت النسخ"}');
    await createBackup(db, dir, zip);

    const latest = saveItem(db, dir, parseItemDraft({ ...emptyItem, name: 'مادة بعد النسخ' }));
    second = latest.id;
    writeFileSync(layout, '{"roomName":"مخطط أحدث"}');
    await stageRestore(db, dir, zip);
    assert.ok(getItemDetails(db, second));
  } finally { db.close(); }
  const restored = openWithPendingRestore(dir, () => initializeDatabase(dir, seeds));
  try {
    assert.equal(getItemDetails(restored, first)?.name, 'مادة في النسخة');
    assert.equal(readMedia(dir, getItemDetails(restored, first)?.imagePath ?? null), photo.dataUrl);
    assert.equal(getItemDetails(restored, second), null);
    assert.equal(readFileSync(layout, 'utf8'), '{"roomName":"مخطط وقت النسخ"}');
  } finally { restored.close(); }
  const old = readdirSync(parent).find(name => name.startsWith('data.before-restore.'));
  assert.ok(old);
  const retained = initializeDatabase(join(parent, old), seeds);
  try { assert.equal(getItemDetails(retained, second)?.name, 'مادة بعد النسخ'); }
  finally { retained.close(); }
});

test('rejects unknown archives, path traversal, and backups written inside the data directory', async t => {
  const parent = mkdtempSync(join(tmpdir(), 'al-amin-reject-'));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const dir = join(parent, 'data');
  const db = initializeDatabase(dir, seeds);
  try {
    const item = saveItem(db, dir, parseItemDraft({ ...emptyItem, name: 'لا يعدّل' }));
    await assert.rejects(createBackup(db, dir, join(dir, 'not-allowed.zip')), /خارج/);

    const file = join(parent, 'bad.zip');
    const zip = new ZipWriter();
    const writing = pipeline(zip.outputStream, createWriteStream(file));
    zip.addBuffer(Buffer.from('{}'), 'manifest.json', { compress: false });
    zip.addBuffer(Buffer.from('{}'), 'xxxx/config.json', { compress: false });
    zip.addBuffer(Buffer.from('a'), 'inventory.db', { compress: false });
    zip.end();
    await writing;
    const blob = readFileSync(file);
    const old = Buffer.from('xxxx/config.json');
    const next = Buffer.from('../x/config.json');
    assert.equal(old.length, next.length);
    for (let cursor = blob.indexOf(old); cursor >= 0; cursor = blob.indexOf(old, cursor + next.length)) {
      next.copy(blob, cursor);
    }
    writeFileSync(file, blob);
    await assert.rejects(stageRestore(db, dir, file));
    assert.equal(existsSync(dir + '.restore-staged'), false);
    assert.equal(existsSync(join(parent, 'x')), false);
    assert.equal(getItemDetails(db, item.id)?.name, 'لا يعدّل');
  } finally { db.close(); }
});

test('prefers previous data when a restore is interrupted between directory moves', async t => {
  const parent = mkdtempSync(join(tmpdir(), 'al-amin-interrupted-'));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const dir = join(parent, 'data');
  const db = initializeDatabase(dir, seeds);
  const zip = join(parent, 'snapshot.zip');
  const record = saveItem(db, dir, parseItemDraft({ ...emptyItem, name: 'السجل السابق' }));
  try { await createBackup(db, dir, zip); await stageRestore(db, dir, zip); }
  finally { db.close(); }
  renameSync(dir, dir + '.restore-safety');
  const opened = openWithPendingRestore(dir, () => initializeDatabase(dir, seeds));
  try {
    assert.equal(getItemDetails(opened, record.id)?.name, 'السجل السابق');
    assert.ok(readdirSync(parent).some(name => name.startsWith('data.restore-interrupted.')));
  } finally { opened.close(); }
});

test('creates one automatic archive per local day and prunes only older automatic archives', async t => {
  const parent = mkdtempSync(join(tmpdir(), 'al-amin-daily-'));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const dir = join(parent, 'data');
  const db = initializeDatabase(dir, seeds);
  const { dailyBackupDirectory, makeDailyBackup } = await import('../electron/main/daily-backups');
  try {
    assert.equal(await makeDailyBackup(db, dir, new Date(2026, 11, 1, 9)), true);
    assert.equal(await makeDailyBackup(db, dir, new Date(2026, 11, 1, 20)), false);
    const dailyDir = dailyBackupDirectory(dir);
    writeFileSync(join(dailyDir, 'manual.zip'), 'do not prune');
    for (let day = 2; day <= 15; day++) {
      await makeDailyBackup(db, dir, new Date(2026, 11, day, 9));
    }
    const names = readdirSync(dailyDir);
    assert.equal(names.filter(name => /^Al-Amin-Daily-/.test(name)).length, 14);
    assert.ok(!names.includes('Al-Amin-Daily-2026-12-01.zip'));
    assert.ok(names.includes('Al-Amin-Daily-2026-12-15.zip'));
    assert.equal(readFileSync(join(dailyDir, 'manual.zip'), 'utf8'), 'do not prune');
  } finally { db.close(); }
});

test('restores previous data if opening the staged database fails', async t => {
  const parent = mkdtempSync(join(tmpdir(), 'al-amin-revert-'));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const dir = join(parent, 'data');
  const db = initializeDatabase(dir, seeds);
  const zip = join(parent, 'snapshot.zip');
  const record = saveItem(db, dir, parseItemDraft({ ...emptyItem, name: 'نسخة قبل محاولة الاستعادة' }));
  try { await createBackup(db, dir, zip); await stageRestore(db, dir, zip); }
  finally { db.close(); }
  // Simulate an interrupted write / disk corruption after validation.
  writeFileSync(join(dir + '.restore-staged', 'inventory.db'), 'corrupt');
  let wasReverted = false;
  const opened = openWithPendingRestore(dir, () => initializeDatabase(dir, seeds), () => { wasReverted = true; });
  try {
    assert.ok(wasReverted);
    assert.equal(getItemDetails(opened, record.id)?.name, 'نسخة قبل محاولة الاستعادة');
    assert.ok(readdirSync(parent).some(name => name.startsWith('data.restore-rejected.')));
  } finally { opened.close(); }
});

test('does not publish an export or stage a restore when final authorization is revoked', async t => {
  const parent = mkdtempSync(join(tmpdir(), 'al-amin-revoked-'));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const dir = join(parent, 'data');
  const db = initializeDatabase(dir, seeds);
  const zip = join(parent, 'snapshot.zip');
  const rejected = join(parent, 'rejected.zip');
  const revoke = () => { throw new Error('test authorization revoked'); };
  try {
    await assert.rejects(createBackup(db, dir, rejected, revoke), /revoked/);
    assert.equal(existsSync(rejected), false);
    await createBackup(db, dir, zip);
    await assert.rejects(stageRestore(db, dir, zip, revoke), /revoked/);
    assert.equal(existsSync(dir + '.restore-staged'), false);
  } finally { db.close(); }
});

for (const version of [2, 3]) test(`accepts an original version ${version} backup and upgrades it only at restart`, async t => {
  const parent = mkdtempSync(join(tmpdir(), `al-amin-v${version}-restore-`));
  t.after(() => rmSync(parent, { recursive: true, force: true }));
  const oldDir = join(parent, 'old');
  const currentDir = join(parent, 'current');
  const zip = join(parent, 'old.zip');
  const old = initializeDatabase(oldDir, seeds);
  try {
    old.exec('DROP TABLE loan_return_inspections;');
    if (version === 2) old.exec('DROP TABLE item_fault_details;');
    old.pragma(`user_version = ${version}`);
    old.prepare("INSERT INTO items (id, inventory_code, name, item_type, status, quantity) VALUES ('old','OLD','مادة سابقة','cable','faulty',1)").run();
    if (version === 3) old.prepare('INSERT INTO item_fault_details(item_id,description) VALUES (?,?)').run('old','عطل سابق');
    await createBackup(old, oldDir, zip);
  } finally { old.close(); }
  const current = initializeDatabase(currentDir, seeds);
  try {
    await stageRestore(current, currentDir, zip);
    assert.equal(getItemDetails(current, 'old'), null);
  } finally { current.close(); }
  const restored = openWithPendingRestore(currentDir, () => initializeDatabase(currentDir, seeds));
  try {
    assert.equal(restored.pragma('user_version', { simple: true }), 4);
    const item = getItemDetails(restored, 'old');
    assert.equal(item?.name, 'مادة سابقة');
    assert.equal(item?.faultDescription, version === 3 ? 'عطل سابق' : '');
  } finally { restored.close(); }
});
