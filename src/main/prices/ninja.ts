import type { PriceEntry } from '@shared/types'

/** poe.ninja PoE2 exchange categories. Uniques come from a different endpoint, below. */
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
  'Verisium',
  'Forgemarks'
] as const

export type ExchangeCategory = (typeof EXCHANGE_CATEGORIES)[number]

export function exchangeUrl(league: string, category: string): string {
  const q = new URLSearchParams({ league, type: category })
  return `https://poe.ninja/poe2/api/economy/exchange/current/overview?${q}`
}

/** The trade site's groups that poe.ninja has no page for, or spreads over others. */
const NOT_ON_NINJA = new Set(['Vaal', 'Waystones', 'Misc'])
/**
 * Every category to ask for: the ones above, and groups the trade site added since. poe.ninja names
 * its categories after them, and answers an unknown one with an empty list.
 */
export function exchangeCategories(tradeGroups: string[]): string[] {
  const added = tradeGroups.filter((g) => /^[A-Za-z]{3,40}$/.test(g) && !NOT_ON_NINJA.has(g))
  return [...new Set([...EXCHANGE_CATEGORIES, ...added])].slice(0, EXCHANGE_CATEGORIES.length + 10)
}

/** Unique items poe.ninja prices from trade listings. */
export const UNIQUE_CATEGORIES = [
  'UniqueWeapons',
  'UniqueArmours',
  'UniqueAccessories',
  'UniqueFlasks',
  'UniqueCharms',
  'UniqueJewels',
  'UniqueTablets'
] as const

export function uniqueUrl(league: string, category: string): string {
  const q = new URLSearchParams({ league, type: category })
  return `https://poe.ninja/poe2/api/economy/stash/current/item/overview?${q}`
}

/** A priced unique item, with the picture the game draws for it and the cells it covers. */
export interface UniqueEntry extends PriceEntry {
  /** Art path as in the game files, without extension. */
  art: string
  w: number
  h: number
}

export interface ParsedExchange {
  entries: PriceEntry[]
  exaltedPerDivine: number | null
}

const isUnit = (v: unknown): v is 'divine' | 'exalted' | 'chaos' => v === 'divine' || v === 'exalted' || v === 'chaos'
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

  const meta = new Map<string, { name: string; image: string | null; page?: string }>()
  for (const item of Array.isArray(root.items) ? root.items : []) {
    const it = item as Record<string, unknown>
    if (typeof it.id === 'string' && typeof it.name === 'string') {
      meta.set(it.id, { name: it.name, image: typeof it.image === 'string' ? it.image : null, ...(typeof it.detailsId === 'string' ? { page: it.detailsId } : {}) })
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
      volume: ((v) => (v !== null && divRate !== null ? v * divRate : null))(num(l.volumePrimaryValue)),
      change7d: num(spark.totalChange),
      ...(Array.isArray(spark.data) ? { spark: spark.data.map(num) } : {}),
      ...(m.page ? { page: m.page } : {}),
      ...(isUnit(l.maxVolumeCurrency) ? { tradedIn: l.maxVolumeCurrency } : {})
    })
  }

  return {
    entries,
    exaltedPerDivine: divRate && exRate !== null ? exRate / divRate : null
  }
}

/**
 * The art path and size in cells from an item picture's address: poecdn.com puts them in the
 * address as base64 JSON, e.g. [25,14,{"f":"2DItems/Belts/Uniques/CowardsLegacy","w":2,"h":1}].
 */
export function pictureInfo(url: unknown): { art: string; w: number; h: number } | null {
  const code = typeof url === 'string' ? /\/gen\/image\/([\w-]+)\//.exec(url)?.[1] : undefined
  if (!code) return null
  try {
    const parts = JSON.parse(Buffer.from(code, 'base64url').toString('utf8')) as unknown
    const info = (Array.isArray(parts) ? parts[2] : null) as { f?: unknown; w?: unknown; h?: unknown } | null
    const size = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 1 && (v as number) <= 8
    if (typeof info?.f !== 'string' || !size(info.w) || !size(info.h)) return null
    return { art: `Art/${info.f}`, w: info.w, h: info.h }
  } catch {
    return null
  }
}

/** Parses poe.ninja's unique item overview; prices are quoted in `core.primary` as above. */
export function parseUniques(json: unknown, category: string): UniqueEntry[] {
  const root = (json ?? {}) as Record<string, unknown>
  const core = (root.core ?? {}) as Record<string, unknown>
  const primary = typeof core.primary === 'string' ? core.primary : 'divine'
  const rates = (core.rates ?? {}) as Record<string, unknown>
  const out: UniqueEntry[] = []
  for (const line of Array.isArray(root.lines) ? root.lines : []) {
    const l = line as Record<string, unknown>
    const picture = pictureInfo(l.icon)
    const pv = num(l.primaryValue)
    if (typeof l.name !== 'string' || !picture || pv === null) continue
    const value = (key: string): number | null => {
      const rate = key === primary ? 1 : num(rates[key])
      return rate === null ? null : pv * rate
    }
    out.push({
      id: `unique:${typeof l.detailsId === 'string' ? l.detailsId : l.name}`,
      name: l.name,
      category,
      image: l.icon as string,
      divine: value('divine'),
      exalted: value('exalted'),
      chaos: value('chaos'),
      volume: num(l.listingCount),
      change7d: num(((l.sparkLine ?? {}) as Record<string, unknown>).totalChange),
      ...picture
    })
  }
  return out
}
