import type { PriceEntry } from '@shared/types'

/** poe.ninja PoE2 exchange categories. Uniques come from a different endpoint (Phase 1B). */
export const EXCHANGE_CATEGORIES = [
  'Currency',
  'Fragments',
  'Abyss',
  'UncutGems',
  'LineageSupportGems',
  'Essences',
  'SoulCores',
  'Idols',
  'Runes',
  'Ritual',
  'Expedition',
  'Delirium',
  'Breach',
  'Verisium'
] as const

export type ExchangeCategory = (typeof EXCHANGE_CATEGORIES)[number]

export function exchangeUrl(league: string, category: string): string {
  const q = new URLSearchParams({ league, type: category })
  return `https://poe.ninja/poe2/api/economy/exchange/current/overview?${q}`
}

export interface ParsedExchange {
  entries: PriceEntry[]
  exaltedPerDivine: number | null
}

const num = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) ? v : null

/**
 * Parses poe.ninja's exchange overview.
 *
 * Shape: `core.primary` names the currency `lines[].primaryValue` is quoted in, and
 * `core.rates[x]` is how many of currency x equal one primary. The primary changes
 * between leagues (divine in a mature league, exalted early on), so always convert.
 */
export function parseExchange(json: unknown, category: string): ParsedExchange {
  const root = (json ?? {}) as Record<string, unknown>
  const core = (root.core ?? {}) as Record<string, unknown>
  const primary = typeof core.primary === 'string' ? core.primary : 'divine'
  const rates = (core.rates ?? {}) as Record<string, unknown>
  const rate = (key: string): number | null => (key === primary ? 1 : num(rates[key]))

  const divRate = rate('divine')
  const exRate = rate('exalted')
  const chaosRate = rate('chaos')

  const meta = new Map<string, { name: string; image: string | null }>()
  for (const item of Array.isArray(root.items) ? root.items : []) {
    const it = item as Record<string, unknown>
    if (typeof it.id === 'string' && typeof it.name === 'string') {
      meta.set(it.id, { name: it.name, image: typeof it.image === 'string' ? it.image : null })
    }
  }

  const entries: PriceEntry[] = []
  for (const line of Array.isArray(root.lines) ? root.lines : []) {
    const l = line as Record<string, unknown>
    if (typeof l.id !== 'string') continue
    const m = meta.get(l.id)
    if (!m) continue
    const pv = num(l.primaryValue)
    const spark = (l.sparkline ?? {}) as Record<string, unknown>
    entries.push({
      id: l.id,
      name: m.name,
      category,
      image: m.image,
      divine: pv !== null && divRate !== null ? pv * divRate : null,
      exalted: pv !== null && exRate !== null ? pv * exRate : null,
      chaos: pv !== null && chaosRate !== null ? pv * chaosRate : null,
      volume: num(l.volumePrimaryValue),
      change7d: num(spark.totalChange)
    })
  }

  return {
    entries,
    exaltedPerDivine: divRate && exRate !== null ? exRate / divRate : null
  }
}
