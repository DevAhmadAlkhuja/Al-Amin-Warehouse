export const roomChannels = { read: 'room:read', save: 'room:save', importLayout: 'room:import-layout', saveLabel: 'room:save-label' } as const;
export const floorTypes = [
  'cabinet_glass', 'cabinet_closed', 'server_rack', 'drawers',
  'devices_zone', 'cables_zone', 'wall_feature',
] as const;
export const subTypes = ['shelf', 'drawer', 'box', 'top_surface'] as const;
export type FloorType = typeof floorTypes[number];
export type SubType = typeof subTypes[number];
export type LocationType = 'room' | FloorType | SubType;
export interface RoomSize { widthMeters: number; depthMeters: number }
export const roomWalls = ['north', 'east', 'south', 'west'] as const;
export type RoomWall = typeof roomWalls[number];
export interface Footprint { x: number; y: number; w: number; h: number; elevation?: number; height?: number; wall?: RoomWall }
export interface RoomLocation {
  id: string;
  parentId: string | null;
  name: string;
  type: LocationType;
  size: RoomSize | null;
  footprint: Footprint | null;
  quantity: number;
  note: string | null;
}
export interface RoomPlan { locations: RoomLocation[] }
export type RoomDraft =
  | { kind: 'room'; id: string | null; name: string; size: RoomSize }
  | { kind: 'floor'; id: string | null; parentId: string; name: string; type: FloorType; footprint: Footprint }
  | { kind: 'child'; id: string | null; parentId: string; name: string; type: SubType };
export interface RoomApi {
  read(): Promise<RoomPlan>;
  saveLabel(id: string): Promise<boolean>;
  save(draft: RoomDraft): Promise<{ id: string; plan: RoomPlan }>;
  importLayout(): Promise<{ id: string; plan: RoomPlan } | null>;
}

function invalid(): never { throw new Error('إعداد الموقع أو أبعاده غير صالحة.'); }
function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) invalid();
  return value as Record<string, unknown>;
}
function id(value: unknown): string {
  if (typeof value !== 'string' || value.length < 1 || value.length > 128 ||
      value.trim() !== value || /[\u0000-\u001f]/u.test(value)) invalid();
  return value;
}
function name(value: unknown): string {
  if (typeof value !== 'string' || value.trim().length === 0 || value.trim().length > 96 ||
      /[\u0000-\u001f]/u.test(value)) invalid();
  return value.trim();
}
function bounded(value: unknown, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) invalid();
  return value;
}
export function parseRoomSize(input: unknown): RoomSize {
  const size = record(input);
  return { widthMeters: bounded(size.widthMeters, 1, 100), depthMeters: bounded(size.depthMeters, 1, 100) };
}
export function parseFootprint(input: unknown): Footprint {
  const shape = record(input);
  const orientation = shape.wall === 'back_left' ? 'north' : shape.wall === 'back_right_corner' ? 'east'
    : shape.wall === 'opposite_window' ? 'south' : shape.wall;
  if (orientation !== undefined && !roomWalls.includes(orientation as RoomWall)) invalid();
  return { x: bounded(shape.x, 0, 10000), y: bounded(shape.y, 0, 10000),
    w: bounded(shape.w, 1, 10000), h: bounded(shape.h, 1, 10000),
    ...(shape.elevation === undefined ? {} : { elevation: bounded(shape.elevation, 0, 3) }),
    ...(shape.height === undefined ? {} : { height: bounded(shape.height, .05, 3) }),
    ...(orientation === undefined ? {} : { wall: orientation as RoomWall }) };
}
export function withinRoom(footprint: Footprint, size: RoomSize): boolean {
  return footprint.x + footprint.w <= size.widthMeters * 100 + 1e-8 &&
    footprint.y + footprint.h <= size.depthMeters * 100 + 1e-8;
}
export function parseRoomDraft(value: unknown): RoomDraft {
  const raw = record(value);
  const identity = { id: raw.id === null ? null : id(raw.id), name: name(raw.name) };
  if (raw.kind === 'room') return { kind: 'room', ...identity, size: parseRoomSize(raw.size) };
  if (raw.kind === 'floor' && floorTypes.includes(raw.type as FloorType)) {
    return { kind: 'floor', ...identity, parentId: id(raw.parentId), type: raw.type as FloorType,
      footprint: parseFootprint(raw.footprint) };
  }
  if (raw.kind === 'child' && subTypes.includes(raw.type as SubType)) {
    return { kind: 'child', ...identity, parentId: id(raw.parentId), type: raw.type as SubType };
  }
  return invalid();
}

export interface LayoutImport {
  name: string;
  size: RoomSize;
  units: Array<{ name: string; type: FloorType; footprint: Footprint; note: string | null;
    children: Array<{ name: string; type: SubType }> }>;
}

/** The approved reference editor exports offsets on a fixed 560×500 canvas. */
export function parseApprovedLayout(input: unknown): LayoutImport {
  const raw = record(input);
  const size = parseRoomSize(raw);
  if (!Array.isArray(raw.units) || raw.units.length > 200) invalid();
  return { name: name(raw.roomName), size, units: raw.units.map(value => {
    const unit = record(value);
    const type = unit.type as FloorType;
    if (!floorTypes.includes(type)) invalid();
    // Legacy wall markers are architectural labels, not canonical editor values.
    const { wall: legacyWall, ...geometry } = unit;
    const shape = parseFootprint(geometry);
    if (shape.x + shape.w > 560 || shape.y + shape.h > 500) invalid();
    const caption = name(unit.name);
    const note = typeof unit.note === 'string' ? unit.note.trim().slice(0, 300) : null;
    const footprint: Footprint = {
      x: shape.x * size.widthMeters / 5.6, y: shape.y * size.depthMeters / 5,
      w: shape.w * size.widthMeters / 5.6, h: shape.h * size.depthMeters / 5,
      ...(legacyWall === 'back_left' ? { wall: 'north' } : legacyWall === 'back_right_corner' ? { wall: 'east' }
        : legacyWall === 'opposite_window' ? { wall: 'south' } : {}),
      ...(type === 'wall_feature' && /مكي[ّ]?ف|تكييف/u.test(caption) ? { elevation: 2.05, height: .42 }
        : type === 'wall_feature' && /نافذة/u.test(caption) ? { elevation: .95, height: .95 } : {}),
    };
    const children = unit.sublocations ?? [];
    if (!Array.isArray(children) || children.length > 50) invalid();
    return { name: caption, type, footprint, note, children: children.map(value => {
      const caption = name(record(value).name);
      const type: SubType = /درج|أدرج|أدراج/u.test(caption) ? 'drawer'
        : /سطح/u.test(caption) ? 'top_surface' : /صندوق/u.test(caption) ? 'box' : 'shelf';
      return { name: caption, type };
    }) };
  }) };
}

const locationQrPrefix = 'warehouse:location:';
export function locationQrText(locationId: string): string {
  return locationQrPrefix + encodeURIComponent(id(locationId));
}
export function readLocationQr(text: string): string | null {
  if (!text.startsWith(locationQrPrefix) || text.length > 1600) return null;
  try {
    const value = id(decodeURIComponent(text.slice(locationQrPrefix.length)));
    return locationQrText(value) === text ? value : null;
  } catch { return null; }
}
