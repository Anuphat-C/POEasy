import type { ListingImpacts, ListingSlot } from './build'
import type { Listing } from './pricecheck'

export const LISTING_ORDERS = [
  ['price', 'Price', 'Cheapest first'],
  ['dps', 'DPS', 'Most damage for your build first'],
  ['ehp', 'Effective HP', 'Most effective HP for your build first'],
  ['value', 'Value', 'Most gained for the price first: DPS and effective HP together, for each divine it costs']
] as const
export type ListingOrder = (typeof LISTING_ORDERS)[number][0]

export interface ListingRow {
  listing: Listing
  /** So cheap it is most likely bait. */
  ignored: boolean
  /** What it does in the slot shown; null when it is not known (yet). */
  impact: ListingSlot | null
}

const gain = (s: ListingSlot): number => (s.dps ?? 0) + (s.ehp ?? 0)

function slotOf(slots: ListingSlot[] | null | undefined, slot: string | null): ListingSlot | null {
  if (!slots?.length) return null
  return slots.find((s) => s.slot === slot) ?? slots.reduce((a, b) => (gain(b) > gain(a) ? b : a))
}

/** The listings of a search in the order asked for. They come from the trade site cheapest first. */
export function listingRows(listings: Listing[], ignoredCheap: number, impacts: ListingImpacts | null, slot: string | null, order: ListingOrder): ListingRow[] {
  const rows = listings.map((listing, i): ListingRow => ({ listing, ignored: i < ignoredCheap, impact: slotOf(impacts?.by[listing.id], slot) }))
  if (order === 'price' || !impacts) return rows
  const score = ({ listing, impact }: ListingRow): number => {
    if (!impact) return -Infinity
    if (order !== 'value') return impact[order] ?? 0
    const all = gain(impact)
    // A loss does not get better by costing more.
    if (all <= 0) return all
    return listing.divine ? all / listing.divine : 0
  }
  const scored = rows.map((row, i) => ({ row, i, score: score(row) }))
  return scored.sort((a, b) => Number(a.row.ignored) - Number(b.row.ignored) || (a.score === b.score ? a.i - b.i : b.score - a.score)).map((s) => s.row)
}

/** "+4.2%", "−12%", "0%". */
export function percentText(v: number | null): string {
  if (v === null) return ''
  const digits = Math.abs(v) < 10 ? 1 : 0
  const n = Number(v.toFixed(digits))
  return n === 0 ? '0%' : `${n > 0 ? '+' : '−'}${Math.abs(n).toLocaleString('en-US')}%`
}
