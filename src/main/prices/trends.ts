import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { PriceEntry, PricePoint, PriceTrend } from '@shared/types'
import { getJson } from '../http'

const HOUR = 3_600_000
/** How long the hourly notes are kept; further back, a price a day says enough. */
const KEEP_MS = 73 * HOUR
/** Two looks closer together than this are the same hour's prices. */
const SAME_MS = 20 * 60_000
/** poe.ninja moves today's price about once an hour. */
const DAILY_FRESH_MS = 30 * 60_000

type Unit = 'divine' | 'exalted' | 'chaos'
const UNITS: Unit[] = ['divine', 'exalted', 'chaos']

/** The notes of one league: a column for each time, a row for each item. */
interface Notes {
  league: string
  at: number[]
  exalted: (number | null)[]
  chaos: (number | null)[]
  /** Price in divine orbs by item id. */
  divine: Record<string, (number | null)[]>
}

/** What one divine orb was worth on a day. */
type Rates = Map<number, { exalted: number | null; chaos: number | null }>

const short = (v: number | null): number | null => (v === null ? null : Number(v.toPrecision(4)))
const times = (a: number | null, b: number | null): number | null => (a === null || b === null ? null : a * b)

export function detailsUrl(league: string, category: string, page: string): string {
  const q = new URLSearchParams({ league, type: category, id: page })
  return `https://poe.ninja/poe2/api/economy/exchange/current/details?${q}`
}

interface Trade {
  unit: Unit
  rate: number
  volume: number
}
/** What an item traded for on each day, in each currency people paid with. */
function tradesByDay(json: unknown): Map<number, Trade[]> {
  const days = new Map<number, Trade[]>()
  const pairs = (json as { pairs?: unknown } | null)?.pairs
  for (const pair of Array.isArray(pairs) ? pairs : []) {
    if (!UNITS.includes(pair?.id)) continue
    for (const h of Array.isArray(pair.history) ? pair.history : []) {
      const at = Date.parse(h?.timestamp)
      if (!Number.isFinite(at) || !(h.rate > 0)) continue
      // Days with few trades say 0, and still have their price.
      const volume = h.volumePrimaryValue > 0 ? h.volumePrimaryValue : 0
      days.set(at, [...(days.get(at) ?? []), { unit: pair.id, rate: h.rate, volume }])
    }
  }
  return days
}

/** How many exalted and chaos orbs a divine orb was worth on each day, from its own page. */
export function dailyRates(divineOrb: unknown): Rates {
  const of = (day: Trade[], unit: Unit): number | null => day.find((t) => t.unit === unit)?.rate ?? null
  return new Map([...tradesByDay(divineOrb)].map(([at, day]) => [at, { exalted: of(day, 'exalted'), chaos: of(day, 'chaos') }]))
}

/**
 * The price on each day, oldest first. Like poe.ninja's own list it goes by the currency most of the
 * item was paid with that day (on a quiet day, in the whole league), turned into the others at that
 * day's rates.
 */
export function dailyPoints(json: unknown, rates: Rates, isDivine = false): PricePoint[] {
  if (isDivine) return [...rates].map(([at, r]) => ({ at, divine: 1, ...r })).sort((a, b) => a.at - b.at)
  const days = tradesByDay(json)
  const total = { divine: 0, exalted: 0, chaos: 0 }
  for (const t of [...days.values()].flat()) total[t.unit] += t.volume
  return [...days]
    .map(([at, day]): PricePoint => {
      const most = day.reduce((a, b) => (b.volume - a.volume || total[b.unit] - total[a.unit]) > 0 ? b : a)
      const rate = rates.get(at) ?? { exalted: null, chaos: null }
      const perDivine = most.unit === 'divine' ? 1 : rate[most.unit]
      const divine = perDivine ? most.rate / perDivine : null
      return { at, divine, exalted: times(divine, rate.exalted), chaos: times(divine, rate.chaos), [most.unit]: most.rate }
    })
    .sort((a, b) => a.at - b.at)
}

/**
 * How prices moved. poe.ninja has one for each day of the league. In between it keeps nothing, so
 * POEasy notes every price itself each hour it is open.
 */
export class PriceTrends {
  private notes: Notes | null = null
  private work: Promise<void> = Promise.resolve()
  private readonly days = new Map<string, { at: number; json: Promise<unknown> }>()

  constructor(
    private readonly dir: string,
    private readonly ask: (url: string) => Promise<unknown> = getJson
  ) {}

  /** Notes the prices poe.ninja had at this time. */
  note(league: string, at: number, entries: readonly PriceEntry[], exalted: number | null, chaos: number | null): Promise<void> {
    return (this.work = this.work.then(async () => {
      const notes = await this.load(league)
      const last = notes.at.at(-1) ?? -Infinity
      if (at < last) return
      const same = at - last < SAME_MS
      if (!same) {
        notes.at.push(at)
        notes.exalted.push(null)
        notes.chaos.push(null)
        for (const row of Object.values(notes.divine)) row.push(null)
      }
      const column = notes.at.length - 1
      notes.exalted[column] = short(exalted) ?? notes.exalted[column]
      notes.chaos[column] = short(chaos) ?? notes.chaos[column]
      for (const e of entries) (notes.divine[e.id] ??= notes.at.map(() => null))[column] = short(e.divine)

      const old = notes.at.filter((t) => t < at - KEEP_MS).length
      if (old) for (const row of [notes.at, notes.exalted, notes.chaos, ...Object.values(notes.divine)]) row.splice(0, old)
      for (const [id, row] of Object.entries(notes.divine)) if (row.every((v) => v === null)) delete notes.divine[id]
      await this.save(notes)
    }))
  }

  async of(league: string, entry: PriceEntry): Promise<PriceTrend> {
    await this.work
    const notes = await this.load(league)
    const hourly = (notes.divine[entry.id] ?? []).flatMap((divine, i): PricePoint[] =>
      divine === null ? [] : [{ at: notes.at[i], divine, exalted: times(divine, notes.exalted[i]), chaos: times(divine, notes.chaos[i]) }]
    )
    try {
      const isDivine = entry.id === 'divine'
      const [own, orb] = await Promise.all([isDivine || !entry.page ? null : this.page(league, entry.category, entry.page), this.page(league, 'Currency', 'divine-orb')])
      return { hourly, daily: dailyPoints(own, dailyRates(orb), isDivine), error: null }
    } catch (err) {
      return { hourly, daily: [], error: `Could not load the daily prices from poe.ninja (${err instanceof Error ? err.message : err}).` }
    }
  }

  private page(league: string, category: string, page: string): Promise<unknown> {
    const url = detailsUrl(league, category, page)
    const known = this.days.get(url)
    if (known && Date.now() - known.at < DAILY_FRESH_MS) return known.json
    const json = this.ask(url)
    this.days.set(url, { at: Date.now(), json })
    // A failure is asked again the next time.
    json.catch(() => this.days.get(url)?.json === json && this.days.delete(url))
    return json
  }

  private path(league: string): string {
    return join(this.dir, `trends-${league.replace(/[^a-z0-9]+/gi, '_').toLowerCase()}.json`)
  }

  private async load(league: string): Promise<Notes> {
    if (this.notes?.league === league) return this.notes
    let notes: Notes = { league, at: [], exalted: [], chaos: [], divine: {} }
    try {
      const read = JSON.parse(await readFile(this.path(league), 'utf8')) as Notes
      const fits = (row: unknown): boolean => Array.isArray(row) && row.length === read.at.length
      if (read.league === league && Array.isArray(read.at) && [read.exalted, read.chaos, ...Object.values(read.divine)].every(fits)) notes = read
    } catch {
      // None yet.
    }
    return (this.notes = notes)
  }

  private async save(notes: Notes): Promise<void> {
    try {
      await mkdir(this.dir, { recursive: true })
      await writeFile(this.path(notes.league), JSON.stringify(notes))
    } catch (err) {
      console.error('[prices] could not save the hourly prices', err)
    }
  }
}
