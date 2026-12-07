import { contextBridge, ipcRenderer } from 'electron';
import { channels, type InventoryApi } from '../../shared/ipc';

const api: InventoryApi = {
  app: { status: () => ipcRenderer.invoke(channels.status) },
  items: {
    search: (request) => ipcRenderer.invoke(channels.searchItems, request),
    list: (request) => ipcRenderer.invoke(channels.listItems, request),
  },
  locations: { list: () => ipcRenderer.invoke(channels.listLocations) },
  overview: { read: () => ipcRenderer.invoke(channels.overview) },
  branding: {
    read: () => ipcRenderer.invoke(channels.branding),
    pickLogo: () => ipcRenderer.invoke(channels.pickLogo),
  },
  connectors: { search: (request) => ipcRenderer.invoke(channels.searchConnectors, request) },
};

contextBridge.exposeInMainWorld('api', api);
