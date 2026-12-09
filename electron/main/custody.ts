import { randomUUID } from 'node:crypto';
import type { Database } from 'better-sqlite3';
import type {
  AuditEntry, AuditRequest, AvailableAsset, CheckoutDraft, CustodyPage, LoanRecord, PageRequest, ReturnDraft,
} from '../../shared/custody';
import { normalizeArabic } from '../../src/utils/arabicNormalize';
import { getItemDetails, splitStockUnit } from './item-workflows';
import { custodyPageSize } from '../../shared/custody';
const loanColumns = `SELECT l.id,l.item_id AS itemId,i.inventory_code AS inventoryCode,i.name AS itemName,l.quantity,
  l.borrower_name AS borrowerName,l.destination,l.checked_out_at AS checkedOutAt,l.expected_return AS expectedReturn,
  l.returned_at AS returnedAt,l.return_condition AS returnCondition,coalesce(l.notes,'') AS notes,
  coalesce(r.description,'') AS returnFaultDescription,r.target_code AS returnItemCode
  FROM loans l JOIN items i ON i.id=l.item_id
  LEFT JOIN loan_return_inspections r ON r.loan_id=l.id`;

export function listAvailableAssets(db: Database, text: string): AvailableAsset[] {
  return db.prepare<[{ search: string }], AvailableAsset>(`
    SELECT id, inventory_code AS inventoryCode, name, total, available FROM (
      SELECT i.id, i.inventory_code, i.name, i.quantity AS total,
        i.quantity - coalesce((SELECT sum(l.quantity) FROM loans l WHERE l.item_id=i.id AND l.returned_at IS NULL),0) AS available
      FROM items i WHERE i.is_archived=0 AND i.status='working' AND i.quantity>0
        AND (@search='' OR instr(arabic_normalize(i.name),@search)>0 OR instr(arabic_normalize(i.inventory_code),@search)>0)
    ) WHERE available > 0 ORDER BY name,id LIMIT 30
  `).all({ search: normalizeArabic(text) });
}

export function listLoans(db: Database, request: PageRequest): CustodyPage<LoanRecord> {
  const filter = request.status === 'active' ? 'WHERE l.returned_at IS NULL'
    : request.status === 'returned' ? 'WHERE l.returned_at IS NOT NULL' : '';
  const records = db.prepare<[number,number],LoanRecord>(
    `${loanColumns} ${filter} ORDER BY julianday(l.checked_out_at) DESC,l.rowid DESC LIMIT ? OFFSET ?`,
  ).all(custodyPageSize + 1, request.offset);
  return { records: records.slice(0, custodyPageSize), hasMore: records.length > custodyPageSize };
}

function getLoan(db: Database, id: string): LoanRecord {
  const value = db.prepare<[string], LoanRecord>(`${loanColumns} WHERE l.id=?`).get(id);
  if (!value) throw new Error('العهدة غير موجودة.');
  return value;
}

export function checkoutAsset(db: Database, draft: CheckoutDraft): LoanRecord {
  return db.transaction(() => {
    const asset = db.prepare<[string], { available: number; status: string }>(`SELECT i.quantity-coalesce((
      SELECT sum(l.quantity) FROM loans l WHERE l.item_id=i.id AND l.returned_at IS NULL
    ),0) AS available, i.status FROM items i WHERE i.id=? AND i.is_archived=0`).get(draft.itemId);
    if (!asset) throw new Error('المادة غير موجودة في الجرد.');
    if (asset.status !== 'working') throw new Error('يجب فحص المادة قبل إعارتها.');
    if (draft.quantity > asset.available) throw new Error('الكمية المطلوبة أكبر من المتاح للإعارة.');
    const now = new Date();
    const localDate = [
      String(now.getFullYear()).padStart(4,'0'), String(now.getMonth()+1).padStart(2,'0'), String(now.getDate()).padStart(2,'0'),
    ].join('-');
    if (draft.expectedReturn && draft.expectedReturn < localDate) {
      throw new Error('تاريخ الإرجاع المتوقع لا يمكن أن يسبق تاريخ التسليم.');
    }
    const id = randomUUID();
    db.prepare(`INSERT INTO loans
      (id,item_id,quantity,borrower_name,destination,checked_out_at,expected_return,notes,created_by)
      VALUES (?,?,?,?,?,?,?,?,inventory_actor())`).run(id, draft.itemId, draft.quantity, draft.borrowerName, draft.destination,
        now.toISOString(), draft.expectedReturn, draft.notes || null);
    return getLoan(db, id);
  }).immediate();
}

export function returnAsset(db: Database, draft: ReturnDraft): LoanRecord {
  return db.transaction(() => {
    // The trigger records the corresponding audit row in the same transaction.
    const result = db.prepare(
      'UPDATE loans SET returned_at=?, return_condition=? WHERE id=? AND returned_at IS NULL',
    ).run(new Date().toISOString(), draft.condition, draft.id);
    if (!result.changes) throw new Error('العهدة غير موجودة أو تم إرجاعها سابقاً.');
    const loan = getLoan(db, draft.id);
    if (draft.condition === 'working') return loan;

    const current = getItemDetails(db, loan.itemId);
    if (!current) throw new Error('مادة العهدة غير موجودة في الجرد.');
    const revision = new Date(Math.max(Date.now(), (Date.parse(current.revision) || 0) + 1)).toISOString();
    let target: { id: string; inventoryCode: string } | null = null;
    if (loan.quantity === 1 && current.quantity > 1 && current.status === 'working') {
      // The completed return has just released exactly one unit. The stock helper
      // uses a nested savepoint on this connection; all writes roll back together.
      target = splitStockUnit(db, {
        id: current.id, revision: current.revision, condition: draft.condition, faultDescription: draft.faultDescription,
      });
    } else if (loan.quantity === 1 && current.quantity === 1) {
      // A single, uniquely identified item keeps its QR and loan history.
      const status = current.status === 'faulty' ? 'faulty' : draft.condition;
      db.prepare('UPDATE items SET status=?,updated_at=? WHERE id=?').run(status, revision, current.id);
      db.prepare(`INSERT INTO item_fault_details (item_id,description) VALUES (?,?)
        ON CONFLICT(item_id) DO UPDATE SET description=excluded.description`).run(current.id, draft.faultDescription);
      target = current;
    } else if (current.status === 'working') {
      // A return of multiple units cannot tell us which units are affected.
      db.prepare("UPDATE items SET status='needs_check',updated_at=? WHERE id=?").run(revision, current.id);
    }
    db.prepare(`INSERT INTO loan_return_inspections (loan_id,description,target_item_id,target_code) VALUES (?,?,?,?)`)
      .run(loan.id, draft.faultDescription, target?.id ?? null, target?.inventoryCode ?? null);
    db.prepare(`INSERT INTO audit_logs (id,user_id,entity_type,entity_id,action,diff_json)
      VALUES (?,inventory_actor(),'loan',?,'return_inspection',?)`)
      .run(randomUUID(), loan.id, JSON.stringify({
        quantity: loan.quantity, returnCondition: draft.condition,
        ...(target ? { returnedItemId: target.id, returnedItemCode: target.inventoryCode } : {}),
      }));
    return getLoan(db, draft.id);
  }).immediate();
}

export function listAudit(db: Database, request: AuditRequest): CustodyPage<AuditEntry> {
  const all = db.prepare<[{ entity:string; limit:number; offset:number }], Omit<AuditEntry,'details'> & { diff: string | null }>(`
    SELECT a.id, a.entity_type AS entityType, a.entity_id AS entityId,
      CASE a.entity_type WHEN 'item' THEN i.name WHEN 'connector' THEN c.name_ar
        WHEN 'location' THEN loc.name WHEN 'loan' THEN loanItem.name END AS entityLabel,
      a.action, a.created_at AS createdAt, a.diff_json AS diff, u.full_name AS actorName
    FROM audit_logs a
    LEFT JOIN users u ON u.id=a.user_id
    LEFT JOIN items i ON a.entity_type='item' AND i.id=a.entity_id
    LEFT JOIN connectors c ON a.entity_type='connector' AND c.id=a.entity_id
    LEFT JOIN locations loc ON a.entity_type='location' AND loc.id=a.entity_id
    LEFT JOIN loans l ON a.entity_type='loan' AND l.id=a.entity_id
    LEFT JOIN items loanItem ON loanItem.id=l.item_id
    WHERE (@entity='all' OR a.entity_type=@entity) ORDER BY julianday(a.created_at) DESC,a.rowid DESC LIMIT @limit OFFSET @offset
  `).all({entity: request.entity, limit: custodyPageSize + 1, offset: request.offset});
  const records = all.slice(0,custodyPageSize).map(({ diff, ...entry }): AuditEntry => {
    let details: AuditEntry['details'] = null;
    if (diff && diff.length <= 2048) {
      try {
        const value: unknown = JSON.parse(diff);
        if (value && typeof value === 'object' && !Array.isArray(value)) details = value as AuditEntry['details'];
      } catch {
        // Legacy invalid JSON is displayed as an event with no details.
      }
    }
    return { ...entry, details };
  });
  return { records, hasMore: all.length > custodyPageSize };
}
