import type { BuildCompareView } from './build'
import type { ModKind, ParsedItem } from './item'

/** One searchable line in the price check panel. */
export interface StatFilter {
  key: string
  /** Trade stat id, e.g. explicit.stat_3299347043. Null when the line has no trade stat. */
  statId: string | null
  /** More trade stats with the very same words; the search takes an item with any of them. */
  others?: string[]
  text: string
  /** Where the line comes from; 'pseudo' is a total the trade site adds up over several lines. */
  kind: ModKind | 'pseudo'
  /** Value rolled on the item (average for ranges). */
  value: number | null
  enabled: boolean
  min: number | null
  max: number | null
  /** Tier of the mod, 1 being the best, when the copied text says. */
  tier?: number
  /** The ends of the bar the minimum is dragged on: a unique's roll range, or 0 up to the tier's best roll. */
  bounds?: { min: number; max: number }
  /** Trade stats an item can have several times; `min` counts the repeats over all of them. */
  repeats?: string[]
  /** How often the item has this line, which is listed once. */
  copies?: number
  /** A unique's mod that has no roll, so it does not tell one copy from another. */
  fixed?: boolean
}

/** Trade site equipment filters POEasy works out from the item's own numbers. */
export type EquipmentStatId =
  | 'dps'
  | 'pdps'
  | 'edps'
  | 'aps'
  | 'crit'
  | 'ar'
  | 'ev'
  | 'es'
  | 'block'
  | 'spirit'
  | 'rune_sockets'
  // Skill gem numbers (trade site gem_level, quality and gem_sockets).
  | 'gem_level'
  | 'gem_quality'
  | 'gem_sockets'
  // Waystone numbers (trade site map_filters).
  | 'map_tier'
  | 'map_bonus'
  | 'map_iir'
  | 'map_rare_monsters'
  | 'map_magic_monsters'
  | 'map_packsize'
  | 'map_revives'

/** One number of the item (Total DPS, Armour, a gem's level, ...) that can be searched with a range. */
export interface EquipmentFilter {
  id: EquipmentStatId
  label: string
  value: number
  enabled: boolean
  min: number | null
  max: number | null
}

export type ListingStatus = 'securable' | 'available'

export interface CheckFilters {
  /** Instant buyout only, or instant buyout and in-person trades. */
  status: ListingStatus
  /** Search the exact base type instead of the whole category. */
  useBaseType: boolean
  /** Search items of at least itemLevelMin. */
  useItemLevel: boolean
  itemLevelMin: number | null
  /** true: only corrupted, false: only not corrupted, null: either. */
  corrupted: boolean | null
  /** Search unidentified items only; null when the item is identified. */
  unidentified: boolean | null
  /** Weapon damage and armour defences, worked out from the item's properties. */
  equipment: EquipmentFilter[]
  stats: StatFilter[]
}

export interface Listing {
  id: string
  amount: number
  currency: string
  /** Listing price converted to divine orbs, when the currency has a known rate. */
  divine: number | null
  indexed: string
  seller: string
  stack: number | null
  itemLevel: number | null
}

/** poe.ninja's price, with its change over the last seven days in percent. */
export interface NinjaPrice {
  divine: number | null
  exalted: number | null
  chaos: number | null
  change7d: number | null
}

/** One of the uniques an unidentified item can be. */
export interface UniqueChoice {
  name: string
  /** Address of its picture, from poe.ninja. */
  image: string | null
  price: NinjaPrice | null
}

export interface SearchResult {
  total: number
  listings: Listing[]
  /** Link to the same search on pathofexile.com. */
  url: string
  /** A typical price in divines, ignoring suspiciously cheap listings at the top. */
  typicalDivine: number | null
  /** Listings left out of the typical price because they look like bait. */
  ignoredCheap: number
  /** When the search ran (results are reused for a few minutes for the same search). */
  searchedAt: number
}

/** 'choose': the player picks which unique an unidentified item is before anything is searched. */
export type CheckPhase = 'choose' | 'copying' | 'ready' | 'searching' | 'done' | 'error'

export interface PriceCheckView {
  phase: CheckPhase
  item: ParsedItem | null
  /** Name shown in the header: unique/rare name or base type. */
  title: string
  baseType: string
  category: string | null
  filters: CheckFilters | null
  /** The uniques an unidentified item can be, dearest first; empty for every other item. */
  choices: UniqueChoice[]
  /** Address of the item's picture, when poe.ninja has one. */
  image: string | null
  /** Cached price from poe.ninja: the exchange for stackable items, listings for uniques. */
  ninja: NinjaPrice | null
  result: SearchResult | null
  error: string | null
  /** Seconds until the trade site accepts another search, when limited. */
  retryInSeconds: number | null
  league: string
  /** What the item would change in the player's build; null for items that are not gear. */
  compare: BuildCompareView | null
}
