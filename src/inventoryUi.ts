import { create } from 'zustand';
import { defaultInventory, type InventoryRequest } from '../shared/inventory';

export type View = 'overview' | 'inventory' | 'add' | 'edit' | 'details';

interface InventoryUi {
  view: View;
  itemId: string | null;
  filters: InventoryRequest;
  openOverview: () => void;
  openAdd: () => void;
  openItem: (id: string) => void;
  openEdit: (id: string) => void;
  openInventory: (filters?: Partial<InventoryRequest>) => void;
  setFilters: (patch: Partial<InventoryRequest>) => void;
  setPage: (page: number) => void;
  resetFilters: () => void;
}

export const useInventoryUi = create<InventoryUi>((set) => ({
  view: 'overview',
  itemId: null,
  filters: defaultInventory,
  openOverview: () => set({ view: 'overview', itemId: null }),
  openAdd: () => set({ view: 'add', itemId: null }),
  openItem: (id) => set({ view: 'details', itemId: id }),
  openEdit: (id) => set({ view: 'edit', itemId: id }),
  openInventory: (filters) => set((state) => ({
    view: 'inventory', itemId: null,
    filters: filters ? { ...defaultInventory, ...filters } : state.filters,
  })),
  setFilters: (patch) => set((state) => ({ filters: { ...state.filters, ...patch, page: 0 } })),
  setPage: (page) => set((state) => ({ filters: { ...state.filters, page } })),
  resetFilters: () => set({ filters: defaultInventory }),
}));
