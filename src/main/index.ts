import { mkdir, rm, writeFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { BrowserWindow, Menu, Tray, app, dialog, ipcMain, nativeImage, protocol, screen, shell, session } from 'electron'
import { DEFAULT_CONFIG } from '@shared/config'
import { dpsStatFor } from '@shared/build'
import type { CalcsQuery } from '@shared/calcs'
import type { AppConfig } from '@shared/config'
import { type CraftData, pickableBases } from '@shared/craft'
import { passiveArtKey } from '@shared/itemArtNames'
import { Poe2dbWeights } from './craft/poe2db'
import { InventoryStore } from './inventoryStore'
import type { CheckFilters, TryChange } from '@shared/pricecheck'
import type { AppState, OverlayLabel, OverlayScene, PriceEntry } from '@shared/types'
import { BuildService } from './build/buildService'
import { ART_SCHEME, type ArtCatalog, ItemArt } from './build/itemArt'
import { ItemFrames } from './pricecheck/itemFrames'
import { PobClient } from './build/pobClient'
import { ConfigStore } from './configStore'
import { GameWatcher } from './gameWatcher'
import { userAgent } from './http'
import { ChatCommands, HIDEOUT } from './chatCommand'
import { Hotkeys } from './hotkeys'
import { keyOf, letGo, oncePerPress } from './input'
import { Leagues } from './leagues'
import { keepWaitsIn } from './siteWaits'
import { copyHoveredItem, itemTextFromClipboard } from './pricecheck/copyItem'
import { PriceHistory } from './pricecheck/history'
import { PriceCheckService } from './pricecheck/service'
import { type BundledLists, TradeData } from './pricecheck/tradeData'
import type { Augment } from './pricecheck/tryOn'
import { PriceService } from './prices/priceService'
import { PriceTrends } from './prices/trends'
import { GridArt } from './scan/gridArt'
import { type Catalog, buildCatalog } from './scan/matcher'
import { OcrClient } from './scan/ocrClient'
import { RunLog } from './runLog'
import { REFERENCE_NAMES, referenceLinks } from '@shared/links'
import { type OverlayHud, commandProblem, fillCommand, sheetUrl, WAYSTONE_SEARCH_ID } from '@shared/tools'
import { type WaystoneSearch, waystoneMods, waystoneSearch } from '@shared/waystoneSearch'
import { xpView } from '@shared/xp'
import { CraftLog } from './tools/craftLog'
import { GameLog, isPeaceful } from './tools/gameLog'
import { Sheets } from './tools/sheets'
import { Stopwatch } from './tools/stopwatch'
import { Dismiss } from './scan/dismiss'
import { type PanelLabels, PanelReader, type PressResult, REGION_WIDTH } from './scan/panelReader'
import { Updater } from './updater'
import { createMainWindow, createOverlayWindow, createPriceCheckWindow, placeOverlay } from './windows'
import { priceCheckBounds } from './panelPlace'

const OVERLAY_CHECK_MS = 6000

// Saved item pictures are shown straight from disk (poeasy-art://img/<file>), not sent as text.
protocol.registerSchemesAsPrivileged([{ scheme: ART_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }])

/**
 * Saving every picture starts this long after launch, once the app has settled. On a new install
 * nothing is there to show yet, so there it starts at once.
 */
const ART_START_MS = 20_000
/** Classes players craft most come first in the background picture download. */
const ART_FIRST = ['Ring', 'Amulet', 'Belt', 'Quiver', 'Focus', 'Gloves', 'Boots', 'Helmet']

// Opening POEasy again shows the running one. Listened for straight away: a second launch while
// this one is still starting (the first start after installing is slow) must not be lost.
let showMain: (() => void) | null = null
let mainWanted = false
if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('second-instance', () => (showMain ? showMain() : (mainWanted = true)))
  void app.whenReady().then(start)
}

function resourcePath(file: string): string {
  const base = app.isPackaged ? join(process.resourcesPath, 'resources') : join(app.getAppPath(), 'resources')
  return join(base, file)
}

function start(): void {
  app.setAppUserModelId('app.poeasy.desktop')
  const dataDir = app.getPath('userData')
  const runLog = new RunLog(join(dataDir, 'poeasy.log'))
  runLog.write(`start ${app.getVersion()}`)
  keepWaitsIn(join(dataDir, 'site-waits.json'), (line) => runLog.write(line))
  process.on('uncaughtExceptionMonitor', (err) => runLog.write(`error: ${err.stack ?? err}`))
  app.on('child-process-gone', (_e, d) => runLog.write(`${d.type} process gone: ${d.reason} (${d.exitCode})`))
  app.on('render-process-gone', (_e, _wc, d) => runLog.write(`window process gone: ${d.reason} (${d.exitCode})`))

  const config = new ConfigStore(dataDir)
  const leagues = new Leagues(join(dataDir, 'leagues.json'))
  const prices = new PriceService(join(dataDir, 'price-cache'), () => tradeData.bulkGroups())
  const game = new GameWatcher()
  const tradeData = new TradeData(join(dataDir, 'trade-cache'), () => import('./pricecheck/tradeLists.json').then((m) => m.default as unknown as BundledLists))
  const itemArt = new ItemArt(join(dataDir, 'game-art'), userAgent, fetch, () => import('./build/artNames.json').then((m) => m.default as ArtCatalog))
  // Pictures saved by earlier versions came from the wiki; the current game files replace them.
  void rm(join(dataDir, 'item-art'), { recursive: true, force: true, maxRetries: 3 }).catch((err) =>
    console.warn('[item-art] could not remove the old pictures:', err instanceof Error ? err.message : err)
  )
  const itemFrames = new ItemFrames(join(dataDir, 'item-frames'), userAgent)
  const sheets = new Sheets(join(dataDir, 'sheets'))
  protocol.handle(ART_SCHEME, async (req) => {
    if (new URL(req.url).hostname === 'sheet') {
      const sheet = await sheets.read(decodeURIComponent(new URL(req.url).pathname.slice(1)))
      return sheet ? new Response(new Uint8Array(sheet.bytes), { headers: { 'content-type': sheet.type } }) : new Response(null, { status: 404 })
    }
    if (new URL(req.url).hostname === 'frame') {
      const name = new URL(req.url).pathname.slice(1)
      const bytes = await itemFrames.file(name)
      // Pages load fonts only with leave from where they come from.
      const headers = { 'content-type': name.endsWith('.woff') ? 'font/woff' : 'image/webp', 'access-control-allow-origin': '*' }
      return bytes ? new Response(new Uint8Array(bytes), { headers }) : new Response(null, { status: 404 })
    }
    const path = new URL(req.url).pathname.slice(1)
    const bytes = new URL(req.url).hostname === 'item' ? await itemArt.byName(decodeURIComponent(path)) : await itemArt.file(path)
    return bytes
      ? new Response(new Uint8Array(bytes), { headers: { 'content-type': 'image/webp', 'cache-control': 'max-age=604800' } })
      : new Response(null, { status: 404 })
  })
  const pob = new PobClient()
  const build = new BuildService(pob, join(dataDir, 'build'), app.getPath('documents'), (source) =>
    config.update({ buildSource: source })
  )
  const priceCheck = new PriceCheckService(tradeData, prices, () => config.config.league, {
    current: () => {
      const s = build.state
      if (!s.source || s.status === 'none' || (s.status === 'error' && !s.summary)) return null
      return { name: s.source.name, dpsStat: dpsStatFor(s.summary?.stats) }
    },
    compare: (text) => build.compare(text)
  }, () => config.config.statFillPercent, () => config.config.onePerSeller, () => loadAugments())
  const ocr = new OcrClient()
  let catalog: Catalog | null = null
  let catalogFor: number | null = null
  const gridArt = new GridArt(prices, itemArt, ocr)
  const panels = new PanelReader(ocr, {
    area: () => game.physicalBounds,
    catalog: () => {
      // Rebuild only when a new set of prices arrives.
      const fetchedAt = prices.state.fetchedAt
      if (!catalog || catalogFor !== fetchedAt) {
        catalog = buildCatalog([...prices.all()])
        catalogFor = fetchedAt
      }
      return catalog
    },
    gridItems: () => gridArt.current()
  })

  let mainWindow: BrowserWindow | null = null
  const overlay = createOverlayWindow()
  const checkWindow = createPriceCheckWindow()
  let toastTimer: NodeJS.Timeout | null = null
  let scene: OverlayScene = {
    labels: [],
    mode: 'hidden',
    samples: [],
    smallCurrency: 'exalted',
    currencyIcons: { divine: null, exalted: null, chaos: null }
  }
  let checkTimer: NodeJS.Timeout | null = null
  let quitting = false
  /** The main window was opened with its key, over the game. */
  let overGame = false
  const updater = new Updater(() => {
    quitting = true
    runLog.because('installing an update')
  })

  const chat = new ChatCommands()
  const stashSearch = new ChatCommands()
  const gameLog = new GameLog()
  const stopwatch = new Stopwatch()
  const craftLog = new CraftLog(join(app.getPath('documents'), 'POEasy', 'Craft logs'))
  const hotkeys = new Hotkeys(
    config.config.hotkeys,
    {
      priceCheck: () => {
        letGo(config.config.hotkeys.priceCheck)
        void priceCheckFromGame()
      },
      hideout: () => {
        if (game.state.foreground) chat.run(HIDEOUT, keyOf(config.config.hotkeys.hideout))
      },
      panelPrices: oncePerPress(() => keyOf(config.config.hotkeys.panelPrices), () => void pricePanel()),
      // Held, it would show and hide the window over and over.
      openApp: oncePerPress(() => keyOf(config.config.hotkeys.openApp), () => toggleMainWindow()),
      overlayCheck: () => runOverlayCheck(),
      timer: oncePerPress(() => keyOf(config.config.hotkeys.timer), () => runTimer('toggle')),
      timerReset: () => runTimer('reset'),
      reference: oncePerPress(() => keyOf(config.config.hotkeys.reference), () => nextReference()),
      craftLog: () => {
        letGo(config.config.hotkeys.craftLog)
        void logCraft()
      }
    },
    () => broadcast()
  )

  const state = (): AppState => ({
    version: app.getVersion(),
    config: config.config,
    game: game.state,
    prices: prices.state,
    hotkeys: hotkeys.state,
    update: updater.state,
    panel: panels.state,
    build: build.state,
    tools: { gameLog: gameLog.state, timer: stopwatch.state, craftLog: craftLog.state, waystones: waystones() }
  })

  function broadcast(): void {
    // The price check needs it too: exchange rates, currency pictures and the chosen small currency.
    for (const w of [mainWindow, checkWindow]) if (w && !w.isDestroyed()) w.webContents.send('poeasy:state', state())
  }

  function showMainWindow(): void {
    if (!mainWindow || mainWindow.isDestroyed()) {
      mainWindow = createMainWindow(resourcePath('icon.png'))
      mainWindow.once('ready-to-show', () => mainWindow?.show())
      // The same key hides the window again, so it has to work while the window is in front.
      mainWindow.on('focus', () => hotkeys.setAppActive(true))
      mainWindow.on('blur', () => {
        hotkeys.setAppActive(false)
        if (mainWindow?.isAlwaysOnTop()) mainWindow.setAlwaysOnTop(false)
      })
      mainWindow.on('hide', () => hotkeys.setAppActive(false))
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

  /** The Open POEasy key: shows the window over the game, and pressed again goes back to the game. */
  function toggleMainWindow(): void {
    if (mainWindow && !mainWindow.isDestroyed() && mainWindow.isVisible() && mainWindow.isFocused()) {
      mainWindow.hide()
      game.focusGame()
      return
    }
    showMainWindow()
    if (mainWindow && game.state.foreground) putOverGame(mainWindow)
  }

  /** Lifts the window over the game picture, on the screen the game is on. */
  function putOverGame(win: BrowserWindow): void {
    const g = game.state.bounds
    if (!g) return
    const at = screen.getDisplayMatching(g)
    if (screen.getDisplayMatching(win.getBounds()).id !== at.id) {
      const { width, height } = win.getBounds()
      const a = at.workArea
      const w = Math.min(width, a.width)
      const h = Math.min(height, a.height)
      win.setBounds({ x: Math.round(a.x + (a.width - w) / 2), y: Math.round(a.y + (a.height - h) / 2), width: w, height: h })
    }
    win.setAlwaysOnTop(true, 'pop-up-menu')
    overGame = true
  }

  /** Clicking back into the game puts the window away, unless it was moved to another screen. */
  function leaveGame(): void {
    if (!overGame || !game.state.foreground || !mainWindow || mainWindow.isDestroyed() || mainWindow.isFocused()) return
    overGame = false
    const g = game.state.bounds
    if (g && screen.getDisplayMatching(g).id === screen.getDisplayMatching(mainWindow.getBounds()).id) mainWindow.hide()
  }

  // ----- overlay -----

  function updateOverlay(): void {
    if (overlay.isDestroyed()) return
    const g = game.state
    const hudShown = g.foreground && !!(hud.xp || hud.timer || hud.reference)
    const wantVisible = hudShown || ((scene.mode !== 'hidden' || scene.labels.length > 0) && (g.foreground || !g.running))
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

  // ----- experience, stopwatch, notes and pictures -----

  /** Which of the notes and pictures is on screen; null for none. */
  let referenceAt: number | null = null
  let hud: OverlayHud = { place: 'bottom', xp: null, timer: null, reference: null }

  function references(): NonNullable<OverlayHud['reference']>[] {
    const { notes, sheets: pictures } = config.config
    return [
      ...(notes.trim() ? [{ kind: 'notes' as const, text: notes }] : []),
      ...pictures.map((s) => ({ kind: 'picture' as const, url: sheetUrl(s), name: s.name }))
    ]
  }
  function updateHud(): void {
    const { characters, area } = gameLog.state
    const character = characters.find((c) => c.name === config.config.xpCharacter) ?? characters[0]
    const next: OverlayHud = {
      place: config.config.hudPlace,
      xp: config.config.xpTracker && character && area && !isPeaceful(area.code) ? xpView(character.level, area.level) : null,
      timer: stopwatch.state,
      reference: referenceAt === null ? null : (references()[referenceAt] ?? null)
    }
    if (JSON.stringify(next) === JSON.stringify(hud)) return
    hud = next
    if (overlay.isDestroyed()) return
    overlay.webContents.send('poeasy:overlay-hud', hud)
    updateOverlay()
  }
  function runTimer(action: 'toggle' | 'reset'): void {
    if (action === 'toggle') stopwatch.toggle()
    else stopwatch.reset()
    updateHud()
    broadcast()
  }
  /** Each press shows the next one; after the last, nothing. */
  function nextReference(): void {
    const all = references()
    if (!all.length) return toast('Add notes or pictures on the Tools page of POEasy first.')
    const next = referenceAt === null ? 0 : referenceAt + 1
    referenceAt = next < all.length ? next : null
    updateHud()
  }
  gameLog.on('change', () => {
    updateHud()
    broadcast()
  })
  /** The log is read only for what the player switched on: the penalty, or a command for the last whisper. */
  /** Mods a waystone can have, from the trade site's list. */
  let mapStats: string[] = []
  let waystonesFor = ''
  let waystonesNow: WaystoneSearch = { text: null, leftOut: [] }
  function waystones(): WaystoneSearch {
    const { mapMods, waystoneSearch: choice } = config.config
    const key = JSON.stringify([mapMods, choice.careful, choice.good, mapStats.length])
    if (key !== waystonesFor) {
      waystonesFor = key
      waystonesNow = waystoneSearch(mapMods, choice, mapStats)
    }
    return waystonesNow
  }
  function searchWaystones(key: number | null = null): boolean {
    const { text, leftOut } = waystones()
    if (!game.state.foreground) return false
    if (!text) {
      toast('Mark waystone mods first: price check a waystone and press its mods.')
      return false
    }
    const done = stashSearch.search(text, key)
    const missed = leftOut.filter((m) => m.mark !== 'good').length
    if (done && missed) toast(`${missed} of your marked mods did not fit in the search. Check the waystones for them.`)
    return done
  }
  function syncTools(): void {
    const c = config.config
    void gameLog.set(c.xpTracker || c.commands.some((x) => x.hotkey && /@last\b/i.test(x.text)), c.gameLog)
    const waystoneKey = c.waystoneSearch.hotkey
    hotkeys.setOwn([
      ...(waystoneKey ? [{ id: WAYSTONE_SEARCH_ID, accel: waystoneKey, run: () => void searchWaystones(keyOf(waystoneKey)) }] : []),
      ...c.searches.flatMap((s) => (s.hotkey && s.text ? [{ id: s.id, accel: s.hotkey, run: () => runSearch(s.id, keyOf(s.hotkey!)) }] : [])),
      ...c.commands.flatMap((x) => (x.hotkey && !commandProblem(x.text) ? [{ id: x.id, accel: x.hotkey, run: () => runCommand(x.id) }] : []))
    ])
    updateHud()
  }
  function runSearch(id: string, key: number | null = null): boolean {
    if (id === WAYSTONE_SEARCH_ID) return searchWaystones(key)
    const search = config.config.searches.find((s) => s.id === id)
    return !!search?.text && game.state.foreground && stashSearch.search(search.text, key)
  }
  function runCommand(id: string): void {
    const command = config.config.commands.find((x) => x.id === id)
    if (!command || !game.state.foreground || commandProblem(command.text)) return
    const line = fillCommand(command.text, gameLog.lastWhisper)
    if (line === null) return toast('Nobody has whispered yet.')
    chat.run(line, keyOf(command.hotkey!))
  }
  let logging = false
  async function logCraft(): Promise<void> {
    if (!game.state.foreground || logging) return
    logging = true
    try {
      const text = await copyHoveredItem()
      toast(text ? await craftLog.add(text) : 'Hover an item, then press the craft log key.')
      broadcast()
    } finally {
      logging = false
    }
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
      ...scene,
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

  // ----- panel prices -----

  /** Turns OCR boxes (physical screen pixels) into tag positions inside the overlay window. */
  function toOverlayLabels({ matches, best }: PanelLabels): OverlayLabel[] {
    const b = game.state.bounds
    if (!b) return []
    return matches.map((m, i) => {
      // Grid pictures get their tag on the lower part of their last row; names get it after the name.
      const cell = m.place === 'cell'
      const anchor = cell
        ? screen.screenToDipPoint({ x: m.box.x + m.box.w / 2, y: m.box.y + m.box.h - (m.cell?.size ?? m.box.h) * 0.22 })
        : screen.screenToDipPoint({ x: m.box.x + m.box.w, y: m.box.y + m.box.h / 2 })
      return {
        // Grid tags are keyed by their cell, so a pixel of drift between reads does not redraw them.
        key: m.cell ? `${m.entry.id}:cell:${m.cell.col},${m.cell.row}` : `${m.entry.id}:${Math.round(m.box.y)}`,
        x: Math.round(anchor.x - b.x + (cell ? 0 : 14)),
        y: Math.round(anchor.y - b.y),
        ...(cell ? { centered: true } : {}),
        entry: m.entry,
        quantity: m.quantity,
        confidence: m.confidence,
        best: i === best
      }
    })
  }

  const PRESS_SAYS: Partial<Record<PressResult, string>> = {
    'no-panel': 'Open the Ritual favours window or the Expedition rune page first.',
    'no-prices': 'Nothing here has a price.',
    'not-ready': 'Prices are still loading. Try again in a moment.',
    'no-pictures': 'Item pictures are still loading. Ritual prices need them, so try again in a moment.',
    failed: 'Could not read the screen. POEasy tells why on its Overview page.'
  }
  async function pricePanel(): Promise<void> {
    if (!game.state.foreground) return
    const result = await panels.press()
    if (result === 'busy') return
    runLog.write(`panel prices: ${result}, ${panels.state.found} found in ${panels.state.lastReadMs} ms`)
    if (PRESS_SAYS[result]) toast(PRESS_SAYS[result])
  }
  const dismiss = new Dismiss(
    () => panels.clear(),
    () => {
      const at = screen.dipToScreenPoint(screen.getCursorScreenPoint())
      const area = game.physicalBounds
      // The right half is the inventory, where bought items are put away.
      if (area && at.x < area.x + area.width * REGION_WIDTH) panels.clicked(at.x, at.y)
    }
  )
  panels.on('labels', (found: PanelLabels) => {
    if (found.matches.length) dismiss.watch()
    else dismiss.stop()
    setScene({
      ...scene,
      labels: toOverlayLabels(found),
      smallCurrency: config.config.smallCurrency,
      currencyIcons: prices.state.currencyIcons
    })
  })
  panels.on('state', () => broadcast())
  // Have the Ritual pictures ready before the window opens: which ones is known once prices are.
  prices.on('change', () => void gridArt.load())
  void gridArt.load()

  // ----- price check -----

  function toast(message: string): void {
    if (toastTimer) clearTimeout(toastTimer)
    setScene({ ...scene, mode: 'toast', message })
    toastTimer = setTimeout(() => {
      toastTimer = null
      if (scene.mode === 'toast') setScene({ ...scene, mode: 'hidden' })
    }, 2200)
  }

  function showPriceCheck(): void {
    const g = game.state
    const area = g.bounds ?? screen.getPrimaryDisplay().workArea
    checkWindow.setBounds(priceCheckBounds(area))
    checkWindow.show()
    checkWindow.focus()
  }

  function closePriceCheck(): void {
    if (!checkWindow.isVisible()) return
    checkWindow.hide()
    game.focusGame()
  }

  let checking = false
  /** A held key presses its hotkey again about every 33 ms; nobody presses that fast. */
  const HELD_MS = 100
  let pressedAt = -Infinity
  /** When the key was pressed, while its listings are on their way. */
  let listingsSince: number | null = null
  async function priceCheckFromGame(): Promise<void> {
    // A second press while the first is still copying would only copy the same item again.
    const held = Date.now() - pressedAt < HELD_MS
    pressedAt = Date.now()
    if (!game.state.foreground || checking || held) return
    checking = true
    try {
      const pressed = Date.now()
      const text = await copyHoveredItem()
      const copied = Date.now()
      if (!text) {
        runLog.write(`price check: the game copied nothing in ${copied - pressed} ms`)
        toast('Hover an item, then press the price check key.')
        return
      }
      if (!(await priceCheck.open(text))) return
      const ready = Date.now()
      showPriceCheck()
      runLog.write(`price check: panel after ${Date.now() - pressed} ms (copy ${copied - pressed}, read ${ready - copied}, show ${Date.now() - ready})`)
      listingsSince = priceCheck.view.phase === 'searching' ? pressed : null
      // Refused before the panel was up, as during a wait.
      if (priceCheck.view.phase === 'error') runLog.write(`price check: no answer, ${priceCheck.view.error}`)
    } finally {
      checking = false
    }
  }

  // Loaded ahead of the first price check, once the windows are up.
  setTimeout(
    () =>
      void tradeData
        .ready()
        .then(({ stats }) => {
          mapStats = waystoneMods(stats.textsOf('explicit'))
          broadcast()
        })
        .catch(() => undefined),
    1500
  )

  async function priceCheckFromClipboard(): Promise<boolean> {
    const text = await itemTextFromClipboard()
    if (!text || !(await priceCheck.open(text))) return false
    showPriceCheck()
    return true
  }

  // Developer aid: POEASY_TEST_ITEM_FILE price-checks the item text in that file shortly after start,
  // so the panel can be tried without touching the clipboard.
  const testItemFile = process.env.POEASY_TEST_ITEM_FILE
  if (testItemFile && !app.isPackaged) {
    setTimeout(async () => {
      try {
        // POEASY_TEST_ITEM_QUIET=1 keeps the panel hidden (read it with DevTools), e.g. over a game.
        if ((await priceCheck.open(readFileSync(testItemFile, 'utf8'))) && process.env.POEASY_TEST_ITEM_QUIET !== '1')
          showPriceCheck()
      } catch (err) {
        console.warn('POEASY_TEST_ITEM_FILE:', err)
      }
    }, 8000)
  }

  const history = new PriceHistory(dataDir)
  history.on('change', () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('poeasy:history', history.list)
  })
  ipcMain.handle('poeasy:history-list', () => history.list)
  ipcMain.handle('poeasy:history-open', async (_e, id: unknown) => {
    const entry = history.get(String(id))
    if (entry && (await priceCheck.open(entry.text, entry))) showPriceCheck()
  })
  ipcMain.handle('poeasy:history-remove', (_e, id?: unknown) => history.remove(typeof id === 'string' ? id : undefined))

  priceCheck.on('change', (view) => {
    history.note(view, priceCheck.itemText, prices.state)
    if (listingsSince && (view.phase === 'done' || view.phase === 'error')) {
      runLog.write(`price check: ${view.phase === 'done' ? 'listings' : 'no answer'} after ${Date.now() - listingsSince} ms`)
      listingsSince = null
    }
    checkWindow.webContents.send('poeasy:pc-view', view)
    // Developer aid: POEASY_CAPTURE_DIR saves a picture of the panel after each step.
    const dir = process.env.POEASY_CAPTURE_DIR
    if (dir && !app.isPackaged) {
      setTimeout(async () => {
        const img = await checkWindow.webContents.capturePage()
        await writeFile(join(dir, `pricecheck-${view.phase}.png`), img.toPNG())
      }, 600)
    }
  })
  // Clicking back into the game closes the panel, like a tooltip.
  checkWindow.on('blur', () => {
    if (checkWindow.isVisible()) checkWindow.hide()
  })

  // ----- tray -----

  const tray = new Tray(nativeImage.createFromPath(resourcePath('tray.png')))
  tray.setToolTip('POEasy')
  function buildTrayMenu(): void {
    const u = updater.state
    tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: 'Open POEasy', click: () => showMainWindow() },
        { label: 'Price check item on clipboard', click: () => void priceCheckFromClipboard() },
        { label: 'Check overlay position', click: () => runOverlayCheck() },
        { label: 'Refresh prices', click: () => void prices.refresh() },
        ...(u.status === 'ready'
          ? [{ label: `Restart to update to ${u.version}`, click: () => updater.install() }]
          : []),
        { type: 'separator' },
        {
          label: 'Quit POEasy',
          click: () => {
            runLog.because('Quit in the tray menu')
            app.quit()
          }
        }
      ])
    )
  }
  buildTrayMenu()
  tray.on('click', () => showMainWindow())

  // ----- wiring -----

  game.on('change', () => {
    hotkeys.setActive(game.state.foreground)
    leaveGame()
    if (!game.state.foreground) panels.clear()
    updateOverlay()
    broadcast()
  })
  const trends = new PriceTrends(join(dataDir, 'price-cache'))
  prices.on('fetched', (league: string, at: number, entries: PriceEntry[]) => void trends.note(league, at, entries, prices.state.exaltedPerDivine, prices.state.chaosPerDivine))
  prices.on('change', () => broadcast())
  build.on('change', () => broadcast())
  updater.on('change', () => {
    buildTrayMenu()
    broadcast()
  })
  config.on('change', (next: AppConfig, prev: AppConfig) => {
    hotkeys.setConfig(next.hotkeys)
    updater.setEnabled(next.autoUpdate)
    if (next.league !== prev.league) void prices.setLeague(next.league)
    syncTools()
    broadcast()
  })

  ipcMain.handle('poeasy:get-state', () => state())
  ipcMain.handle('poeasy:set-config', (_e, patch: Partial<AppConfig>) => {
    config.update(patch)
    return state()
  })
  ipcMain.handle('poeasy:list-leagues', () => leagues.list())
  ipcMain.handle('poeasy:price-trend', (_e, category: unknown, id: unknown) => {
    const entry = prices.all().find((e) => e.category === category && e.id === id)
    return entry ? trends.of(prices.state.league, entry) : null
  })
  ipcMain.handle('poeasy:refresh-prices', () => prices.refresh())
  ipcMain.handle('poeasy:search-prices', (_e, query: string, limit?: number) =>
    prices.search(String(query ?? ''), Math.min(Number(limit) || 50, 200))
  )
  ipcMain.handle('poeasy:overlay-check', () => runOverlayCheck())
  ipcMain.handle('poeasy:pc-clipboard', () => priceCheckFromClipboard())
  ipcMain.handle('poeasy:pc-get', () => priceCheck.view)
  ipcMain.handle('poeasy:pc-search', (_e, filters: CheckFilters) => priceCheck.search(filters))
  ipcMain.handle('poeasy:pc-choose', (_e, name: unknown) => priceCheck.choose(typeof name === 'string' ? name : null))
  ipcMain.handle('poeasy:pc-close', () => closePriceCheck())
  ipcMain.handle('poeasy:pc-open-trade', (_e, url: string) => {
    // Only ever open the official trade site from here.
    if (typeof url === 'string' && url.startsWith('https://www.pathofexile.com/trade2/')) {
      void shell.openExternal(url)
    }
  })
  ipcMain.handle('poeasy:pc-open-trade-search', (_e, filters: CheckFilters) => {
    if (!filters || !Array.isArray(filters.stats)) return
    const url = priceCheck.tradeLink(filters)
    if (url) void shell.openExternal(url)
  })
  ipcMain.handle('poeasy:build-list', () => build.listLocal())
  ipcMain.handle('poeasy:build-use-file', async (_e, path: string) => {
    // Only files from PoB's own build list can be opened from the window.
    const list = await build.listLocal()
    if (!list.builds.some((b) => b.path === path)) return 'That build is no longer in Path of Building\'s build folder.'
    return build.useFile(path)
  })
  ipcMain.handle('poeasy:build-use-code', (_e, text: string) => build.useCode(String(text ?? '').slice(0, 2_000_000)))
  ipcMain.handle('poeasy:build-reload', () => build.reload())
  ipcMain.handle('poeasy:build-clear', () => build.clear())
  ipcMain.handle('poeasy:build-details', () => build.details())
  // Runes and the like, read once from the engine, when the player first tries one.
  let augments: Promise<Augment[]> | null = null
  function loadAugments(): Promise<Augment[]> {
    augments ??= pob
      .request<{ augments?: Augment[] }>('augments', {}, 60_000)
      .then((raw) => (raw.augments ?? []).map((a) => ({ name: a.name, slots: { ...a.slots } })))
      .catch((err) => {
        augments = null
        throw err
      })
    return augments
  }
  ipcMain.handle('poeasy:tool-search', async (_e, id: unknown) => {
    if (!game.state.running) return false
    // Pressed in POEasy's window: the game comes to the front first, then gets the keys.
    game.focusGame()
    for (let i = 0; i < 20 && !game.state.foreground; i++) await new Promise((r) => setTimeout(r, 50))
    return runSearch(String(id))
  })
  ipcMain.handle('poeasy:tool-timer', (_e, action: unknown) => runTimer(action === 'reset' ? 'reset' : 'toggle'))
  /** An open window of the file dialog sits in front of POEasy's own. */
  const pickFile = async (title: string, filters: Electron.FileFilter[]): Promise<string | null> => {
    const options: Electron.OpenDialogOptions = { title, filters, properties: ['openFile'] }
    const picked = mainWindow && !mainWindow.isDestroyed() ? await dialog.showOpenDialog(mainWindow, options) : await dialog.showOpenDialog(options)
    return picked.canceled ? null : (picked.filePaths[0] ?? null)
  }
  ipcMain.handle('poeasy:tool-sheet-add', async () => {
    try {
      const path = await pickFile('Pick a picture to show over the game', [{ name: 'Pictures', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }])
      if (path) config.update({ sheets: [...config.config.sheets, await sheets.add(path)] })
      return null
    } catch (err) {
      return err instanceof Error ? err.message : String(err)
    }
  })
  ipcMain.handle('poeasy:tool-sheet-remove', async (_e, id: unknown) => {
    const sheet = config.config.sheets.find((s) => s.id === id)
    if (!sheet) return
    referenceAt = null
    config.update({ sheets: config.config.sheets.filter((s) => s !== sheet) })
    await sheets.remove(sheet).catch(() => undefined)
  })
  ipcMain.handle('poeasy:tool-log-pick', async () => {
    const path = await pickFile("Pick the game's Client.txt, in its logs folder", [{ name: 'Game log', extensions: ['txt'] }])
    if (path && !/client\.txt$/i.test(path)) return 'That is not the game log. It is called Client.txt, in the logs folder of the game.'
    if (path) config.update({ gameLog: path })
    return null
  })
  ipcMain.handle('poeasy:tool-craft-new', async (_e, name: unknown) => {
    await craftLog.start(typeof name === 'string' ? name : '')
    broadcast()
  })
  ipcMain.handle('poeasy:tool-craft-open', async () => {
    await mkdir(craftLog.dir, { recursive: true })
    await shell.openPath(craftLog.dir)
  })
  ipcMain.handle('poeasy:pc-reference', (_e, site: unknown) => {
    const { item, baseType } = priceCheck.view
    // The addresses are made here, so the panel can only ever open these sites.
    const link = item && typeof site === 'string' && site in REFERENCE_NAMES && referenceLinks(item, baseType, priceCheck.itemText).find((l) => l.site === site)
    if (link) void shell.openExternal(link.url)
  })
  ipcMain.handle('poeasy:pc-try-options', async () => {
    try {
      return { ok: true, result: await priceCheck.tryOptions() }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  })
  ipcMain.handle('poeasy:pc-try', (_e, change: unknown, filters: unknown) => {
    const c = change as { kind?: unknown; sockets?: unknown; name?: unknown; quality?: unknown } | null
    const name = (v: unknown): string | null => (typeof v === 'string' ? v.slice(0, 200) : null)
    const clean: TryChange | null =
      c?.kind === 'rune' && Array.isArray(c.sockets)
        ? { kind: 'rune', sockets: c.sockets.slice(0, 10).map(name) }
        : c?.kind === 'catalyst' && Number.isFinite(c.quality)
          ? { kind: 'catalyst', name: name(c.name) ?? '', quality: Number(c.quality) }
          : null
    const f = filters as CheckFilters | null
    return priceCheck.tryOn(clean, f && Array.isArray(f.stats) && Array.isArray(f.equipment) ? f : null)
  })
  // Crafting: PoB's bases and mods, read once from the engine (about 7 ms once it runs).
  let craftData: Promise<CraftData> | null = null
  const loadCraftData = (): Promise<CraftData> =>
    (craftData ??= pob.request<CraftData>('craftdata', {}, 60_000).then((raw) => ({
        pobVersion: raw.pobVersion ?? null,
        bases: (raw.bases ?? []).map((b) => ({ ...b, tags: [...(b.tags ?? [])], implicits: [...(b.implicits ?? [])] })),
        mods: (raw.mods ?? []).map((m) => ({
          ...m,
          lines: [...(m.lines ?? [])],
          statOrder: [...(m.statOrder ?? [])],
          tags: [...(m.tags ?? [])],
          weightKey: [...(m.weightKey ?? [])],
          weightVal: [...(m.weightVal ?? [])]
        })),
        essences: (raw.essences ?? []).map((e) => ({ ...e, mods: Array.isArray(e.mods) ? {} : { ...e.mods } }))
      })))
  ipcMain.handle('poeasy:craft-data', async () => {
    try {
      return { ok: true, result: await loadCraftData() }
    } catch (err) {
      craftData = null
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  })
  const poe2db = new Poe2dbWeights(join(dataDir, 'craft', 'poe2db'), userAgent)
  ipcMain.handle('poeasy:craft-weights', async (_e, page: unknown) => {
    try {
      return { ok: true, result: await poe2db.weights(String(page)) }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  })
  ipcMain.handle('poeasy:prices-by-name', (_e, names: unknown) => {
    const out: Record<string, PriceEntry> = {}
    if (Array.isArray(names))
      for (const n of names.slice(0, 200)) {
        const entry = typeof n === 'string' ? prices.get(n) : undefined
        if (entry) out[n as string] = entry
      }
    return out
  })
  ipcMain.handle('poeasy:build-paste', async () => {
    const text = await itemTextFromClipboard()
    return text ? text.slice(0, 20000) : null
  })
  ipcMain.handle('poeasy:build-tree', async () => {
    try {
      return { ok: true, result: await build.tree() }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  })
  ipcMain.handle('poeasy:build-calcs', async (_e, query: unknown) => {
    try {
      const q = (query && typeof query === 'object' ? query : {}) as CalcsQuery
      return { ok: true, result: await build.calcs(q) }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  })
  ipcMain.handle('poeasy:item-art', (_e, names: unknown, cachedOnly: unknown) =>
    itemArt.pictures(Array.isArray(names) ? names.filter((n): n is string => typeof n === 'string').slice(0, 2000) : [], {
      cachedOnly: cachedOnly === true
    })
  )
  /**
   * Every picture the app shows, saved once on this computer in the background: craftable bases
   * (most crafted classes first), skill gems, uniques, then the passive tree's notables, keystones
   * and ascendancy passives. Started at the first launch; later launches only fetch what a new
   * patch added. Settings and the Craft page can start it too.
   */
  async function saveAllArt(): Promise<void> {
    void itemFrames.save()
    const data = await loadCraftData().catch(() => null)
    const rank = (type: string): number => (ART_FIRST.includes(type) ? ART_FIRST.indexOf(type) : ART_FIRST.length)
    const bases = data
      ? pickableBases(data)
          .sort((a, b) => rank(a.type) - rank(b.type) || b.level - a.level)
          .map((b) => b.name)
      : []
    const { gems, uniques } = await itemArt.groups()
    const tree = await pob.request<{ icons?: string[] }>('treeicons', {}, 60_000).catch(() => null)
    const passives = (Array.isArray(tree?.icons) ? tree.icons : []).map(passiveArtKey)
    // Mostly there already (see GridArt), before all others.
    const priced = [...prices.all(), ...prices.uniques()].map((e) => e.name)
    await itemArt.download([...priced, ...bases, ...gems, ...uniques], passives)
  }
  void itemArt.bytesOnDisk().then((bytes) => {
    setTimeout(() => void saveAllArt().catch(() => undefined), bytes ? ART_START_MS : 0)
    // Which bases there are is known once the engine runs, seconds from now. Uniques need no engine.
    if (!bytes) void itemArt.groups().then(({ uniques }) => itemArt.want(uniques)).catch(() => undefined)
  })
  ipcMain.handle('poeasy:art-download', () => {
    void saveAllArt().catch(() => undefined)
  })
  ipcMain.handle('poeasy:art-state', () => itemArt.state)
  ipcMain.handle('poeasy:art-want', (_e, names: unknown) => {
    // Not awaited: pictures arrive one by one as 'poeasy:art-picture'.
    void itemArt.want(Array.isArray(names) ? names.filter((n): n is string => typeof n === 'string').slice(0, 2000) : [])
  })
  itemArt.on('picture', (key: string, url: string) => {
    // The price check panel shows pictures too, of the uniques an unidentified item can be.
    for (const w of [mainWindow, checkWindow]) if (w && !w.isDestroyed()) w.webContents.send('poeasy:art-picture', [key, url])
  })
  itemArt.on('state', (s) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('poeasy:art-state', s)
  })
  ipcMain.handle('poeasy:build-remove', async (_e, slot: string) => {
    try {
      return { ok: true, result: await build.remove(String(slot ?? '').slice(0, 100)) }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  })
  /** An error message, or null when it worked. */
  const said = (work: Promise<void>): Promise<string | null> =>
    work.then(() => null).catch((err: unknown) => (err instanceof Error ? err.message : String(err)))
  ipcMain.handle('poeasy:build-wear', (_e, slot: unknown, name: unknown, text: unknown) =>
    said(build.wear(String(slot).slice(0, 100), String(name).slice(0, 200), String(text).slice(0, 20_000)))
  )
  ipcMain.handle('poeasy:build-unwear', (_e, slot?: unknown) => said(build.unwear(slot ? String(slot).slice(0, 100) : undefined)))
  const inventory = new InventoryStore(dataDir)
  // Export in the inventory: name the save window and start in Documents.
  session.defaultSession.on('will-download', (_e, item) => {
    if (!item.getURL().startsWith('blob:')) return
    item.setSaveDialogOptions({
      title: 'Export inventory',
      defaultPath: join(app.getPath('documents'), item.getFilename()),
      filters: [{ name: 'POEasy inventory', extensions: ['json'] }]
    })
  })
  ipcMain.handle('poeasy:inventory-load', () => inventory.load())
  ipcMain.handle('poeasy:inventory-save', (_e, value: unknown) => inventory.save(value))
  ipcMain.handle('poeasy:build-try-item', async (_e, text: string) => {
    try {
      return { ok: true, result: await build.compare(String(text ?? '').slice(0, 20_000), 'shown') }
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) }
    }
  })
  ipcMain.handle('poeasy:update-check', () => updater.check())
  ipcMain.handle('poeasy:update-install', () => updater.install())
  overlay.webContents.on('did-finish-load', () => {
    overlay.webContents.send('poeasy:overlay-scene', scene)
    overlay.webContents.send('poeasy:overlay-hud', hud)
  })

  showMain = showMainWindow
  if (mainWanted) showMainWindow()
  app.on('before-quit', () => {
    quitting = true
    runLog.stop()
    hotkeys.dispose()
    gameLog.stop()
    game.stop()
    prices.dispose()
    dismiss.stop()
    history.flush()
    ocr.dispose()
    build.dispose()
    updater.dispose()
  })
  // Keep running in the tray when every window is closed.
  app.on('window-all-closed', () => undefined)

  game.start()
  syncTools()
  void build.restore(config.config.buildSource)
  updater.setEnabled(config.config.autoUpdate)
  void prices.setLeague(config.config.league)
  /** First run: start on the current softcore challenge league rather than Standard. */
  async function pickLeague(): Promise<void> {
    const { leagues: known, retryAt } = await leagues.list()
    if (!config.isFirstRun || config.config.league !== DEFAULT_CONFIG.league) return
    const challenge = known.find((l) => !/standard|hardcore|^hc /i.test(l.id))
    if (challenge) config.update({ league: challenge.id })
    else if (retryAt) setTimeout(() => void pickLeague(), Math.max(1000, retryAt - Date.now() + 1000))
  }
  void pickLeague()

  if (!config.config.startMinimized) showMainWindow()
}
