import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { initializeDatabase } from '../electron/main/db';
import { createConnector, getItemDetails, saveItem } from '../electron/main/item-workflows';
import { readMedia, withMediaTransaction } from '../electron/main/media';
import { listInventory } from '../electron/main/inventory';
import { renderLabelDocument, renderLabelSvg } from '../electron/main/labels';
import { defaultInventory } from '../shared/inventory';
import { emptyItem, itemQrText, parseConnectorDraft, parseItemDraft, readItemQr } from '../shared/item-workflows';

const seed = (file: string) => readFileSync(join('resources', 'seed', file), 'utf8');
const seeds = {
  schema: seed('schema.sql'), searchMigration: seed('search-v1.sql'), loansAuditMigration: seed('loans-audit-v2.sql'),
  connectorCatalog: seed('connectors_42.json'), roomLayout: seed('room_layout.json'),
};
const photo = { kind: 'replace', dataUrl: 'data:image/webp;base64,UklGRjIAAABXRUJQVlA4ICYAAABwAQCdASoBAAEAAgA0JaACdAFAAAD+9FD1FFH//xaH9vP+DW0oAA==' } as const;

function fixture(t: { after: (fn: () => void) => void }) {
  const dir = mkdtempSync(join(tmpdir(), 'inventory-p3-'));
  const db = initializeDatabase(dir, seeds);
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  return { dir, db };
}

test('creates an item with split heads, searchable attributes, and local macro pictures', (t) => {
  const { db, dir } = fixture(t);
  const draft = parseItemDraft({
    ...emptyItem, name: 'محوّل شَاشة', itemType: 'adapter', quantity: 3, lengthMeters: 2,
    locationId: 'sample_cabinet_1', signalDirection: 'unidirectional', signalNote: 'USB-C → HDMI',
    photo, ends: [
      { connectorId: 'conn_usbc', side: 'A', gender: 'male', quantity: 1, photo },
      { connectorId: 'conn_hdmi', side: 'B', gender: 'female', quantity: 2, photo: { kind: 'keep' } },
    ],
  });
  const result = saveItem(db, dir, draft);
  assert.match(result.inventoryCode, /^IT-ADP-[0-9A-F]{8}$/);
  assert.equal(result.ends[1]?.quantity, 2);
  assert.equal(result.signalNote, 'USB-C → HDMI');
  assert.equal(readMedia(dir, result.imagePath), photo.dataUrl);
  assert.equal(readMedia(dir, result.ends[0]?.imagePath ?? null), photo.dataUrl);
  const found = listInventory(db, { ...defaultInventory, text: 'شاشه' });
  assert.equal(found.rows[0]?.id, result.id);
  assert.equal(found.rows[0]?.ends[1]?.quantity, 2);
});

test('updates real details, preserves existing photos and rejects a stale or duplicate change', (t) => {
  const { dir, db } = fixture(t);
  const original = saveItem(db, dir, parseItemDraft({
    ...emptyItem, name: 'محوّل', itemType: 'adapter', inventoryCode: 'IT-DEMO', photo,
  }));
  const change = parseItemDraft({
    ...emptyItem, id: original.id, revision: original.revision,
    name: 'محوّل عرض جديد', itemType: 'adapter', inventoryCode: 'IT-DEMO',
  });
  const result = saveItem(db, dir, change);
  assert.equal(result.imagePath, original.imagePath);
  assert.equal(result.name, 'محوّل عرض جديد');
  assert.notEqual(result.revision, original.revision);
  assert.throws(() => saveItem(db, dir, change), /تغيّرت/);
  assert.throws(() => saveItem(db, dir, parseItemDraft({
    ...emptyItem, name: 'مكرّر', inventoryCode: 'it-demo', photo,
  })), /رمز الجرد/);
  assert.deepEqual(readdirSync(join(dir, 'media', 'items')), [original.imagePath?.split('/').at(-1)]);
  assert.equal(getItemDetails(db, original.id)?.quantity, 1);
  saveItem(db, dir, { ...change, revision: result.revision, photo: { kind: 'remove' } });
  assert.equal(readMedia(dir, original.imagePath), null);
  assert.deepEqual(readdirSync(join(dir, 'media', 'items')), []);
});

test('adds custom connectors once, with gender flags, aliases and local media', (t) => {
  const { dir, db } = fixture(t);
  const draft = parseConnectorDraft({
    nameAr: 'رأس إضاءة استوديو', nameEn: 'Studio light head', category: 'power',
    aliases: 'قابس ضوء', hasMale: true, hasFemale: false, malePhoto: photo,
  });
  const result = createConnector(db, dir, draft);
  assert.equal(result.isCustom, true);
  assert.equal(readMedia(dir, result.maleImagePath), photo.dataUrl);
  assert.equal(result.hasFemale, false);
  assert.throws(() => createConnector(db, dir, draft), /يوجد/);
  assert.throws(() => createConnector(db, dir, { ...draft, nameAr: ' HDMI قياسي ' }), /يوجد/);
  assert.throws(() => saveItem(db, dir, parseItemDraft({
    ...emptyItem, name: 'كابل', ends: [
      { connectorId: result.id, gender: 'female', side: 'A', quantity: 1, photo: { kind: 'keep' } },
    ],
  })), /جنس الموصل/);
  assert.equal(readMedia(dir, '../inventory.db'), null);
});

test('rolls back files if the associated database work fails', (t) => {
  const { dir } = fixture(t);
  assert.throws(() => withMediaTransaction(dir, (store) => {
    store('items', photo, null);
    throw new Error('forced failure');
  }), /forced failure/);
  assert.deepEqual(readdirSync(join(dir, 'media', 'items')), []);
});

test('validates QR commands and emits an escaped thermal label', async (t) => {
  const { dir, db } = fixture(t);
  const item = saveItem(db, dir, parseItemDraft({ ...emptyItem, name: 'جهاز <عرض> & معدات' }));
  assert.equal(readItemQr(itemQrText(item.id)), item.id);
  assert.equal(readItemQr('https://invalid.example/'), null);
  const svg = await renderLabelSvg(item);
  assert.match(svg, /<svg/);
  const html = await renderLabelDocument(item, 'thermal', 2, null);
  assert.match(html, /52mm 31mm/);
  assert.match(html, /جهاز &lt;عرض&gt; &amp; معدات/);
  assert.equal((html.match(/class="label"/g) ?? []).length, 2);
});

test('upgrading a v2 inventory preserves records and adds exact connector choices and fault details', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'inventory-fault-migrate-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = initializeDatabase(dir, { ...seeds, connectorCatalog: JSON.stringify(
    JSON.parse(seeds.connectorCatalog).slice(0, 45),
  ) });
  db.prepare("INSERT INTO items (id, inventory_code, name, item_type, status, quantity, notes) VALUES ('old','OLD','مادة سابقة','cable','faulty',1,'ملاحظة مستقلة')").run();
  db.exec('DROP TABLE item_fault_details; PRAGMA user_version=2;');
  db.close();

  const upgraded = initializeDatabase(dir, seeds);
  try {
    assert.equal(upgraded.pragma('user_version', { simple: true }), 3);
    const original = getItemDetails(upgraded, 'old')!;
    assert.equal(original.notes, 'ملاحظة مستقلة');
    assert.equal(original.faultDescription, '');
    const updated = saveItem(upgraded, dir, parseItemDraft({
      ...original, faultDescription: '  اتصال متقطع بطرف الكابل  ', ends: [
        { connectorId: 'conn_iec_c13', side: 'A', gender: 'female', quantity: 1 },
        { connectorId: 'conn_iec_c14', side: 'B', gender: 'male', quantity: 1 },
      ],
    }));
    assert.equal(updated.faultDescription, 'اتصال متقطع بطرف الكابل');
    assert.equal(updated.ends[0]?.connectorId, 'conn_iec_c13');
    assert.throws(() => parseItemDraft({ ...emptyItem, name: 'مادة', faultDescription: 'a'.repeat(1201) }));
    assert.throws(() => saveItem(upgraded, dir, parseItemDraft({
      ...emptyItem, name: 'كابل غير مطابق', ends: [
        { connectorId: 'conn_iec_c13', side: 'A', gender: 'male', quantity: 1 },
      ],
    })), /جنس الموصل/);
  } finally { upgraded.close(); }

  const reopened = initializeDatabase(dir, seeds);
  try { assert.equal(getItemDetails(reopened, 'old')?.faultDescription, 'اتصال متقطع بطرف الكابل'); }
  finally { reopened.close(); }
});
