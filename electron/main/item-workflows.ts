import { randomUUID } from 'node:crypto';
import type { Database } from 'better-sqlite3';
import type { ConnectorSearchHit } from '../../shared/ipc';
import type { ConnectorDraft, ItemDetails, ItemDraft, StockSplitRequest } from '../../shared/item-workflows';
import { normalizeArabic } from '../../src/utils/arabicNormalize';
import { withMediaTransaction, discardUnusedMedia } from './media';

const prefixes = { cable: 'CBL', adapter: 'ADP', device: 'DEV', consumable: 'CON' };

export function getItemDetails(db: Database, id: string): ItemDetails | null {
  const item = db.prepare<[string], Omit<ItemDetails, 'ends'>>(`
    SELECT i.id, i.updated_at AS revision, i.inventory_code AS inventoryCode, i.name, i.item_type AS itemType,
      i.status, i.quantity, i.location_id AS locationId, l.name AS locationName, i.length_m AS lengthMeters,
      coalesce(i.standard, '') AS standard, i.signal_direction AS signalDirection,
      coalesce(i.signal_note, '') AS signalNote, i.conversion_type AS conversionType,
      coalesce(i.max_spec, '') AS maxSpec, coalesce(i.brand, '') AS brand, coalesce(i.model, '') AS model,
      coalesce(i.version_gen, '') AS version, coalesce(i.form_factor, '') AS formFactor,
      coalesce(i.serial_number, '') AS serialNumber, coalesce(i.asset_number, '') AS assetNumber,
      coalesce(i.notes, '') AS notes, coalesce(f.description, '') AS faultDescription, i.image_path AS imagePath, i.last_checked_at AS lastCheckedAt
    FROM items i LEFT JOIN locations l ON l.id = i.location_id
    LEFT JOIN item_fault_details f ON f.item_id = i.id
    WHERE i.id = ? AND i.is_archived = 0
  `).get(id);
  if (!item) return null;
  const ends = db.prepare<[string], ItemDetails['ends'][number]>(`
    SELECT e.id, e.connector_id AS connectorId, c.name_ar AS name, e.side, e.gender, e.end_quantity AS quantity,
      e.zoom_img_path AS imagePath
    FROM item_connectors e JOIN connectors c ON c.id = e.connector_id WHERE e.item_id = ?
    ORDER BY e.side, e.rowid
  `).all(id);
  return { ...item, ends };
}

export function saveItem(db: Database, dataDir: string, draft: ItemDraft): ItemDetails {
  const obsolete: string[] = [];
  const result = withMediaTransaction(dataDir, (store) => db.transaction(() => {
    const current = draft.id ? getItemDetails(db, draft.id) : null;
    if (draft.id && (!current || draft.revision !== current.revision)) {
      throw new Error('تغيّرت المادة. افتحها من جديد قبل الحفظ.');
    }
    const id = current?.id ?? randomUUID();
    const code = draft.inventoryCode || (current?.inventoryCode ?? `IT-${prefixes[draft.itemType]}-${id.slice(0, 8).toUpperCase()}`);
    if (db.prepare('SELECT 1 FROM items WHERE inventory_code = ? COLLATE NOCASE AND id <> ?').get(code, id)) {
      throw new Error('رمز الجرد مستخدم بالفعل.');
    }
    if (draft.locationId && !db.prepare('SELECT 1 FROM locations WHERE id = ?').get(draft.locationId)) {
      throw new Error('الموقع المختار غير موجود.');
    }
    const oldEnds = new Map(current?.ends.map(end => [end.id, end]));
    const combinations = new Set<string>();
    const trackedIds = new Set<string>();
    const connector = db.prepare<[string], { has_male: number; has_female: number }>(
      'SELECT has_male, has_female FROM connectors WHERE id = ?',
    );
    for (const end of draft.ends) {
      const row = connector.get(end.connectorId);
      if (!row || (end.gender === 'male' ? !row.has_male : !row.has_female)) {
        throw new Error('جنس الموصل المختار غير متوفر.');
      }
      const combination = JSON.stringify([end.side, end.connectorId, end.gender]);
      if (combinations.has(combination)) throw new Error('الموصل مكرر في هذا الطرف. عدّل عدد الرؤوس.');
      combinations.add(combination);
      if (end.id) {
        if (!oldEnds.has(end.id) || trackedIds.has(end.id)) throw new Error('طرف المادة غير صالح.');
        trackedIds.add(end.id);
      }
    }

    const imagePath = store('items', draft.photo, current?.imagePath ?? null);
    if (current?.imagePath && current.imagePath !== imagePath) obsolete.push(current.imagePath);
    let revision = new Date().toISOString();
    if (current && revision <= current.revision && Number.isFinite(Date.parse(current.revision))) {
      revision = new Date(Date.parse(current.revision) + 1).toISOString();
    }
    const values = { ...draft, id, revision, code, imagePath };
    db.prepare(`
      INSERT INTO items (id, updated_at, inventory_code, name, item_type, status, quantity, location_id, length_m,
        standard, signal_direction, signal_note, conversion_type, max_spec, brand, model, version_gen, form_factor,
        serial_number, asset_number, notes, image_path)
      VALUES (@id, @revision, @code, @name, @itemType, @status, @quantity, @locationId, @lengthMeters,
        @standard, @signalDirection, @signalNote, @conversionType, @maxSpec, @brand, @model, @version, @formFactor,
        @serialNumber, @assetNumber, @notes, @imagePath)
      ON CONFLICT(id) DO UPDATE SET updated_at=excluded.updated_at, inventory_code=excluded.inventory_code,
        name=excluded.name, item_type=excluded.item_type, status=excluded.status, quantity=excluded.quantity,
        location_id=excluded.location_id, length_m=excluded.length_m, standard=excluded.standard,
        signal_direction=excluded.signal_direction, signal_note=excluded.signal_note,
        conversion_type=excluded.conversion_type, max_spec=excluded.max_spec, brand=excluded.brand,
        model=excluded.model, version_gen=excluded.version_gen, form_factor=excluded.form_factor,
        serial_number=excluded.serial_number, asset_number=excluded.asset_number, notes=excluded.notes, image_path=excluded.image_path
    `).run(values);
    if (draft.faultDescription) {
      db.prepare(`INSERT INTO item_fault_details (item_id, description) VALUES (?, ?)
        ON CONFLICT(item_id) DO UPDATE SET description=excluded.description`).run(id, draft.faultDescription);
    } else {
      db.prepare('DELETE FROM item_fault_details WHERE item_id = ?').run(id);
    }
    db.prepare('DELETE FROM item_connectors WHERE item_id = ?').run(id);
    const insertEnd = db.prepare(`
      INSERT INTO item_connectors (id, item_id, connector_id, side, gender, end_quantity, zoom_img_path)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `);
    for (const end of draft.ends) {
      const old = end.id ? oldEnds.get(end.id) : undefined;
      const path = store('items', end.photo, old?.imagePath ?? null);
      if (old?.imagePath && old.imagePath !== path) obsolete.push(old.imagePath);
      insertEnd.run(end.id ?? randomUUID(), id, end.connectorId, end.side, end.gender, end.quantity, path);
    }
    for (const old of oldEnds.values()) {
      if (!trackedIds.has(old.id) && old.imagePath) obsolete.push(old.imagePath);
    }
    return getItemDetails(db, id)!;
  }).immediate());
  discardUnusedMedia(db, dataDir, obsolete);
  return result;
}

export function splitStockUnit(db: Database, request: StockSplitRequest): ItemDetails {
  return db.transaction(() => {
    const current = db.prepare<[string], { revision: string; quantity: number; status: ItemDetails['status'];
      itemType: ItemDetails['itemType']; reserved: number }>(`
      SELECT i.updated_at AS revision,i.quantity,i.status,i.item_type AS itemType,coalesce((
        SELECT sum(l.quantity) FROM loans l WHERE l.item_id=i.id AND l.returned_at IS NULL
      ),0) AS reserved
      FROM items i WHERE i.id=? AND i.is_archived=0
    `).get(request.id);
    // The revision is checked within the write lock, so replaying the same request cannot split twice.
    if (!current || current.revision !== request.revision) {
      throw new Error('تغيّرت المادة. افتحها من جديد قبل فصل القطعة.');
    }
    if (current.status !== 'working' || current.quantity < 2) {
      throw new Error('لفصل قطعة، يجب أن يحتوي السجل على أكثر من قطعة شغّالة. للقطعة الواحدة استخدم تعديل المادة.');
    }
    if (current.quantity <= current.reserved) {
      throw new Error('كل القطع معارة حالياً. لا توجد قطعة متاحة للفصل.');
    }
    const id = randomUUID();
    const prefix = 'IT-' + prefixes[current.itemType] + '-';
    const shortCode = prefix + id.slice(0, 8).toUpperCase();
    const revision = new Date(Math.max(Date.now(), (Date.parse(current.revision) || 0) + 1)).toISOString();
    const codeExists = db.prepare('SELECT 1 FROM items WHERE inventory_code=? COLLATE NOCASE');
    const code = codeExists.get(shortCode) ? prefix + id.toUpperCase() : shortCode;
    if (codeExists.get(code)) throw new Error('تعذّر تخصيص رمز جرد جديد. أعِد المحاولة.');

    const quantity = current.quantity - 1;
    db.prepare('UPDATE items SET quantity=?,updated_at=? WHERE id=?').run(quantity, revision, request.id);
    // Copy stock specifications and location, not unique identifiers, attachments or prior notes.
    db.prepare(`
      INSERT INTO items (id,inventory_code,item_type,name,status,quantity,location_id,length_m,standard,
        signal_direction,signal_note,conversion_type,max_spec,brand,model,version_gen,form_factor,updated_at)
      SELECT ?,?,item_type,name,?,1,location_id,length_m,standard,
        signal_direction,signal_note,conversion_type,max_spec,brand,model,version_gen,form_factor,?
      FROM items WHERE id=?
    `).run(id, code, request.condition, revision, request.id);
    const insertEnd = db.prepare(`
      INSERT INTO item_connectors (id,item_id,connector_id,side,gender,end_quantity) VALUES (?,?,?,?,?,?)
    `);
    const ends = db.prepare<[string], { connector_id: string; side: string; gender: string; end_quantity: number }>(
      'SELECT connector_id,side,gender,end_quantity FROM item_connectors WHERE item_id=? ORDER BY rowid',
    ).all(request.id);
    for (const end of ends) insertEnd.run(randomUUID(), id, end.connector_id, end.side, end.gender, end.end_quantity);
    db.prepare('INSERT INTO item_fault_details (item_id,description) VALUES (?,?)').run(id, request.faultDescription);
    db.prepare(`
      INSERT INTO audit_logs (id,user_id,entity_type,entity_id,action,diff_json)
      VALUES (?,inventory_actor(),'item',?,'split_unit',?)
    `).run(randomUUID(), request.id, JSON.stringify({
      previousQuantity: current.quantity, quantity, splitItemId: id, splitCode: code, splitStatus: request.condition,
    }));
    return getItemDetails(db, id)!;
  }).immediate();
}

export function createConnector(db: Database, dataDir: string, draft: ConnectorDraft): ConnectorSearchHit {
  return withMediaTransaction(dataDir, (store) => db.transaction(() => {
    const key = (name: string) => normalizeArabic(name).replace(/[^\p{L}\p{N}]+/gu, '');
    const ar = key(draft.nameAr);
    const en = key(draft.nameEn);
    if (!ar) throw new Error('أدخل اسماً واضحاً للموصل.');
    const known = db.prepare<[], { ar: string; en: string | null }>(
      'SELECT name_ar AS ar, name_en AS en FROM connectors',
    ).all();
    const alreadyExists = known.some((entry) => [key(entry.ar), key(entry.en ?? '')]
      .some((name) => name && (name === ar || name === en)));
    if (alreadyExists) throw new Error('يوجد موصل بهذا الاسم بالفعل.');
    const result: ConnectorSearchHit = {
      id: randomUUID(), nameAr: draft.nameAr, nameEn: draft.nameEn || null, category: draft.category,
      aliases: draft.aliases, hasMale: draft.hasMale, hasFemale: draft.hasFemale, isCustom: true, isFavorite: false,
      maleImagePath: store('connectors', draft.malePhoto, null),
      femaleImagePath: store('connectors', draft.femalePhoto, null),
    };
    db.prepare(`
      INSERT INTO connectors (id, name_ar, name_en, category, aliases_text, has_male, has_female,
        male_img_path, female_img_path, is_custom)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `).run(result.id, result.nameAr, result.nameEn, result.category, result.aliases,
      Number(result.hasMale), Number(result.hasFemale), result.maleImagePath, result.femaleImagePath);
    return result;
  }).immediate());
}
