import type { Branding, InventoryLocation, InventoryPage, InventoryRequest, Overview } from './inventory';

export const channels = {
  status: 'app:status',
  searchItems: 'items:search',
  searchConnectors: 'connectors:search',
  listItems: 'items:list',
  listLocations: 'locations:list',
  overview: 'overview:read',
  branding: 'branding:read',
  pickLogo: 'branding:pick-logo',
} as const;

export const connectorCategories = [
  'video', 'usb_data', 'audio_stage', 'network_fiber', 'rf_cctv', 'power', 'legacy_internal', 'other',
] as const;

export interface AppStatus {
  database: 'ready';
  journalMode: 'wal';
  fullTextSearch: true;
  counts: { items: number; connectors: number; locations: number };
}

export interface SearchRequest {
  text: string;
  limit?: number;
}

export interface ItemSearchHit {
  id: string;
  inventoryCode: string;
  name: string;
  itemType: 'cable' | 'adapter' | 'device' | 'consumable';
  status: 'working' | 'needs_check' | 'faulty';
  quantity: number;
  lengthMeters: number | null;
  locationName: string | null;
}

export interface ConnectorSearchHit {
  id: string;
  nameAr: string;
  nameEn: string | null;
  category: typeof connectorCategories[number];
  aliases: string | null;
  hasMale: boolean;
  hasFemale: boolean;
  isCustom: boolean;
  isFavorite: boolean;
  maleImagePath: string | null;
  femaleImagePath: string | null;
}

export interface InventoryApi {
  app: { status(): Promise<AppStatus> };
  items: { search(request: SearchRequest): Promise<ItemSearchHit[]>; list(request: InventoryRequest): Promise<InventoryPage> };
  locations: { list(): Promise<InventoryLocation[]> };
  overview: { read(): Promise<Overview> };
  branding: { read(): Promise<Branding>; pickLogo(): Promise<Branding | null> };
  connectors: { search(request: SearchRequest): Promise<ConnectorSearchHit[]> };
}

export function parseSearch(input: unknown): Required<SearchRequest> {
  const invalid = () => new Error('طلب البحث غير صالح.');
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw invalid();
  }

  const { text, limit = 25 } = input as Record<string, unknown>;
  if (typeof text !== 'string' || text.length > 256 ||
      typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 100) {
    throw invalid();
  }

  return { text: text.trim(), limit };
}
