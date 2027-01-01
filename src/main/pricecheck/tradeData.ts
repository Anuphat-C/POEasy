import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { className } from './categories'
import { StatIndex } from './stats'
import { siteJson } from './tradeApi'

const DAY_MS = 24 * 60 * 60 * 1000
/**
 * The lists come with the app. Once, asking for all of them together was followed a minute later by
 * the whole site shutting the player out (cause not proven), so newer ones are asked for seldom and
 * one at a time.
 */
const MAX_AGE_MS = 3 * DAY_MS
/** An item the copy does not know may be brand new, or never be on the site: ask again no sooner than this. */
const ASK_AGAIN_MS = DAY_MS
/** Between two lists. */
const GAP_MS = 60_000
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
/** The lists as they were when this version was made. */
export interface BundledLists {
  at: number
  lists: Partial<Record<List, unknown>>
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
  private readonly known = new Map<List, Cached>()
  private loading: Promise<void> | null = null
  private refreshing: Promise<boolean> | null = null
  /** When the site was last asked. */
  private askedAt = 0

  constructor(
    private readonly dir: string,
    private readonly bundled: () => Promise<BundledLists | null> = async () => null,
    private readonly gapMs = GAP_MS
  ) {}

  /** When the oldest list in use was fetched; one that is missing counts as old. */
  private get at(): number {
    return Math.min(...LISTS.map((name) => this.known.get(name)?.at ?? 0))
  }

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
    this.refreshing = this.renew()
      .then(() => true)
      // Offline or the site is down: the old copy is far better than nothing.
      .catch(() => false)
      .finally(() => (this.refreshing = null))
    return this.refreshing
  }

  private async load(): Promise<void> {
    const shipped = await this.bundled().catch(() => null)
    for (const name of LISTS) {
      const saved = await this.read(name)
      const own = shipped && groupsOf(shipped.lists[name]).length ? { at: shipped.at, data: shipped.lists[name] } : null
      const newer = saved && own ? (own.at > saved.at ? own : saved) : (saved ?? own)
      if (newer) this.known.set(name, newer)
    }
    for (const name of NEEDED) if (!this.known.has(name)) this.known.set(name, await this.fetch(name))
    this.use()
  }

  /** Asks for the lists that are not from today, one after the other. Stops at the first refusal. */
  private async renew(): Promise<void> {
    const old = LISTS.filter((name) => Date.now() - (this.known.get(name)?.at ?? 0) >= ASK_AGAIN_MS)
    try {
      for (const [i, name] of old.entries()) {
        if (i) await new Promise((r) => setTimeout(r, this.gapMs))
        this.known.set(name, await this.fetch(name))
      }
    } finally {
      this.use()
    }
  }

  private use(): void {
    this.stats = new StatIndex(this.known.get('stats')?.data)
    this.uniques = new Map()
    const types = new Set<string>()
    for (const g of groupsOf(this.known.get('items')?.data))
      for (const e of (g.entries ?? []) as { type: string; name?: string }[]) {
        // The site lists a few uniques the game never finished as "INCOMPLETE".
        if (!e.name) types.add(e.type)
        else if (e.name !== 'INCOMPLETE') this.uniques.set(e.type, [...new Set([...(this.uniques.get(e.type) ?? []), e.name])])
      }
    // Longest first, so "Advanced Chain Mail" wins over "Chain Mail" when resolving magic item names.
    this.baseTypes = [...types].sort((a, b) => b.length - a.length)

    const filters = groupsOf(this.known.get('filters')?.data).flatMap((g) => (g.filters ?? []) as { id?: string; option?: { options?: { id: string | null; text: string }[] } }[])
    const options = filters.find((f) => f.id === 'category')?.option?.options ?? []
    this.classes = new Map(options.flatMap((o) => (o.id && !/^any /i.test(o.text) ? [[className(o.text), o.id] as const] : [])))
    const bulk = groupsOf(this.known.get('static')?.data)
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

  private async fetch(name: List): Promise<Cached> {
    const data = await siteJson(`${BASE}/${name}`)
    // An empty answer must not replace a good copy.
    if (!groupsOf(data).some((g) => [g.entries, g.filters].some((l) => Array.isArray(l) && l.length))) throw new Error(`The trade site sent no ${name}`)
    await mkdir(this.dir, { recursive: true })
    const list = { at: Date.now(), data }
    await writeFile(this.file(name), JSON.stringify(list))
    return list
  }
}

/** The base inside "Superior Ruby" or "Exceptional Grand Regalia", as items without mods in their name show it. */
export const plainBaseType = (typeLine: string): string => typeLine.replace(/^(Superior|Exceptional) /, '')

/** Magic items show "Stout Sapphire Ring of Talent"; find the base type inside it. */
export function resolveBaseType(typeLine: string, baseTypes: string[]): string {
  if (baseTypes.includes(typeLine)) return typeLine
  return baseTypes.find((b) => typeLine.includes(b)) ?? typeLine
}
