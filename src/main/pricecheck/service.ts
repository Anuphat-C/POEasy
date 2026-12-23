import { EventEmitter } from 'node:events'
import type { BuildCompareResult, BuildCompareView } from '@shared/build'
import type { ParsedItem } from '@shared/item'
import type { CheckFilters, PriceCheckView, SearchResult, StatFilter } from '@shared/pricecheck'
import type { PriceService } from '../prices/priceService'
import { isEquipment, tradeCategory } from './categories'
import { parseItemText } from './parser'
import { RateLimitedError } from './rateLimiter'
import { hasLocalMods, statVariant } from './stats'
import { type TradeData, resolveBaseType } from './tradeData'
import { equipmentStats, isLocalDamageMod, isWaystone } from './itemStats'
import { pseudoTotals } from './pseudo'
import { SEARCH_QUEUE_MS, buildQuery, searchTrade, searchWaitSeconds, tradeSearchLink } from './tradeApi'

/** The same search within this time shows the earlier result instead of asking the trade site again. */
const REUSE_MS = 3 * 60_000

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

/** Lower bound a player would search with: `percent` under the roll (Settings), rounded sensibly. */
export function defaultMin(value: number | null, percent = 10): number | null {
  if (value === null) return null
  if (value < 0 || percent <= 0) return value
  const v = value * (1 - percent / 100)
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
    private readonly build?: BuildCompareHook,
    /** How far under the item's values the minimums start, in percent (Settings). */
    private readonly fillPercent: () => number = () => 10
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

    const statFilters: StatFilter[] = (stats?.matchAll(item.mods, local, statVariant(item.itemClass)) ?? item.mods.map((mod, line) => ({ mod, line, match: null })))
      // Lines with no numbers and no trade stat are lore or hints, not worth a row, unless the game
      // itself says they are mods: then the panel lists them as not searchable.
      .filter(({ mod, match }) => match || mod.values.length || mod.headed || mod.kind !== 'explicit')
      .map(({ mod, line, match }) => {
        const value = match?.value ?? null
        return {
          key: `${line}:${mod.text}`,
          statId: match?.stat.id ?? null,
          ...(match?.others.length ? { others: match.others } : {}),
          text: mod.text,
          kind: mod.kind,
          value,
          enabled: !!match && enabledByDefault(item, mod.kind),
          min: defaultMin(value, this.fillPercent()),
          max: null
        }
      })

    // Totals (elemental resistance, life, ...) go first and replace the lines they add up.
    if (stats && item.rarity !== 'Unique') {
      const pseudo = pseudoTotals(item.mods).filter((p) => stats!.has(p.id))
      const lineOf = (f: StatFilter): number => Number(f.key.slice(0, f.key.indexOf(':')))
      for (const p of pseudo)
        if (p.preferred) for (const f of statFilters) if (p.sources.includes(lineOf(f))) f.enabled = false
      statFilters.unshift(
        ...pseudo.map((p) => ({
          key: `pseudo:${p.id}`,
          statId: p.id,
          text: p.text,
          kind: 'pseudo' as const,
          value: p.value,
          enabled: p.preferred,
          min: defaultMin(p.value, this.fillPercent()),
          max: null
        }))
      )
    }

    const allEquipment = equipmentStats(item, this.fillPercent())
    const equipment = item.rarity === 'Unique' ? allEquipment.map((e) => ({ ...e, enabled: false })) : allEquipment
    // Waystones are searched by their numbers; their mods stay listed, unticked, and the number of
    // mods is offered as the trade site's "# Modifiers" total.
    if (isWaystone(item)) {
      for (const s of statFilters) s.enabled = false
      const count = item.mods.filter((m) => m.kind === 'explicit' || m.kind === 'desecrated' || m.kind === 'fractured').length
      const id = 'pseudo.pseudo_number_of_affix_mods'
      if (count && stats?.has(id))
        statFilters.unshift({ key: `pseudo:${id}`, statId: id, text: `${count} Modifiers`, kind: 'pseudo', value: count, enabled: false, min: count, max: null })
    }
    // With Total DPS searched, mods that only add to the weapon's own damage would count twice.
    if (equipment.some((e) => e.id === 'dps' && e.enabled))
      for (const s of statFilters) if (isLocalDamageMod(s.text)) s.enabled = false

    const filters: CheckFilters = {
      status: 'securable',
      // Waystones: the trade site's item box has no "Waystone (Tier 15)"; the Waystone category and
      // the tier filter find them instead.
      useBaseType: !isWaystone(item) && (item.rarity !== 'Rare' || !isEquipment(category)),
      // Bases are bought for their item level; rares and uniques by their mods (tick it to add it).
      useItemLevel: (item.rarity === 'Normal' || item.rarity === 'Magic') && !!item.itemLevel,
      itemLevelMin: item.itemLevel ?? null,
      // Corrupted items are priced against corrupted ones, the rest against items that are not.
      corrupted: !!item.corrupted,
      equipment,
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
    const input = { item: view.item, baseType: view.baseType, category: view.category, filters }
    const key = `${this.league()}|${JSON.stringify(buildQuery(input))}`
    const known = this.recent.get(key)
    if (known && Date.now() - known.searchedAt < REUSE_MS) {
      this.set({ ...view, filters, phase: 'done', result: known, error: null, retryInSeconds: null })
      return
    }
    // A short wait for a free slot is shown as a countdown; a long lockout is reported instead.
    const wait = searchWaitSeconds()
    this.set({ ...view, filters, phase: 'searching', error: null, retryInSeconds: wait > 0 && wait * 1000 <= SEARCH_QUEUE_MS ? wait : null })
    try {
      const result = await searchTrade(
        this.league(),
        { item: view.item, baseType: view.baseType, category: view.category, filters },
        (amount, currency) => this.prices.toDivine(amount, currency)
      )
      this.remember(key, result)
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

  private readonly recent = new Map<string, SearchResult>()
  private remember(key: string, result: SearchResult): void {
    this.recent.set(key, result)
    for (const [k, r] of this.recent) if (Date.now() - r.searchedAt > REUSE_MS) this.recent.delete(k)
  }

  private set(view: PriceCheckView): void {
    this.current = view
    this.emit('change', view)
  }
}
