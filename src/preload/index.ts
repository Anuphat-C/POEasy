import { contextBridge, ipcRenderer } from 'electron'
import type { AppState, OverlayScene, PoeasyApi } from '@shared/types'

function listen<T>(channel: string, cb: (value: T) => void): () => void {
  const handler = (_e: unknown, value: T): void => cb(value)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

const api: PoeasyApi = {
  getState: () => ipcRenderer.invoke('poeasy:get-state'),
  setConfig: (patch) => ipcRenderer.invoke('poeasy:set-config', patch),
  listLeagues: () => ipcRenderer.invoke('poeasy:list-leagues'),
  refreshPrices: () => ipcRenderer.invoke('poeasy:refresh-prices'),
  searchPrices: (query, limit) => ipcRenderer.invoke('poeasy:search-prices', query, limit),
  runOverlayCheck: () => ipcRenderer.invoke('poeasy:overlay-check'),
  checkForUpdates: () => ipcRenderer.invoke('poeasy:update-check'),
  installUpdate: () => ipcRenderer.invoke('poeasy:update-install'),
  onState: (cb) => listen<AppState>('poeasy:state', cb),
  onOverlayScene: (cb) => listen<OverlayScene>('poeasy:overlay-scene', cb)
}

contextBridge.exposeInMainWorld('poeasy', api)
