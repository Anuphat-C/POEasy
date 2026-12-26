import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { getJson } from '../http'
import { StatIndex } from './stats'

const MAX_AGE_MS = 24 * 60 * 60 * 1000
const BASE = 'https://www.pathofexile.com/api/trade2/data'

interface Cached {
  at: number
  data: unknown
}

/**
 * Reference data from the trade site (stat ids, base types). Public, no login.
 * Cached on disk for a day so a price check never waits on it after the first run.
 */
export class TradeData {
  private stats: StatIndex | null = null
  private baseTypes: string[] = []
  /** base type → the uniques made on it */
  private uniques = new Map<string, string[]>()
  private loading: Promise<void> | null = null

  constructor(private readonly dir: string) {}

  async ready(): Promise<{ stats: StatIndex; baseTypes: string[] }> {
    if (!this.stats) {
      this.loading ??= this.load().finally(() => (this.loading = null))
      await this.loading
    }
    return { stats: this.stats!, baseTypes: this.baseTypes }
  }

  /** The uniques an unidentified unique on this base can be. */
  uniquesOn(baseType: string): string[] {
    return this.uniques.get(baseType) ?? []
  }

  private async load(): Promise<void> {
    const [stats, items] = await Promise.all([this.get('stats'), this.get('items')])
    this.stats = new StatIndex(stats)
    const groups = ((items as { result?: unknown[] })?.result ?? []) as { entries: { type: string; name?: string }[] }[]
    const types = new Set<string>()
    for (const g of groups)
      for (const e of g.entries ?? []) {
        // The site lists a few uniques the game never finished as "INCOMPLETE".
        if (!e.name) types.add(e.type)
        else if (e.name !== 'INCOMPLETE') this.uniques.set(e.type, [...new Set([...(this.uniques.get(e.type) ?? []), e.name])])
      }
    // Longest first, so "Advanced Chain Mail" wins over "Chain Mail" when resolving magic item names.
    this.baseTypes = [...types].sort((a, b) => b.length - a.length)
  }

  private async get(name: 'stats' | 'items'): Promise<unknown> {
    const file = join(this.dir, `trade-${name}.json`)
    let cached: Cached | null = null
    try {
      cached = JSON.parse(await readFile(file, 'utf8')) as Cached
    } catch {
      // not cached yet
    }
    if (cached && Date.now() - cached.at < MAX_AGE_MS) return cached.data
    try {
      const data = await getJson(`${BASE}/${name}`)
      await mkdir(this.dir, { recursive: true })
      await writeFile(file, JSON.stringify({ at: Date.now(), data }))
      return data
    } catch (err) {
      // Offline or the site is down: an old copy is far better than nothing.
      if (cached) return cached.data
      throw err
    }
  }
}

/** The base inside "Superior Ruby" or "Exceptional Grand Regalia", as items without mods in their name show it. */
export const plainBaseType = (typeLine: string): string => typeLine.replace(/^(Superior|Exceptional) /, '')

/** Magic items show "Stout Sapphire Ring of Talent"; find the base type inside it. */
export function resolveBaseType(typeLine: string, baseTypes: string[]): string {
  if (baseTypes.includes(typeLine)) return typeLine
  return baseTypes.find((b) => typeLine.includes(b)) ?? typeLine
}
