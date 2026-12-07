import type { ItemSearchHit } from './ipc';

export const itemTypes = ['cable', 'adapter', 'device', 'consumable'] as const;
export const itemStatuses = ['working', 'needs_check', 'faulty'] as const;
export const itemSorts = ['updated', 'code', 'name', 'length', 'quantity'] as const;

export type ItemType = typeof itemTypes[number];
export type ItemStatus = typeof itemStatuses[number];
export type ItemSort = typeof itemSorts[number];
export type ConnectorGender = 'any' | 'male' | 'female';

export interface EndpointFilter {
  id: string;
  gender: ConnectorGender;
}

export interface InventoryRequest {
  text: string;
  mode: 'both' | 'any';
  a: EndpointFilter | null;
  b: EndpointFilter | null;
  minimumLength: number | null;
  status: ItemStatus | null;
  type: ItemType | null;
  locationId: string | null;
  page: number;
  pageSize: number;
  sort: ItemSort;
  descending: boolean;
}

export const defaultInventory: InventoryRequest = {
  text: '', mode: 'both', a: null, b: null, minimumLength: null, status: null, type: null,
  locationId: null, page: 0, pageSize: 10, sort: 'updated', descending: true,
};

export interface ItemEndpoint {
  side: 'A' | 'B';
  connectorId: string;
  name: string;
  gender: 'male' | 'female';
  quantity: number;
}

export interface InventoryRow extends ItemSearchHit {
  locationId: string | null;
  standard: string | null;
  signalDirection: 'bidirectional' | 'unidirectional' | null;
  signalNote: string | null;
  ends: ItemEndpoint[];
}

export interface InventoryPage {
  total: number;
  rows: InventoryRow[];
}

export interface InventoryLocation {
  id: string;
  parentId: string | null;
  name: string;
}

export interface Overview {
  itemCount: number;
  totalQuantity: number;
  connectorCount: number;
  locationCount: number;
  byType: Record<ItemType, number>;
  byStatus: Record<ItemStatus, number>;
  inspection: (ItemSearchHit & { locationId: string | null })[];
  locations: (InventoryLocation & { quantity: number })[];
}

export interface Branding {
  logoUrl: string | null;
  fontUrl: string | null;
}

function invalid(): never {
  throw new Error('طلب تصفية الجرد غير صالح.');
}

function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
  return value as Record<string, unknown>;
}

function identifier(value: unknown): string {
  if (typeof value !== 'string' || value.length < 1 || value.length > 128 || value.trim() !== value) invalid();
  return value;
}

function choice<T extends string>(value: unknown, values: readonly T[], fallback: T): T {
  if (value === undefined) return fallback;
  if (!values.includes(value as T)) invalid();
  return value as T;
}

function nullableChoice<T extends string>(value: unknown, values: readonly T[]): T | null {
  return value == null ? null : choice(value, values, values[0]);
}

function endpoint(value: unknown): EndpointFilter | null {
  if (value == null) return null;
  const { id, gender } = record(value);
  return { id: identifier(id), gender: choice(gender, ['any', 'male', 'female'], 'any') };
}

function integer(value: unknown, fallback: number, min: number, max: number): number {
  if (value === undefined) return fallback;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) invalid();
  return value;
}

export function parseInventoryRequest(input: unknown): InventoryRequest {
  const {
    text = '', mode, a, b, minimumLength = null, status, type, locationId, page,
    pageSize, sort, descending,
  } = record(input);
  if (typeof text !== 'string' || text.length > 256 ||
      (minimumLength !== null && (typeof minimumLength !== 'number' ||
        !Number.isFinite(minimumLength) || minimumLength < 0 || minimumLength > 1_000_000)) ||
      (descending !== undefined && typeof descending !== 'boolean')) invalid();

  const selectedMode = choice(mode, ['both', 'any'], 'both');
  return {
    text: text.trim(), mode: selectedMode, a: endpoint(a), b: selectedMode === 'both' ? endpoint(b) : null,
    minimumLength,
    status: nullableChoice(status, itemStatuses),
    type: nullableChoice(type, itemTypes),
    locationId: locationId == null ? null : identifier(locationId),
    page: integer(page, defaultInventory.page, 0, 100_000),
    pageSize: integer(pageSize, defaultInventory.pageSize, 1, 100),
    sort: choice(sort, itemSorts, 'updated'),
    descending: descending ?? (sort === undefined || sort === 'updated'),
  };
}
