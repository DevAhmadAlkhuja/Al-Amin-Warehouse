import type { RoomLocation } from '../../../shared/room';

type StoragePort = Pick<Storage, 'getItem' | 'setItem'>;
const key = (accountId: string) => 'al-amin:room-choice:v1:' + accountId;
const demoRoom = 'sample_room';

export function readRoomChoice(accountId: string | undefined, storage?: StoragePort): string | null {
  if (!accountId) return null;
  try { return (storage ?? globalThis.localStorage).getItem(key(accountId)); }
  catch { return null; }
}

export function storeRoomChoice(accountId: string | undefined, roomId: string, storage?: StoragePort): void {
  if (!accountId || !roomId) return;
  try { (storage ?? globalThis.localStorage).setItem(key(accountId), roomId); }
  catch { /* Retain the current choice for this visit even if storage is unavailable. */ }
}

export function rootRoomOf(locations: RoomLocation[], target: string | null): RoomLocation | undefined {
  if (!target) return;
  let row = locations.find(location => location.id === target);
  for (let depth = 0; row && depth < 8; depth++) {
    if (!row.parentId) return row.type === 'room' ? row : undefined;
    row = locations.find(location => location.id === row?.parentId);
  }
  return undefined;
}

export function resolveRoom(rooms: RoomLocation[], current: string | null, scanned: string | null,
  remembered: string | null): RoomLocation | undefined {
  return rooms.find(room => room.id === current)
    ?? rooms.find(room => room.id === scanned)
    ?? rooms.find(room => room.id === remembered)
    ?? rooms.find(room => room.id !== demoRoom)
    ?? rooms[0];
}
