import type { BuildCompareView, ListingImpacts } from './build'
import type { ModKind, ParsedItem } from './item'
import type { SellerItem } from './sellerItem'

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
  /**
   * The trade site's own stat for a fractured, desecrated or crafted mod. With `only` the search takes
   * nothing but items that got the mod the same way; otherwise however they got it.
   */
  origin?: { id: string; only: boolean }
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
  /** Room for another prefix or suffix: a count of what is not there, not a mod. */
  open?: boolean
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
  /** Physical damage and defences count as at 20% quality, like on the trade site. */
  value: number
  /** The number on the item now, when 20% quality would change it. */
  own?: number
  enabled: boolean
  min: number | null
  max: number | null
}

export type ListingStatus = 'securable' | 'available'

export type WeaponElement = 'fire' | 'cold' | 'lightning'

/** How long ago an item was listed at most, in the trade site's words. */
export const LISTED_WITHIN = [
  ['1hour', 'an hour'],
  ['3hours', '3 hours'],
  ['12hours', '12 hours'],
  ['1day', 'a day'],
  ['3days', '3 days'],
  ['1week', 'a week'],
  ['2weeks', '2 weeks'],
  ['1month', 'a month']
] as const

/** Which currency listings are priced in. */
export const PRICED_IN = [
  ['exalted_divine', 'Exalted or divine'],
  ['divine', 'Divine Orb'],
  ['exalted', 'Exalted Orb'],
  ['chaos', 'Chaos Orb'],
  ['annul', 'Orb of Annulment'],
  ['mirror', 'Mirror of Kalandra']
] as const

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
  /** Search items of at least this quality; null when the item's quality says nothing about its price. */
  quality?: { on: boolean; min: number | null } | null
  /** true: only mirrored (or sanctified) items, false: either; null when the item is not. */
  mirrored?: boolean | null
  sanctified?: boolean | null
  /** Only weapons without damage of the other elements; null when this one deals none or several. */
  element?: { type: WeaponElement; on: boolean } | null
  /** Only listings this new (LISTED_WITHIN), priced in this currency (PRICED_IN); null for all. */
  listedWithin?: string | null
  pricedIn?: string | null
  /** The cheapest listing of each seller only. */
  onePerSeller?: boolean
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
  /** The item itself; null for things that are all alike, such as currency. */
  item: SellerItem | null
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
  /** Ticked mods and numbers the trade site had no room for, in words. */
  leftOut: string[]
  /** A typical price in divines, ignoring suspiciously cheap listings at the top. */
  typicalDivine: number | null
  /** Listings left out of the typical price because they look like bait. */
  ignoredCheap: number
  /** When the search ran (results are reused for a few minutes for the same search). */
  searchedAt: number
}

/** 'choose': the player picks which unique an unidentified item is before anything is searched. */
export type CheckPhase = 'choose' | 'copying' | 'ready' | 'searching' | 'done' | 'error'

/** Someone selling in bulk: `pay` of a currency for `get` of the item. */
export interface ExchangeOffer {
  id: string
  pay: number
  currency: string
  get: number
  /** How many the seller has. */
  stock: number
  /** Price of one in divine orbs, when the currency has a known rate. */
  divine: number | null
  /** Far under the going rate: bait, or a price nobody has touched for weeks. They rarely answer. */
  bait: boolean
  seller: string
  indexed: string
}

/** A stackable item: what the stack is worth, how much of it changes hands, and who sells it. */
export interface BulkView {
  /** How many are in the stack, and how many fit in one. */
  size: number
  full: number | null
  /** How many are traded per hour in the whole league, by poe.ninja. */
  perHour: number | null
  /** 'none' when the trade site's exchange does not list the item. */
  status: 'none' | 'loading' | 'done' | 'error'
  offers: ExchangeOffer[]
  total: number
  error: string | null
  /** The same search on pathofexile.com. */
  url: string | null
}

/** A rune or catalyst to try on the item before buying it. */
export type TryChange =
  /** What sits in each socket, by name; null for an empty one. */
  | { kind: 'rune'; sockets: (string | null)[] }
  | { kind: 'catalyst'; name: string; quality: number }

/** One rune or catalyst the item can take. */
export interface TryOption {
  name: string
  /** What it does on this item. */
  lines: string[]
  image: string | null
  /** Price of one, from poe.ninja. */
  price: Pick<NinjaPrice, 'divine' | 'exalted' | 'chaos'> | null
  /** Only one of it fits in an item. */
  single: boolean
}

/** What can be tried on the item on screen, and what is being tried now. */
export interface TryOnView {
  kind: TryChange['kind']
  /** Rune sockets the item has. */
  sockets: number
  now: TryChange | null
}

export interface PriceCheckView {
  /** Counts the items opened: a new number means the filters below are fresh. */
  id: number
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
  /** What each listed item would change in the player's build; null without a build or for items that are not gear. */
  impacts: ListingImpacts | null
  /** Null for items that do not stack. */
  bulk: BulkView | null
  /** Null for items that take neither runes nor catalysts. */
  tryOn: TryOnView | null
}
