import type { ParsedMod } from '@shared/item'
import type { EquipmentFilter, StatFilter, WeaponElement } from '@shared/pricecheck'
import type { SellerItem, SellerMod } from '@shared/sellerItem'
import { pseudoTotals } from './pseudo'

/** Something ticked that had no room in the search. `has` tells it from a listing's item; null when that cannot be told. */
export interface Cut {
  text: string
  has: ((item: SellerItem) => boolean) | null
}

/** "Adds # to # Fire Damage" and its like, however a weapon has it. */
export const ADDS: Record<WeaponElement, string> = { fire: 'stat_709508406', cold: 'stat_1037193709', lightning: 'stat_3336890334' }

const NUMBER = /[+-]?\d+(?:\.\d+)?/g
const numbers = (text: string): number[] => (text.match(NUMBER) ?? []).map(Number)
/** "10% reduced" and "10% increased" are one stat to the site, with the sign turned. */
const turned = (text: string): boolean => /\b(reduced|less|fewer|slower)\b/i.test(text)
const average = (n: number[]): number => n.reduce((a, b) => a + b, 0) / n.length
const within = (v: number, { min, max }: { min: number | null; max: number | null }): boolean => (min === null || v >= min - 1e-6) && (max === null || v <= max + 1e-6)

/**
 * How to read the roll out of another line of the same stat: the trade site counts "Adds 10 to 20" as
 * 15, but not every number in a line is part of the roll ("per 8 Armour"). The item's own line shows
 * which. "An additional Arrow" has no number and is 1.
 */
function rollOf(line: Pick<StatFilter, 'text' | 'value'>): ((text: string) => number | null) | null {
  const own = numbers(line.text)
  const { value } = line
  if (value === null) return null
  if (!own.length) return (text) => numbers(text)[0] ?? value
  const ways = [average, ...own.map((_, i) => (n: number[]): number => n[i])]
  for (const sign of [1, -1]) {
    const way = ways.find((w) => Math.abs(sign * w(own) - value) < 0.011)
    if (way)
      return (text) => {
        const n = numbers(text)
        return n.length === own.length ? (turned(text) === turned(line.text) ? sign : -sign) * way(n) : null
      }
  }
  return null
}

/** The ways an explicit mod gets on an item; the site's explicit stat takes them all. */
const EXPLICIT = ['explicit', 'fractured', 'desecrated', 'crafted']

export function statCut(s: StatFilter): Cut {
  const wanted = [s.origin?.only ? s.origin.id : s.statId!, ...(s.origin?.only ? [] : (s.others ?? []))].map((id) => {
    const dot = id.indexOf('.')
    return { group: id.slice(0, dot), stat: id.slice(dot + 1) }
  })
  const ranged = s.min !== null || s.max !== null
  const pseudo = wanted[0].group === 'pseudo'
  const roll = ranged && !pseudo ? rollOf(s) : null
  if (s.repeats || s.open || (ranged && !pseudo && !roll) || wanted.some((w) => !w.stat)) return { text: s.text, has: null }

  if (pseudo) {
    return {
      text: s.text,
      has: (item) => {
        const lines = item.mods.filter((m) => m.kind !== 'pseudo').flatMap((m) => Array<ParsedMod>(m.copies ?? 1).fill({ text: m.text, kind: 'explicit', values: [] }))
        const total = pseudoTotals(lines, true).find((p) => p.id === s.statId)
        return !!total && within(total.value, s)
      }
    }
  }
  return {
    text: s.text,
    has: (item) =>
      wanted.some(({ group, stat }) => {
        const same = item.mods.filter((m: SellerMod) => m.stat === stat && (group === 'explicit' ? !s.origin?.only && EXPLICIT.includes(m.kind) : m.kind === group))
        if (!same.length) return false
        if (!roll) return true
        // The site adds up lines of the same stat.
        const rolls = same.map((m) => ((roll(m.text) ?? NaN) as number) * (m.copies ?? 1))
        return within(rolls.reduce((a, b) => a + b, 0), s)
      })
  }
}

export const numberCut = (e: EquipmentFilter): Cut => ({
  text: `${e.label} ${e.min ?? e.max ?? ''}`.trim(),
  has: (item) => within(item.numbers.find((n) => n.id === e.id)?.value ?? 0, e)
})

export const qualityCut = (min: number): Cut => ({ text: `Quality ${min}%`, has: (item) => (item.quality ?? 0) >= min })

export const elementCut = (type: WeaponElement): Cut => ({
  text: `only ${type} damage`,
  has: (item) => !item.mods.some((m) => Object.entries(ADDS).some(([e, stat]) => e !== type && m.stat === stat))
})

/**
 * The listings that come closest to everything ticked, and what they are short of (indexes of `cuts`,
 * the least wanted first). Fewest short first; between equals, those short of what matters least.
 */
export function closest<T extends { item: SellerItem | null }>(listings: T[], cuts: Cut[]): { shown: T[]; short: number[] } {
  if (!cuts.length || !listings.length) return { shown: listings, short: [] }
  const all = listings.map((l) => ({ l, short: cuts.flatMap((c, i) => (c.has && l.item && c.has(l.item) ? [] : [i])) }))
  const weight = (short: number[]): number => short.length * 2 ** cuts.length + short.reduce((n, i) => n + 2 ** i, 0)
  const least = Math.min(...all.map((a) => weight(a.short)))
  const best = all.filter((a) => weight(a.short) === least)
  return { shown: best.map((a) => a.l), short: best[0].short }
}
