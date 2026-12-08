import { accountChannels } from '../../shared/accounts';
import { contextBridge, ipcRenderer } from 'electron';
import { channels, type InventoryApi } from '../../shared/ipc';

import { roomChannels } from '../../shared/room';
import { custodyChannels } from '../../shared/custody';
import { backupChannels } from '../../shared/backups';

const api: InventoryApi = {
  accounts: {
    state: () => ipcRenderer.invoke(accountChannels.state),
    setup: (draft) => ipcRenderer.invoke(accountChannels.setup, draft),
    signIn: (draft) => ipcRenderer.invoke(accountChannels.signIn, draft),
    signOut: () => ipcRenderer.invoke(accountChannels.signOut),
    list: () => ipcRenderer.invoke(accountChannels.list),
    create: (draft) => ipcRenderer.invoke(accountChannels.create, draft),
    setActive: (id, active) => ipcRenderer.invoke(accountChannels.active, id, active),
    setPassword: (request) => ipcRenderer.invoke(accountChannels.password, request),
    listArchived: offset => ipcRenderer.invoke(accountChannels.archives, offset),
    archive: (id, action) => ipcRenderer.invoke(accountChannels.archive, id, action),
  },
  room: {
    read: () => ipcRenderer.invoke(roomChannels.read),
    saveLabel: (id) => ipcRenderer.invoke(roomChannels.saveLabel, id),
    save: (draft) => ipcRenderer.invoke(roomChannels.save, draft),
    importLayout: () => ipcRenderer.invoke(roomChannels.importLayout),
  },
  custody: {
    available: (text) => ipcRenderer.invoke(custodyChannels.available, text),
    list: (query) => ipcRenderer.invoke(custodyChannels.list, query),
    checkout: (draft) => ipcRenderer.invoke(custodyChannels.checkout, draft),
    return: (draft) => ipcRenderer.invoke(custodyChannels.return, draft),
  },
  audit: { list: (query) => ipcRenderer.invoke(custodyChannels.audit, query) },
  backups: {
    create: () => ipcRenderer.invoke(backupChannels.create),
    restore: () => ipcRenderer.invoke(backupChannels.restore),
  },
  reports: {
    previewInventory: (filters) => ipcRenderer.invoke(channels.previewReport, filters),
    saveInventory: (request) => ipcRenderer.invoke(channels.saveReport, request),
  },
  app: { status: () => ipcRenderer.invoke(channels.status) },
  items: {
    search: (request) => ipcRenderer.invoke(channels.searchItems, request),
    list: (request) => ipcRenderer.invoke(channels.listItems, request),
    details: (id) => ipcRenderer.invoke(channels.getItem, id),
    save: (draft) => ipcRenderer.invoke(channels.saveItem, draft),
    splitStockUnit: (request) => ipcRenderer.invoke(channels.splitStockUnit, request),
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
