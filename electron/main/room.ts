import { randomUUID } from 'node:crypto';
import type { Database } from 'better-sqlite3';
import {
  parseApprovedLayout, parseFootprint, parseRoomDraft, parseRoomSize, withinRoom, type RoomApi, type RoomLocation,
} from '../../shared/room';

type StoredLocation = Pick<RoomLocation, 'id' | 'name' | 'type' | 'parentId' | 'note'> & { geometry: string | null };

function geometry<T>(source: string | null, parse: (raw: unknown) => T): T | null {
  try { return source ? parse(JSON.parse(source)) : null; } catch { return null; }
}

const fields = 'id, parent_id AS parentId, name, note, unit_type AS type, geometry_json AS geometry';

export function readRoom(db: Database): Awaited<ReturnType<RoomApi['read']>> {
  return db.transaction(() => {
    const rows = db.prepare<[], StoredLocation>(
      `SELECT ${fields} FROM locations ORDER BY sort_order, name, id`,
    ).all();
    const direct = db.prepare<[], { id: string; qty: number }>(`
      SELECT location_id AS id, sum(quantity) AS qty FROM items
      WHERE is_archived = 0 AND location_id IS NOT NULL GROUP BY location_id
    `).all();
    const byId = new Map(rows.map(row => [row.id, row]));
    const totals = new Map<string, number>();
    for (const { id, qty } of direct) {
      let member: string | null = id;
      const seen = new Set<string>();
      while (member && !seen.has(member)) {
        seen.add(member);
        totals.set(member, (totals.get(member) ?? 0) + qty);
        member = byId.get(member)?.parentId ?? null;
      }
    }
    return { locations: rows.map(({ geometry: data, ...row }) => ({
      ...row,
      size: row.type === 'room' ? geometry(data, parseRoomSize) : null,
      footprint: row.type !== 'room' ? geometry(data, parseFootprint) : null,
      quantity: totals.get(row.id) ?? 0,
    })) };
  })();
}

export function saveRoom(db: Database, input: unknown): Awaited<ReturnType<RoomApi['save']>> {
  const draft = parseRoomDraft(input);
  return db.transaction(() => {
    const get = db.prepare<[string], StoredLocation>(`SELECT ${fields} FROM locations WHERE id = ?`);
    const current = draft.id ? get.get(draft.id) : undefined;
    const parentId = draft.kind === 'room' ? null : draft.parentId;
    if (draft.id && (!current || current.parentId !== parentId ||
        (current.type === 'room') !== (draft.kind === 'room'))) {
      throw new Error('الموقع غير موجود أو تغيّر موقعه. أعد فتح المخطط.');
    }
    const parent = parentId ? get.get(parentId) : undefined;
    if (parentId && (!parent || (parent.type === 'room') !== (draft.kind === 'floor'))) {
      throw new Error('الموقع الأب غير صالح.');
    }
    if (draft.kind === 'floor') {
      const roomSize = geometry(parent?.geometry ?? null, parseRoomSize);
      if (!roomSize || !withinRoom(draft.footprint, roomSize)) {
        throw new Error('يجب أن تقع حدود الوحدة كلها داخل الغرفة.');
      }
    }
    if (draft.kind === 'room' && current) {
      const children = db.prepare<[string], StoredLocation>(
        `SELECT ${fields} FROM locations WHERE parent_id = ?`,
      ).all(current.id);
      if (children.some((child) => {
        const footprint = geometry(child.geometry, parseFootprint);
        return footprint !== null && !withinRoom(footprint, draft.size);
      })) throw new Error('الأبعاد الجديدة تستبعد وحدة موجودة. انقل الوحدة قبل تصغير الغرفة.');
    }
    const type = draft.kind === 'room' ? 'room' : draft.type;
    const value = draft.kind === 'room' ? JSON.stringify(draft.size)
      : draft.kind === 'floor' ? JSON.stringify(draft.footprint) : current?.geometry ?? null;
    const id = current?.id ?? randomUUID();
    if (current) {
      db.prepare('UPDATE locations SET name = ?, unit_type = ?, geometry_json = ? WHERE id = ?')
        .run(draft.name, type, value, id);
    } else {
      db.prepare(`
        INSERT INTO locations (id, parent_id, name, unit_type, geometry_json, sort_order)
        VALUES (?, ?, ?, ?, ?, (SELECT coalesce(max(sort_order), 0) + 1 FROM locations WHERE parent_id IS ?))
      `).run(id, parentId, draft.name, type, value, parentId);
    }
    auditLocation(db, id, current ? 'update' : 'create', {
      before: current ? { name: current.name, type: current.type, geometry: current.geometry } : null,
      after: { name: draft.name, type, geometry: value },
    });
    return { id, plan: readRoom(db) };
  }).immediate();
}

function auditLocation(db: Database, id: string, action: string, data: object): void {
  db.prepare('INSERT INTO audit_logs (id, user_id, entity_type, entity_id, action, diff_json) VALUES (?, inventory_actor(), ?, ?, ?, ?)')
    .run(randomUUID(), 'location', id, action, JSON.stringify(data));
}

export function importRoom(db: Database, input: unknown): NonNullable<Awaited<ReturnType<RoomApi['importLayout']>>> {
  const layout = parseApprovedLayout(input);
  return db.transaction(() => {
    if (db.prepare("SELECT 1 FROM locations WHERE parent_id IS NULL AND name = ? COLLATE NOCASE").get(layout.name)) {
      throw new Error('غرفة بهذا الاسم موجودة. غيّر اسم الغرفة أولاً أو عدّلها من المحرّر.');
    }
    const insert = db.prepare(`
      INSERT INTO locations (id, parent_id, name, unit_type, geometry_json, note, sort_order)
      VALUES (?, ?, ?, ?, ?, ?, (SELECT coalesce(max(sort_order), 0) + 1 FROM locations WHERE parent_id IS ?))
    `);
    const id = randomUUID();
    insert.run(id, null, layout.name, 'room', JSON.stringify(layout.size), null, null);
    for (const unit of layout.units) {
      const unitId = randomUUID();
      insert.run(unitId, id, unit.name, unit.type, JSON.stringify(unit.footprint), unit.note, id);
      for (const child of unit.children) insert.run(randomUUID(), unitId, child.name, child.type, null, null, unitId);
    }
    auditLocation(db, id, 'import', { name: layout.name, units: layout.units.length });
    return { id, plan: readRoom(db) };
  }).immediate();
}
