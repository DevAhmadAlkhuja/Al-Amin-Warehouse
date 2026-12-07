import { contextBridge, ipcRenderer } from 'electron';
import { channels, type InventoryApi } from '../../shared/ipc';

const api: InventoryApi = {
  app: { status: () => ipcRenderer.invoke(channels.status) },
  items: {
    search: (request) => ipcRenderer.invoke(channels.searchItems, request),
    list: (request) => ipcRenderer.invoke(channels.listItems, request),
    details: (id) => ipcRenderer.invoke(channels.getItem, id),
    save: (draft) => ipcRenderer.invoke(channels.saveItem, draft),
  },
  locations: { list: () => ipcRenderer.invoke(channels.listLocations) },
  overview: { read: () => ipcRenderer.invoke(channels.overview) },
  branding: {
    read: () => ipcRenderer.invoke(channels.branding),
    pickLogo: () => ipcRenderer.invoke(channels.pickLogo),
  },
  connectors: {
    search: (request) => ipcRenderer.invoke(channels.searchConnectors, request),
    create: (draft) => ipcRenderer.invoke(channels.createConnector, draft),
    lookup: (ids) => ipcRenderer.invoke(channels.lookupConnectors, ids),
  },
  media: {
    read: (path) => ipcRenderer.invoke(channels.readMedia, path),
    cutout: (dataUrl) => ipcRenderer.invoke(channels.cutoutPhoto, dataUrl),
  },
  labels: {
    preview: (id) => ipcRenderer.invoke(channels.labelSvg, id),
    save: (request) => ipcRenderer.invoke(channels.saveLabels, request),
  },
};

contextBridge.exposeInMainWorld('api', api);
