import type { InventoryApi } from '../shared/ipc';

declare global {
  interface Window {
    api: InventoryApi;
  }
}
