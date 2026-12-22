import { EventEmitter } from 'node:events'
import type { BuildCompareResult, BuildCompareView } from '@shared/build'
import type { ParsedItem } from '@shared/item'
import type { CheckFilters, PriceCheckView, StatFilter } from '@shared/pricecheck'
import type { PriceService } from '../prices/priceService'
import { isEquipment, tradeCategory } from './categories'
import { parseItemText } from './parser'
import { RateLimitedError } from './rateLimiter'
import { hasLocalMods } from './stats'
import { type TradeData, resolveBaseType } from './tradeData'
import { searchTrade, tradeSearchLink } from './tradeApi'

const EMPTY: PriceCheckView = {
  phase: 'ready',
  item: null,
  title: '',
  baseType: '',
  category: null,
  filters: null,
  ninja: null,
  result: null,
  error: null,
  retryInSeconds: null,
  league: '',
  compare: null
}

/** The player's build, as the price check needs it. */
export interface BuildCompareHook {
  /** Build name and the damage stat it is judged by, or null when no build is open. */
  current(): { name: string; dpsStat: string } | null
  compare(itemText: string): Promise<BuildCompareResult | null>
}

/** Lower bound a player would search with: about 10% under the roll, rounded sensibly. */
export function defaultMin(value: number | null): number | null {
  if (value === null) return null
  if (value < 0) return value
  const v = value * 0.9
  return value >= 10 || Number.isInteger(value) ? Math.floor(v) : Math.floor(v * 10) / 10
}

/** Mods that usually decide a rare's price are on by default; implicits, runes and enchants are off. */
function enabledByDefault(item: ParsedItem, kind: StatFilter['kind']): boolean {
  if (item.rarity === 'Unique') return false
  return kind === 'explicit' || kind === 'fractured' || kind === 'desecrated'
}

export class PriceCheckService extends EventEmitter {
  private current: PriceCheckView = { ...EMPTY }
  private run = 0
  private openRun = 0

  constructor(
    private readonly trade: TradeData,
    private readonly prices: PriceService,
    private readonly league: () => string,
    private readonly build?: BuildCompareHook
  ) {
    super()
  }

  get view(): PriceCheckView {
    return this.current
  }

  /** Starts a check for copied item text. Returns false if the text is not an item. */
  async open(text: string): Promise<boolean> {
    const item = parseItemText(text)
    if (!item) return false
    const run = ++this.run
    const openRun = ++this.openRun

    let baseTypes: string[] = []
    let stats: Awaited<ReturnType<TradeData['ready']>>['stats'] | null = null
    let loadError: string | null = null
    try {
      ;({ stats, baseTypes } = await this.trade.ready())
    } catch {
      loadError = 'Could not load trade site data. Check your connection and try again.'
    }
    if (run !== this.run) return true

    const baseType = item.rarity === 'Magic' ? resolveBaseType(item.typeLine, baseTypes) : item.typeLine
    const category = tradeCategory(item.itemClass)
    const local = hasLocalMods(item.itemClass)

    const statFilters: StatFilter[] = item.mods
      .map((mod, i) => {
        const match = stats?.match(mod, local) ?? null
        const value = match?.value ?? null
        return {
          key: `${i}:${mod.text}`,
          statId: match?.stat.id ?? null,
          text: mod.text,
          kind: mod.kind,
          value,
          enabled: !!match && enabledByDefault(item, mod.kind),
          min: defaultMin(value),
          max: null
        }
      })
      // Lines with no numbers and no trade stat are lore or hints, not worth a row.
      .filter((f) => f.statId || f.value !== null)

    const filters: CheckFilters = {
      status: 'securable',
      useBaseType: item.rarity !== 'Rare' || !isEquipment(category),
      itemLevelMin: item.rarity === 'Normal' || item.rarity === 'Magic' ? item.itemLevel : null,
      corrupted: item.rarity === 'Unique' && item.corrupted ? true : null,
      stats: statFilters
    }

    const ninjaEntry = this.prices.get(item.name || baseType) ?? this.prices.get(baseType)
    const stackable = item.rarity === 'Currency' || (!isEquipment(category) && !!ninjaEntry)

    this.set({
      ...EMPTY,
      phase: 'ready',
      item,
      title: item.name || baseType,
      baseType,
      category,
      filters,
      ninja: ninjaEntry
        ? { divine: ninjaEntry.divine, exalted: ninjaEntry.exalted, chaos: ninjaEntry.chaos }
        : null,
      error: loadError,
      league: this.league(),
      compare: isEquipment(category) ? this.startCompare(text, openRun) : null
    })

    // Stackables already have an exchange price; save the trade site's limited searches for gear.
    if (!loadError && !(stackable && ninjaEntry)) void this.search(filters)
    return true
  }

  /** Trade site link for the item on screen with these filters, or null when no item is open. */
  tradeLink(filters: CheckFilters): string | null {
    const view = this.current
    if (!view.item) return null
    return tradeSearchLink(this.league(), { item: view.item, baseType: view.baseType, category: view.category, filters })
  }

  async search(filters: CheckFilters): Promise<void> {
    const view = this.current
    if (!view.item) return
    const run = ++this.run
    this.set({ ...view, filters, phase: 'searching', error: null, retryInSeconds: null })
    try {
      const result = await searchTrade(
        this.league(),
        { item: view.item, baseType: view.baseType, category: view.category, filters },
        (amount, currency) => this.prices.toDivine(amount, currency)
      )
      if (run !== this.run) return
      this.set({ ...this.current, phase: 'done', result })
    } catch (err) {
      if (run !== this.run) return
      const limited = err instanceof RateLimitedError
      this.set({
        ...this.current,
        phase: 'error',
        error: err instanceof Error ? err.message : String(err),
        retryInSeconds: limited ? err.retryInSeconds : null
      })
    }
  }

  /** Asks the build engine in the background; the panel shows the price first. */
  private startCompare(text: string, openRun: number): BuildCompareView {
    const build = this.build?.current() ?? null
    if (!this.build || !build) {
      return { status: 'no-build', buildName: null, result: null, error: null, dpsStat: null }
    }
    const base: BuildCompareView = { status: 'loading', buildName: build.name, result: null, error: null, dpsStat: build.dpsStat }
    void this.build
      .compare(text)
      .then((result): BuildCompareView =>
        result ? { ...base, status: 'done', result } : { ...base, status: 'no-build', buildName: null }
      )
      .catch((err): BuildCompareView => ({
        ...base,
        status: 'error',
        error: err instanceof Error ? err.message : String(err)
      }))
      .then((compare) => {
        if (openRun !== this.openRun) return
        // Keep any newer build info the hook reports (e.g. the build finished loading meanwhile).
        const now = this.build?.current()
        this.set({ ...this.current, compare: { ...compare, dpsStat: now?.dpsStat ?? compare.dpsStat } })
      })
    return base
  }

  private set(view: PriceCheckView): void {
    this.current = view
    this.emit('change', view)
  }
}
