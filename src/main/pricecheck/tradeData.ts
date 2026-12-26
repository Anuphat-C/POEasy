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
 * Cached on disk, so a price check never waits on it after the first run: a copy older than a day is
 * used right away and replaced in the background.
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
    this.use(stats.data, items.data)
    if (stats.old || items.old)
      void Promise.all([this.fetch('stats'), this.fetch('items')])
        .then(([s, i]) => this.use(s, i))
        // Offline or the site is down: the old copy is far better than nothing.
        .catch(() => undefined)
  }

  private use(stats: unknown, items: unknown): void {
    this.stats = new StatIndex(stats)
    this.uniques = new Map()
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

  private file(name: 'stats' | 'items'): string {
    return join(this.dir, `trade-${name}.json`)
  }

  private async get(name: 'stats' | 'items'): Promise<{ data: unknown; old: boolean }> {
    try {
      const cached = JSON.parse(await readFile(this.file(name), 'utf8')) as Cached
      return { data: cached.data, old: Date.now() - cached.at >= MAX_AGE_MS }
    } catch {
      return { data: await this.fetch(name), old: false }
    }
  }

  private async fetch(name: 'stats' | 'items'): Promise<unknown> {
    const data = await getJson(`${BASE}/${name}`)
    await mkdir(this.dir, { recursive: true })
    await writeFile(this.file(name), JSON.stringify({ at: Date.now(), data }))
    return data
  }
}

/** The base inside "Superior Ruby" or "Exceptional Grand Regalia", as items without mods in their name show it. */
export const plainBaseType = (typeLine: string): string => typeLine.replace(/^(Superior|Exceptional) /, '')

/** Magic items show "Stout Sapphire Ring of Talent"; find the base type inside it. */
export function resolveBaseType(typeLine: string, baseTypes: string[]): string {
  if (baseTypes.includes(typeLine)) return typeLine
  return baseTypes.find((b) => typeLine.includes(b)) ?? typeLine
}
