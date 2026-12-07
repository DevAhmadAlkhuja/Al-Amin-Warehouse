import { parseInventoryRequest, type InventoryRequest, type ItemStatus } from './inventory';

export type ReportFormat = 'pdf' | 'xlsx';
export type ReportFilters = Omit<InventoryRequest, 'page' | 'pageSize'> & { includeFaultDescriptions?: boolean };
export type ParsedReportFilters = InventoryRequest & { includeFaultDescriptions: boolean };

export interface ReportRequest {
  format: ReportFormat;
  filters: ReportFilters;
}

export interface ReportResult {
  saved: boolean;
  rowCount: number;
}

export interface ReportRow {
  code: string;
  name: string;
  type: string;
  location: string;
  status: ItemStatus;
  quantity: number;
  lengthMeters: number | null;
  standard: string;
  first: string;
  second: string;
  signal: string;
  faultDescription?: string;
}

export interface ReportPreview {
  generatedAt: string;
  rowCount: number;
  totalQuantity: number;
  byStatus: Record<ItemStatus, number>;
  filterDescriptions: string[];
  rows: ReportRow[];
  includesFaultDescriptions?: boolean;
}

export function parseReportFilters(input: unknown): ParsedReportFilters {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('عوامل تصفية التقرير غير صالحة.');
  }
  const { includeFaultDescriptions = false } = input as Record<string, unknown>;
  if (typeof includeFaultDescriptions !== 'boolean') throw new Error('إعداد وصف الأعطال غير صالح.');
  return { ...parseInventoryRequest({ ...input, page: 0, pageSize: 100 }), includeFaultDescriptions };
}

export function parseReportRequest(input: unknown): { format: ReportFormat; filters: ParsedReportFilters } {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) throw new Error('طلب التصدير غير صالح.');
  const { format, filters } = input as Record<string, unknown>;
  if (format !== 'pdf' && format !== 'xlsx') throw new Error('صيغة التصدير غير مدعومة.');
  return { format, filters: parseReportFilters(filters) };
}
