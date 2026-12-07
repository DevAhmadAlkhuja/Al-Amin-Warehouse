import type { InventoryLocation, ItemStatus, ItemType } from '../shared/inventory';

export const numberFormat = new Intl.NumberFormat('ar-SY', { maximumFractionDigits: 2 });

export const typeLabels: Record<ItemType, string> = {
  cable: 'كابل', adapter: 'محوّل', device: 'جهاز', consumable: 'مستهلكات',
};

export const statusLabels: Record<ItemStatus, string> = {
  working: 'شغّال', needs_check: 'بحاجة فحص', faulty: 'متعطّل',
};

export function locationLabel(id: string | null, byId: ReadonlyMap<string, InventoryLocation>): string {
  const ancestry: string[] = [];
  const seen = new Set<string>();
  let current = id;
  while (current && !seen.has(current)) {
    const location = byId.get(current);
    if (!location) break;
    seen.add(current);
    ancestry.unshift(location.name);
    current = location.parentId;
  }
  return ancestry.length ? ancestry.join(' / ') : 'بلا موقع';
}
