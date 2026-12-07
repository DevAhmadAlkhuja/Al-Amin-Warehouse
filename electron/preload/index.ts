import { contextBridge, ipcRenderer } from 'electron';
import { channels, type InventoryApi } from '../../shared/ipc';

const api: InventoryApi = {
  app: { status: () => ipcRenderer.invoke(channels.status) },
  items: { search: (request) => ipcRenderer.invoke(channels.searchItems, request) },
  connectors: { search: (request) => ipcRenderer.invoke(channels.searchConnectors, request) },
};

contextBridge.exposeInMainWorld('api', api);
