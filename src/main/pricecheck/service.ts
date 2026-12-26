import { EventEmitter } from 'node:events'
import type { BuildCompareResult, BuildCompareView } from '@shared/build'
import type { ParsedItem, ParsedMod } from '@shared/item'
import type { CheckFilters, NinjaPrice, PriceCheckView, SearchResult, StatFilter, UniqueChoice } from '@shared/pricecheck'
import type { PriceEntry } from '@shared/types'
import type { PriceService } from '../prices/priceService'
import { isEquipment, tradeCategory } from './categories'
import { importance, modRank } from './importance'
import { joinLegacies } from './legacies'
import { parseItemText } from './parser'
import { RateLimitedError } from './rateLimiter'
import { isRolled, localMods, statVariant } from './stats'
import { type TradeData, plainBaseType, resolveBaseType } from './tradeData'
import { equipmentStats, isLocalDamageMod, isWaystone } from './itemStats'
import { pseudoTotals } from './pseudo'
import { uniquePrice } from './uniques'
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
  choices: [],
  image: null,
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

/**
 * Lower bound for a unique's roll. Every copy has the same mods, so what counts is where the roll
 * sits between the lowest and the highest: `percent` of that span under it.
 */
export function rollMin(value: number, bounds: { min: number; max: number }, percent = 10): number {
  const whole = [value, bounds.min, bounds.max].every(Number.isInteger)
  const v = value - ((bounds.max - bounds.min) * percent) / 100
  return Math.max(bounds.min, whole ? Math.round(v) : Math.round(v * 10) / 10)
}

/**
 * What the mod can roll, as the same single number its value is searched by. Corrupting can push a
 * roll past either end; the span then reaches as far as this copy, so its minimum still finds it.
 */
function boundsOf(mod: ParsedMod, value: number | null): { min: number; max: number } | null {
  if (value === null || !mod.ranges?.length) return null
  const mean = (i: 0 | 1): number => Math.round((mod.ranges!.reduce((s, r) => s + r[i], 0) / mod.ranges!.length) * 100) / 100
  // "15% reduced" is searched as -15% increased, so its range turns around with it.
  const flipped = value < 0 && mod.values.reduce((a, b) => a + b, 0) > 0
  const [min, max] = flipped ? [-mean(1), -mean(0)] : [mean(0), mean(1)]
  return max > min ? { min: Math.min(min, value), max: Math.max(max, value) } : null
}

/** Unique mods that differ from copy to copy without a number that rolls. */
const VARIES = /^(allocates|passives in radius of|desecrated (prefix|suffix))/i

/**
 * Mods that usually decide a rare's price are on by default. Off are implicits, runes and enchants,
 * and on gear the mods hardly anyone pays for, which would only hide the listings to compare with.
 */
function enabledByDefault(item: ParsedItem, mod: ParsedMod, category: string | null): boolean {
  if (item.rarity === 'Unique' || !isRolled(mod.kind)) return false
  return !/^(weapon|armour|accessory)/.test(category ?? '') || importance(mod.text) > 1
}

const ninjaPrice = (e: PriceEntry): NinjaPrice => ({ divine: e.divine, exalted: e.exalted, chaos: e.chaos, change7d: e.change7d })

export class PriceCheckService extends EventEmitter {
  private current: PriceCheckView = { ...EMPTY }
  /** Copied text of the item on screen. */
  private text = ''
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
    this.text = text
    return this.show(item)
  }

  /** The player says which unique an unidentified item is; null shows the list again. */
  async choose(name: string | null): Promise<void> {
    const item = parseItemText(this.text)
    if (!item || (name !== null && !this.current.choices.some((c) => c.name === name))) return
    await this.show(item, name)
  }

  /** The uniques made on this base with their prices, dearest first and those without a price last. */
  private uniqueChoices(baseType: string): UniqueChoice[] {
    return this.trade
      .uniquesOn(baseType)
      .map((name): UniqueChoice => {
        const entry = uniquePrice(this.prices.uniques(), name, baseType)
        return { name, image: entry?.image ?? null, price: entry ? ninjaPrice(entry) : null }
      })
      .sort((a, b) => (b.price?.divine ?? -1) - (a.price?.divine ?? -1) || a.name.localeCompare(b.name))
  }

  private async show(item: ParsedItem, chosen: string | null = null): Promise<boolean> {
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

    const plain = item.name ? item.typeLine : plainBaseType(item.typeLine)
    const baseType = item.rarity === 'Magic' ? resolveBaseType(plain, baseTypes) : plain
    // The game does not say which unique an unidentified one is, only its base.
    const choices = item.rarity === 'Unique' && !item.name ? this.uniqueChoices(baseType) : []
    if (choices.length) item.name = chosen ?? (choices.length === 1 ? choices[0].name : '')
    const undecided = choices.length > 1 && !item.name
    const category = tradeCategory(item.itemClass)
    const local = localMods(item.itemClass)

    let statFilters: StatFilter[] = (stats?.matchAll(item.mods, local, statVariant(item.itemClass)) ?? item.mods.map((mod, line) => ({ mod, line, match: null })))
      // Lines with no numbers and no trade stat are lore or hints, not worth a row, unless the game
      // itself says they are mods: then the panel lists them as not searchable.
      .filter(({ mod, match }) => match || mod.values.length || mod.headed || mod.kind !== 'explicit')
      .map(({ mod, line, match }) => {
        const value = match?.value ?? null
        const unique = item.rarity === 'Unique'
        const bounds = unique ? boundsOf(mod, value) : null
        // Only a detailed description tells a mod without a roll from one whose range is not shown.
        const fixed = unique && !!mod.headed && !mod.affix && !mod.choice && !bounds && (isRolled(mod.kind) || mod.kind === 'implicit') && !VARIES.test(mod.text)
        return {
          key: `${line}:${mod.text}`,
          statId: match?.stat.id ?? null,
          ...(match?.others.length ? { others: match.others } : {}),
          text: mod.text,
          kind: mod.kind,
          value,
          enabled: !!match && enabledByDefault(item, mod, category),
          min: bounds ? rollMin(value!, bounds, this.fillPercent()) : defaultMin(value, this.fillPercent()),
          max: null,
          ...(mod.tier ? { tier: mod.tier } : {}),
          ...(bounds ? { bounds } : {}),
          ...(fixed ? { fixed } : {})
        }
      })

    const lineOf = (f: StatFilter): number => Number(f.key.slice(0, f.key.indexOf(':')))
    const inTotal = new Set<number>()
    let totals: StatFilter[] = []
    // Totals (elemental resistance, life, ...) go first and replace the lines they add up.
    if (stats && item.rarity !== 'Unique') {
      const pseudo = pseudoTotals(item.mods).filter((p) => stats!.has(p.id))
      for (const p of pseudo) if (p.preferred) for (const line of p.sources) inTotal.add(line)
      for (const f of statFilters) if (inTotal.has(lineOf(f))) f.enabled = false
      totals = pseudo.map((p) => ({
        key: `pseudo:${p.id}`,
        statId: p.id,
        text: p.text,
        kind: 'pseudo' as const,
        value: p.value,
        enabled: p.preferred,
        min: defaultMin(p.value, this.fillPercent()),
        max: null
      }))
    }
    const allEquipment = equipmentStats(item, this.fillPercent())
    const equipment = item.rarity === 'Unique' ? allEquipment.map((e) => ({ ...e, enabled: e.enabled && e.id === 'rune_sockets' })) : allEquipment
    // With Total DPS searched, mods that only add to the weapon's own damage would count twice.
    if (equipment.some((e) => e.id === 'dps' && e.enabled))
      for (const s of statFilters)
        if (isLocalDamageMod(s.text)) {
          s.enabled = false
          inTotal.add(lineOf(s))
        }

    // What decides the price is read first: the most sought after mods, best tiers on top. Tablets
    // and waystones keep the game's order; those words say nothing about their price.
    if (isEquipment(category)) {
      const rank = (f: StatFilter): number => modRank(f, inTotal.has(lineOf(f)))
      statFilters.sort((a, b) => Number(!!a.fixed) - Number(!!b.fixed) || rank(b) - rank(a) || lineOf(a) - lineOf(b))
    }
    if (stats && item.rarity === 'Unique') statFilters = joinLegacies(statFilters, (id) => stats!.optionsOf(id))
    statFilters.unshift(...totals)

    // Waystones are searched by their numbers; their mods stay listed, unticked, and the number of
    // mods is offered as the trade site's "# Modifiers" total.
    if (isWaystone(item)) {
      for (const s of statFilters) s.enabled = false
      const count = item.mods.filter((m) => m.kind === 'explicit' || m.kind === 'desecrated' || m.kind === 'fractured').length
      const id = 'pseudo.pseudo_number_of_affix_mods'
      if (count && stats?.has(id))
        statFilters.unshift({ key: `pseudo:${id}`, statId: id, text: `${count} Modifiers`, kind: 'pseudo', value: count, enabled: false, min: count, max: null })
    }

    const filters: CheckFilters = {
      status: 'securable',
      // Waystones: the trade site's item box has no "Waystone (Tier 15)"; the Waystone category and
      // the tier filter find them instead.
      // An unidentified rare is only its base; its mods are anyone's guess.
      useBaseType: !isWaystone(item) && (item.rarity !== 'Rare' || !isEquipment(category) || !item.identified),
      // Bases are bought for their item level; rares and uniques by their mods (tick it to add it).
      useItemLevel: (item.rarity === 'Normal' || item.rarity === 'Magic' || (item.rarity === 'Rare' && !item.identified)) && !!item.itemLevel,
      itemLevelMin: item.itemLevel ?? null,
      // Corrupted items are priced against corrupted ones, the rest against items that are not.
      corrupted: !!item.corrupted,
      unidentified: item.identified ? null : true,
      equipment,
      stats: statFilters
    }

    const uniqueEntry = item.rarity === 'Unique' && item.name ? uniquePrice(this.prices.uniques(), item.name, baseType) : null
    const ninjaEntry = item.rarity === 'Unique' ? uniqueEntry : (this.prices.get(item.name || baseType) ?? this.prices.get(baseType))
    const stackable = item.rarity !== 'Unique' && (item.rarity === 'Currency' || (!isEquipment(category) && !!ninjaEntry))

    this.set({
      ...EMPTY,
      phase: undecided ? 'choose' : 'ready',
      item,
      title: item.name || baseType,
      baseType,
      category,
      filters,
      choices: choices.length > 1 ? choices : [],
      image: ninjaEntry?.image ?? null,
      ninja: ninjaEntry ? ninjaPrice(ninjaEntry) : null,
      error: loadError,
      league: this.league(),
      // Without its mods an item says nothing about the build.
      compare: isEquipment(category) && item.identified ? this.startCompare(this.text, openRun) : null
    })

    // Stackables already have an exchange price; save the trade site's limited searches for gear.
    if (!loadError && !undecided && !(stackable && ninjaEntry)) void this.search(filters)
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
