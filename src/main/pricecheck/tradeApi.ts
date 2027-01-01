import type { ParsedItem } from '@shared/item'
import type { SellerItem } from '@shared/sellerItem'
import { type CheckFilters, LISTED_WITHIN, type Listing, PRICED_IN, type SearchResult, type StatFilter, type WeaponElement } from '@shared/pricecheck'
import { getJson, userAgent } from '../http'
import { SiteWaitError, noteAsked, noteWait, siteWaitMs } from '../siteWaits'
import { duplicatesQuery } from './legacies'
import { ADDS, closest } from './listingCheck'
import { type OwnCheck, QueryLimit, fitSearch, passes } from './queryLimit'
import { RateLimiter, RateLimitedError, type Rule } from './rateLimiter'
import { type RawItem, readSellerItem } from './sellerItem'

export const SITE = 'https://www.pathofexile.com'
const HOST = new URL(SITE).host
/** A limiter for one kind of request that also holds while the whole site asked to wait. */
export const siteLimiter = (rules: Rule[]): RateLimiter => new RateLimiter(rules, undefined, undefined, () => siteWaitMs(HOST))
// One fetch request (ten listings) is enough for the typical price and halves the fetch traffic.
const FETCH_COUNT = 10
/** More is fetched only when POEasy has to check the listings itself and too few pass. */
const MOST_FETCHES = 2
const ENOUGH = 7
const queryLimit = new QueryLimit()

// The trade site's limits per IP (December 2026); replaced by the live headers after each request.
// Breaking one locks the IP out: 60 s for the 10 s rule, 300 s for a minute, 1800 s for 5 minutes.
const searchLimiter = siteLimiter([
  { max: 5, periodMs: 10_000 },
  { max: 15, periodMs: 60_000 },
  { max: 30, periodMs: 300_000 },
  { max: 300, periodMs: 21_600_000 }
])
const fetchLimiter = siteLimiter([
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
function sameStatOnce(lines: StatFilter[]): StatFilter[] {
  const stats = lines.map((s) => (s.origin?.only ? { ...s, statId: s.origin.id, others: undefined } : s))
  const lower = (a: number | null, b: number | null): number | null => (a === null || b === null ? (a ?? b) : a + b)
  const upper = (a: number | null, b: number | null): number | null => (a === null || b === null ? null : a + b)
  const byId = new Map<string, StatFilter>()
  for (const s of stats) {
    const first = byId.get(s.statId!)
    byId.set(s.statId!, first ? { ...first, min: lower(first.min, s.min), max: upper(first.max, s.max) } : s)
  }
  return [...byId.values()]
}

const ADDED_AS = ['explicit', 'rune']

/** `own`: parts left out because POEasy checks the listings for them itself. */
export function buildQuery({ item, baseType, category, filters }: QueryInput, own: ReadonlySet<OwnCheck> = new Set()): Record<string, unknown> {
  const query: Record<string, unknown> = { status: { option: filters.status } }
  const typeFilters: Record<string, unknown> = {}
  const miscFilters: Record<string, unknown> = {}
  const equipmentFilters: Record<string, unknown> = {}
  const mapFilters: Record<string, unknown> = {}

  if (item.rarity === 'Unique' && item.name) {
    query.name = item.name
    query.type = baseType
    if (!own.has('rarity')) typeFilters.rarity = { option: 'unique' }
  } else if (item.rarity === 'Rare' || item.rarity === 'Magic' || item.rarity === 'Normal') {
    if (filters.useBaseType || !category) query.type = baseType
    else typeFilters.category = { option: category }
    if (!own.has('rarity')) typeFilters.rarity = { option: 'nonunique' }
  } else {
    query.type = baseType
  }

  if (filters.useItemLevel && filters.itemLevelMin !== null && !own.has('itemLevel')) typeFilters.ilvl = { min: filters.itemLevelMin }
  if (filters.corrupted !== null && !own.has('corrupted')) miscFilters.corrupted = { option: String(filters.corrupted) }

  if (filters.unidentified) miscFilters.identified = { option: 'false' }
  if (filters.mirrored) miscFilters.mirrored = { option: 'true' }
  if (filters.sanctified) miscFilters.sanctified = { option: 'true' }
  if (filters.quality?.on && filters.quality.min !== null) typeFilters.quality = { min: filters.quality.min }

  const tradeFilters: Record<string, unknown> = {}
  if (!own.has('listedWithin') && LISTED_WITHIN.some(([id]) => id === filters.listedWithin)) tradeFilters.indexed = { option: filters.listedWithin }
  if (!own.has('pricedIn') && PRICED_IN.some(([id]) => id === filters.pricedIn)) tradeFilters.price = { option: filters.pricedIn }
  if (filters.onePerSeller && !own.has('onePerSeller')) tradeFilters.collapse = { option: 'true' }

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
  // An empty group counts towards what the site takes.
  const statGroups = [...(stats.length ? [{ type: 'and', filters: stats }] : []), ...anyOf]
  if (statGroups.length) query.stats = statGroups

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
  const counted = res.headers.get('x-rate-limit-ip-state')
  noteAsked(`trade site: ${/trade2\/(\w+)/.exec(url)?.[1]} ${res.status}${counted ? `, counted ${counted}` : ''}`)
  if (res.status === 429) noteWait(HOST, res.headers)
  if (res.status === 429) throw new RateLimitedError(Math.ceil(limiter.waitMs() / 1000) || 60)
  const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null
  if (!res.ok) {
    if (/too complex/i.test(body?.error?.message ?? ''))
      throw new TooComplexError('The trade site only takes short searches without logging in, and this one is still too long. Untick something, or press Trade site to search where you are logged in.')
    throw new Error(body?.error?.message ? `Trade site: ${body.error.message}` : `Trade site answered HTTP ${res.status}`)
  }
  return body
}

/**
 * A list from the trade site (leagues, mods, items). They count as searches here: all come from the
 * same address, and a start that asks for them leaves less room for the first price checks.
 */
export async function siteJson(url: string): Promise<unknown> {
  const wait = siteWaitMs(HOST)
  if (wait > 0) throw new SiteWaitError(HOST, Math.ceil(wait / 1000))
  await searchLimiter.acquire(SEARCH_QUEUE_MS)
  noteAsked(`trade site: list ${url.split('/').at(-1)}`)
  return getJson(url)
}

/** The trade site takes no search this long from someone who is not logged in. */
class TooComplexError extends Error {}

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
  const fit = (): ReturnType<typeof fitSearch> => fitSearch(input.filters, (filters, own) => buildQuery({ ...input, filters }, own), queryLimit.max)
  const ask = async (body: unknown): Promise<{ id: string; result: string[]; total: number }> =>
    (await request(`${SITE}/api/trade2/search/poe2/${leaguePath}`, searchLimiter, { method: 'POST', body: JSON.stringify(body) }, SEARCH_QUEUE_MS)) as never
  let fitted = fit()
  let search: Awaited<ReturnType<typeof ask>> | null = null
  while (!search) {
    try {
      search = await ask(buildQuery({ ...input, filters: fitted.filters }, fitted.own))
    } catch (err) {
      if (!(err instanceof TooComplexError)) throw err
      // The site says no more than "too complex", so a shorter one is tried until it fits.
      const { cost } = fitted
      queryLimit.refused(cost)
      fitted = fit()
      if (fitted.cost >= cost) throw err
    }
  }

  const { own, cut } = fitted
  const url = `${SITE}/trade2/search/poe2/${leaguePath}/${search.id}`
  const found: { r: RawListing; item: SellerItem | null }[] = []
  let looked = 0
  const sellers = new Set<string>()
  const wanted = (r: RawListing): boolean => {
    if (!passes(own, input.filters, input.item.rarity === 'Unique', { item: r.item, indexed: r.listing.indexed, currency: r.listing.price?.currency })) return false
    const seller = r.listing.account?.name
    if (!own.has('onePerSeller') || !seller) return true
    return !sellers.has(seller) && !!sellers.add(seller)
  }
  const checking = own.size > 0 || cut.length > 0
  const pages = checking ? MOST_FETCHES : 1
  const enough = (): boolean => {
    const { shown, short } = closest(found, cut)
    return shown.length >= ENOUGH && !short.length
  }
  for (let i = 0; i < pages && !enough(); i++) {
    const chunk = search.result.slice(i * FETCH_COUNT, (i + 1) * FETCH_COUNT)
    if (!chunk.length) break
    const data = (await request(`${SITE}/api/trade2/fetch/${chunk.join(',')}?query=${search.id}`, fetchLimiter, undefined, 15_000)) as {
      result: (RawListing | null)[]
    }
    looked += chunk.length
    found.push(...data.result.filter((r): r is RawListing => !!r && wanted(r)).map((r) => ({ r, item: readSellerItem(r.item) })))
  }
  // With every result looked at, the number of listings is known; otherwise it is the site's.
  const all = checking && looked >= search.result.length && search.total <= search.result.length
  // What had no room in the search is looked for on the items themselves.
  const { shown, short } = closest(found, cut)
  const leftOut = short.map((i) => (cut[i].has ? cut[i].text : `${cut[i].text} (not checked)`))

  const listings: Listing[] = shown
    .filter(({ r }) => r.listing.price)
    .map(({ r, item }) => {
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
        item
      }
    })

  const price = typicalPrice(listings)
  return {
    total: all || cut.length ? shown.length : search.total,
    listings,
    url,
    shortened: cut.length > 0,
    among: cut.length && !all ? { looked, total: search.total } : null,
    leftOut,
    searchedAt: Date.now(),
    ...price,
    // The cheapest of thousands without the mods that matter say nothing about this item.
    ...(leftOut.length && (!all || short.some((i) => !cut[i].has)) ? { typicalDivine: null, ignoredCheap: 0 } : {})
  }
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
