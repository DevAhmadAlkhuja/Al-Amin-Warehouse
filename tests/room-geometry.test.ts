import assert from 'node:assert/strict';
import test from 'node:test';
import type { Footprint, RoomLocation } from '../shared/room';
import { unitGeometry, wallPanels } from '../src/modules/room/roomGeometry';

const room = { widthMeters: 6, depthMeters: 5 };
function model(name: string, type: RoomLocation['type'], footprint: Footprint) {
  return unitGeometry({ id: name, name, type, footprint, parentId: 'fixture', size: null, quantity: 0, note: null }, room)!;
}

test('orients saved door, cabinet and rack footprints along one wall and the window opposite', () => {
  const door = model('الباب', 'wall_feature', { x: 415, y: 1, w: 105, h: 24 });
  const cabinet = model('خزانة الاختبار', 'cabinet_closed', { x: 190, y: 14, w: 142, h: 70 });
  const rack = model('راك فحص', 'server_rack', { x: 40, y: 8, w: 113, h: 72 });
  const air = model('المكيّف', 'wall_feature', { x: 201, y: 0, w: 103, h: 20 });
  const window = model('النافذة', 'wall_feature', { x: 120, y: 465, w: 182, h: 31 });
  const glass = model('خزانة شفافة', 'cabinet_glass', { x: 500, y: 357, w: 100, h: 143 });
  assert.deepEqual([door.wall, cabinet.wall, rack.wall, air.wall, window.wall, glass.wall],
    ['north', 'north', 'north', 'north', 'south', 'east']);
  assert.deepEqual([door.model, cabinet.model, rack.model, air.model, window.model, glass.model],
    ['door', 'wood', 'rack', 'ac', 'window', 'glass']);
  assert.ok(air.elevation > cabinet.height);
  assert.equal(door.z, -2.5);
  assert.equal(window.z, 2.5);
  assert.equal(glass.angle, -Math.PI / 2);
  assert.equal(glass.width, 1.43);
  // One side of the rotated footprint ends flush with the window wall.
  assert.ok(Math.abs(glass.z + glass.width / 2 - 2.5) < 1e-8);
  assert.deepEqual(wallPanels(5, 2.62, 'west', [door, cabinet, rack, air, window, glass]),
    [{ from: -2.5, to: 2.5, bottom: 0, top: 2.62 }]);
});

test('shell leaves the window and door apertures open while retaining the surrounding wall', () => {
  const window = model('شباك', 'wall_feature', { x: 218, y: 475, w: 164, h: 23 });
  const door = model('باب', 'wall_feature', { x: 118, y: 0, w: 92, h: 25 });
  const south = wallPanels(6, 2.62, 'south', [window, door]);
  const north = wallPanels(6, 2.62, 'north', [window, door]);
  const blocks = (target: typeof south, along: number, height: number) => target.some(
    panel => along > panel.from && along < panel.to && height > panel.bottom && height < panel.top,
  );
  assert.equal(blocks(south, window.x, 1.4), false);
  assert.equal(blocks(south, window.x, .7), true);
  assert.equal(blocks(south, window.x, 2.2), true);
  assert.equal(blocks(north, door.x, .3), false);
  assert.equal(blocks(north, door.x, 2.35), true);
  assert.equal(blocks(north, 2, 1.4), true);
});

test('devices beside a window stay on the floor, including layouts imported by older versions', () => {
  const towers = model('أجهزة تحت النافذة', 'devices_zone', { x: 8, y: 440, w: 105, h: 60, elevation: .95, height: .95 });
  assert.equal(towers.model, 'towers');
  assert.equal(towers.elevation, 0);
  assert.equal(towers.height, .48);
  const measured = model('أجهزة تحت النافذة', 'devices_zone', { x: 8, y: 440, w: 105, h: 60, elevation: .25, height: .43, wall: 'south' });
  assert.equal(measured.elevation, .25);
});
