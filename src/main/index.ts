import { join } from 'node:path'
import { BrowserWindow, Menu, Tray, app, ipcMain, nativeImage, screen } from 'electron'
import type { AppConfig } from '@shared/config'
import type { AppState, OverlayScene, PriceEntry } from '@shared/types'
import { ConfigStore } from './configStore'
import { GameWatcher } from './gameWatcher'
import { Hotkeys } from './hotkeys'
import { listLeagues } from './leagues'
import { PriceService } from './prices/priceService'
import { Updater } from './updater'
import { createMainWindow, createOverlayWindow, placeOverlay } from './windows'

const OVERLAY_CHECK_MS = 6000

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  void app.whenReady().then(start)
}

function resourcePath(file: string): string {
  const base = app.isPackaged ? join(process.resourcesPath, 'resources') : join(app.getAppPath(), 'resources')
  return join(base, file)
}

function start(): void {
  app.setAppUserModelId('app.poeasy.desktop')
  const dataDir = app.getPath('userData')

  const config = new ConfigStore(dataDir)
  const prices = new PriceService(join(dataDir, 'price-cache'))
  const game = new GameWatcher()

  let mainWindow: BrowserWindow | null = null
  const overlay = createOverlayWindow()
  let scene: OverlayScene = {
    mode: 'hidden',
    samples: [],
    smallCurrency: 'exalted',
    currencyIcons: { divine: null, exalted: null, chaos: null }
  }
  let checkTimer: NodeJS.Timeout | null = null
  let quitting = false
  const updater = new Updater(() => {
    quitting = true
  })

  const hotkeys = new Hotkeys(
    config.config.hotkeys,
    {
      openApp: () => showMainWindow(),
      overlayCheck: () => runOverlayCheck()
    },
    () => broadcast()
  )

  const state = (): AppState => ({
    version: app.getVersion(),
    config: config.config,
    game: game.state,
    prices: prices.state,
    hotkeys: hotkeys.state,
    update: updater.state
  })

  function broadcast(): void {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('poeasy:state', state())
  }

  function showMainWindow(): void {
    if (!mainWindow || mainWindow.isDestroyed()) {
      mainWindow = createMainWindow(resourcePath('icon.png'))
      mainWindow.once('ready-to-show', () => mainWindow?.show())
      mainWindow.on('close', (e) => {
        // Closing the window keeps POEasy running in the tray; Quit is in the tray menu.
        if (!quitting) {
          e.preventDefault()
          mainWindow?.hide()
        }
      })
    } else {
      if (mainWindow.isMinimized()) mainWindow.restore()
      mainWindow.show()
      mainWindow.focus()
    }
  }

  // ----- overlay -----

  function updateOverlay(): void {
    if (overlay.isDestroyed()) return
    const g = game.state
    const wantVisible = scene.mode !== 'hidden' && (g.foreground || !g.running)
    if (g.bounds) placeOverlay(overlay, g.bounds)
    else if (!g.running) placeOverlay(overlay, screen.getPrimaryDisplay().workArea)

    if (wantVisible && !overlay.isVisible()) overlay.showInactive()
    if (!wantVisible && overlay.isVisible()) overlay.hide()
  }

  function setScene(next: OverlayScene): void {
    scene = next
    overlay.webContents.send('poeasy:overlay-scene', scene)
    updateOverlay()
  }

  function pickSamples(): PriceEntry[] {
    const want = ['Divine Orb', 'Exalted Orb', 'Chaos Orb']
    const picked = want.map((n) => prices.get(n)).filter((e): e is PriceEntry => !!e)
    const omens = prices
      .search('omen', 100)
      .filter((e) => e.divine !== null)
      .slice(0, 6 - picked.length)
    return [...picked, ...omens]
  }

  function runOverlayCheck(): void {
    if (checkTimer) clearTimeout(checkTimer)
    setScene({
      mode: 'check',
      samples: pickSamples(),
      smallCurrency: config.config.smallCurrency,
      currencyIcons: prices.state.currencyIcons
    })
    checkTimer = setTimeout(() => {
      checkTimer = null
      setScene({ ...scene, mode: 'hidden' })
    }, OVERLAY_CHECK_MS)
  }

  // ----- tray -----

  const tray = new Tray(nativeImage.createFromPath(resourcePath('tray.png')))
  tray.setToolTip('POEasy')
  function buildTrayMenu(): void {
    const u = updater.state
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Open POEasy', click: () => showMainWindow() },
        { label: 'Check overlay position', click: () => runOverlayCheck() },
        { label: 'Refresh prices', click: () => void prices.refresh() },
        ...(u.status === 'ready'
          ? [{ label: `Restart to update to ${u.version}`, click: () => updater.install() }]
          : []),
        { type: 'separator' },
        { label: 'Quit POEasy', click: () => app.quit() }
      ])
    )
  }
  buildTrayMenu()
  tray.on('click', () => showMainWindow())

  // ----- wiring -----

  game.on('change', () => {
    hotkeys.setActive(game.state.foreground)
    updateOverlay()
    broadcast()
  })
  prices.on('change', () => broadcast())
  updater.on('change', () => {
    buildTrayMenu()
    broadcast()
  })
  config.on('change', (next: AppConfig, prev: AppConfig) => {
    hotkeys.setConfig(next.hotkeys)
    updater.setEnabled(next.autoUpdate)
    if (next.league !== prev.league) void prices.setLeague(next.league)
    broadcast()
  })

  ipcMain.handle('poeasy:get-state', () => state())
  ipcMain.handle('poeasy:set-config', (_e, patch: Partial<AppConfig>) => {
    config.update(patch)
    return state()
  })
  ipcMain.handle('poeasy:list-leagues', () => listLeagues())
  ipcMain.handle('poeasy:refresh-prices', () => prices.refresh())
  ipcMain.handle('poeasy:search-prices', (_e, query: string, limit?: number) =>
    prices.search(String(query ?? ''), Math.min(Number(limit) || 50, 200))
  )
  ipcMain.handle('poeasy:overlay-check', () => runOverlayCheck())
  ipcMain.handle('poeasy:update-check', () => updater.check())
  ipcMain.handle('poeasy:update-install', () => updater.install())
  overlay.webContents.on('did-finish-load', () => overlay.webContents.send('poeasy:overlay-scene', scene))

  app.on('second-instance', () => showMainWindow())
  app.on('before-quit', () => {
    quitting = true
    hotkeys.dispose()
    game.stop()
    prices.dispose()
    updater.dispose()
  })
  // Keep running in the tray when every window is closed.
  app.on('window-all-closed', () => undefined)

  game.start()
  updater.setEnabled(config.config.autoUpdate)
  void prices.setLeague(config.config.league)
  void listLeagues()
    .then((leagues) => {
      // First run: start on the current softcore challenge league rather than Standard.
      if (config.isFirstRun) {
        const challenge = leagues.find((l) => !/standard|hardcore|^hc /i.test(l.id))
        if (challenge) config.update({ league: challenge.id })
      }
    })
    .catch((err) => console.error('[leagues]', err))

  if (!config.config.startMinimized) showMainWindow()
}
