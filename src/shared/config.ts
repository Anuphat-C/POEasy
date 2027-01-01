import type { BuildSource } from './build'
import { type CheatSheet, HUD_PLACES, type HudPlace, MAP_MARKS, MAX_SEARCH, type MarkedMod, type SavedCommand, type SavedSearch } from './tools'
import type { WaystoneSearchConfig } from './waystoneSearch'

export interface HotkeyConfig {
  /** Copies the hovered item and opens the price check. */
  priceCheck: string
  /** Types /hideout in the game's chat. */
  hideout: string
  /** Shows prices on the Ritual or Expedition panel that is open. */
  panelPrices: string
  /** Opens the POEasy window. */
  openApp: string
  /** Shows sample price tags over the game for a few seconds to check overlay alignment. */
  overlayCheck: string
  /** Starts and stops the stopwatch over the game. */
  timer: string
  /** Sets the stopwatch back and takes it off the screen. */
  timerReset: string
  /** Goes through the notes and pictures over the game. */
  reference: string
  /** Writes the hovered item into the craft log. */
  craftLog: string
}

export interface AppConfig {
  /** Which defaults the file was saved with, to bring older ones along once. */
  defaults: number
  league: string
  hotkeys: HotkeyConfig
  /** Prices are shown in this currency when an item is worth less than one divine. */
  smallCurrency: 'exalted' | 'chaos'
  /** Start POEasy hidden in the tray instead of opening its window. */
  startMinimized: boolean
  /** Check for, and download, new versions in the background. Installing always waits for the user or for quit. */
  autoUpdate: boolean
  /** The build items are compared against, or null when none is chosen. */
  buildSource: BuildSource | null
  /** Price check minimums start this many percent below the item's own values (0 = the exact value). */
  statFillPercent: number
  /** Price checks list only the cheapest listing of each seller. */
  onePerSeller: boolean
  /** Waystone mods the player marked as dangerous, tricky or good. */
  mapMods: MarkedMod[]
  /** The stash search made from them. */
  waystoneSearch: WaystoneSearchConfig
  /** Texts for the stash search box. */
  searches: SavedSearch[]
  /** Chat commands of the player's own. */
  commands: SavedCommand[]
  /** Read the game's log file for the zone and level, to show the experience penalty. */
  xpTracker: boolean
  /** Which character's level counts; empty for the last one that levelled up. */
  xpCharacter: string
  /** Where the game's log is, when POEasy cannot find it by itself. */
  gameLog: string | null
  /** Shown over the game. */
  notes: string
  sheets: CheatSheet[]
  /** Where the experience penalty and the stopwatch stand over the game. */
  hudPlace: HudPlace
}

export const STAT_FILL_CHOICES = [0, 5, 10, 15, 20, 25, 30] as const

/** 1: minimums start at the item's own values; before, they started 10% under them. */
const DEFAULTS = 1

export const DEFAULT_CONFIG: AppConfig = {
  defaults: DEFAULTS,
  league: 'Standard',
  hotkeys: {
    priceCheck: 'Ctrl+D',
    hideout: 'F5',
    panelPrices: 'F6',
    openApp: 'Shift+Space',
    overlayCheck: 'Alt+Shift+O',
    timer: 'Alt+Shift+T',
    timerReset: 'Alt+Shift+R',
    reference: 'Alt+Shift+N',
    craftLog: 'Alt+Shift+L'
  },
  smallCurrency: 'exalted',
  startMinimized: false,
  autoUpdate: true,
  buildSource: null,
  statFillPercent: 0,
  onePerSeller: false,
  mapMods: [],
  waystoneSearch: { hotkey: 'F7', careful: false, good: false },
  searches: [],
  commands: [],
  xpTracker: false,
  xpCharacter: '',
  gameLog: null,
  notes: '',
  sheets: [],
  hudPlace: 'bottom'
}

/** The entries of a stored list that are what they should be. */
function list<T>(v: unknown, read: (e: Record<string, unknown>) => T | null, most = 200): T[] {
  if (!Array.isArray(v)) return []
  return v.flatMap((e) => ((r) => (r === null ? [] : [r]))(e && typeof e === 'object' ? read(e as Record<string, unknown>) : null)).slice(0, most)
}
const text = (v: unknown, most: number): string => (typeof v === 'string' ? v.slice(0, most) : '')
const hotkeyOf = (v: unknown): string | null => text(v, 50).trim() || null

/** Fills in anything missing or malformed in a stored config with the defaults. */
export function mergeConfig(stored: unknown): AppConfig {
  const s = (stored && typeof stored === 'object' ? stored : {}) as Partial<AppConfig>
  const hk = (s.hotkeys && typeof s.hotkeys === 'object' ? s.hotkeys : {}) as Partial<HotkeyConfig>
  const str = (v: unknown, fallback: string): string =>
    typeof v === 'string' && v.trim() !== '' ? v : fallback
  // Every setting is saved with the first change to any, so an old 10 is most likely the old default.
  const oldFill = s.defaults === undefined && s.statFillPercent === 10
  return {
    defaults: DEFAULTS,
    league: str(s.league, DEFAULT_CONFIG.league),
    hotkeys: {
      priceCheck: str(hk.priceCheck, DEFAULT_CONFIG.hotkeys.priceCheck),
      hideout: str(hk.hideout, DEFAULT_CONFIG.hotkeys.hideout),
      panelPrices: str(hk.panelPrices, DEFAULT_CONFIG.hotkeys.panelPrices),
      openApp: str(hk.openApp, DEFAULT_CONFIG.hotkeys.openApp),
      overlayCheck: str(hk.overlayCheck, DEFAULT_CONFIG.hotkeys.overlayCheck),
      timer: str(hk.timer, DEFAULT_CONFIG.hotkeys.timer),
      timerReset: str(hk.timerReset, DEFAULT_CONFIG.hotkeys.timerReset),
      reference: str(hk.reference, DEFAULT_CONFIG.hotkeys.reference),
      craftLog: str(hk.craftLog, DEFAULT_CONFIG.hotkeys.craftLog)
    },
    smallCurrency: s.smallCurrency === 'chaos' ? 'chaos' : 'exalted',
    startMinimized: s.startMinimized === true,
    autoUpdate: s.autoUpdate !== false,
    buildSource: mergeBuildSource(s.buildSource),
    statFillPercent:
      !oldFill && typeof s.statFillPercent === 'number' && Number.isFinite(s.statFillPercent)
        ? Math.min(50, Math.max(0, Math.round(s.statFillPercent)))
        : DEFAULT_CONFIG.statFillPercent,
    onePerSeller: s.onePerSeller === true,
    mapMods: list(s.mapMods, (m) => {
      const mark = MAP_MARKS.find((k) => k === m.mark)
      return mark && text(m.text, 500) ? { text: text(m.text, 500), mark } : null
    }, 500),
    waystoneSearch: mergeWaystoneSearch(s.waystoneSearch),
    searches: list(s.searches, (e) =>
      text(e.id, 60) ? { id: text(e.id, 60), name: text(e.name, 60), text: text(e.text, MAX_SEARCH), hotkey: hotkeyOf(e.hotkey) } : null
    ),
    // A command that breaks the rules is kept to be mended, but can never be sent (see index.ts).
    commands: list(s.commands, (e) => (text(e.id, 60) ? { id: text(e.id, 60), text: text(e.text, 300), hotkey: hotkeyOf(e.hotkey) } : null)),
    xpTracker: s.xpTracker === true,
    xpCharacter: text(s.xpCharacter, 60),
    gameLog: text(s.gameLog, 1000) || null,
    notes: text(s.notes, 20_000),
    hudPlace: HUD_PLACES.find((p) => p === s.hudPlace) ?? DEFAULT_CONFIG.hudPlace,
    sheets: list(s.sheets, (e) =>
      // Only names POEasy gave the files itself, never a path.
      /^[\w-]+\.(png|jpe?g|webp|gif)$/i.test(text(e.file, 100)) && text(e.id, 60) ? { id: text(e.id, 60), name: text(e.name, 100), file: text(e.file, 100) } : null
    , 30)
  }
}

function mergeWaystoneSearch(v: unknown): WaystoneSearchConfig {
  if (!v || typeof v !== 'object') return { ...DEFAULT_CONFIG.waystoneSearch }
  const w = v as Partial<WaystoneSearchConfig>
  return { hotkey: hotkeyOf(w.hotkey), careful: w.careful === true, good: w.good === true }
}

function mergeBuildSource(v: unknown): BuildSource | null {
  if (!v || typeof v !== 'object') return null
  const b = v as Partial<BuildSource>
  if (b.kind !== 'file' && b.kind !== 'code') return null
  if (typeof b.name !== 'string') return null
  if (b.kind === 'file' && typeof b.path !== 'string') return null
  return {
    kind: b.kind,
    name: b.name,
    ...(typeof b.path === 'string' ? { path: b.path } : {}),
    ...(typeof b.link === 'string' ? { link: b.link } : {})
  }
}
