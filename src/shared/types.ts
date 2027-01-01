import type { BuildCompareResult, BuildDetails, BuildRemoveResult, BuildState, BuildTree, LocalBuildList } from './build'
import type { BuildCalcs, CalcsQuery } from './calcs'
import type { AppConfig } from './config'
import type { CraftData, MeasuredWeights } from './craft'
import type { CheckedItem } from './history'
import type { Inventory } from './inventory'
import type { ReferenceSite } from './links'
import type { OverlayHud, ToolsState } from './tools'
import type { CheckFilters, PriceCheckView, TryChange, TryOption } from './pricecheck'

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
  /** Value traded in the last hour in divine orbs; for uniques, how many are listed. */
  volume: number | null
  /** Percent change over the last 7 days. */
  change7d: number | null
  /** The same for each of the 7 days, all counted from before the first. */
  spark?: (number | null)[]
  /** The currency both changes are counted in: what most of the item is paid with. */
  tradedIn?: 'divine' | 'exalted' | 'chaos'
  /** The item's own page on poe.ninja. */
  page?: string
}

/** What one of an item was worth at a time. */
export interface PricePoint {
  at: number
  divine: number | null
  exalted: number | null
  chaos: number | null
}

/** How an item's price moved, oldest first. */
export interface PriceTrend {
  /** One for each day of the league, from poe.ninja. */
  daily: PricePoint[]
  /** One for each hour POEasy was open in the last three days. */
  hourly: PricePoint[]
  error: string | null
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
  /** The same for the player's own searches and commands, by their id. */
  own: Record<string, string>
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

export interface PanelScanState {
  /** error: the last press failed; unavailable: cannot run on this PC. */
  status: 'ready' | 'error' | 'unavailable'
  message: string | null
  /** From the key press to the prices, in ms. */
  lastReadMs: number | null
  /** Priced items found in the last read. */
  found: number
}

/** The background download of pictures from the current game files. */
export interface ArtDownloadState {
  status: 'idle' | 'running' | 'waiting' | 'done' | 'failed'
  /** Names looked up so far (with or without a picture), of `total`. */
  done: number
  total: number
  /** Names that have a picture. */
  found: number
  /** Size of the saved pictures. */
  bytes: number
  /** When the download carries on (ms since 1970), while a picture site asks it to wait. */
  resumeAt: number | null
  message: string | null
  /** The items are done; now the passives, which come slowly. */
  passives: boolean
}

export interface AppState {
  version: string
  config: AppConfig
  game: GameState
  prices: PriceSummary
  hotkeys: HotkeyStatus
  update: UpdateState
  panel: PanelScanState
  build: BuildState
  tools: ToolsState
}

export interface League {
  id: string
  text: string
}

export interface LeagueList {
  /** The last list known; empty when there never was one. */
  leagues: League[]
  /** Why it could not be renewed: the site asked to wait, or did not answer. */
  problem: 'busy' | 'unreachable' | null
  /** When asking again makes sense (ms since 1970). */
  retryAt: number | null
}

/** A price pinned next to an item name on a game panel, in overlay window coordinates (DIP). */
export interface OverlayLabel {
  key: string
  /** Left edge of the tag (its middle when centered) and the vertical centre of the item name. */
  x: number
  y: number
  /** Tag centred on x: for pictures in a grid. */
  centered?: boolean
  entry: PriceEntry
  quantity: number
  confidence: 'sure' | 'unsure' | 'unknown'
  best: boolean
}

/** What the overlay window is asked to draw. */
export interface OverlayScene {
  /** Panel price tags; drawn whenever the game is in front, except during the overlay check. */
  labels: OverlayLabel[]
  mode: 'hidden' | 'check' | 'toast'
  /** Short message for 'toast' mode. */
  message?: string
  samples: PriceEntry[]
  smallCurrency: AppConfig['smallCurrency']
  currencyIcons: PriceSummary['currencyIcons']
}

/** A Path of Building answer: result is null when no build is loaded. */
export type EngineAnswer<T> = { ok: true; result: T | null } | { ok: false; error: string }

export interface PoeasyApi {
  getState(): Promise<AppState>
  setConfig(patch: Partial<AppConfig>): Promise<AppState>
  listLeagues(): Promise<LeagueList>
  refreshPrices(): Promise<void>
  searchPrices(query: string, limit?: number): Promise<PriceEntry[]>
  /** How the price of an item on that list moved; null when it is no longer there. */
  priceTrend(category: string, id: string): Promise<PriceTrend | null>
  /** poe.ninja entries by exact name (currency icons and prices for the crafting bench). */
  pricesByName(names: string[]): Promise<Record<string, PriceEntry>>
  /** Path of Building's bases and mods for crafting. */
  craftData(): Promise<EngineAnswer<CraftData>>
  /** Measured roll weights from poe2db for an item class page (cached for a week). */
  craftWeights(page: string): Promise<EngineAnswer<MeasuredWeights>>
  runOverlayCheck(): Promise<void>
  checkForUpdates(): Promise<void>
  installUpdate(): Promise<void>
  /** Price checks the item text currently on the clipboard. */
  checkClipboardItem(): Promise<boolean>
  priceCheck: {
    get(): Promise<PriceCheckView>
    search(filters: CheckFilters): Promise<void>
    /** Says which unique an unidentified item is; null goes back to the list. */
    choose(name: string | null): Promise<void>
    /** Runes or catalysts the item can take. */
    tryOptions(): Promise<EngineAnswer<TryOption[]>>
    /** Shows the item with a rune or catalyst on it, and what is ticked kept; null takes it off. */
    tryOn(change: TryChange | null, filters: CheckFilters): Promise<void>
    /** Asks again who sells the stackable item on screen. */
    searchBulk(): Promise<void>
    /** Opens the item's page on one of the sites POEasy knows. */
    openReference(site: ReferenceSite): Promise<void>
    close(): Promise<void>
    openTrade(url: string): Promise<void>
    /** Opens the trade site in the browser with this search filled in; no in-app search needed. */
    openTradeSearch(filters: CheckFilters): Promise<void>
    onView(cb: (view: PriceCheckView) => void): () => void
  }
  /** The items price checked last, the latest first. */
  history: {
    list(): Promise<CheckedItem[]>
    /** Price checks it again, with what was ticked then. */
    open(id: string): Promise<void>
    /** Forgets one item, or all of them. */
    remove(id?: string): Promise<void>
    onChange(cb: (items: CheckedItem[]) => void): () => void
  }
  /** Saving every base picture on this computer, so the Craft page shows them at once. */
  art: {
    /**
     * Fetch pictures for these names in this order; each arrives through onPicture as soon as it
     * is saved. A newer call replaces an older one.
     */
    want(names: string[]): Promise<void>
    /** A picture just saved: `key` is artKey() of the item names it belongs to. */
    onPicture(cb: (key: string, url: string) => void): () => void
    download(): Promise<void>
    state(): Promise<ArtDownloadState>
    onState(cb: (state: ArtDownloadState) => void): () => void
  }
  /** The crafts the player keeps, saved on this computer until they delete them. */
  inventory: {
    /** What was saved last, unchecked, or null when nothing was. */
    load(): Promise<unknown>
    save(inventory: Inventory): Promise<void>
  }
  build: {
    listLocal(): Promise<LocalBuildList>
    /** Each returns an error message, or null when the build opened. */
    useFile(path: string): Promise<string | null>
    useCode(text: string): Promise<string | null>
    reload(): Promise<void>
    clear(): Promise<void>
    details(): Promise<BuildDetails | null>
    /** What taking the item out of a slot would change. */
    remove(slot: string): Promise<EngineAnswer<BuildRemoveResult>>
    /** What equipping a pasted item (copied in game with Ctrl+C) would change. */
    tryItem(text: string): Promise<EngineAnswer<BuildCompareResult>>
    /** Tries an item on in a slot (PoB slot name). An error message, or null when it worked. */
    wear(slot: string, name: string, text: string): Promise<string | null>
    /** Puts the player's own item back in a slot, or in every slot. */
    unwear(slot?: string): Promise<string | null>
    /**
     * Item pictures (poeasy-art:// URLs) by item name; names with no picture are left out. With
     * `cachedOnly`, only pictures already saved (nothing is asked of the wiki).
     */
    art(names: string[], cachedOnly?: boolean): Promise<Record<string, string>>
    /** The passive tree with the build's passives marked. */
    tree(): Promise<EngineAnswer<BuildTree>>
    /** Every number of PoB's Calcs tab, with where it comes from. */
    calcs(query: CalcsQuery): Promise<EngineAnswer<BuildCalcs>>
    /** Item text on the clipboard (copied in game with Ctrl+C), or null when there is none. */
    pasteItem(): Promise<string | null>
  }
  tools: {
    /** Goes back to the game and types a saved search into its search box. False when the game is not running. */
    runSearch(id: string): Promise<boolean>
    timer(action: 'toggle' | 'reset'): Promise<void>
    /** Lets the player pick a picture to show over the game. An error message, or null. */
    addSheet(): Promise<string | null>
    removeSheet(id: string): Promise<void>
    /** Lets the player point at the game's log file. */
    pickGameLog(): Promise<string | null>
    /** Starts a new craft log file, named by the player or by the date. */
    newCraftLog(name: string): Promise<void>
    openCraftLogs(): Promise<void>
  }
  onState(cb: (state: AppState) => void): () => void
  onOverlayScene(cb: (scene: OverlayScene) => void): () => void
  onOverlayHud(cb: (hud: OverlayHud) => void): () => void
}
