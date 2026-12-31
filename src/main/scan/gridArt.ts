import type { PriceEntry } from '@shared/types'
import type { ItemArt } from '../build/itemArt'
import type { UniqueEntry } from '../prices/ninja'
import { gridPictures } from './gridItems'
import type { GridIcon } from './ritualGrid'

/** With more than this share of the pictures missing, a favour could be taken for a look-alike. */
const MAY_MISS = 0.05
const LOOK_EVERY_MS = 500

interface Prices {
  state: { fetchedAt: number | null }
  all(): readonly PriceEntry[]
  uniques(): readonly UniqueEntry[]
}

/**
 * The pictures the Ritual grid is recognised by, one for every priced item. On a new install they
 * are fetched before all others, and the grid has no prices until nearly all of them are there.
 */
export class GridArt {
  private items: Map<string, PriceEntry[]> | null = null
  private itemsFor = ''
  private reading: Promise<void> | null = null
  private getting: Promise<void> | null = null

  constructor(
    private readonly prices: Prices,
    private readonly art: Pick<ItemArt, 'savedFiles' | 'savedArt' | 'coverage' | 'first'>,
    private readonly ocr: { setIcons(icons: GridIcon[]): void; warmIcons(): Promise<void> }
  ) {}

  /** Priced items by their picture, for a press now; null while the pictures are on their way. */
  current(): ReadonlyMap<string, PriceEntry[]> | null {
    void this.load()
    return this.items
  }

  /** Fetches what is missing and gets the pictures ready to compare. */
  load(): Promise<void> {
    return (this.getting ??= this.get()
      .catch((err) => console.warn('[scan] grid pictures:', err instanceof Error ? err.message : err))
      .finally(() => {
        this.getting = null
      }))
  }

  private async get(): Promise<void> {
    // New prices can come in meanwhile: a new install starts on Standard and changes to the league.
    for (let seen: number | null | undefined; seen !== this.prices.state.fetchedAt; ) {
      seen = this.prices.state.fetchedAt
      const names = this.names()
      if (names.length) await this.getAll(names)
    }
  }

  private async getAll(names: string[]): Promise<void> {
    await this.refresh()
    if (!(await this.art.coverage(names)).missing) return
    // The last few can take a while; Ritual works as soon as there are enough.
    const look = setInterval(() => {
      if (!this.items) void this.refresh().catch(() => undefined)
    }, LOOK_EVERY_MS)
    try {
      await this.art.first(names)
    } finally {
      clearInterval(look)
    }
    await this.reading?.catch(() => undefined)
    await this.refresh()
  }

  private names(): string[] {
    return [...this.prices.all(), ...this.prices.uniques()].map((e) => e.name)
  }

  private refresh(): Promise<void> {
    return (this.reading ??= this.read().finally(() => {
      this.reading = null
    }))
  }

  private async read(): Promise<void> {
    const { total, missing } = await this.art.coverage(this.names())
    if (!total || missing > total * MAY_MISS) {
      // What was ready is for other prices, such as another league's.
      this.items = null
      this.itemsFor = ''
      return
    }
    const key = `${this.prices.state.fetchedAt}:${total - missing}`
    if (key === this.itemsFor) return
    const { items, icons } = await gridPictures(this.prices.all(), this.prices.uniques(), this.art)
    this.ocr.setIcons(icons)
    this.items = items
    this.itemsFor = key
    await this.ocr.warmIcons()
  }
}
