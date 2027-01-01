import { EventEmitter } from 'node:events'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { itemPictureUrl } from '@shared/itemArtNames'
import type { PriceEntry, PriceSummary } from '@shared/types'
import { getJson } from '../http'
import {
  UNIQUE_CATEGORIES,
  type UniqueEntry,
  exchangeCategories,
  exchangeUrl,
  parseExchange,
  parseUniques,
  uniqueUrl
} from './ninja'

/** poe.ninja recalculates about once an hour; asking more often only adds load. */
const REFRESH_MS = 60 * 60 * 1000
const RETRY_MS = [60_000, 2 * 60_000, 5 * 60_000, 15 * 60_000]
const CONCURRENCY = 3

interface CacheFile {
  league: string
  fetchedAt: number
  exaltedPerDivine: number | null
  entries: PriceEntry[]
  /** Missing in files saved before unique prices were added. */
  uniques?: UniqueEntry[]
}

export class PriceService extends EventEmitter {
  private league = ''
  private entries: PriceEntry[] = []
  private uniqueEntries: UniqueEntry[] = []
  private byName = new Map<string, PriceEntry>()
  private byId = new Map<string, PriceEntry>()
  private summary: PriceSummary = {
    league: '',
    status: 'idle',
    itemCount: 0,
    fetchedAt: null,
    exaltedPerDivine: null,
    chaosPerDivine: null,
    currencyIcons: { divine: null, exalted: null, chaos: null },
    error: null
  }
  private timer: NodeJS.Timeout | null = null
  private failures = 0
  private inflight: { league: string; done: Promise<void> } | null = null

  constructor(
    private readonly dir: string,
    /** The trade site's groups of bulk items, to notice categories newer than the app. */
    private readonly tradeGroups: () => Promise<string[]> = async () => []
  ) {
    super()
  }

  get state(): PriceSummary {
    return this.summary
  }

  /** Switches league: shows the cached prices at once, then refreshes them if they are stale. */
  async setLeague(league: string): Promise<void> {
    if (league === this.league) return
    this.league = league
    this.clearTimer()
    this.failures = 0
    this.apply([], [], null, null)
    this.patch({ league, status: 'idle', error: null })

    const cached = await this.readCache(league)
    if (cached && league === this.league) {
      this.apply(cached.entries, cached.uniques ?? [], cached.fetchedAt, cached.exaltedPerDivine)
      this.patch({ status: 'ready' })
    }
    // A saved list without Currency has no exchange rates (an older version saved partial lists),
    // and one from before unique prices, or before the graphs, has none of those.
    const complete = !!cached?.uniques && cached.entries.some((e) => e.category === 'Currency' && e.page)
    const age = cached && complete ? Date.now() - cached.fetchedAt : Infinity
    if (age >= REFRESH_MS) void this.refresh()
    else this.schedule(REFRESH_MS - age)
  }

  refresh(): Promise<void> {
    // Reuse a fetch already running for this league; a fetch for an old league is left to finish
    // and discard its result.
    if (this.inflight?.league === this.league) return this.inflight.done
    const job = {
      league: this.league,
      done: this.fetchAll().finally(() => {
        if (this.inflight === job) this.inflight = null
      })
    }
    this.inflight = job
    return job.done
  }

  search(query: string, limit = 50): PriceEntry[] {
    const q = query.trim().toLowerCase()
    const value = (e: PriceEntry): number => e.divine ?? -1
    if (!q) return [...this.entries].sort((a, b) => value(b) - value(a)).slice(0, limit)
    return this.entries
      .filter((e) => e.name.toLowerCase().includes(q))
      .sort((a, b) => {
        const sa = a.name.toLowerCase().startsWith(q) ? 0 : 1
        const sb = b.name.toLowerCase().startsWith(q) ? 0 : 1
        return sa - sb || value(b) - value(a)
      })
      .slice(0, limit)
  }

  get(name: string): PriceEntry | undefined {
    return this.byName.get(name.toLowerCase())
  }

  /** Looks up by poe.ninja id, which matches the trade site's currency ids ("divine", "chaos"). */
  /** Every priced item, e.g. to build the panel-label catalog. */
  all(): readonly PriceEntry[] {
    return this.entries
  }

  /** Priced unique items, for the Ritual grid (kept apart: the price list is what trades in bulk). */
  uniques(): readonly UniqueEntry[] {
    return this.uniqueEntries
  }

  getById(id: string): PriceEntry | undefined {
    return this.byId.get(id)
  }

  /** Converts a listing price to divine orbs. */
  toDivine(amount: number, currency: string): number | null {
    if (currency === 'divine') return amount
    const rate = this.byId.get(currency)?.divine
    return rate == null ? null : amount * rate
  }

  dispose(): void {
    this.clearTimer()
  }

  private async fetchAll(): Promise<void> {
    const league = this.league
    this.clearTimer()
    this.patch({ status: 'loading', error: null })

    const results: PriceEntry[] = []
    const uniqueResults: UniqueEntry[] = []
    let rate: number | null = null
    const failedCats = new Set<string>()
    let lastError = ''
    const uniqueCats = new Set<string>(UNIQUE_CATEGORIES)
    const queue: string[] = [...exchangeCategories(await this.tradeGroups().catch(() => [])), ...UNIQUE_CATEGORIES]
    const asked = queue.length
    const worker = async (): Promise<void> => {
      for (let cat = queue.shift(); cat; cat = queue.shift()) {
        try {
          if (uniqueCats.has(cat)) {
            uniqueResults.push(...parseUniques(await getJson(uniqueUrl(league, cat)), cat))
            continue
          }
          const parsed = parseExchange(await getJson(exchangeUrl(league, cat)), cat)
          results.push(...parsed.entries)
          if (cat === 'Currency' && parsed.exaltedPerDivine) rate = parsed.exaltedPerDivine
        } catch (err) {
          failedCats.add(cat)
          lastError = err instanceof Error ? err.message : String(err)
        }
      }
    }
    await Promise.all(Array.from({ length: CONCURRENCY }, worker))

    if (league !== this.league) return // league changed while fetching

    if (results.length === 0) {
      this.failures++
      this.patch({
        status: this.entries.length ? 'ready' : 'error',
        error: `Could not load prices from poe.ninja (${lastError || 'no data for this league'}).`
      })
      this.schedule(RETRY_MS[Math.min(this.failures - 1, RETRY_MS.length - 1)])
      return
    }

    // A category that failed this time keeps its last prices (Currency carries the exchange rates
    // every other price needs), and the whole list is tried again soon instead of in an hour.
    const failed = failedCats.size
    const keep = <T extends PriceEntry>(fresh: T[], old: T[]): T[] =>
      failed ? [...fresh, ...old.filter((e) => failedCats.has(e.category))] : fresh
    const entries = keep(results, this.entries)
    const uniques = keep(uniqueResults, this.uniqueEntries)
    if (failedCats.has('Currency')) rate ??= this.summary.exaltedPerDivine
    if (failed) this.failures++
    else this.failures = 0
    const fetchedAt = Date.now()
    this.apply(entries, uniques, fetchedAt, rate)
    // Only what is new: a price kept from before is no price of this hour.
    this.emit('fetched', league, fetchedAt, results)
    this.patch({
      status: 'ready',
      error: failed ? `${failed} of ${asked} categories failed to load; trying again shortly.` : null
    })
    this.schedule(failed ? RETRY_MS[Math.min(this.failures - 1, RETRY_MS.length - 1)] : REFRESH_MS)
    // An incomplete list is not saved, so a restart does not keep the gap for an hour.
    if (!failed) await this.writeCache({ league, fetchedAt, exaltedPerDivine: rate, entries, uniques })
  }

  private apply(entries: PriceEntry[], uniques: UniqueEntry[], fetchedAt: number | null, rate: number | null): void {
    // poe.ninja names a picture for each, but refuses to serve it to apps: POEasy's own are shown.
    entries = entries.map((e) => ({ ...e, image: itemPictureUrl(e.name) }))
    this.entries = entries
    this.uniqueEntries = uniques
    this.byName = new Map(entries.map((e) => [e.name.toLowerCase(), e]))
    this.byId = new Map()
    for (const e of entries) if (!this.byId.has(e.id)) this.byId.set(e.id, e)
    const icon = (name: string): string | null => this.byName.get(name)?.image ?? null
    this.patch({
      itemCount: entries.length,
      fetchedAt,
      exaltedPerDivine: rate,
      chaosPerDivine: (() => {
        const d = this.byName.get('chaos orb')?.divine
        return d ? 1 / d : null
      })(),
      currencyIcons: {
        divine: icon('divine orb'),
        exalted: icon('exalted orb'),
        chaos: icon('chaos orb')
      }
    })
  }

  private patch(p: Partial<PriceSummary>): void {
    this.summary = { ...this.summary, ...p }
    this.emit('change', this.summary)
  }

  private schedule(ms: number): void {
    this.clearTimer()
    this.timer = setTimeout(() => void this.refresh(), ms)
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  private cachePath(league: string): string {
    return join(this.dir, `prices-${league.replace(/[^a-z0-9]+/gi, '_').toLowerCase()}.json`)
  }

  private async readCache(league: string): Promise<CacheFile | null> {
    try {
      const data = JSON.parse(await readFile(this.cachePath(league), 'utf8')) as CacheFile
      return data.league === league && Array.isArray(data.entries) ? data : null
    } catch {
      return null
    }
  }

  private async writeCache(data: CacheFile): Promise<void> {
    try {
      await mkdir(this.dir, { recursive: true })
      await writeFile(this.cachePath(data.league), JSON.stringify(data))
    } catch (err) {
      console.error('[prices] cache write failed', err)
    }
  }
}
