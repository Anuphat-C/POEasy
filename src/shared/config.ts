export interface HotkeyConfig {
  /** Copies the hovered item and opens the price check. */
  priceCheck: string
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
  /** Read vendor and reward panels on screen and pin prices next to the items. */
  panelPrices: boolean
}

export const DEFAULT_CONFIG: AppConfig = {
  league: 'Standard',
  hotkeys: {
    priceCheck: 'Ctrl+D',
    openApp: 'Alt+Shift+P',
    overlayCheck: 'Alt+Shift+O'
  },
  smallCurrency: 'exalted',
  startMinimized: false,
  autoUpdate: true,
  panelPrices: true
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
      openApp: str(hk.openApp, DEFAULT_CONFIG.hotkeys.openApp),
      overlayCheck: str(hk.overlayCheck, DEFAULT_CONFIG.hotkeys.overlayCheck)
    },
    smallCurrency: s.smallCurrency === 'chaos' ? 'chaos' : 'exalted',
    startMinimized: s.startMinimized === true,
    autoUpdate: s.autoUpdate !== false,
    panelPrices: s.panelPrices !== false
  }
}
