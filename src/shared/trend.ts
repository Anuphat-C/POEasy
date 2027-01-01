import type { PriceEntry, PricePoint } from './types'

export type Unit = 'divine' | 'exalted' | 'chaos'

/** Percent from one price to another; null when either is not known. */
export const percentBetween = (from: number | null | undefined, to: number | null | undefined): number | null =>
  from && to ? (to / from - 1) * 100 : null

type Spark = (number | null)[]
type Orbs = Partial<Record<'exalted' | 'chaos', PriceEntry>>

/** What an orb was worth in divines on each day of the line, 1 being its start. */
function orbLine(unit: Unit, orbs: Orbs, tries = 2): Spark | null {
  if (unit === 'divine') return Array<number>(7).fill(1)
  const orb = orbs[unit]
  const paid = orb?.spark && orb.tradedIn && tries ? orbLine(orb.tradedIn, orbs, tries - 1) : null
  return paid && orb!.spark!.map((v, i) => (v === null || paid[i] == null ? null : (1 + v / 100) * paid[i]!))
}

/**
 * poe.ninja's seven day line of an item, counted in the currency its price is shown in. It comes in
 * whatever the item is mostly paid with, and the orbs themselves move against each other.
 */
export function sparkIn(entry: PriceEntry, unit: Unit, orbs: Orbs): Spark | undefined {
  if (!entry.spark || !entry.tradedIn || entry.tradedIn === unit) return entry.spark
  const [from, to] = [orbLine(entry.tradedIn, orbs), orbLine(unit, orbs)]
  if (!from || !to) return entry.spark
  return entry.spark.map((v, i) => (v === null || from[i] == null || !to[i] ? null : ((1 + v / 100) * from[i]!) / to[i]! * 100 - 100))
}

/** Since yesterday, from the seven day line, whose points are all percent since its start. */
export function dayChange(spark: PriceEntry['spark']): number | null {
  const [before, now] = spark?.slice(-2) ?? []
  return before == null || now == null ? null : percentBetween(100 + before, 100 + now)
}

/** The currency a price is best followed in: divines from one up, never the item itself. */
export function unitFor(entry: Pick<PriceEntry, 'id' | 'divine'>, small: 'exalted' | 'chaos'): Unit {
  if (entry.id !== 'divine' && (entry.divine ?? 0) >= 1) return 'divine'
  if (entry.id === small) return small === 'exalted' ? 'chaos' : 'exalted'
  return small
}

/** Round numbers from under the lowest to over the highest, about `count` steps apart. */
export function niceTicks(min: number, max: number, count = 4): number[] {
  const span = max - min || Math.abs(max) * 0.1 || 1
  const rough = span / count
  const power = 10 ** Math.floor(Math.log10(rough))
  const step = ([1, 2, 2.5, 5, 10].find((s) => s * power >= rough * 0.999) ?? 10) * power
  const first = Math.floor(min / step + 1e-9)
  const last = Math.max(first + 1, Math.ceil(max / step - 1e-9))
  return Array.from({ length: last - first + 1 }, (_, i) => Number(((first + i) * step).toPrecision(12)))
}

export interface TrendValue {
  at: number
  value: number
  /** Percent since the point before. */
  change: number | null
}

/** The points of one currency no older than `from`. */
export function valuesIn(points: PricePoint[], unit: Unit, from = -Infinity): TrendValue[] {
  const all = points.flatMap((p) => (p[unit] === null ? [] : [{ at: p.at, value: p[unit]! }]))
  return all.map((p, i) => ({ ...p, change: percentBetween(all[i - 1]?.value, p.value) })).filter((p) => p.at >= from)
}
