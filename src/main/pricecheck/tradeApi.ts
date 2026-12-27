import type { ParsedItem } from '@shared/item'
import { type CheckFilters, LISTED_WITHIN, type Listing, PRICED_IN, type SearchResult, type StatFilter, type WeaponElement } from '@shared/pricecheck'
import { userAgent } from '../http'
import { duplicatesQuery } from './legacies'
import { RateLimiter, RateLimitedError } from './rateLimiter'
import { type RawItem, readSellerItem } from './sellerItem'

export const SITE = 'https://www.pathofexile.com'
// One fetch request (ten listings) is enough for the typical price and halves the fetch traffic.
const FETCH_COUNT = 10

// The trade site's limits per IP (December 2026); replaced by the live headers after each request.
// Breaking one locks the IP out: 60 s for the 10 s rule, 300 s for a minute, 1800 s for 5 minutes.
const searchLimiter = new RateLimiter([
  { max: 5, periodMs: 10_000 },
  { max: 15, periodMs: 60_000 },
  { max: 30, periodMs: 300_000 },
  { max: 600, periodMs: 21_600_000 }
])
const fetchLimiter = new RateLimiter([
  { max: 12, periodMs: 4_000 },
  { max: 16, periodMs: 12_000 },
  { max: 50, periodMs: 300_000 },
  { max: 1000, periodMs: 21_600_000 }
])
/** A search waits this long in line for a free slot (like Exiled Exchange) before giving up. */
export const SEARCH_QUEUE_MS = 60_000

export interface QueryInput {
  item: ParsedItem
  baseType: string
  category: string | null
  filters: CheckFilters
}

/**
 * An item can have one stat twice, e.g. a plain and a desecrated life mod. The trade site compares a
 * filter with their sum, so such lines are searched as one with their numbers added up.
 */
function sameStatOnce(stats: StatFilter[]): StatFilter[] {
  const lower = (a: number | null, b: number | null): number | null => (a === null || b === null ? (a ?? b) : a + b)
  const upper = (a: number | null, b: number | null): number | null => (a === null || b === null ? null : a + b)
  const byId = new Map<string, StatFilter>()
  for (const s of stats) {
    const first = byId.get(s.statId!)
    byId.set(s.statId!, first ? { ...first, min: lower(first.min, s.min), max: upper(first.max, s.max) } : s)
  }
  return [...byId.values()]
}

/** "Adds # to # Fire Damage" and its like, however a weapon has it. */
const ADDS: Record<WeaponElement, string> = { fire: 'stat_709508406', cold: 'stat_1037193709', lightning: 'stat_3336890334' }
const ADDED_AS = ['explicit', 'rune']

export function buildQuery({ item, baseType, category, filters }: QueryInput): Record<string, unknown> {
  const query: Record<string, unknown> = { status: { option: filters.status } }
  const typeFilters: Record<string, unknown> = {}
  const miscFilters: Record<string, unknown> = {}
  const equipmentFilters: Record<string, unknown> = {}
  const mapFilters: Record<string, unknown> = {}

  if (item.rarity === 'Unique' && item.name) {
    query.name = item.name
    query.type = baseType
    typeFilters.rarity = { option: 'unique' }
  } else if (item.rarity === 'Rare' || item.rarity === 'Magic' || item.rarity === 'Normal') {
    if (filters.useBaseType || !category) query.type = baseType
    else typeFilters.category = { option: category }
    typeFilters.rarity = { option: 'nonunique' }
  } else {
    query.type = baseType
  }

  if (filters.useItemLevel && filters.itemLevelMin !== null) typeFilters.ilvl = { min: filters.itemLevelMin }
  if (filters.corrupted !== null) miscFilters.corrupted = { option: String(filters.corrupted) }

  if (filters.unidentified) miscFilters.identified = { option: 'false' }
  if (filters.mirrored) miscFilters.mirrored = { option: 'true' }
  if (filters.sanctified) miscFilters.sanctified = { option: 'true' }
  if (filters.quality?.on && filters.quality.min !== null) typeFilters.quality = { min: filters.quality.min }

  const tradeFilters: Record<string, unknown> = {}
  if (LISTED_WITHIN.some(([id]) => id === filters.listedWithin)) tradeFilters.indexed = { option: filters.listedWithin }
  if (PRICED_IN.some(([id]) => id === filters.pricedIn)) tradeFilters.price = { option: filters.pricedIn }
  if (filters.onePerSeller) tradeFilters.collapse = { option: 'true' }

  for (const e of filters.equipment ?? []) {
    if (!e.enabled) continue
    const range: Record<string, number> = {}
    if (e.min !== null) range.min = e.min
    if (e.max !== null) range.max = e.max
    if (!Object.keys(range).length) continue
    if (e.id === 'gem_quality') typeFilters.quality = range
    else (e.id.startsWith('map_') ? mapFilters : e.id.startsWith('gem_') ? miscFilters : equipmentFilters)[e.id] = range
  }

  const stats: unknown[] = []
  const anyOf: unknown[] = []
  const ticked = filters.stats.filter((f) => f.enabled && f.statId)
  for (const s of ticked) {
    const repeated = s.repeats ? duplicatesQuery(s, ticked) : null
    if (repeated) anyOf.push(repeated)
  }
  for (const s of sameStatOnce(ticked.filter((f) => !f.repeats))) {
    const value: Record<string, number> = {}
    if (s.min !== null) value.min = s.min
    if (s.max !== null) value.max = s.max
    const filter = (id: string): unknown => ({ id, ...(Object.keys(value).length ? { value } : {}) })
    if (s.others?.length) anyOf.push({ type: 'count', value: { min: 1 }, filters: [s.statId!, ...s.others].map(filter) })
    else stats.push(filter(s.statId!))
  }
  const element = filters.element?.on ? filters.element.type : null
  if (element) {
    const others = (Object.keys(ADDS) as WeaponElement[]).filter((e) => e !== element)
    anyOf.push({ type: 'not', filters: others.flatMap((e) => ADDED_AS.map((kind) => ({ id: `${kind}.${ADDS[e]}` }))) })
  }
  query.stats = [{ type: 'and', filters: stats }, ...anyOf]

  const groups: Record<string, unknown> = {}
  if (Object.keys(typeFilters).length) groups.type_filters = { filters: typeFilters }
  if (Object.keys(equipmentFilters).length) groups.equipment_filters = { filters: equipmentFilters }
  if (Object.keys(mapFilters).length) groups.map_filters = { filters: mapFilters }
  if (Object.keys(miscFilters).length) groups.misc_filters = { filters: miscFilters }
  if (Object.keys(tradeFilters).length) groups.trade_filters = { filters: tradeFilters }
  if (Object.keys(groups).length) query.filters = groups

  return { query, sort: { price: 'asc' } }
}

/**
 * A trade site link with the search already filled in. Opening it runs the search in the
 * player's browser, so it costs none of the app's own trade searches.
 */
export function tradeSearchLink(league: string, input: QueryInput): string {
  const q = encodeURIComponent(JSON.stringify(buildQuery(input)))
  return `${SITE}/trade2/search/poe2/${encodeURIComponent(league)}?q=${q}`
}

export async function request(url: string, limiter: RateLimiter, init?: RequestInit, maxWaitMs?: number): Promise<unknown> {
  await limiter.acquire(maxWaitMs)
  const res = await fetch(url, {
    ...init,
    headers: {
      'User-Agent': userAgent(),
      Accept: 'application/json',
      ...(init?.body ? { 'Content-Type': 'application/json' } : {})
    },
    signal: AbortSignal.timeout(15_000)
  })
  limiter.update(res.headers, res.status)
  if (res.status === 429) throw new RateLimitedError(Math.ceil(limiter.waitMs() / 1000) || 60)
  const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null
  if (!res.ok) {
    throw new Error(body?.error?.message ? `Trade site: ${body.error.message}` : `Trade site answered HTTP ${res.status}`)
  }
  return body
}

interface RawListing {
  id: string
  listing: {
    indexed: string
    price?: { amount: number; currency: string; type: string }
    account?: { name: string }
    method?: string
  }
  item?: RawItem
}

/** Seconds until the trade site would take another search without waiting (0 when free). */
export const searchWaitSeconds = (): number => Math.ceil(searchLimiter.waitMs() / 1000)

export async function searchTrade(
  league: string,
  input: QueryInput,
  toDivine: (amount: number, currency: string) => number | null
): Promise<SearchResult> {
  const leaguePath = encodeURIComponent(league)
  const body = buildQuery(input)
  const search = (await request(
    `${SITE}/api/trade2/search/poe2/${leaguePath}`,
    searchLimiter,
    { method: 'POST', body: JSON.stringify(body) },
    SEARCH_QUEUE_MS
  )) as { id: string; result: string[]; total: number }

  const url = `${SITE}/trade2/search/poe2/${leaguePath}/${search.id}`
  const ids = search.result.slice(0, FETCH_COUNT)
  const raw: RawListing[] = []
  for (let i = 0; i < ids.length; i += 10) {
    const chunk = ids.slice(i, i + 10).join(',')
    const data = (await request(`${SITE}/api/trade2/fetch/${chunk}?query=${search.id}`, fetchLimiter, undefined, 15_000)) as {
      result: (RawListing | null)[]
    }
    raw.push(...data.result.filter((r): r is RawListing => !!r))
  }

  const listings: Listing[] = raw
    .filter((r) => r.listing.price)
    .map((r) => {
      const p = r.listing.price!
      return {
        id: r.id,
        amount: p.amount,
        currency: p.currency,
        divine: toDivine(p.amount, p.currency),
        indexed: r.listing.indexed,
        seller: r.listing.account?.name ?? '',
        stack: r.item?.stackSize ?? null,
        itemLevel: r.item?.ilvl || null,
        item: readSellerItem(r.item)
      }
    })

  return { total: search.total, listings, url, searchedAt: Date.now(), ...typicalPrice(listings) }
}

/**
 * The cheapest listings are often bait (price fixing, or a typo). Skip listings that are
 * far below the next few, then take the median of the next handful.
 */
export function typicalPrice(listings: Pick<Listing, 'divine'>[]): {
  typicalDivine: number | null
  ignoredCheap: number
} {
  const prices = listings.map((l) => l.divine).filter((d): d is number => d !== null && d > 0)
  if (!prices.length) return { typicalDivine: null, ignoredCheap: 0 }
  let start = 0
  while (start < prices.length - 3 && start < 3) {
    const ahead = prices.slice(start + 1, start + 4)
    const median = ahead[Math.floor(ahead.length / 2)]
    if (prices[start] < median * 0.5) start++
    else break
  }
  const window = prices.slice(start, start + 7)
  const typical = window[Math.floor((window.length - 1) / 2)]
  return { typicalDivine: typical, ignoredCheap: start }
}
