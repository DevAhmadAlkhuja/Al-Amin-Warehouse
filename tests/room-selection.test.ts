import assert from 'node:assert/strict';
import test from 'node:test';
import type { RoomLocation } from '../shared/room';
import { readRoomChoice, resolveRoom, rootRoomOf, storeRoomChoice } from '../src/modules/room/roomSelection';

function location(id: string, type: RoomLocation['type'] = 'room', parentId: string | null = null): RoomLocation {
  return { id, name: id, type, parentId, footprint: null, size: null, note: null, quantity: 0 };
}

test('opens a real room before the demo, respects deliberate choices, and falls back from stale IDs', () => {
  const demo = location('sample_room'), a = location('room-a'), b = location('room-b');
  const rooms = [demo, a, b];
  assert.equal(resolveRoom(rooms, null, null, null), a);
  assert.equal(resolveRoom(rooms, null, null, 'removed'), a);
  assert.equal(resolveRoom(rooms, null, null, demo.id), demo);
  assert.equal(resolveRoom(rooms, null, a.id, b.id), a);
  assert.equal(resolveRoom(rooms, b.id, a.id, demo.id), b);
  assert.equal(resolveRoom([demo], null, null, 'removed'), demo);
  assert.equal(resolveRoom([], null, null, 'removed'), undefined);
});

test('isolates preferences by account and degrades safely without storage', () => {
  const data = new Map<string, string>();
  const storage = { getItem: (id: string) => data.get(id) ?? null, setItem: (id: string, value: string) => { data.set(id, value); } };
  storeRoomChoice('operator-a', 'room-a', storage);
  assert.equal(readRoomChoice('operator-b', storage), null);
  assert.equal(readRoomChoice('operator-a', storage), 'room-a');
  storeRoomChoice(undefined, 'room-b', storage);
  assert.equal(data.size, 1);
  const blocked = { getItem: () => { throw Error('blocked'); }, setItem: () => { throw Error('blocked'); } };
  assert.equal(readRoomChoice('operator-a', blocked), null);
  assert.doesNotThrow(() => storeRoomChoice('operator-a', 'room-a', blocked));
});

test('resolves the room behind a shelf QR without following cycles or unknown parents', () => {
  const room = location('room-a'), cabinet = location('cabinet', 'cabinet_glass', room.id);
  const shelf = location('shelf', 'shelf', cabinet.id);
  const cycle = location('cycle', 'shelf', 'cycle');
  assert.equal(rootRoomOf([shelf, room, cabinet], shelf.id), room);
  assert.equal(rootRoomOf([shelf], shelf.id), undefined);
  assert.equal(rootRoomOf([cycle], cycle.id), undefined);
});
