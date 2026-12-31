import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { itemPictureUrl } from '@shared/itemArtNames'
import { type CheckedItem, HISTORY_SIZE, type HistoryEntry, type Worth } from '@shared/history'
import type { PriceCheckView } from '@shared/pricecheck'

const SAVE_AFTER_MS = 1000

/** Checked again within this time is still the same check: trying runes on it, or a second look. */
const SAME_CHECK_MS = 10 * 60_000

type Price = Pick<CheckedItem, 'worth' | 'from' | 'listed' | 'stack'>
/** How a price in divine orbs reads in the other currencies now. */
export interface Rates {
  exaltedPerDivine: number | null
  chaosPerDivine: number | null
}

/** The price of what is on screen: listings like it when they were searched, else poe.ninja's. */
function priceOf(view: PriceCheckView, rates: Rates): Price {
  const worth = (divine: number): Worth => ({
    divine,
    exalted: rates.exaltedPerDivine ? divine * rates.exaltedPerDivine : null,
    chaos: rates.chaosPerDivine ? divine * rates.chaosPerDivine : null
  })
  const typical = view.result?.typicalDivine ?? null
  if (typical !== null) return { worth: worth(typical), from: 'trade', listed: view.result!.total, stack: 1 }
  const stack = view.bulk?.size ?? 1
  if (view.ninja && view.ninja.divine !== null) return { worth: worth(view.ninja.divine * stack), from: 'ninja', listed: null, stack }
  return { worth: null, from: null, listed: view.result?.total ?? null, stack }
}

/**
 * The items the player price checked, the latest first, in price-history.json next to the settings.
 * Checking the same item again moves it to the top and keeps its earlier price beside the new one.
 */
export class PriceHistory extends EventEmitter {
  private readonly file: string
  private entries: HistoryEntry[]
  private timer: NodeJS.Timeout | null = null
  /** The number of the check on screen, and its entry. */
  private open: { view: number; id: string } | null = null

  constructor(private readonly dir: string) {
    super()
    this.file = join(dir, 'price-history.json')
    this.entries = this.load()
  }

  get list(): CheckedItem[] {
    return this.entries.map(({ text, filters: _filters, chosen: _chosen, ...shown }) => ({
      ...shown,
      // Saved by a version that still showed poe.ninja's own pictures.
      image: shown.image?.startsWith('https://assets.poe.ninja/') ? itemPictureUrl(shown.title) : shown.image,
      itemClass: text.match(/^Item Class: (.+)$/m)?.[1].trim() ?? ''
    }))
  }

  get(id: string): HistoryEntry | undefined {
    return this.entries.find((e) => e.id === id)
  }

  /** Follows the price check panel: a new item is added, and gets its price when it is known. */
  note(view: PriceCheckView, text: string, rates: Rates, now = Date.now()): void {
    if (!view.item || !text || view.phase === 'choose' || view.phase === 'searching') return
    const old = this.entries.find((e) => (this.open?.view === view.id ? e.id === this.open.id : e.text === text && e.league === view.league))
    // Forgotten while it was still on screen.
    if (!old && this.open?.view === view.id) return
    const sameCheck = !!old && (this.open?.view === view.id || now - old.at < SAME_CHECK_MS)
    const read = priceOf(view, rates)
    // A search that found nothing says less than the price this check already has.
    const price: Price = read.worth === null && sameCheck && old.worth ? { worth: old.worth, from: old.from, listed: old.listed, stack: old.stack } : read
    const entry: HistoryEntry = {
      id: old?.id ?? randomUUID(),
      at: now,
      title: view.title,
      baseType: view.baseType,
      rarity: view.item.rarity,
      image: view.image,
      ...price,
      league: view.league,
      before: !old ? null : sameCheck || !old.worth ? old.before : { at: old.at, worth: old.worth },
      text,
      chosen: view.choices.length ? view.item.name || null : null,
      filters: view.filters
    }
    const again = this.open?.view === view.id
    this.open = { view: view.id, id: entry.id }
    // The panel changes for other reasons too, such as the build's answer.
    if (again && old && JSON.stringify({ ...entry, at: 0 }) === JSON.stringify({ ...old, at: 0 })) return
    this.entries = [entry, ...this.entries.filter((e) => e.id !== entry.id)].slice(0, HISTORY_SIZE)
    this.changed()
  }

  /** Forgets one item, or all of them. */
  remove(id?: string): void {
    this.entries = id ? this.entries.filter((e) => e.id !== id) : []
    this.changed()
  }

  /** Writes what is not saved yet. */
  flush(): void {
    if (!this.timer) return
    clearTimeout(this.timer)
    this.timer = null
    try {
      mkdirSync(this.dir, { recursive: true })
      // To a second file first: a crash half way never leaves a broken one.
      writeFileSync(`${this.file}.tmp`, JSON.stringify(this.entries), 'utf8')
      renameSync(`${this.file}.tmp`, this.file)
    } catch (err) {
      console.warn('[history] could not save:', err instanceof Error ? err.message : err)
    }
  }

  private changed(): void {
    this.timer ??= setTimeout(() => this.flush(), SAVE_AFTER_MS)
    this.emit('change')
  }

  private load(): HistoryEntry[] {
    try {
      const read: unknown = JSON.parse(readFileSync(this.file, 'utf8'))
      if (!Array.isArray(read)) return []
      return read.filter((e): e is HistoryEntry => !!e && typeof e.id === 'string' && typeof e.text === 'string' && typeof e.at === 'number' && typeof e.title === 'string').slice(0, HISTORY_SIZE)
    } catch {
      // No history yet, or a broken file: start over.
      return []
    }
  }
}
