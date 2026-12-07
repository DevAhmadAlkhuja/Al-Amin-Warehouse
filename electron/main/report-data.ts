import type { Database } from 'better-sqlite3';
import type { InventoryRequest, InventoryRow } from '../../shared/inventory';
import { parseReportFilters, type ReportPreview, type ReportRow } from '../../shared/reports';
import { locationLabel, numberFormat, statusLabels, typeLabels } from '../../src/inventoryLabels';
import { listInventory, listLocations } from './inventory';

export const reportRowLimit = 5_000;
const previewRows = 10;

function reportFaultText(input: string): string {
  // Bound restored/legacy content as well as validated form values. Keep PDF rows compact
  // and prevent formatting and direction override characters from disguising report text.
  return Array.from(input.replace(/[\p{Cc}\u202a-\u202e\u2066-\u2069]/gu, ' ')
    .replace(/\s+/gu, ' ').trim()).slice(0, 1200).join('');
}

function getReportRow(item: InventoryRow, location: string, faultDescription?: string): ReportRow {
  const formatSide = (side: 'A' | 'B') => item.ends.filter(end => end.side === side)
    .map(end => [end.name, end.gender === 'male' ? 'ذكر' : 'أنثى',
      ...(end.quantity > 1 ? ['×' + numberFormat.format(end.quantity)] : [])].join(' ')).join('، ');
  return {
    code: item.inventoryCode, name: item.name, type: typeLabels[item.itemType], status: item.status,
    location, quantity: item.quantity, lengthMeters: item.lengthMeters, standard: item.standard ?? '',
    first: formatSide('A'), second: formatSide('B'),
    ...(faultDescription ? { faultDescription } : {}),
    signal: [item.signalDirection === 'bidirectional' ? 'ثنائي الاتجاه' :
      item.signalDirection === 'unidirectional' ? 'أحادي الاتجاه' : '', item.signalNote].filter(Boolean).join(' · '),
  };
}

export function readInventoryReport(
  db: Database,
  filters: InventoryRequest & { includeFaultDescriptions?: boolean },
  generatedAt = new Date(),
  forPreview = false,
): ReportPreview {
  return db.transaction(() => {
    const request = { ...filters, page: 0, pageSize: 100 };
    const first = listInventory(db, request);
    if (first.total > reportRowLimit) {
      throw new Error('التقرير يتجاوز ٥٬٠٠٠ مادة. حدّد فئة أو موقعاً وقسّم التصدير.');
    }

    const locations = new Map(listLocations(db).map(location => [location.id, location]));
    const countStatus = { working: 0, needs_check: 0, faulty: 0 };
    let totalQuantity = 0;
    const rows: ReportRow[] = [];
    function consume(entries: InventoryRow[]) {
      const visible = forPreview ? entries.slice(0, Math.max(0, previewRows - rows.length)) : entries;
      const faults = new Map<string, string>();
      if (filters.includeFaultDescriptions && visible.length > 0) {
        const details = db.prepare<string[], { itemId: string; description: string }>(`
          SELECT item_id AS itemId, substr(description, 1, 1200) AS description
          FROM item_fault_details WHERE item_id IN (${visible.map(() => '?').join(',')})
        `).all(...visible.map(entry => entry.id));
        for (const { itemId, description } of details) faults.set(itemId, reportFaultText(description));
      }
      for (const entry of entries) {
        countStatus[entry.status] += entry.quantity;
        totalQuantity += entry.quantity;
      }
      for (const entry of visible) {
        rows.push(getReportRow(entry, locationLabel(entry.locationId, locations), faults.get(entry.id)));
      }
    }
    consume(first.rows);
    for (let page = 1; page * request.pageSize < first.total; page++) {
      consume(listInventory(db, { ...request, page }).rows);
    }

    const descriptions: string[] = [];
    if (filters.text) descriptions.push('البحث: ' + filters.text);
    if (filters.type) descriptions.push('الفئة: ' + typeLabels[filters.type]);
    if (filters.status) descriptions.push('الحالة: ' + statusLabels[filters.status]);
    if (filters.locationId) descriptions.push('الموقع وفروعه: ' + locationLabel(filters.locationId, locations));
    if (filters.minimumLength !== null) descriptions.push('الحد الأدنى للطول: ' + numberFormat.format(filters.minimumLength) + ' م');
    const connectorName = db.prepare<[string], { name: string }>('SELECT name_ar AS name FROM connectors WHERE id = ?');
    const endpointDescriptions = [filters.a, filters.mode === 'both' ? filters.b : null].flatMap(endpoint => {
      if (!endpoint) return [];
      const connector = connectorName.get(endpoint.id);
      const gender = { any: 'أي جنس', male: 'ذكر', female: 'أنثى' }[endpoint.gender];
      return [(connector?.name ?? 'موصل غير موجود') + ' (' + gender + ')'];
    });
    if (endpointDescriptions.length) descriptions.push('الموصلات: ' + endpointDescriptions.join(' ↔ '));
    return {
      generatedAt: generatedAt.toISOString(), rowCount: first.total, totalQuantity, byStatus: countStatus,
      filterDescriptions: descriptions, rows,
      ...(filters.includeFaultDescriptions ? { includesFaultDescriptions: true } : {}),
    };
  })();
}

export function previewInventoryReport(db: Database, input: unknown): ReportPreview {
  return readInventoryReport(db, parseReportFilters(input), new Date(), true);
}
