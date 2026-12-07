import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { initializeDatabase } from '../electron/main/db';
import { listInventory, listLocations, readOverview } from '../electron/main/inventory';
import { readBranding, saveLogoPng } from '../electron/main/branding';
import { parseInventoryRequest } from '../shared/inventory';

const seed = (file: string) => readFileSync(join('resources', 'seed', file), 'utf8');
const seeds = {
  schema: seed('schema.sql'), searchMigration: seed('search-v1.sql'),
  connectorCatalog: seed('connectors_42.json'), roomLayout: seed('room_layout.json'),
};
const usb = { id: 'conn_usbc', gender: 'male' } as const;
const hdmi = { id: 'conn_hdmi', gender: 'male' } as const;

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'inventory-phase2-'));
  const db = initializeDatabase(dir, seeds);
  const items = db.prepare(`
    INSERT INTO items (id, inventory_code, item_type, name, status, quantity, length_m,
      location_id, signal_direction, signal_note, is_archived)
    VALUES (?, ?, 'cable', ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const addItem = (id: string, length: number | null, status: string, location: string, archived = 0) =>
    items.run(id, id, 'كابِل شَاشة', status, 2, length, location, 'unidirectional', 'USB-C → HDMI', archived);
  addItem('forward', 2, 'working', 'sample_cabinet_1');
  addItem('reverse', 3, 'working', 'sample_cabinet_2');
  addItem('same-side', 3, 'working', 'sample_cabinet_1');
  addItem('short', 1, 'working', 'sample_cabinet_1');
  addItem('faulty', 3, 'faulty', 'sample_cabinet_1');
  addItem('other-room', 3, 'working', 'sample_drawers_1');
  addItem('unknown', null, 'working', 'sample_cabinet_1');
  addItem('archived', 3, 'working', 'sample_cabinet_1', 1);
  addItem('needs-check', 3, 'needs_check', 'sample_cabinet_1');
  const end = db.prepare(`
    INSERT INTO item_connectors (id, item_id, connector_id, gender, side, end_quantity)
    VALUES (?, ?, ?, ?, ?, ?)
  `);
  for (const id of ['forward','same-side','short','faulty','other-room','unknown','archived','needs-check']) {
    end.run(id+'a', id, usb.id, usb.gender, 'A', 1);
    end.run(id+'b', id, hdmi.id, hdmi.gender, id === 'same-side' ? 'A' : 'B', 2);
  }
  end.run('reverse-a', 'reverse', hdmi.id, hdmi.gender, 'A', 1);
  end.run('reverse-b', 'reverse', usb.id, usb.gender, 'B', 1);
  return { db, close: () => { db.close(); rmSync(dir, { recursive: true, force: true }); } };
}

test('pairs endpoints in either order and combines text, length, status and descendant locations', (t) => {
  const { db, close } = fixture();
  t.after(close);
  const result = listInventory(db, parseInventoryRequest({
    mode: 'both', a: usb, b: hdmi, text: 'شاشه', minimumLength: 2,
    status: 'working', locationId: 'sample_cabinet', sort: 'code',
  }));
  assert.deepEqual(result.rows.map(row => row.id), ['forward', 'reverse']);
  assert.equal(result.total, 2);
  assert.equal(result.rows[0]?.ends.find(item => item.side === 'B')?.quantity, 2);
  assert.equal(result.rows[1]?.signalNote, 'USB-C → HDMI');
  assert.equal(result.rows[0]?.locationId, 'sample_cabinet_1');
  assert.deepEqual(listInventory(db, parseInventoryRequest({ mode: 'both', a: usb, b: usb })).rows, []);
});

test('matches any side, keeps zero-length criteria explicit, and returns stable paginated counts', (t) => {
  const { db, close } = fixture();
  t.after(close);
  const request = parseInventoryRequest({ mode: 'any', a: usb, locationId: 'sample_cabinet', pageSize: 2, page: 1, sort: 'code' });
  assert.equal(listInventory(db, request).total, 7);
  assert.deepEqual(listInventory(db, request).rows.map(row => row.id), ['needs-check', 'reverse']);
  assert.equal(listInventory(db, parseInventoryRequest({ ...request, minimumLength: 0 })).total, 6);
  assert.equal(listInventory(db, parseInventoryRequest({ text: 'ـــ?' })).total, 0);
});

test('summarizes physical quantities without archived inventory and provides the location tree', (t) => {
  const { db, close } = fixture();
  t.after(close);
  const dashboard = readOverview(db);
  assert.equal(dashboard.itemCount, 8);
  assert.equal(dashboard.totalQuantity, 16);
  assert.equal(dashboard.byType.cable, 16);
  assert.equal(dashboard.byStatus.needs_check, 2);
  assert.equal(dashboard.byStatus.faulty, 2);
  assert.deepEqual(dashboard.inspection.map(row => row.id), ['faulty','needs-check']);
  assert.equal(dashboard.locations.find(location => location.id === 'sample_cabinet')?.quantity, 14);
  assert.equal(listLocations(db).find(location => location.id === 'sample_cabinet_1')?.parentId, 'sample_cabinet');
});

test('rejects malformed or out-of-range filter values at the IPC boundary', () => {
  for (const raw of [null, { pageSize: 101 }, { page: -1 }, { minimumLength: NaN }, { minimumLength: -1 },
    { sort: 'invalid' }, { a: { id: 'conn_usbc', gender: 'invalid' } }, { a: { id: '', gender: 'male' } }]) {
    assert.throws(() => parseInventoryRequest(raw), /غير صالح/);
  }
  assert.equal(parseInventoryRequest({ minimumLength: 0 }).minimumLength, 0);
});

test('retains the saved logo when a replacement is invalid and loads fonts only from the local media directory', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'inventory-brand-'));
  t.after(() => rmSync(dir, { recursive: true, force:true }));
  assert.deepEqual(readBranding(dir), { logoUrl: null, fontUrl: null });
  const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgzY/5DwADHQHQiaQYKQAAAABJRU5ErkJggg==', 'base64');
  const before = saveLogoPng(dir, image);
  assert.equal(before.logoUrl, 'data:image/png;base64,' + image.toString('base64'));
  assert.throws(() => saveLogoPng(dir, Buffer.from('bad')), /PNG/);
  assert.deepEqual(readBranding(dir), before);
  mkdirSync(join(dir,'media','fonts'));
  writeFileSync(join(dir,'media','fonts','Qomra-Regular.woff2'), 'untrusted format');
  assert.equal(readBranding(dir).fontUrl, null);
});
