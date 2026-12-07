import { create } from 'zustand';
import { defaultInventory, type InventoryRequest } from '../shared/inventory';

export type View = 'overview' | 'inventory';

interface InventoryUi {
  view: View;
  filters: InventoryRequest;
  openOverview: () => void;
  openInventory: (filters?: Partial<InventoryRequest>) => void;
  setFilters: (patch: Partial<InventoryRequest>) => void;
  setPage: (page: number) => void;
  resetFilters: () => void;
}

export const useInventoryUi = create<InventoryUi>((set) => ({
  view: 'overview',
  filters: defaultInventory,
  openOverview: () => set({ view: 'overview' }),
  openInventory: (filters) => set((state) => ({
    view: 'inventory',
    filters: filters ? { ...defaultInventory, ...filters } : state.filters,
  })),
  setFilters: (patch) => set((state) => ({ filters: { ...state.filters, ...patch, page: 0 } })),
  setPage: (page) => set((state) => ({ filters: { ...state.filters, page } })),
  resetFilters: () => set({ filters: defaultInventory }),
}));
