import { itemStatuses, type ItemStatus } from './inventory';

export const custodyChannels = {
  available: 'custody:available',
  list: 'custody:list',
  checkout: 'custody:checkout',
  return: 'custody:return',
  audit: 'custody:audit',
} as const;

export const custodyPageSize = 25;
export const auditEntities = ['item', 'connector', 'location', 'loan', 'backup'] as const;
export type AuditEntity = typeof auditEntities[number];
export type PageRequest = { offset: number; status: 'active' | 'returned' | 'all' };
export type AuditRequest = { offset: number; entity: AuditEntity | 'all' };

export interface AvailableAsset {
  id: string;
  inventoryCode: string;
  name: string;
  total: number;
  available: number;
}
export interface LoanRecord {
  id: string;
  itemId: string;
  inventoryCode: string;
  itemName: string;
  quantity: number;
  borrowerName: string;
  destination: string;
  checkedOutAt: string;
  expectedReturn: string | null;
  returnedAt: string | null;
  returnCondition: ItemStatus | null;
  returnFaultDescription: string;
  returnItemCode: string | null;
  notes: string;
}
export interface AuditEntry {
  id: string;
  actorName: string | null;
  entityType: string;
  entityId: string;
  entityLabel: string | null;
  action: string;
  createdAt: string;
  details: Record<string, unknown> | null;
}
export interface CustodyPage<T> { records: T[]; hasMore: boolean }
export interface CheckoutDraft {
  itemId: string;
  quantity: number;
  borrowerName: string;
  destination: string;
  expectedReturn: string | null;
  notes: string;
}
export type ReturnDraft =
  | { id: string; condition: 'working' }
  | { id: string; condition: 'needs_check' | 'faulty'; faultDescription: string };
export interface CustodyApi {
  available(text: string): Promise<AvailableAsset[]>;
  list(request: PageRequest): Promise<CustodyPage<LoanRecord>>;
  checkout(draft: CheckoutDraft): Promise<LoanRecord>;
  return(draft: ReturnDraft): Promise<LoanRecord>;
}
export interface AuditApi { list(request: AuditRequest): Promise<CustodyPage<AuditEntry>> }

function invalid(): never { throw new Error('بيانات العهدة أو السجل غير صالحة.'); }

function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return invalid();
  return value as Record<string, unknown>;
}

function trimmed(value: unknown, min: number, max: number): string {
  if (typeof value !== 'string' || value.length > max || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/u.test(value)) return invalid();
  const result = value.trim();
  if (result.length < min) return invalid();
  return result;
}

function id(value: unknown): string {
  const result = trimmed(value, 1, 120);
  if (!/^[\w-]+$/u.test(result)) return invalid();
  return result;
}

function due(value: unknown): string | null {
  if (value === null || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/u.test(value)) return invalid();
  const date = new Date(value + 'T00:00:00.000Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== value) return invalid();
  return value;
}

function positive(value: unknown, max: number, min = 1): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min || value > max) return invalid();
  return value;
}

export function parseCheckout(input: unknown): CheckoutDraft {
  const data = object(input);
  return {
    itemId: id(data.itemId),
    quantity: positive(data.quantity, 999999),
    borrowerName: trimmed(data.borrowerName, 1, 120),
    destination: trimmed(data.destination, 1, 160),
    expectedReturn: due(data.expectedReturn),
    notes: trimmed(data.notes, 0, 500),
  };
}
export function parseReturn(input: unknown): ReturnDraft {
  const data = object(input);
  const condition = itemStatuses.find(status => status === data.condition);
  if (!condition) return invalid();
  const loanId = id(data.id);
  if (condition === 'working') return { id: loanId, condition };
  return { id: loanId, condition, faultDescription: trimmed(data.faultDescription, 1, 1200) };
}
export function parseLoanRequest(input: unknown): PageRequest {
  const data = object(input);
  const status = (['all','active','returned'] as const).find(value => value === data.status);
  if (!status) return invalid();
  return { offset: positive(data.offset, 1_000_000, 0), status };
}
export function parseAuditRequest(input: unknown): AuditRequest {
  const data = object(input);
  const entity = (['all', ...auditEntities] as const).find(value => value === data.entity);
  if (!entity) return invalid();
  return { offset: positive(data.offset, 1_000_000, 0), entity };
}
export function parseCustodySearch(input: unknown): string { return trimmed(input, 0, 120); }
