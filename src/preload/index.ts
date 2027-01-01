import { contextBridge, ipcRenderer } from 'electron'
import type { CheckedItem } from '@shared/history'
import type { PriceCheckView } from '@shared/pricecheck'
import type { OverlayHud } from '@shared/tools'
import type { AppState, ArtDownloadState, OverlayScene, PoeasyApi } from '@shared/types'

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
  priceTrend: (category, id) => ipcRenderer.invoke('poeasy:price-trend', category, id),
  pricesByName: (names) => ipcRenderer.invoke('poeasy:prices-by-name', names),
  craftData: () => ipcRenderer.invoke('poeasy:craft-data'),
  craftWeights: (page) => ipcRenderer.invoke('poeasy:craft-weights', page),
  runOverlayCheck: () => ipcRenderer.invoke('poeasy:overlay-check'),
  checkForUpdates: () => ipcRenderer.invoke('poeasy:update-check'),
  installUpdate: () => ipcRenderer.invoke('poeasy:update-install'),
  checkClipboardItem: () => ipcRenderer.invoke('poeasy:pc-clipboard'),
  priceCheck: {
    get: () => ipcRenderer.invoke('poeasy:pc-get'),
    search: (filters) => ipcRenderer.invoke('poeasy:pc-search', filters),
    choose: (name) => ipcRenderer.invoke('poeasy:pc-choose', name),
    tryOptions: () => ipcRenderer.invoke('poeasy:pc-try-options'),
    tryOn: (change, filters) => ipcRenderer.invoke('poeasy:pc-try', change, filters),
    searchBulk: () => ipcRenderer.invoke('poeasy:pc-bulk'),
    openReference: (site) => ipcRenderer.invoke('poeasy:pc-reference', site),
    close: () => ipcRenderer.invoke('poeasy:pc-close'),
    openTrade: (url) => ipcRenderer.invoke('poeasy:pc-open-trade', url),
    openTradeSearch: (filters) => ipcRenderer.invoke('poeasy:pc-open-trade-search', filters),
    onView: (cb) => listen<PriceCheckView>('poeasy:pc-view', cb)
  },
  history: {
    list: () => ipcRenderer.invoke('poeasy:history-list'),
    open: (id) => ipcRenderer.invoke('poeasy:history-open', id),
    remove: (id) => ipcRenderer.invoke('poeasy:history-remove', id),
    onChange: (cb) => listen<CheckedItem[]>('poeasy:history', cb)
  },
  art: {
    want: (names) => ipcRenderer.invoke('poeasy:art-want', names),
    onPicture: (cb) => listen<[string, string]>('poeasy:art-picture', ([key, url]) => cb(key, url)),
    download: () => ipcRenderer.invoke('poeasy:art-download'),
    state: () => ipcRenderer.invoke('poeasy:art-state'),
    onState: (cb) => listen<ArtDownloadState>('poeasy:art-state', cb)
  },
  inventory: {
    load: () => ipcRenderer.invoke('poeasy:inventory-load'),
    save: (inventory) => ipcRenderer.invoke('poeasy:inventory-save', inventory)
  },
  build: {
    listLocal: () => ipcRenderer.invoke('poeasy:build-list'),
    useFile: (path) => ipcRenderer.invoke('poeasy:build-use-file', path),
    useCode: (text) => ipcRenderer.invoke('poeasy:build-use-code', text),
    reload: () => ipcRenderer.invoke('poeasy:build-reload'),
    clear: () => ipcRenderer.invoke('poeasy:build-clear'),
    details: () => ipcRenderer.invoke('poeasy:build-details'),
    remove: (slot) => ipcRenderer.invoke('poeasy:build-remove', slot),
    tryItem: (text) => ipcRenderer.invoke('poeasy:build-try-item', text),
    wear: (slot, name, text) => ipcRenderer.invoke('poeasy:build-wear', slot, name, text),
    unwear: (slot) => ipcRenderer.invoke('poeasy:build-unwear', slot),
    art: (names, cachedOnly) => ipcRenderer.invoke('poeasy:item-art', names, !!cachedOnly),
    tree: () => ipcRenderer.invoke('poeasy:build-tree'),
    calcs: (query) => ipcRenderer.invoke('poeasy:build-calcs', query),
    pasteItem: () => ipcRenderer.invoke('poeasy:build-paste')
  },
  tools: {
    runSearch: (id) => ipcRenderer.invoke('poeasy:tool-search', id),
    timer: (action) => ipcRenderer.invoke('poeasy:tool-timer', action),
    addSheet: () => ipcRenderer.invoke('poeasy:tool-sheet-add'),
    removeSheet: (id) => ipcRenderer.invoke('poeasy:tool-sheet-remove', id),
    pickGameLog: () => ipcRenderer.invoke('poeasy:tool-log-pick'),
    newCraftLog: (name) => ipcRenderer.invoke('poeasy:tool-craft-new', name),
    openCraftLogs: () => ipcRenderer.invoke('poeasy:tool-craft-open')
  },
  onOverlayHud: (cb) => listen<OverlayHud>('poeasy:overlay-hud', cb),
  onState: (cb) => listen<AppState>('poeasy:state', cb),
  onOverlayScene: (cb) => listen<OverlayScene>('poeasy:overlay-scene', cb)
}

contextBridge.exposeInMainWorld('poeasy', api)
