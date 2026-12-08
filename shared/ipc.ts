import type { AccountsApi } from './accounts';
import type { RoomApi } from './room';
import type { CustodyApi, AuditApi } from './custody';
import type { BackupApi } from './backups';
import type { ReportFilters, ReportPreview, ReportRequest, ReportResult } from './reports';
import type { ConnectorDraft, ItemDetails, ItemDraft, LabelRequest, StockSplitRequest } from './item-workflows';
import type { Branding, InventoryLocation, InventoryPage, InventoryRequest, Overview } from './inventory';

export const channels = {
  status: 'app:status',
  previewReport: 'reports:preview-inventory',
  saveReport: 'reports:save-inventory',
  searchItems: 'items:search',
  searchConnectors: 'connectors:search',
  listItems: 'items:list',
  listLocations: 'locations:list',
  overview: 'overview:read',
  branding: 'branding:read',
  pickLogo: 'branding:pick-logo',
  getItem: 'items:details',
  saveItem: 'items:save',
  splitStockUnit: 'items:split-stock-unit',
  createConnector: 'connectors:create',
  lookupConnectors: 'connectors:lookup',
  readMedia: 'media:read',
  cutoutPhoto: 'media:cutout',
  labelSvg: 'labels:preview',
  saveLabels: 'labels:save',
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
  accounts: AccountsApi;
  room: RoomApi;
  custody: CustodyApi;
  audit: AuditApi;
  backups: BackupApi;
  reports: {
    previewInventory(filters: ReportFilters): Promise<ReportPreview>;
    saveInventory(request: ReportRequest): Promise<ReportResult>;
  };
  app: { status(): Promise<AppStatus> };
  items: {
    search(request: SearchRequest): Promise<ItemSearchHit[]>;
    list(request: InventoryRequest): Promise<InventoryPage>;
    details(id: string): Promise<ItemDetails | null>;
    save(draft: ItemDraft): Promise<ItemDetails>;
    splitStockUnit(request: StockSplitRequest): Promise<ItemDetails>;
  };
  locations: { list(): Promise<InventoryLocation[]> };
  overview: { read(): Promise<Overview> };
  branding: { read(): Promise<Branding>; pickLogo(): Promise<Branding | null> };
  connectors: {
    search(request: SearchRequest): Promise<ConnectorSearchHit[]>;
    create(draft: ConnectorDraft): Promise<ConnectorSearchHit>;
    lookup(ids: string[]): Promise<ConnectorSearchHit[]>;
  };
  media: { read(path: string): Promise<string | null>; cutout(dataUrl: string): Promise<string> };
  labels: { preview(id: string): Promise<string>; save(request: LabelRequest): Promise<boolean> };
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
