import type { ParsedItem } from '@shared/item'
import type { CheckFilters, Listing, SearchResult } from '@shared/pricecheck'
import { userAgent } from '../http'
import { RateLimiter, RateLimitedError } from './rateLimiter'

const SITE = 'https://www.pathofexile.com'
const FETCH_COUNT = 20

// Defaults seen from the trade site; replaced by the live headers after the first request.
const searchLimiter = new RateLimiter([
  { max: 5, periodMs: 10_000 },
  { max: 15, periodMs: 60_000 },
  { max: 30, periodMs: 300_000 }
])
const fetchLimiter = new RateLimiter([
  { max: 12, periodMs: 4_000 },
  { max: 16, periodMs: 12_000 }
])

export interface QueryInput {
  item: ParsedItem
  baseType: string
  category: string | null
  filters: CheckFilters
}

export function buildQuery({ item, baseType, category, filters }: QueryInput): Record<string, unknown> {
  const query: Record<string, unknown> = { status: { option: filters.status } }
  const typeFilters: Record<string, unknown> = {}
  const miscFilters: Record<string, unknown> = {}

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

  if (filters.itemLevelMin !== null) typeFilters.ilvl = { min: filters.itemLevelMin }
  if (item.gemLevel !== null) miscFilters.gem_level = { min: item.gemLevel }
  if (filters.corrupted !== null) miscFilters.corrupted = { option: String(filters.corrupted) }

  const stats = filters.stats
    .filter((s) => s.enabled && s.statId)
    .map((s) => {
      const value: Record<string, number> = {}
      if (s.min !== null) value.min = s.min
      if (s.max !== null) value.max = s.max
      return { id: s.statId!, ...(Object.keys(value).length ? { value } : {}) }
    })
  query.stats = [{ type: 'and', filters: stats }]

  const groups: Record<string, unknown> = {}
  if (Object.keys(typeFilters).length) groups.type_filters = { filters: typeFilters }
  if (Object.keys(miscFilters).length) groups.misc_filters = { filters: miscFilters }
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

async function request(url: string, limiter: RateLimiter, init?: RequestInit): Promise<unknown> {
  await limiter.acquire()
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
  item?: { stackSize?: number }
}

export async function searchTrade(
  league: string,
  input: QueryInput,
  toDivine: (amount: number, currency: string) => number | null
): Promise<SearchResult> {
  const leaguePath = encodeURIComponent(league)
  const body = buildQuery(input)
  const search = (await request(`${SITE}/api/trade2/search/poe2/${leaguePath}`, searchLimiter, {
    method: 'POST',
    body: JSON.stringify(body)
  })) as { id: string; result: string[]; total: number }

  const url = `${SITE}/trade2/search/poe2/${leaguePath}/${search.id}`
  const ids = search.result.slice(0, FETCH_COUNT)
  const raw: RawListing[] = []
  for (let i = 0; i < ids.length; i += 10) {
    const chunk = ids.slice(i, i + 10).join(',')
    const data = (await request(`${SITE}/api/trade2/fetch/${chunk}?query=${search.id}`, fetchLimiter)) as {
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
        stack: r.item?.stackSize ?? null
      }
    })

  return { total: search.total, listings, url, ...typicalPrice(listings) }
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
