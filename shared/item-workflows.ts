import { connectorCategories, type ConnectorSearchHit } from './ipc';
import { itemStatuses, itemTypes, type ItemStatus, type ItemType } from './inventory';

export type MediaChange = { kind: 'keep' } | { kind: 'remove' } | { kind: 'replace'; dataUrl: string };
export const keepMedia: MediaChange = { kind: 'keep' };

export interface ItemEndDraft {
  id: string | null;
  connectorId: string;
  side: 'A' | 'B';
  gender: 'male' | 'female';
  quantity: number;
  photo: MediaChange;
}

export interface ItemDraft {
  id: string | null;
  revision: string | null;
  inventoryCode: string;
  name: string;
  itemType: ItemType;
  status: ItemStatus;
  quantity: number;
  locationId: string | null;
  lengthMeters: number | null;
  standard: string;
  signalDirection: 'bidirectional' | 'unidirectional' | null;
  signalNote: string;
  conversionType: 'passive' | 'active' | null;
  maxSpec: string;
  brand: string;
  model: string;
  version: string;
  formFactor: string;
  serialNumber: string;
  assetNumber: string;
  notes: string;
  faultDescription: string;
  photo: MediaChange;
  ends: ItemEndDraft[];
}

export interface ItemDetails extends Omit<ItemDraft, 'photo' | 'ends' | 'id' | 'revision'> {
  id: string;
  revision: string;
  imagePath: string | null;
  lastCheckedAt: string | null;
  locationName: string | null;
  ends: (Omit<ItemEndDraft, 'photo' | 'id'> & { id: string; name: string; imagePath: string | null })[];
}

export interface ConnectorDraft {
  nameAr: string;
  nameEn: string;
  category: ConnectorSearchHit['category'];
  aliases: string;
  hasMale: boolean;
  hasFemale: boolean;
  malePhoto: MediaChange;
  femalePhoto: MediaChange;
}

export interface StockSplitRequest {
  id: string;
  revision: string;
  condition: 'faulty' | 'needs_check';
  faultDescription: string;
}

export type LabelFormat = 'a4' | 'thermal';
export interface LabelRequest { id: string; format: LabelFormat; copies: number }

export const emptyItem: ItemDraft = {
  id: null, revision: null, inventoryCode: '', name: '', itemType: 'cable', status: 'working',
  quantity: 1, locationId: null, lengthMeters: null, standard: '', signalDirection: null,
  signalNote: '', conversionType: null, maxSpec: '', brand: '', model: '', version: '', formFactor: '',
  serialNumber: '', assetNumber: '', notes: '', faultDescription: '', photo: keepMedia, ends: [],
};

const invalid = () => { throw new Error('بيانات النموذج غير صالحة. راجع الحقول المطلوبة.'); };

function object(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return invalid();
  return input as Record<string, unknown>;
}

function word(input: unknown, limit: number, required = false): string {
  if (typeof input !== 'string' || input.length > limit || (required && !input.trim())) return invalid();
  return input.trim();
}

export function parseItemId(input: unknown): string {
  return word(input, 128, true);
}

function nullableId(input: unknown): string | null {
  return input == null ? null : parseItemId(input);
}

function choice<T extends string>(input: unknown, choices: readonly T[]): T {
  if (typeof input !== 'string' || !choices.includes(input as T)) return invalid();
  return input as T;
}

function integer(input: unknown, min: number, max: number): number {
  if (typeof input !== 'number' || !Number.isInteger(input) || input < min || input > max) return invalid();
  return input;
}

function media(input: unknown): MediaChange {
  if (input === undefined) return keepMedia;
  const { kind, dataUrl } = object(input);
  if (kind === 'keep' || kind === 'remove') return { kind };
  if (kind === 'replace' && typeof dataUrl === 'string' && dataUrl.length <= 1_500_000 &&
      dataUrl.startsWith('data:image/webp;base64,')) return { kind, dataUrl };
  return invalid();
}

export function parseItemDraft(input: unknown): ItemDraft {
  const x = { ...emptyItem, ...object(input) };
  const id = nullableId(x.id);
  const revision = nullableId(x.revision);
  if (Boolean(id) !== Boolean(revision) || !Array.isArray(x.ends) || x.ends.length > 12) return invalid();
  const length = x.lengthMeters;
  if (length !== null && (typeof length !== 'number' || !Number.isFinite(length) || length < 0 || length > 1_000_000)) return invalid();

  const ends = x.ends.map((raw): ItemEndDraft => {
    const end = object(raw);
    return {
      id: nullableId(end.id), connectorId: parseItemId(end.connectorId),
      gender: choice(end.gender, ['male', 'female']), side: choice(end.side, ['A', 'B']),
      quantity: integer(end.quantity, 1, 999), photo: media(end.photo),
    };
  });
  const primaryPhoto = media(x.photo);
  if ([primaryPhoto, ...ends.map(end => end.photo)].reduce((size, picture) =>
    size + (picture.kind === 'replace' ? picture.dataUrl.length : 0), 0) > 8_000_000) {
    throw new Error('إجمالي صور المادة أكبر من الحد المسموح. قلّل حجم الصور.');
  }

  return {
    id, revision, inventoryCode: word(x.inventoryCode, 64), name: word(x.name, 160, true),
    itemType: choice(x.itemType, itemTypes), status: choice(x.status, itemStatuses),
    quantity: integer(x.quantity, 0, 1_000_000), locationId: nullableId(x.locationId),
    lengthMeters: length, standard: word(x.standard, 120),
    signalDirection: x.signalDirection == null ? null : choice(x.signalDirection, ['bidirectional', 'unidirectional'] as const),
    signalNote: word(x.signalNote, 240), conversionType: x.conversionType == null
      ? null : choice(x.conversionType, ['passive', 'active'] as const),
    maxSpec: word(x.maxSpec, 120), brand: word(x.brand, 120), model: word(x.model, 120),
    version: word(x.version, 120), formFactor: word(x.formFactor, 120), serialNumber: word(x.serialNumber, 120),
    assetNumber: word(x.assetNumber, 120), notes: word(x.notes, 4000), faultDescription: word(x.faultDescription, 1200), photo: primaryPhoto, ends,
  };
}

export function parseConnectorDraft(input: unknown): ConnectorDraft {
  const x = object(input);
  if (typeof x.hasMale !== 'boolean' || typeof x.hasFemale !== 'boolean' || (!x.hasMale && !x.hasFemale)) {
    throw new Error('اختر جنساً واحداً على الأقل للموصل.');
  }
  return {
    nameAr: word(x.nameAr, 100, true), nameEn: word(x.nameEn ?? '', 100),
    category: choice(x.category, connectorCategories), aliases: word(x.aliases ?? '', 400),
    hasMale: x.hasMale, hasFemale: x.hasFemale,
    malePhoto: x.hasMale ? media(x.malePhoto) : keepMedia,
    femalePhoto: x.hasFemale ? media(x.femalePhoto) : keepMedia,
  };
}

export function parseStockSplit(raw: unknown): StockSplitRequest {
  const x = object(raw);
  return {
    id: parseItemId(x.id), revision: parseItemId(x.revision),
    condition: choice(x.condition, ['faulty', 'needs_check']),
    faultDescription: word(x.faultDescription, 1200, true),
  };
}

export function parseLabelRequest(raw: unknown): LabelRequest {
  const x = object(raw);
  return { id: parseItemId(x.id), format: choice(x.format, ['a4','thermal']), copies: integer(x.copies, 1, 24) };
}

const qrPrefix = 'AL-AMIN:ITEM:';

export function itemQrText(id: string): string {
  return qrPrefix + encodeURIComponent(id);
}

export function readItemQr(value: string): string | null {
  if (!value.startsWith(qrPrefix) || value.length > 1600) return null;
  try {
    const id = decodeURIComponent(value.slice(qrPrefix.length));
    return itemQrText(parseItemId(id)) === value ? id : null;
  } catch {
    return null;
  }
}
