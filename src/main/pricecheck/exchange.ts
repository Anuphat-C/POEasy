import type { ExchangeOffer } from '@shared/pricecheck'
import { RateLimiter } from './rateLimiter'
import { SITE, request } from './tradeApi'

// The bulk exchange counts apart from item searches (December 2026); the live headers replace this.
const limiter = new RateLimiter([
  { max: 5, periodMs: 15_000 },
  { max: 10, periodMs: 90_000 },
  { max: 30, periodMs: 300_000 }
])
const QUEUE_MS = 20_000

/** What sellers are paid in: the two everyone holds, or others when the item is one of them. */
const payWith = (id: string): string[] => ['exalted', 'divine', 'chaos'].filter((c) => c !== id).slice(0, 2)

const query = (id: string): Record<string, unknown> => ({ status: { option: 'online' }, have: payWith(id), want: [id] })

export function exchangeLink(league: string, id: string): string {
  const q = encodeURIComponent(JSON.stringify({ exchange: query(id) }))
  return `${SITE}/trade2/exchange/poe2/${encodeURIComponent(league)}?q=${q}`
}

interface RawOffer {
  exchange?: { currency?: string; amount?: number }
  item?: { currency?: string; amount?: number; stock?: number }
}
interface RawEntry {
  id?: string
  listing?: { indexed?: string; account?: { name?: string }; offers?: RawOffer[] }
}

const SHOWN = 20
const BAIT_SHOWN = 3
/** Under this part of the average price nobody really sells. */
const BAIT_BELOW = 0.5

/** The offers in an exchange answer, cheapest first; those without a known rate last. */
export function readOffers(answer: unknown, toDivine: (amount: number, currency: string) => number | null, average: number | null = null): ExchangeOffer[] {
  const entries = Object.values(((answer as { result?: unknown } | null)?.result ?? {}) as Record<string, RawEntry | null>)
  const offers = entries.flatMap((e) =>
    (e?.listing?.offers ?? []).flatMap((o, i): ExchangeOffer[] => {
      const { currency, amount: pay } = o.exchange ?? {}
      const { amount: get, stock } = o.item ?? {}
      if (typeof currency !== 'string' || !(Number(pay) > 0) || !(Number(get) > 0)) return []
      const divine = toDivine(Number(pay) / Number(get), currency)
      return [{
        id: `${e!.id}:${i}`,
        pay: Number(pay),
        currency,
        get: Number(get),
        stock: Number(stock) || 0,
        divine,
        bait: divine !== null && average !== null && divine < average * BAIT_BELOW,
        seller: e!.listing!.account?.name ?? '',
        indexed: e!.listing!.indexed ?? ''
      }]
    })
  )
  return offers.sort((a, b) => (a.divine ?? Infinity) - (b.divine ?? Infinity) || b.stock - a.stock)
}

/** What fits in the panel: the cheapest, with only the last few of the bait so real offers are in sight. */
export const offersToShow = (offers: ExchangeOffer[]): ExchangeOffer[] =>
  [...offers.filter((o) => o.bait).slice(-BAIT_SHOWN), ...offers.filter((o) => !o.bait)].slice(0, SHOWN)

/** People selling this in bulk right now, from the trade site's exchange page. */
export async function searchExchange(
  league: string,
  id: string,
  toDivine: (amount: number, currency: string) => number | null,
  average: number | null
): Promise<{ offers: ExchangeOffer[]; total: number }> {
  const answer = await request(
    `${SITE}/api/trade2/exchange/poe2/${encodeURIComponent(league)}`,
    limiter,
    { method: 'POST', body: JSON.stringify({ query: query(id), sort: { have: 'asc' }, engine: 'new' }) },
    QUEUE_MS
  )
  const offers = readOffers(answer, toDivine, average)
  return { offers: offersToShow(offers), total: Number((answer as { total?: number } | null)?.total) || offers.length }
}
