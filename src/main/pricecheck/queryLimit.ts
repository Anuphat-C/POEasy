import { type CheckFilters, LISTED_WITHIN, PRICED_IN, type StatFilter } from '@shared/pricecheck'
import { modRank } from './importance'
import { type Cut, elementCut, numberCut, qualityCut, statCut } from './listingCheck'
import type { RawItem } from './sellerItem'

/**
 * The trade site refuses searches that are "too complex", and since the end of December 2026 it
 * takes very little from someone who is not logged in. It does not say how it counts. These costs
 * agree with all 25 searches tried on 30 December 2026: a name, a base, a mod or an option costs 1,
 * and a group of filters 1 more, or 2 for the one with category, rarity and item level and for "any of".
 */
const GROUP_COST: Record<string, number> = { type_filters: 2 }
/**
 * What the site took then. Never more is tried: refused searches count against the player, and too
 * many of them get an address shut out (GGG's "invalid requests threshold").
 */
const KNOWN_LIMIT = 7
/** After this long a search of the known size is tried again. */
const FORGET_MS = 60 * 60_000

interface Query {
  name?: string
  type?: string
  stats?: { type: string; filters: unknown[] }[]
  filters?: Record<string, { filters: Record<string, unknown> }>
}

export function complexity({ query }: { query: Query }): number {
  const groups = Object.entries(query.filters ?? {}).reduce((n, [id, g]) => n + (GROUP_COST[id] ?? 1) + Object.keys(g.filters).length, 0)
  const stats = (query.stats ?? []).reduce((n, g) => n + (g.type === 'and' ? 1 : 2) + g.filters.length, 0)
  return (query.name ? 1 : 0) + (query.type ? 1 : 0) + groups + stats
}

/** Remembers for a while how much the site takes. */
export class QueryLimit {
  private limit = KNOWN_LIMIT
  private until = 0

  constructor(private readonly now: () => number = Date.now) {}

  get max(): number {
    return this.now() < this.until ? this.limit : KNOWN_LIMIT
  }

  /** The site refused a search of this complexity. */
  refused(cost: number): void {
    this.limit = Math.min(this.max, cost - 1)
    this.until = this.now() + FORGET_MS
  }
}

/** Parts of a search POEasy can check itself, because every listing comes with its item. */
export type OwnCheck = 'rarity' | 'corrupted' | 'itemLevel' | 'onePerSeller' | 'listedWithin' | 'pricedIn'

export interface Fitted {
  filters: CheckFilters
  /** Left out of the search; the listings are checked for it instead. */
  own: Set<OwnCheck>
  /** Ticked mods and numbers that had no room, the least wanted first; looked for on the listings too. */
  cut: Cut[]
  cost: number
}

/**
 * Takes parts out of a search until it is no more than `max`: first what every listing can be checked
 * for, then numbers such as sockets and DPS, and ticked mods last, the ones buyers want least first.
 * The mods make the price: thousands of weapons have the same DPS. Waystones sell on their numbers,
 * so there the mods go first.
 */
export function fitSearch(filters: CheckFilters, build: (filters: CheckFilters, own: ReadonlySet<OwnCheck>) => unknown, max: number): Fitted {
  let now = filters
  const own = new Set<OwnCheck>()
  const cut: Cut[] = []
  const cost = (): number => complexity(build(now, own) as { query: Query })
  const tooMuch = (): boolean => cost() > max
  const check = (...parts: OwnCheck[]): void => {
    for (const part of parts) {
      if (!tooMuch()) return
      const before = cost()
      own.add(part)
      if (cost() === before) own.delete(part)
    }
  }
  const untick = (keep: number): void => {
    // Last to first: a line searched as many filters at once frees the most, and what every copy of
    // a unique has says the least.
    const rank = (s: StatFilter): number => (s.repeats ? 0 : s.fixed ? 1 : 2)
    const order = [...now.stats].sort((a, b) => rank(b) - rank(a) || modRank(b) - modRank(a))
    while (tooMuch()) {
      const ticked = order.filter((s) => s.enabled && s.statId && now.stats.find((x) => x.key === s.key)?.enabled)
      if (ticked.length <= keep) return
      const last = ticked.at(-1)!
      now = { ...now, stats: now.stats.map((s) => (s.key === last.key ? { ...s, enabled: false } : s)) }
      cut.push(statCut(last))
    }
  }

  check('rarity')
  // Few items are corrupted: checking for it afterwards works only for those that are not.
  if (!filters.corrupted) check('corrupted')
  check('onePerSeller', 'pricedIn', 'listedWithin')
  if (filters.stats.some((s) => s.enabled && s.statId)) check('itemLevel')
  if (tooMuch() && now.element?.on) {
    cut.push(elementCut(now.element.type))
    now = { ...now, element: { ...now.element, on: false } }
  }
  if (tooMuch() && now.quality?.on && now.quality.min !== null) {
    cut.push(qualityCut(now.quality.min))
    now = { ...now, quality: { ...now.quality, on: false } }
  }
  const numbers = now.equipment.filter((e) => e.enabled)
  const dropNumbers = (keep: number): void => {
    // The first in the list says the most (Total DPS), sockets the least.
    for (const e of numbers.slice(keep).reverse()) {
      if (!tooMuch()) return
      cut.push(numberCut(e))
      now = { ...now, equipment: now.equipment.map((x) => (x.id === e.id ? { ...x, enabled: false } : x)) }
    }
  }
  if (numbers.some((e) => e.id.startsWith('map_'))) {
    untick(0)
    dropNumbers(1)
  } else {
    dropNumbers(now.stats.some((s) => s.enabled && s.statId) ? 0 : 1)
    untick(1)
  }
  check('itemLevel', 'corrupted')
  return { filters: now, own, cut, cost: cost() }
}

const HOUR = 3_600_000
const WITHIN_MS: Record<(typeof LISTED_WITHIN)[number][0], number> = {
  '1hour': HOUR, '3hours': 3 * HOUR, '12hours': 12 * HOUR, '1day': 24 * HOUR, '3days': 72 * HOUR, '1week': 168 * HOUR, '2weeks': 336 * HOUR, '1month': 730 * HOUR
}
const currencies = (id: (typeof PRICED_IN)[number][0]): string[] => id.split('_')

/** Whether a listing has what was left out of its search. */
export function passes(
  own: ReadonlySet<OwnCheck>,
  filters: CheckFilters,
  unique: boolean,
  listing: { item?: RawItem; indexed: string; currency?: string },
  now = Date.now()
): boolean {
  const { item } = listing
  if (item) {
    if (own.has('rarity') && ((item.rarity ?? item.frameTypeId) === 'Unique') !== unique) return false
    if (own.has('corrupted') && filters.corrupted !== null && !!item.corrupted !== filters.corrupted) return false
    if (own.has('itemLevel') && (item.ilvl ?? 0) < (filters.itemLevelMin ?? 0)) return false
  }
  const within = WITHIN_MS[filters.listedWithin as keyof typeof WITHIN_MS]
  if (own.has('listedWithin') && within && now - Date.parse(listing.indexed) > within) return false
  const priced = PRICED_IN.find(([id]) => id === filters.pricedIn)?.[0]
  return !(own.has('pricedIn') && priced && !currencies(priced).includes(listing.currency ?? ''))
}
