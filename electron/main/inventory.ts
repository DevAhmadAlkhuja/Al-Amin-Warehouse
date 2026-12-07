import type { Database } from 'better-sqlite3';
import type { ItemSearchHit } from '../../shared/ipc';
import type {
  EndpointFilter, InventoryLocation, InventoryPage, InventoryRequest, InventoryRow, ItemEndpoint, Overview,
} from '../../shared/inventory';
import { normalizeArabic, toFtsQuery } from '../../src/utils/arabicNormalize';

const itemFields = `
  i.id, i.inventory_code AS inventoryCode, i.name, i.item_type AS itemType,
  i.status, i.quantity, i.length_m AS lengthMeters, i.location_id AS locationId, l.name AS locationName
`;
const sortFields = {
  updated: 'i.updated_at',
  code: 'i.inventory_code COLLATE NOCASE',
  name: 'i.name COLLATE NOCASE',
  length: 'i.length_m',
  quantity: 'i.quantity',
};
const activeItems = 'FROM items i LEFT JOIN locations l ON l.id = i.location_id';

export function listInventory(db: Database, request: InventoryRequest): InventoryPage {
  const expression = toFtsQuery(request.text);
  if (request.text && !expression) return { total: 0, rows: [] };

  const conditions = ['i.is_archived = 0'];
  const values: (string | number)[] = [];
  if (expression) {
    conditions.push(`(i.id IN (SELECT item_id FROM items_fts WHERE items_fts MATCH ?)
      OR instr(arabic_normalize(l.name), ?) > 0)`);
    values.push(expression, normalizeArabic(request.text));
  }
  if (request.status) {
    conditions.push('i.status = ?');
    values.push(request.status);
  }
  if (request.type) {
    conditions.push('i.item_type = ?');
    values.push(request.type);
  }
  if (request.minimumLength !== null) {
    conditions.push('i.length_m >= ?');
    values.push(request.minimumLength);
  }
  if (request.locationId) {
    conditions.push(`i.location_id IN (
      WITH RECURSIVE descendants(id) AS (
        SELECT id FROM locations WHERE id = ?
        UNION
        SELECT l.id FROM locations l JOIN descendants d ON l.parent_id = d.id
      )
      SELECT id FROM descendants
    )`);
    values.push(request.locationId);
  }
  function matches(endpoint: EndpointFilter, side?: 'A' | 'B') {
    values.push(endpoint.id);
    const gender = endpoint.gender === 'any' ? '' : ' AND e.gender = ?';
    if (gender) values.push(endpoint.gender);
    const sideCondition = side ? ' AND e.side = ?' : '';
    if (side) values.push(side);
    return `EXISTS (SELECT 1 FROM item_connectors e
      WHERE e.item_id = i.id AND e.connector_id = ?${gender}${sideCondition})`;
  }

  const { a, b, mode } = request;
  if (a && b && mode === 'both') {
    conditions.push(`((${matches(a, 'A')} AND ${matches(b, 'B')})
      OR (${matches(a, 'B')} AND ${matches(b, 'A')}))`);
  } else {
    const single = a ?? b;
    if (single) conditions.push(matches(single));
  }

  const from = `${activeItems} WHERE ${conditions.join(' AND ')}`;
  const order = sortFields[request.sort];
  const direction = request.descending ? 'DESC' : 'ASC';
  return db.transaction(() => {
    const total = db.prepare<(string | number)[], number>(`SELECT count(*) ${from}`).pluck().get(...values) ?? 0;
    const records = db.prepare<(string | number)[], Omit<InventoryRow, 'ends'>>(`
      SELECT ${itemFields}, i.standard, i.signal_direction AS signalDirection, i.signal_note AS signalNote
      ${from}
      ORDER BY ${order} ${direction} NULLS LAST, i.inventory_code, i.id LIMIT ? OFFSET ?
    `).all(...values, request.pageSize, request.page * request.pageSize);
    if (!records.length) return { total, rows: [] };

    const links = db.prepare<string[], ItemEndpoint & { itemId: string }>(`
      SELECT e.item_id AS itemId, e.side, e.connector_id AS connectorId, c.name_ar AS name,
        e.gender, e.end_quantity AS quantity
      FROM item_connectors e JOIN connectors c ON c.id = e.connector_id
      WHERE e.item_id IN (${records.map(() => '?').join(',')})
      ORDER BY e.side, c.name_ar, e.id
    `).all(...records.map((item) => item.id));
    const endsByItem = new Map<string, ItemEndpoint[]>();
    for (const { itemId, ...end } of links) {
      const current = endsByItem.get(itemId);
      if (current) current.push(end);
      else endsByItem.set(itemId, [end]);
    }
    return { total, rows: records.map(item => ({ ...item, ends: endsByItem.get(item.id) ?? [] })) };
  })();
}

export function listLocations(db: Database): InventoryLocation[] {
  return db.prepare<[], InventoryLocation>(`
    SELECT id, parent_id AS parentId, name FROM locations ORDER BY sort_order, name, id
  `).all();
}

export function readOverview(db: Database): Overview {
  return db.transaction(() => {
    const groups = db.prepare<[], {
      type: keyof Overview['byType']; status: keyof Overview['byStatus']; count: number; quantity: number;
    }>(`
      SELECT item_type AS type, status, count(*) AS count, sum(quantity) AS quantity
      FROM items WHERE is_archived = 0 GROUP BY item_type, status
    `).all();
    const byType: Overview['byType'] = { cable: 0, adapter: 0, device: 0, consumable: 0 };
    const byStatus: Overview['byStatus'] = { working: 0, needs_check: 0, faulty: 0 };
    let itemCount = 0;
    let totalQuantity = 0;
    for (const group of groups) {
      byType[group.type] += group.quantity;
      byStatus[group.status] += group.quantity;
      itemCount += group.count;
      totalQuantity += group.quantity;
    }
    const counts = db.prepare<[], { connectors: number; locations: number }>(`
      SELECT (SELECT count(*) FROM connectors) AS connectors, (SELECT count(*) FROM locations) AS locations
    `).get()!;
    const inspection = db.prepare<[], ItemSearchHit & { locationId: string | null }>(`
      SELECT ${itemFields} ${activeItems}
      WHERE i.is_archived = 0 AND i.status IN ('faulty', 'needs_check')
      ORDER BY (i.status = 'faulty') DESC, i.updated_at DESC, i.inventory_code LIMIT 6
    `).all();
    const locations = db.prepare<[], Overview['locations'][number]>(`
      WITH RECURSIVE branch(member, bucket) AS (
        SELECT l.id, l.id FROM locations l WHERE l.parent_id IS NULL
        UNION
        SELECT l.id, l.id FROM locations l JOIN locations p ON l.parent_id = p.id WHERE p.parent_id IS NULL
        UNION
        SELECT l.id, b.bucket FROM locations l JOIN branch b ON l.parent_id = b.member
        JOIN locations bucket ON bucket.id = b.bucket WHERE bucket.parent_id IS NOT NULL
      )
      SELECT l.id, l.parent_id AS parentId, l.name, sum(i.quantity) AS quantity
      FROM branch b JOIN items i ON i.location_id = b.member AND i.is_archived = 0
      JOIN locations l ON l.id = b.bucket
      GROUP BY l.id HAVING sum(i.quantity) > 0
      ORDER BY quantity DESC, l.sort_order, l.id LIMIT 6
    `).all();
    return {
      itemCount, totalQuantity, byType, byStatus, inspection, locations,
      connectorCount: counts.connectors, locationCount: counts.locations,
    };
  })();
}
