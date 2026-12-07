import type { RoomLocation, RoomSize } from '../../../shared/room';

export const wallSides = ['north', 'east', 'south', 'west'] as const;
export type WallSide = typeof wallSides[number];
export type Model = 'door' | 'window' | 'ac' | 'wood' | 'glass' | 'rack' | 'drawers' | 'towers' | 'zone';

const wallAngles: Record<WallSide, number> = { north: 0, east: -Math.PI / 2, south: Math.PI, west: Math.PI / 2 };
const heights: Record<Model, number> = { door: 2.12, window: .96, ac: .35, wood: 1.85, glass: 1.95,
  rack: 2.03, drawers: 1.05, towers: .48, zone: .24 };
const text = (value: string) => value.normalize('NFKC').toLowerCase()
  .replace(/[\p{M}ـ]/gu, '')
  .replace(/[إأآ]/gu, 'ا');

export function visualModel(location: Pick<RoomLocation, 'name' | 'type'>): Model {
  const name = text(location.name);
  switch (location.type) {
    case 'cabinet_closed': return 'wood';
    case 'cabinet_glass': return 'glass';
    case 'server_rack': return 'rack';
    case 'drawers': return 'drawers';
    case 'devices_zone': return 'towers';
    case 'wall_feature':
      if (/باب|door/u.test(name)) return 'door';
      if (/نافذ|شباك|window/u.test(name)) return 'window';
      if (/مكيف|تكييف|air condition/u.test(name)) return 'ac';
      return 'zone';
    default: return 'zone';
  }
}

export function unitGeometry(location: RoomLocation, size: RoomSize) {
  const area = location.footprint;
  if (!area) return null;
  const roomWidth = size.widthMeters;
  const roomDepth = size.depthMeters;
  const left = area.x / 100, back = area.y / 100, width = area.w / 100, depth = area.h / 100;
  const model = visualModel(location);
  const gaps: Record<WallSide, number> = { north: back, east: roomWidth - left - width,
    south: roomDepth - back - depth, west: left };
  const closest = wallSides.reduce((a, b) => gaps[b] + 1e-8 < gaps[a] ? b : a);
  const preferred = width >= depth ? (gaps.north < gaps.south ? 'north' : 'south')
    : (gaps.west < gaps.east ? 'west' : 'east');
  const wallMounted = model === 'door' || model === 'window' || model === 'ac';
  // A wall-mounted feature moved deep into a room remains editable rather than silently snapping
  // to a distant wall. The plan's coordinates are stored unchanged.
  const limit = wallMounted ? .2 : .43;
  const nearest = area.wall && gaps[area.wall] <= limit ? area.wall
    : gaps[preferred] - gaps[closest] <= .05 ? preferred : closest;
  const wall = gaps[nearest] <= limit ? nearest : null;
  const rotated = wall === 'east' || wall === 'west';
  let x = left + width / 2 - roomWidth / 2;
  let z = back + depth / 2 - roomDepth / 2;
  if (wallMounted && wall) {
    if (wall === 'north') z = -roomDepth / 2;
    if (wall === 'south') z = roomDepth / 2;
    if (wall === 'east') x = roomWidth / 2;
    if (wall === 'west') x = -roomWidth / 2;
  }
  // Old imports used the caption alone to apply window height to nearby device groups.
  const legacyWindowHeight = model === 'towers' && /نافذ/u.test(text(location.name)) &&
    area.elevation === .95 && area.height === .95 && !area.wall;
  const elevation = legacyWindowHeight ? 0 : area.elevation ?? (model === 'window' ? .95 : model === 'ac' ? 2.05 : 0);
  return { model, wall, x, z, width: rotated ? depth : width, depth: wallMounted && wall
    ? model === 'ac' ? .24 : .095 : rotated ? width : depth,
    height: legacyWindowHeight ? heights[model] : area.height ?? heights[model], elevation, angle: wall ? wallAngles[wall] : 0 };
}

type UnitGeometry = NonNullable<ReturnType<typeof unitGeometry>>;
export interface WallPanel { from: number; to: number; bottom: number; top: number }

/** Cut physical door/window holes from the shell without adding them to the map data. */
export function wallPanels(length: number, height: number, side: WallSide, units: UnitGeometry[]): WallPanel[] {
  const end = length / 2;
  const opening = units.filter(unit => unit.wall === side && (unit.model === 'door' || unit.model === 'window'))
    .map(unit => {
      const along = side === 'north' || side === 'south' ? unit.x : unit.z;
      return { from: Math.max(-end, along - unit.width / 2), to: Math.min(end, along + unit.width / 2),
        bottom: unit.elevation, top: Math.min(height, unit.elevation + unit.height) };
    }).filter(gap => gap.to > gap.from && gap.top > gap.bottom);
  const bounds = [...new Set([-end, end, ...opening.flatMap(gap => [gap.from, gap.to])])].sort((a, b) => a - b);
  return bounds.slice(1).flatMap((to, i) => {
    const from = bounds[i];
    if (to - from < .001) return [];
    const cuts = opening.filter(gap => gap.from < (from + to) / 2 && gap.to > (from + to) / 2)
      .sort((a, b) => a.bottom - b.bottom);
    const panels: WallPanel[] = [];
    let bottom = 0;
    for (const cut of cuts) {
      if (cut.bottom > bottom) panels.push({ from, to, bottom, top: cut.bottom });
      bottom = Math.max(bottom, cut.top);
    }
    if (bottom < height) panels.push({ from, to, bottom, top: height });
    return panels;
  });
}
