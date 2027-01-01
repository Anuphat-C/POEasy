import { EventEmitter } from 'node:events'
import { type BuildCompareResult, type BuildCompareView, type ListingSlot, impactChips, impactOf } from '@shared/build'
import type { ParsedItem, ParsedMod } from '@shared/item'
import type { BulkView, CheckFilters, NinjaPrice, PriceCheckView, SearchResult, StatFilter, TryChange, TryOption, UniqueChoice } from '@shared/pricecheck'
import type { PriceEntry } from '@shared/types'
import type { PriceService } from '../prices/priceService'
import { isEquipment, tradeCategory } from './categories'
import { exchangeLink, searchExchange } from './exchange'
import { joinLegacies } from './legacies'
import { parseItemText } from './parser'
import { RateLimitedError } from './rateLimiter'
import { sellerText } from './sellerText'
import { isRolled, localMods, statVariant } from './stats'
import { type TradeData, type TradeLists, plainBaseType, resolveBaseType } from './tradeData'
import { equipmentStats, isWaystone, weaponElement } from './itemStats'
import { openAffixes } from './openAffixes'
import { pseudoTotals } from './pseudo'
import { type Augment, applyTry, augmentIn, catalystLines, catalystsFor, tryKind } from './tryOn'
import { uniquePrice } from './uniques'
import { SEARCH_QUEUE_MS, buildQuery, searchTrade, searchWaitSeconds, tradeSearchLink } from './tradeApi'

/** The same search within this time shows the earlier result instead of asking the trade site again. */
const REUSE_MS = 3 * 60_000

const EMPTY: PriceCheckView = {
  id: 0,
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
  compare: null,
  impacts: null,
  bulk: null,
  tryOn: null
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
  // A whole step down from "+3 to Level of all Skills" is another, much cheaper item.
  if (value < 10 && Number.isInteger(value)) return Math.max(1, Math.round(v))
  return value >= 10 || Number.isInteger(value) ? Math.floor(v) : Math.floor(v * 10) / 10
}

/**
 * "18% reduced Slowing Potency of Debuffs on You" is -18 on the trade site, and the better roll is the
 * lower number. What rolls on magic and rare items is there to help, so "reduced" is good on them.
 */
export const lessIsMore = (text: string, value: number | null): boolean => value !== null && value < 0 && /\breduced\b/i.test(text)
/** The highest number to search such a mod with: `percent` weaker than the roll. */
export const defaultMax = (value: number, percent = 10): number => -(defaultMin(-value, percent) ?? 0)

/**
 * Lower bound for a unique's roll. Every copy has the same mods, so what counts is where the roll
 * sits between the lowest and the highest: `percent` of that span under it.
 */
export function rollMin(value: number, bounds: { min: number; max: number }, percent = 10): number {
  if (percent <= 0) return value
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
  const all = { min: Math.min(min, value), max: Math.max(max, value) }
  return all.max > all.min ? all : null
}

/** Unique mods that differ from copy to copy without a number that rolls. */
const VARIES = /^(allocates|can allocate passive skills from|grants (lesser|moderate|greater) |passives in radius of|desecrated (prefix|suffix))/i

/**
 * The bar of a mod on a rare or magic item: from nothing up to the best roll of its tier. Lower tiers
 * have the same mod with less, so unlike a unique's it does not stop at the lowest roll of the tier.
 */
function barOf(value: number | null, ranges?: [number, number][]): { min: number; max: number } | null {
  if (value === null || value <= 0) return null
  const best = ranges?.length ? ranges.reduce((s, r) => s + r[1], 0) / ranges.length : 0
  const max = Math.max(value, Number.isInteger(value) ? Math.floor(best) : Math.round(best * 10) / 10)
  // One step either way is no choice.
  return max >= 2 ? { min: 0, max } : null
}

/**
 * What the player picked stays picked when only the item's runes or catalyst change; the minimums
 * follow the new numbers.
 */
function carryOver(was: CheckFilters, next: CheckFilters): CheckFilters {
  const stats = new Set(was.stats.filter((s) => s.enabled && s.statId).map((s) => s.statId))
  const only = new Set(was.stats.filter((s) => s.origin?.only).map((s) => s.origin!.id))
  const equipment = new Map(was.equipment.map((e) => [e.id, e.enabled]))
  return {
    ...next,
    status: was.status,
    useBaseType: was.useBaseType,
    useItemLevel: was.useItemLevel,
    itemLevelMin: was.itemLevelMin,
    corrupted: was.corrupted,
    listedWithin: was.listedWithin,
    pricedIn: was.pricedIn,
    onePerSeller: was.onePerSeller,
    equipment: next.equipment.map((e) => ({ ...e, enabled: equipment.get(e.id) ?? e.enabled })),
    stats: next.stats.map((s) => ({ ...s, enabled: s.enabled || stats.has(s.statId), ...(s.origin ? { origin: { ...s.origin, only: only.has(s.origin.id) } } : {}) }))
  }
}

const ninjaPrice = (e: PriceEntry): NinjaPrice => ({ divine: e.divine, exalted: e.exalted, chaos: e.chaos, change7d: e.change7d })

function baseOf(item: ParsedItem, baseTypes: string[]): string {
  const plain = item.name ? item.typeLine : plainBaseType(item.typeLine)
  return item.rarity === 'Magic' ? resolveBaseType(plain, baseTypes) : plain
}

/** How much of a piece of gear the trade site's lists do not know: its class, its base, and each mod. */
export function unknownIn(item: ParsedItem, { stats, baseTypes, classes }: TradeLists): number {
  if (!['Normal', 'Magic', 'Rare', 'Unique'].includes(item.rarity)) return 0
  const category = tradeCategory(item.itemClass, classes)
  if (category && !isEquipment(category)) return 0
  const mods = stats.matchAll(item.mods, localMods(item.itemClass, category), statVariant(item.itemClass))
  return Number(!category) + Number(!baseTypes.includes(baseOf(item, baseTypes))) + mods.filter(({ mod, match }) => !match && mod.headed).length
}

export class PriceCheckService extends EventEmitter {
  private current: PriceCheckView = { ...EMPTY }
  /** Copied text of the item on screen. */
  private text = ''
  /** A rune or catalyst being tried on it. */
  private tried: TryChange | null = null
  private run = 0
  private openRun = 0

  constructor(
    private readonly trade: TradeData,
    private readonly prices: PriceService,
    private readonly league: () => string,
    private readonly build?: BuildCompareHook,
    /** How far under the item's values the minimums start, in percent (Settings). */
    private readonly fillPercent: () => number = () => 10,
    /** Whether listings start with one per seller, as the player left it. */
    private readonly onePerSeller: () => boolean = () => false,
    /** Everything that goes in sockets, from Path of Building's data. */
    private readonly augments: () => Promise<Augment[]> = async () => []
  ) {
    super()
  }

  get view(): PriceCheckView {
    return this.current
  }

  /** The item on screen as the game copied it. */
  get itemText(): string {
    return this.text
  }

  /**
   * Starts a check for copied item text. Returns false if the text is not an item. `again` opens one
   * from the history as it was left: what was ticked, and which unique it is.
   */
  async open(text: string, again?: { chosen: string | null; filters: CheckFilters | null }): Promise<boolean> {
    const item = parseItemText(text)
    if (!item) return false
    this.text = text
    this.tried = null
    return this.show(item, again?.chosen ?? null, again?.filters ?? null, !!again)
  }

  /** The runes or catalysts the item on screen can take, the ones that change its own numbers first. */
  async tryOptions(): Promise<TryOption[]> {
    const item = parseItemText(this.text)
    const kind = item && tryKind(item)
    if (!item || !kind) return []
    const option = (name: string, lines: string[], single: boolean): TryOption => {
      const entry = this.prices.get(name)
      return { name, lines, single, image: entry?.image ?? null, price: entry ? { divine: entry.divine, exalted: entry.exalted, chaos: entry.chaos } : null }
    }
    if (kind === 'catalyst') return catalystsFor(item).map((name) => option(name, catalystLines(item, name), false)).filter((o) => o.lines.length)
    return (await this.augments())
      .flatMap((a) => ((fit) => (fit?.lines.length ? [{ name: a.name, ...fit }] : []))(augmentIn(a, item)))
      .sort((a, b) => Number(b.localMod) - Number(a.localMod) || b.level - a.level || a.name.localeCompare(b.name))
      .map((a) => option(a.name, a.lines, a.single))
  }

  /** Shows the item as it would be with a rune or catalyst; null shows it as it is. */
  async tryOn(change: TryChange | null, filters: CheckFilters | null = this.current.filters): Promise<void> {
    if (!this.current.item) return
    const openRun = this.openRun
    const augments = change?.kind === 'rune' ? await this.augments() : []
    const item = parseItemText(change ? applyTry(this.text, change, augments) : this.text)
    if (!item || openRun !== this.openRun) return
    this.tried = change
    this.augmentList = augments
    await this.show(item, null, filters)
  }
  private augmentList: Augment[] = []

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

  private async show(item: ParsedItem, chosen: string | null = null, keep: CheckFilters | null = null, exact = false): Promise<boolean> {
    const run = ++this.run
    const openRun = ++this.openRun

    let lists: TradeLists | null = null
    let loadError: string | null = null
    try {
      lists = await this.trade.ready()
    } catch {
      loadError = 'Could not load trade site data. Check your connection and try again.'
    }
    if (run !== this.run) return true

    const stats = lists?.stats ?? null
    const baseType = baseOf(item, lists?.baseTypes ?? [])
    // The game does not say which unique an unidentified one is, only its base.
    const choices = item.rarity === 'Unique' && !item.name ? this.uniqueChoices(baseType) : []
    if (choices.length) item.name = chosen ?? (choices.length === 1 ? choices[0].name : '')
    const undecided = choices.length > 1 && !item.name
    const category = tradeCategory(item.itemClass, lists?.classes)
    const local = localMods(item.itemClass, category)
    const hasBars = (item.rarity === 'Rare' || item.rarity === 'Magic') && !isWaystone(item)

    let statFilters: StatFilter[] = (stats?.matchAll(item.mods, local, statVariant(item.itemClass)) ?? item.mods.map((mod, line) => ({ mod, line, match: null })))
      // Lines with no numbers and no trade stat are lore or hints, not worth a row, unless the game
      // itself says they are mods: then the panel lists them as not searchable.
      .filter(({ mod, match }) => match || mod.values.length || mod.headed || mod.kind !== 'explicit')
      .map(({ mod: whole, line, match }) => {
        // Numbers that are part of the stat's words ("per 8 Armour") do not roll.
        const at = match?.at
        const mod = at ? { ...whole, values: at.map((i) => whole.values[i]), ...(whole.ranges ? { ranges: at.map((i) => whole.ranges![i]) } : {}) } : whole
        const value = match?.value ?? null
        const unique = item.rarity === 'Unique'
        const span = unique ? boundsOf(mod, value) : null
        const bounds = span ?? (hasBars ? barOf(value, mod.ranges) : null)
        // Only a detailed description tells a mod without a roll from one whose range is not shown.
        // "explicit.stat_1" that is fractured here is "fractured.stat_1" too.
        const origin = mod.kind !== 'explicit' && isRolled(mod.kind) && match ? `${mod.kind}.${match.stat.id.slice(match.stat.id.indexOf('.') + 1)}` : null
        const fixed = unique && !!mod.headed && !mod.affix && !mod.choice && !span && (isRolled(mod.kind) || mod.kind === 'implicit') && !VARIES.test(mod.text)
        return {
          key: `${line}:${mod.text}`,
          statId: match?.stat.id ?? null,
          ...(match?.others.length ? { others: match.others } : {}),
          text: mod.text,
          kind: mod.kind,
          ...(origin && origin !== match!.stat.id && stats!.has(origin) ? { origin: { id: origin, only: false } } : {}),
          value,
          // Every mod ticked together finds nothing, so the player picks what matters. Only a
          // Mageblood's Legacies start ticked (joinLegacies).
          enabled: false,
          ...(!unique && isRolled(mod.kind) && lessIsMore(mod.text, value)
            ? { min: null, max: defaultMax(value!, this.fillPercent()) }
            : { min: span ? rollMin(value!, span, this.fillPercent()) : defaultMin(value, this.fillPercent()), max: null }),
          ...(mod.tier ? { tier: mod.tier } : {}),
          ...(bounds ? { bounds } : {}),
          ...(fixed ? { fixed } : {})
        }
      })

    let totals: StatFilter[] = []
    // Elemental resistance, life, ... added up over the lines that have some.
    // Those totals are of gear; a relic's mods are not in them.
    if (stats && item.rarity !== 'Unique' && category !== 'sanctum.relic') {
      const pseudo = pseudoTotals(item.mods).filter((p) => stats!.has(p.id))
      totals = pseudo.map((p) => {
        const bounds = barOf(p.value)
        return {
          key: `pseudo:${p.id}`,
          statId: p.id,
          text: p.text,
          kind: 'pseudo' as const,
          value: p.value,
          enabled: false,
          min: defaultMin(p.value, this.fillPercent()),
          max: null,
          ...(bounds ? { bounds } : {})
        }
      })
    }
    const allEquipment = equipmentStats(item, this.fillPercent())
    const equipment = item.rarity === 'Unique' ? allEquipment.map((e) => ({ ...e, enabled: e.enabled && e.id === 'rune_sockets' })) : allEquipment
    // The mods stay in the game's order, so a player finds each where it is on the item.
    if (stats && item.rarity === 'Unique') statFilters = joinLegacies(statFilters, (id) => stats!.optionsOf(id))
    // Room to craft on is worth paying for, and no line of the item says it.
    const open = isEquipment(category) ? openAffixes(item) : null
    for (const affix of ['prefix', 'suffix'] as const) {
      const id = `pseudo.pseudo_number_of_empty_${affix}_mods`
      const count = open?.[affix]
      if (count && stats?.has(id))
        totals.push({ key: `pseudo:${id}`, statId: id, text: `${count} open ${affix}${count > 1 ? 'es' : ''}`, kind: 'pseudo', value: count, enabled: false, min: count, max: null, open: true })
    }
    statFilters.unshift(...totals)

    // Waystones are searched by their numbers; their mods stay listed, unticked, and the number of
    // mods is offered as the trade site's "# Modifiers" total.
    if (isWaystone(item)) {
      const count = item.mods.filter((m) => m.kind === 'explicit' || m.kind === 'desecrated' || m.kind === 'fractured').length
      const id = 'pseudo.pseudo_number_of_affix_mods'
      if (count && stats?.has(id))
        statFilters.unshift({ key: `pseudo:${id}`, statId: id, text: `${count} Modifiers`, kind: 'pseudo', value: count, enabled: false, min: count, max: null })
    }

    const fresh: CheckFilters = {
      status: 'securable',
      // Waystones: the trade site's item box has no "Waystone (Tier 15)"; the Waystone category and
      // the tier filter find them instead.
      // An unidentified rare is only its base; its mods are anyone's guess.
      useBaseType: !isWaystone(item) && (item.rarity !== 'Rare' || !isEquipment(category) || !item.identified),
      // Bases are bought for their item level; rares, uniques and relics by their mods (tick it to add it).
      useItemLevel: category !== 'sanctum.relic' && (item.rarity === 'Normal' || item.rarity === 'Magic' || (item.rarity === 'Rare' && !item.identified)) && !!item.itemLevel,
      itemLevelMin: item.itemLevel ?? null,
      // Corrupted items are priced against corrupted ones, the rest against items that are not.
      corrupted: !!item.corrupted,
      unidentified: item.identified ? null : true,
      // Up to 20% is anyone's to add, and weapon and armour numbers already count it.
      quality: isEquipment(category) && item.quality && (item.quality > 20 || !/^(weapon|armour)/.test(category ?? '')) ? { on: false, min: item.quality } : null,
      mirrored: item.mirrored ? true : null,
      sanctified: item.sanctified ? true : null,
      element: ((type) => type && { type, on: false })(weaponElement(item)),
      listedWithin: null,
      pricedIn: null,
      onePerSeller: this.onePerSeller(),
      equipment,
      stats: statFilters
    }
    // The very same lines keep their minimums too.
    const sameLines = (a: CheckFilters, b: CheckFilters): boolean =>
      a.stats.map((s) => `${s.key}|${s.statId}`).join() === b.stats.map((s) => `${s.key}|${s.statId}`).join() && a.equipment.map((e) => e.id).join() === b.equipment.map((e) => e.id).join()
    const filters = !keep ? fresh : exact && sameLines(keep, fresh) ? { ...fresh, ...keep } : carryOver(keep, fresh)

    const uniqueEntry = item.rarity === 'Unique' && item.name ? uniquePrice(this.prices.uniques(), item.name, baseType) : null
    const ninjaEntry = item.rarity === 'Unique' ? uniqueEntry : (this.prices.get(item.name || baseType) ?? this.prices.get(baseType))
    const stackable = item.rarity !== 'Unique' && (item.rarity === 'Currency' || (!isEquipment(category) && !!ninjaEntry))

    const bulk = stackable && ninjaEntry ? this.bulkOf(item, ninjaEntry, item.name || baseType) : null

    this.set({
      ...EMPTY,
      id: openRun,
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
      compare: isEquipment(category) && item.identified ? this.startCompare(this.tried ? applyTry(this.text, this.tried, this.augmentList) : this.text, openRun) : null,
      bulk,
      // What can be tried does not depend on what is being tried.
      tryOn: ((own, kind) => (own && kind ? { kind, sockets: own.runeSockets, now: this.tried } : null))(...this.tryable())
    })

    // Without a mod picked, a rare would be compared with every other of its kind, whatever is on them.
    const toPick =
      hasBars &&
      statFilters.some((s) => s.statId && isRolled(s.kind)) &&
      !filters.stats.some((s) => s.enabled) &&
      !filters.equipment.some((e) => e.enabled && e.id !== 'rune_sockets')
    // Something the lists do not know may be new in the game: get newer ones, and read the item again
    // if they know more of it.
    const unknown = lists ? unknownIn(item, lists) : 0
    if (unknown)
      void this.trade.lookForNew().then(async (newer) => {
        if (!newer || openRun !== this.openRun || this.tried) return
        const again = parseItemText(this.text)
        if (again && unknownIn(again, await this.trade.ready()) < unknown && openRun === this.openRun) await this.show(again, chosen)
      })

    if (bulk?.status === 'loading') void this.searchBulk()
    // Stackables already have an exchange price; save the trade site's limited searches for gear.
    // Trying runes may take a few turns, so it waits for Search too.
    const trying = !!keep && !exact
    if (!trying && !loadError && !undecided && !toPick && !(stackable && ninjaEntry)) void this.search(filters)
    return true
  }

  private bulkOf(item: ParsedItem, entry: PriceEntry, name: string): BulkView {
    const id = this.trade.bulkId(name)
    const full = item.properties['Stack Size']?.match(/\/\s*([\d,]+)/)
    return {
      size: item.stackSize ?? 1,
      full: full ? Number(full[1].replace(/,/g, '')) : null,
      // poe.ninja gives the value that changed hands in the last hour, in divine orbs.
      perHour: entry.volume && entry.divine ? entry.volume / entry.divine : null,
      status: id ? 'loading' : 'none',
      offers: [],
      total: 0,
      error: null,
      url: id ? exchangeLink(this.league(), id) : null
    }
  }

  /** Looks up who sells the stackable item on screen. */
  async searchBulk(): Promise<void> {
    const { bulk, item, baseType } = this.current
    const id = item && this.trade.bulkId(item.name || baseType)
    if (!bulk || !id) return
    const openRun = this.openRun
    const show = (more: Partial<BulkView>): void => {
      if (openRun === this.openRun && this.current.bulk) this.set({ ...this.current, bulk: { ...this.current.bulk, ...more } })
    }
    const key = `${this.league()}|${id}`
    const known = this.recentBulk.get(key)
    if (known && Date.now() - known.at < REUSE_MS) return show({ ...known.found, status: 'done', error: null })
    if (bulk.status !== 'loading') show({ status: 'loading', error: null })
    try {
      const found = await searchExchange(this.league(), id, (amount, currency) => this.prices.toDivine(amount, currency), this.current.ninja?.divine ?? null)
      this.recentBulk.set(key, { at: Date.now(), found })
      show({ ...found, status: 'done' })
    } catch (err) {
      show({ status: 'error', error: err instanceof Error ? err.message : String(err) })
    }
  }
  private readonly recentBulk = new Map<string, { at: number; found: Pick<BulkView, 'offers' | 'total'> }>()

  private tryable(): [ParsedItem | null, TryChange['kind'] | null] {
    const own = parseItemText(this.text)
    return [own, own && tryKind(own)]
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
      this.set({ ...view, filters, phase: 'done', result: known, error: null, impacts: null, retryInSeconds: null })
      void this.tryListings(known)
      return
    }
    // A short wait for a free slot is shown as a countdown; a long lockout is reported instead.
    const wait = searchWaitSeconds()
    this.set({ ...view, filters, phase: 'searching', error: null, impacts: null, retryInSeconds: wait > 0 && wait * 1000 <= SEARCH_QUEUE_MS ? wait : null })
    try {
      const result = await searchTrade(
        this.league(),
        { item: view.item, baseType: view.baseType, category: view.category, filters },
        (amount, currency) => this.prices.toDivine(amount, currency)
      )
      this.remember(key, result)
      if (run !== this.run) return
      this.set({ ...this.current, phase: 'done', result })
      void this.tryListings(result)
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

  /**
   * Puts each listed item on the build, one after the other. The trade site sends the items along
   * with their prices, so this asks it nothing. Stops as soon as other listings are on screen.
   */
  private async tryListings(result: SearchResult): Promise<void> {
    const build = this.build?.current() ?? null
    const { item, category, compare } = this.current
    if (!this.build || !build || !item || !isEquipment(category) || !compare || compare.status === 'no-build') return
    const gear = result.listings.filter((l) => l.item)
    if (!gear.length) return
    const shown = (): boolean => this.current.result === result
    const by: Record<string, ListingSlot[] | null> = {}
    const show = (loading: boolean): void => {
      if (shown()) this.set({ ...this.current, impacts: { loading, by: { ...by } } })
    }
    show(true)
    for (const l of gear) {
      if (!shown()) return
      const text = sellerText(l.item!, item.itemClass)
      try {
        const answer = text ? await this.build.compare(text) : null
        const dpsStat = this.build.current()?.dpsStat ?? build.dpsStat
        by[l.id] = answer?.slots.map((s) => ({ slot: s.slot, label: s.label, ...impactOf(s.rows, dpsStat), chips: impactChips(s.rows, dpsStat) })) ?? null
      } catch {
        by[l.id] = null
      }
      show(l !== gear[gear.length - 1])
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
