import { locationQrText, readLocationQr } from '../shared/room';
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { initializeDatabase } from '../electron/main/db';
import { importRoom, readRoom, saveRoom } from '../electron/main/room';
import { listInventory } from '../electron/main/inventory';
import { defaultInventory } from '../shared/inventory';
import { parseApprovedLayout, parseRoomDraft } from '../shared/room';

const read = (file: string) => readFileSync(join('resources', 'seed', file), 'utf8');
const seeds = { schema: read('schema.sql'), searchMigration: read('search-v1.sql'),
  connectorCatalog: read('connectors_42.json'), roomLayout: read('room_layout.json') };

test('moves and resizes existing locations by ID without moving or archiving inventory', (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'warehouse-room-'));
  const db = initializeDatabase(temp, seeds);
  db.prepare("INSERT INTO users (id, full_name, username, password_hash, role) VALUES ('fixture-actor','مدير الفحص','test-admin','fixture-only','admin')").run();
  db.function('inventory_actor', () => 'fixture-actor');
  let current = db;
  t.after(() => { if (current.open) current.close(); rmSync(temp, { recursive: true, force: true }); });
  const old = readRoom(db);
  const unit = old.locations.find(row => row.id === 'sample_cabinet')!;
  db.prepare("INSERT INTO items (id, inventory_code, item_type, name, quantity, location_id) VALUES ('map-item','MAP-1','device','جهاز الفحص', 3, 'sample_cabinet_1')").run();
  const draft = { id: unit.id, name: 'خزانة مدققة', kind: 'floor', parentId: 'sample_room', type: 'cabinet_closed',
    footprint: { x: 82, y: 29, w: 160, h: 75, height: 1.8 } };
  const saved = saveRoom(db, draft);
  assert.equal(saved.id, unit.id);
  assert.deepEqual(saved.plan.locations.find(row => row.id === unit.id)?.footprint, draft.footprint);
  assert.equal(saved.plan.locations.find(row => row.id === unit.id)?.quantity, 3);
  assert.equal(saved.plan.locations.find(row => row.id === 'sample_room')?.quantity, 3);
  assert.equal(listInventory(db, { ...defaultInventory, locationId: 'sample_cabinet' }).rows[0]?.locationId, 'sample_cabinet_1');
  assert.equal(db.prepare<[], { user_id: string }>("SELECT user_id FROM audit_logs WHERE entity_type = 'location'").get()?.user_id, 'fixture-actor');
  assert.throws(() => saveRoom(db, { ...draft, footprint: { ...draft.footprint, x: 9999 } }), /داخل الغرفة/);
  assert.throws(() => saveRoom(db, { ...draft, parentId: 'sample_shelf_unit' }), /الموقع غير موجود/);
  assert.throws(() => saveRoom(db, { id: 'sample_room', name: 'صغير', kind: 'room',
    size: { widthMeters: 1, depthMeters: 1 } }), /الأبعاد الجديدة/);
  db.close();
  const reopened = initializeDatabase(temp, seeds);
  current = reopened;
  assert.equal(readRoom(reopened).locations.find(row => row.id === unit.id)?.name, 'خزانة مدققة');
});

test('imports local approved-editor format as a new room without writing imported item claims', (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'warehouse-room-import-'));
  const db = initializeDatabase(temp, seeds);
  db.function('inventory_actor', () => null);
  t.after(() => { db.close(); rmSync(temp, { recursive: true, force: true }); });
  const sample = { roomName: 'مختبر تخزين جديد', widthMeters: 5.6, depthMeters: 5,
    units: [{ name: 'خزانة اصطناعية', type: 'cabinet_glass', x: 420, y: 400, w: 140, h: 100,
      sublocations: [{ name: 'درج تجريبي', items: [{ name: 'لا تستورد هذه المادة' }] }] }] };
  const draft = parseApprovedLayout(sample);
  assert.equal(draft.units[0].children[0].type, 'drawer');
  assert.ok(Math.abs(draft.units[0].footprint.x - 420) < 1e-8);
  const initial = readRoom(db).locations.length;
  const result = importRoom(db, sample);
  const imported = result.plan.locations.find(loc => loc.parentId === result.id);
  assert.equal(result.plan.locations.length, initial + 3);
  assert.equal(result.plan.locations.find(loc => loc.parentId === imported?.id)?.type, 'drawer');
  assert.equal(db.prepare<[], { total: number }>('SELECT count(*) AS total FROM items').get()?.total, 0);
  assert.throws(() => importRoom(db, sample), /بهذا الاسم/);
  assert.equal(readRoom(db).locations.length, initial + 3);
  assert.throws(() => parseApprovedLayout({ ...sample, units: [{ ...sample.units[0], x: 421 }] }), /غير صالحة/);
  assert.throws(() => parseRoomDraft({ kind: 'floor', name: 'a', id: null, type: 'server_rack', parentId: 'room',
    footprint: { x: NaN, y: 0, w: 0, h: 30 } }), /غير صالحة/);
});

test('location QR tokens identify only a canonical local location', () => {
  assert.equal(readLocationQr(locationQrText('shelf-01')), 'shelf-01');
  assert.equal(readLocationQr('warehouse:location:%0A'), null);
  assert.equal(readLocationQr('warehouse:location:%'), null);
});
