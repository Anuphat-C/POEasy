import type { BuildCompareView } from './build'
import type { ModKind, ParsedItem } from './item'

/** One searchable line in the price check panel. */
export interface StatFilter {
  key: string
  /** Trade stat id, e.g. explicit.stat_3299347043. Null when the line has no trade stat. */
  statId: string | null
  text: string
  kind: ModKind
  /** Value rolled on the item (average for ranges). */
  value: number | null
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
  itemLevelMin: number | null
  corrupted: boolean | null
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
}

export type CheckPhase = 'copying' | 'ready' | 'searching' | 'done' | 'error'

export interface PriceCheckView {
  phase: CheckPhase
  item: ParsedItem | null
  /** Name shown in the header: unique/rare name or base type. */
  title: string
  baseType: string
  category: string | null
  filters: CheckFilters | null
  /** Cached exchange price for stackable items, from poe.ninja. */
  ninja: { divine: number | null; exalted: number | null; chaos: number | null } | null
  result: SearchResult | null
  error: string | null
  /** Seconds until the trade site accepts another search, when limited. */
  retryInSeconds: number | null
  league: string
  /** What the item would change in the player's build; null for items that are not gear. */
  compare: BuildCompareView | null
}
