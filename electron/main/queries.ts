import type { Database } from 'better-sqlite3';
import type { AppStatus, ConnectorSearchHit, ItemSearchHit } from '../../shared/ipc';
import { normalizeArabic, searchTerms, toFtsQuery } from '../../src/utils/arabicNormalize';

export function getStatus(db: Database): AppStatus {
  const counts = db.prepare<[], AppStatus['counts']>(`
    SELECT (SELECT count(*) FROM items WHERE is_archived = 0) AS items,
           (SELECT count(*) FROM connectors) AS connectors,
           (SELECT count(*) FROM locations) AS locations
  `).get()!;
  return { database: 'ready', journalMode: 'wal', fullTextSearch: true, counts };
}

const itemFields = `
  i.id, i.inventory_code AS inventoryCode, i.name, i.item_type AS itemType,
  i.status, i.quantity, i.length_m AS lengthMeters, l.name AS locationName
`;

export function searchItems(db: Database, text: string, limit: number): ItemSearchHit[] {
  const expression = toFtsQuery(text);

  if (expression) {
    return db.prepare<[string, number], ItemSearchHit>(`
      SELECT ${itemFields}
      FROM items_fts
      JOIN items i ON i.id = items_fts.item_id
      LEFT JOIN locations l ON l.id = i.location_id
      WHERE items_fts MATCH ? AND i.is_archived = 0
      ORDER BY bm25(items_fts, 0, 8, 5, 1, 2), i.inventory_code
      LIMIT ?
    `).all(expression, limit);
  }

  if (text.trim()) {
    return [];
  }
  return db.prepare<[number], ItemSearchHit>(`
    SELECT ${itemFields} FROM items i
    LEFT JOIN locations l ON l.id = i.location_id
    WHERE i.is_archived = 0
    ORDER BY i.updated_at DESC, i.inventory_code
    LIMIT ?
  `).all(limit);
}

type ConnectorRow = Omit<ConnectorSearchHit, 'hasMale' | 'hasFemale' | 'isFavorite' | 'isCustom'> & {
  hasMale: number; hasFemale: number; isFavorite: number; isCustom: number;
};

const connectorColumns = `
  SELECT id, name_ar AS nameAr, name_en AS nameEn, category, aliases_text AS aliases,
         has_male AS hasMale, has_female AS hasFemale, is_custom AS isCustom,
         is_favorite AS isFavorite, male_img_path AS maleImagePath,
         female_img_path AS femaleImagePath
  FROM connectors
`;

function toConnectorHit(record: ConnectorRow): ConnectorSearchHit {
  return { ...record, hasMale: record.hasMale === 1, hasFemale: record.hasFemale === 1,
    isFavorite: record.isFavorite === 1, isCustom: record.isCustom === 1 };
}

export function lookupConnectors(db: Database, ids: string[]): ConnectorSearchHit[] {
  if (!ids.length) return [];
  const parameters = ids.map(() => '?').join(', ');
  return db.prepare<string[], ConnectorRow>(`${connectorColumns} WHERE id IN (${parameters})`)
    .all(...ids).map(toConnectorHit);
}

export function searchConnectors(db: Database, text: string, limit: number): ConnectorSearchHit[] {
  const tokens = searchTerms(text);
  if (tokens.length === 0 && text.trim()) {
    return [];
  }

  const records = db.prepare<[], ConnectorRow>(`${connectorColumns} ORDER BY is_favorite DESC, name_ar, id`).iterate();

  const results: ConnectorSearchHit[] = [];
  for (const record of records) {
    const keywords = normalizeArabic([record.nameAr, record.nameEn, record.aliases].join(' '));
    if (tokens.every((token) => keywords.includes(token))) {
      results.push(toConnectorHit(record));
      if (results.length === limit) break;
    }
  }
  return results;
}
