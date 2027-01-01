import type { PriceEntry } from './types'

export interface FormattedPrice {
  amount: string
  currency: 'divine' | 'exalted' | 'chaos'
}

/** A number as short as a price can be without misleading. */
export const formatAmount = (n: number): string => (n === 0 ? '0' : trim(n))

/** A change in percent, with its sign; empty when it is not known. */
export function formatPercent(v: number | null, decimals = Math.abs(v ?? 0) < 10 ? 1 : 0): string {
  if (v === null) return ''
  const text = Math.abs(v).toFixed(decimals)
  return Number(text) === 0 ? '0%' : `${v > 0 ? '+' : '−'}${text}%`
}

function trim(n: number): string {
  if (n >= 100) return Math.round(n).toLocaleString('en-US')
  if (n >= 10) return n.toFixed(1).replace(/\.0$/, '')
  if (n >= 1) return n.toFixed(2).replace(/0$/, '').replace(/\.0$/, '')
  return n.toPrecision(2).replace(/0+$/, '').replace(/\.$/, '')
}

/**
 * Picks the currency a player would quote this price in: divines from one divine up,
 * otherwise the configured small currency.
 */
export function formatPrice(
  entry: Pick<PriceEntry, 'divine' | 'exalted' | 'chaos'>,
  smallCurrency: 'exalted' | 'chaos',
  quantity = 1
): FormattedPrice | null {
  if (entry.divine !== null && entry.divine * quantity >= 1) {
    return { amount: trim(entry.divine * quantity), currency: 'divine' }
  }
  const small = smallCurrency === 'chaos' ? entry.chaos : entry.exalted
  if (small === null) return null
  return { amount: trim(small * quantity), currency: smallCurrency }
}

export function timeAgo(ms: number, now = Date.now()): string {
  const min = Math.round((now - ms) / 60000)
  if (min < 1) return 'just now'
  if (min < 60) return `${min} min ago`
  const h = Math.round(min / 60)
  if (h < 24) return `${h} h ago`
  return `${Math.round(h / 24)} d ago`
}

/**
 * The next number up or down from the one in a box: whole numbers by one, others by a tenth, and by
 * ten times as much with Shift held.
 */
export function stepped(value: number, by: 1 | -1, large = false): number {
  const step = (Number.isInteger(value) ? 1 : 0.1) * (large ? 10 : 1)
  return Math.round((value + by * step) * 100) / 100
}
