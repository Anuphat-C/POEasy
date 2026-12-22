import type { AppConfig } from './config'
import type { CheckFilters, PriceCheckView } from './pricecheck'

export interface Rect {
  x: number
  y: number
  width: number
  height: number
}

export interface GameState {
  /** A Path of Exile 2 window exists. */
  running: boolean
  /** The game window is the active window. */
  foreground: boolean
  /** Client area of the game window in screen DIPs, or null when not running or minimized. */
  bounds: Rect | null
}

export interface PriceEntry {
  id: string
  name: string
  category: string
  image: string | null
  /** Value of one item in divine orbs. Null when poe.ninja lists the item without trades. */
  divine: number | null
  exalted: number | null
  chaos: number | null
  /** Trade volume in the league's primary currency, a rough liquidity signal. */
  volume: number | null
  /** Percent change over the last 7 days. */
  change7d: number | null
}

export type PriceStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface PriceSummary {
  league: string
  status: PriceStatus
  itemCount: number
  /** When the data was fetched from poe.ninja (ms since epoch). */
  fetchedAt: number | null
  /** Exalted orbs per divine orb at fetch time. */
  exaltedPerDivine: number | null
  chaosPerDivine: number | null
  /** Icon URLs for the currencies prices are quoted in. */
  currencyIcons: Record<'divine' | 'exalted' | 'chaos', string | null>
  error: string | null
}

export interface HotkeyStatus {
  /** Hotkeys that could not be registered, by config key, with the reason. */
  failed: Partial<Record<keyof AppConfig['hotkeys'], string>>
}

export type UpdateStatus =
  | 'unavailable' // dev build, or a build with no update source
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'downloading'
  | 'ready' // downloaded, installs on restart or quit
  | 'error'

export interface UpdateState {
  status: UpdateStatus
  /** The new version when one is found. */
  version: string | null
  /** Download progress, 0 to 100. */
  percent: number | null
  /** When the last check finished (ms since epoch). */
  checkedAt: number | null
  /** Why updates are unavailable, or what went wrong. */
  message: string | null
}

export interface AppState {
  version: string
  config: AppConfig
  game: GameState
  prices: PriceSummary
  hotkeys: HotkeyStatus
  update: UpdateState
}

export interface League {
  id: string
  text: string
}

/** What the overlay window is asked to draw. */
export interface OverlayScene {
  mode: 'hidden' | 'check' | 'toast'
  /** Short message for 'toast' mode. */
  message?: string
  samples: PriceEntry[]
  smallCurrency: AppConfig['smallCurrency']
  currencyIcons: PriceSummary['currencyIcons']
}

export interface PoeasyApi {
  getState(): Promise<AppState>
  setConfig(patch: Partial<AppConfig>): Promise<AppState>
  listLeagues(): Promise<League[]>
  refreshPrices(): Promise<void>
  searchPrices(query: string, limit?: number): Promise<PriceEntry[]>
  runOverlayCheck(): Promise<void>
  checkForUpdates(): Promise<void>
  installUpdate(): Promise<void>
  /** Price checks the item text currently on the clipboard. */
  checkClipboardItem(): Promise<boolean>
  priceCheck: {
    get(): Promise<PriceCheckView>
    search(filters: CheckFilters): Promise<void>
    close(): Promise<void>
    openTrade(url: string): Promise<void>
    onView(cb: (view: PriceCheckView) => void): () => void
  }
  onState(cb: (state: AppState) => void): () => void
  onOverlayScene(cb: (scene: OverlayScene) => void): () => void
}
