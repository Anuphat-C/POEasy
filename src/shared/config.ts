import type { BuildSource } from './build'

export interface HotkeyConfig {
  /** Copies the hovered item and opens the price check. */
  priceCheck: string
  /** Types /hideout in the game's chat. */
  hideout: string
  /** Opens the POEasy window. */
  openApp: string
  /** Shows sample price tags over the game for a few seconds to check overlay alignment. */
  overlayCheck: string
}

export interface AppConfig {
  league: string
  hotkeys: HotkeyConfig
  /** Prices are shown in this currency when an item is worth less than one divine. */
  smallCurrency: 'exalted' | 'chaos'
  /** Start POEasy hidden in the tray instead of opening its window. */
  startMinimized: boolean
  /** Check for, and download, new versions in the background. Installing always waits for the user or for quit. */
  autoUpdate: boolean
  /** Read Ritual and Expedition panels on screen and pin prices next to the items. */
  panelPrices: boolean
  /** The build items are compared against, or null when none is chosen. */
  buildSource: BuildSource | null
  /** Price check minimums start this many percent below the item's own values (0 = the exact value). */
  statFillPercent: number
}

export const STAT_FILL_CHOICES = [0, 5, 10, 15, 20, 25, 30] as const

export const DEFAULT_CONFIG: AppConfig = {
  league: 'Standard',
  hotkeys: {
    priceCheck: 'Ctrl+D',
    hideout: 'F5',
    openApp: 'Alt+Shift+P',
    overlayCheck: 'Alt+Shift+O'
  },
  smallCurrency: 'exalted',
  startMinimized: false,
  autoUpdate: true,
  panelPrices: true,
  buildSource: null,
  statFillPercent: 10
}

/** Fills in anything missing or malformed in a stored config with the defaults. */
export function mergeConfig(stored: unknown): AppConfig {
  const s = (stored && typeof stored === 'object' ? stored : {}) as Partial<AppConfig>
  const hk = (s.hotkeys && typeof s.hotkeys === 'object' ? s.hotkeys : {}) as Partial<HotkeyConfig>
  const str = (v: unknown, fallback: string): string =>
    typeof v === 'string' && v.trim() !== '' ? v : fallback
  return {
    league: str(s.league, DEFAULT_CONFIG.league),
    hotkeys: {
      priceCheck: str(hk.priceCheck, DEFAULT_CONFIG.hotkeys.priceCheck),
      hideout: str(hk.hideout, DEFAULT_CONFIG.hotkeys.hideout),
      openApp: str(hk.openApp, DEFAULT_CONFIG.hotkeys.openApp),
      overlayCheck: str(hk.overlayCheck, DEFAULT_CONFIG.hotkeys.overlayCheck)
    },
    smallCurrency: s.smallCurrency === 'chaos' ? 'chaos' : 'exalted',
    startMinimized: s.startMinimized === true,
    autoUpdate: s.autoUpdate !== false,
    panelPrices: s.panelPrices !== false,
    buildSource: mergeBuildSource(s.buildSource),
    statFillPercent:
      typeof s.statFillPercent === 'number' && Number.isFinite(s.statFillPercent)
        ? Math.min(50, Math.max(0, Math.round(s.statFillPercent)))
        : DEFAULT_CONFIG.statFillPercent
  }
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
