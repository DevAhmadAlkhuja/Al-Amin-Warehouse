import { create } from 'zustand';
import { defaultInventory, type InventoryRequest } from '../shared/inventory';

export type View = 'overview' | 'inventory' | 'add' | 'edit' | 'details' | 'room' | 'reports' | 'loans' | 'audit' | 'backups' | 'accounts';

interface InventoryUi {
  view: View;
  itemId: string | null;
  filters: InventoryRequest;
  openOverview: () => void;
  openAdd: () => void;
  roomLocationId: string | null;
  openRoom: (locationId?: string) => void;
  openReports: () => void;
  openLoans: () => void;
  openAudit: () => void;
  openBackups: () => void;
  openAccounts: () => void;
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
  roomLocationId: null,
  openRoom: (locationId) => set({ view: 'room', itemId: null, roomLocationId: locationId ?? null }),
  openReports: () => set({ view: 'reports', itemId: null }),
  openLoans: () => set({ view: 'loans', itemId: null }),
  openAudit: () => set({ view: 'audit', itemId: null }),
  openAccounts: () => set({ view: 'accounts', itemId: null }),
  openBackups: () => set({ view: 'backups', itemId: null }),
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
