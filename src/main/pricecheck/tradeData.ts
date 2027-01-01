import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { className } from './categories'
import { StatIndex } from './stats'
import { siteJson } from './tradeApi'

/** A new league or patch adds bases, uniques and mods to the trade site within hours. */
const MAX_AGE_MS = 6 * 60 * 60 * 1000
/** An item the copy does not know may be brand new, or never be on the site: ask again no sooner than this. */
const ASK_AGAIN_MS = 60 * 60 * 1000
const BASE = 'https://www.pathofexile.com/api/trade2/data'

/** Mods, items, the item classes to search in, and what trades in bulk. */
const LISTS = ['stats', 'items', 'filters', 'static'] as const
type List = (typeof LISTS)[number]
/** Without these there is no price check; the others only add what is newer than the app. */
const NEEDED: List[] = ['stats', 'items']

interface Cached {
  at: number
  data: unknown
}

/** What a price check reads from them. */
export interface TradeLists {
  stats: StatIndex
  baseTypes: string[]
  /** The site's item classes: "trap" → "weapon.trap" */
  classes: ReadonlyMap<string, string>
}

const groupsOf = (data: unknown): Record<string, unknown>[] => {
  const list = (data as { result?: unknown } | null)?.result
  return Array.isArray(list) ? list : []
}

/**
 * Reference data from the trade site (stat ids, base types). Public, no login.
 * Cached on disk, so a price check never waits on it after the first run: an older copy is used
 * right away and replaced in the background, also while the app stays open for days.
 */
export class TradeData {
  private stats: StatIndex | null = null
  private baseTypes: string[] = []
  /** base type → the uniques made on it */
  private uniques = new Map<string, string[]>()
  private classes: ReadonlyMap<string, string> = new Map()
  private bulk: string[] = []
  /** "Flesh Catalyst" → "flesh-catalyst", for everything that trades in bulk */
  private bulkIds: ReadonlyMap<string, string> = new Map()
  private readonly known = new Map<List, unknown>()
  private loading: Promise<void> | null = null
  private refreshing: Promise<boolean> | null = null
  /** When the copy in use was fetched, and when the site was last asked. */
  private at = 0
  private askedAt = 0

  constructor(private readonly dir: string) {}

  async ready(): Promise<TradeLists> {
    if (!this.stats) {
      this.loading ??= this.load().finally(() => (this.loading = null))
      await this.loading
    }
    if (Date.now() - this.at >= MAX_AGE_MS) void this.lookForNew()
    return { stats: this.stats!, baseTypes: this.baseTypes, classes: this.classes }
  }

  /** The uniques an unidentified unique on this base can be. */
  uniquesOn(baseType: string): string[] {
    return this.uniques.get(baseType) ?? []
  }

  /** What the trade site's exchange calls an item, or null when it does not trade in bulk. */
  bulkId(name: string): string | null {
    return this.bulkIds.get(name.toLowerCase()) ?? null
  }

  /** Groups of things that trade in bulk ("Currency", "Forgemarks"); poe.ninja uses the same names. */
  async bulkGroups(): Promise<string[]> {
    await this.ready().catch(() => undefined)
    return this.bulk
  }

  /** Asks the site for newer lists, unless it was asked a moment ago. True when they were replaced. */
  lookForNew(): Promise<boolean> {
    if (this.refreshing) return this.refreshing
    if (Date.now() - Math.max(this.at, this.askedAt) < ASK_AGAIN_MS) return Promise.resolve(false)
    this.askedAt = Date.now()
    this.refreshing = this.fetchAll()
      .then(() => true)
      // Offline or the site is down: the old copy is far better than nothing.
      .catch(() => false)
      .finally(() => (this.refreshing = null))
    return this.refreshing
  }

  private async load(): Promise<void> {
    const saved = await Promise.all(LISTS.map((name) => this.read(name)))
    if (LISTS.some((name, i) => NEEDED.includes(name) && !saved[i])) return this.fetchAll()
    LISTS.forEach((name, i) => saved[i] && this.known.set(name, saved[i].data))
    // One missing (saved by an older version) counts as old, so the next look fetches all of them.
    this.at = Math.min(...saved.map((s) => s?.at ?? 0))
    this.use()
  }

  private async fetchAll(): Promise<void> {
    await Promise.all(
      LISTS.map(async (name) => {
        try {
          this.known.set(name, await this.fetch(name))
        } catch (err) {
          if (NEEDED.includes(name)) throw err
        }
      })
    )
    this.at = Date.now()
    this.use()
  }

  private use(): void {
    this.stats = new StatIndex(this.known.get('stats'))
    this.uniques = new Map()
    const types = new Set<string>()
    for (const g of groupsOf(this.known.get('items')))
      for (const e of (g.entries ?? []) as { type: string; name?: string }[]) {
        // The site lists a few uniques the game never finished as "INCOMPLETE".
        if (!e.name) types.add(e.type)
        else if (e.name !== 'INCOMPLETE') this.uniques.set(e.type, [...new Set([...(this.uniques.get(e.type) ?? []), e.name])])
      }
    // Longest first, so "Advanced Chain Mail" wins over "Chain Mail" when resolving magic item names.
    this.baseTypes = [...types].sort((a, b) => b.length - a.length)

    const filters = groupsOf(this.known.get('filters')).flatMap((g) => (g.filters ?? []) as { id?: string; option?: { options?: { id: string | null; text: string }[] } }[])
    const options = filters.find((f) => f.id === 'category')?.option?.options ?? []
    this.classes = new Map(options.flatMap((o) => (o.id && !/^any /i.test(o.text) ? [[className(o.text), o.id] as const] : [])))
    const bulk = groupsOf(this.known.get('static'))
    this.bulk = bulk.flatMap((g) => (typeof g.id === 'string' ? [g.id] : []))
    this.bulkIds = new Map(
      bulk.flatMap((g) => ((g.entries ?? []) as { id?: string; text?: string }[]).flatMap((e) => (e.id && e.text ? [[e.text.toLowerCase(), e.id] as const] : [])))
    )
  }

  private file(name: List): string {
    return join(this.dir, `trade-${name}.json`)
  }

  private async read(name: List): Promise<Cached | null> {
    try {
      const saved = JSON.parse(await readFile(this.file(name), 'utf8')) as Cached
      return groupsOf(saved.data).length ? saved : null
    } catch {
      return null
    }
  }

  private async fetch(name: List): Promise<unknown> {
    const data = await siteJson(`${BASE}/${name}`)
    // An empty answer must not replace a good copy.
    if (!groupsOf(data).some((g) => [g.entries, g.filters].some((l) => Array.isArray(l) && l.length))) throw new Error(`The trade site sent no ${name}`)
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
