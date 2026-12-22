/**
 * Crafting rules for Path of Exile 2 equipment, on Path of Building's mod data.
 *
 * What is exact: which prefixes and suffixes can roll on a base (GGG's spawn tags, first matching
 * tag wins), their tiers and item level, mod groups (one mod per group), affix limits and what each
 * currency and omen does. What is not: GGG hides the real roll weights in PoE2 (every mod ships
 * with weight 1), so the chance of each mod is an estimate until measured weights are plugged in
 * through `WeightModel`.
 */

export interface CraftBase {
  id: string
  name: string
  /** Item class as PoB names it, e.g. "Ring", "Body Armour". */
  type: string
  subType?: string
  tags: string[]
  level: number
  implicits: string[]
}

export interface CraftMod {
  id: string
  type: 'Prefix' | 'Suffix'
  affix: string
  lines: string[]
  level: number
  group: string
  statOrder: number[]
  weightKey: string[]
  weightVal: number[]
  tags: string[]
}

export interface CraftData {
  pobVersion: string | null
  bases: CraftBase[]
  mods: CraftMod[]
}

export type Rarity = 'normal' | 'magic' | 'rare'

export interface RolledMod {
  id: string
  /** One rolled number per "(a-b)" range in the mod's lines, in order. */
  values: number[]
  fractured?: boolean
}

export interface CraftItem {
  baseId: string
  itemLevel: number
  rarity: Rarity
  mods: RolledMod[]
}

/** A mod that can roll on the chosen base, with its tier among mods of the same kind. */
export interface PoolMod extends CraftMod {
  /** Mods of the same kind (group and stats) share a family; tiers count within it. */
  family: string
  /** 1 is the best tier. */
  tier: number
  tiers: number
}

/* ------------------------------------------------------------------ data */

/**
 * Tags only the Genesis Tree (Breach) adds to an item: mods reached through them never roll from
 * ordinary currency, so they are skipped when matching.
 */
const SPECIAL_TAG = /^genesis_tree/

/** GGG's spawn rule: walk the mod's tags in order, the first one the base has decides. */
export function spawnWeight(mod: CraftMod, base: CraftBase): number {
  const tags = new Set(base.tags)
  for (let i = 0; i < mod.weightKey.length; i++) {
    const key = mod.weightKey[i]
    if (SPECIAL_TAG.test(key)) continue
    if (tags.has(key)) return mod.weightVal[i] ?? 0
  }
  return 0
}

export const familyOf = (mod: CraftMod): string => `${mod.type}|${mod.group}|${mod.statOrder.join(',')}`

/** Every prefix and suffix that can roll on the base at any item level, with tiers. */
export function poolFor(data: CraftData, base: CraftBase): PoolMod[] {
  const eligible = data.mods.filter((m) => spawnWeight(m, base) > 0)
  const families = new Map<string, CraftMod[]>()
  for (const m of eligible) {
    const f = familyOf(m)
    const list = families.get(f)
    if (list) list.push(m)
    else families.set(f, [m])
  }
  const out: PoolMod[] = []
  for (const [family, list] of families) {
    list.sort((a, b) => b.level - a.level || a.id.localeCompare(b.id))
    list.forEach((m, i) => out.push({ ...m, family, tier: i + 1, tiers: list.length }))
  }
  return out
}

/** Bases worth crafting: equipment with at least one mod that ordinary currency can roll. */
export function craftableBases(data: CraftData): CraftBase[] {
  const skip = new Set(['Flask', 'Charm', 'Jewel', 'Fishing Rod', "Prospero's Coin", 'Transcendent Limb'])
  return data.bases
    .filter((b) => !skip.has(b.type) && data.mods.some((m) => spawnWeight(m, b) > 0))
    .sort((a, b) => a.type.localeCompare(b.type) || a.level - b.level || a.name.localeCompare(b.name))
}

/* ------------------------------------------------------------- mod text */

const RANGE = /\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/g

export interface Range {
  min: number
  max: number
  decimals: number
}

export function rangesOf(mod: CraftMod): Range[] {
  const out: Range[] = []
  for (const line of mod.lines) {
    for (const m of line.matchAll(RANGE)) {
      const decimals = Math.max((m[1].split('.')[1] ?? '').length, (m[2].split('.')[1] ?? '').length)
      const a = Number(m[1])
      const b = Number(m[2])
      out.push({ min: Math.min(a, b), max: Math.max(a, b), decimals })
    }
  }
  return out
}

export function rollValues(mod: CraftMod, rng: Rng): number[] {
  return rangesOf(mod).map(({ min, max, decimals }) => {
    const step = 10 ** -decimals
    const steps = Math.round((max - min) / step)
    return Number((min + Math.floor(rng() * (steps + 1)) * step).toFixed(decimals))
  })
}

/** The mod's lines with rolled numbers in place of the ranges (or the ranges when not rolled). */
export function modText(mod: CraftMod, values?: number[]): string[] {
  let i = 0
  return mod.lines.map((line) =>
    line.replace(RANGE, (whole) => {
      const v = values?.[i++]
      return v === undefined ? whole : String(v)
    })
  )
}

/* ------------------------------------------------------------------ rng */

export type Rng = () => number

/** Small seeded generator, so tests and replays give the same results. */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function pickWeighted<T>(list: { item: T; weight: number }[], rng: Rng): T | null {
  const total = list.reduce((s, e) => s + e.weight, 0)
  if (total <= 0) return null
  let r = rng() * total
  for (const e of list) {
    r -= e.weight
    if (r < 0) return e.item
  }
  return list[list.length - 1].item
}

const pickOne = <T>(list: T[], rng: Rng): T | null => (list.length ? list[Math.floor(rng() * list.length)] : null)

/* -------------------------------------------------------------- weights */

/** Roll weight of a mod. GGG ships every mod as 1; measured weights can be swapped in here. */
export type WeightModel = (mod: PoolMod) => number

/** The estimate used until measured weights are available: every tier as likely as any other. */
export const EQUAL_WEIGHTS: WeightModel = () => 1

/* ----------------------------------------------------------- currencies */

export type CurrencyId =
  | 'transmute' | 'transmute2' | 'transmute3'
  | 'augment' | 'augment2' | 'augment3'
  | 'regal' | 'regal2' | 'regal3'
  | 'alchemy'
  | 'exalt' | 'exalt2' | 'exalt3'
  | 'chaos' | 'chaos2' | 'chaos3'
  | 'annul'
  | 'divine'
  | 'fracture'

export type OmenId =
  | 'sinistralExaltation' | 'dextralExaltation' | 'greaterExaltation' | 'homogenisingExaltation'
  | 'sinistralCoronation' | 'dextralCoronation' | 'homogenisingCoronation'
  | 'sinistralAlchemy' | 'dextralAlchemy'
  | 'whittling' | 'sinistralErasure' | 'dextralErasure'
  | 'greaterAnnulment' | 'sinistralAnnulment' | 'dextralAnnulment'

export interface CurrencyInfo {
  id: CurrencyId
  name: string
  /** Name on poe.ninja, for the icon and price. */
  ninja: string
  /** Added mods are at least this level (Greater and Perfect orbs). */
  minLevel?: number
  /** Omens that change this currency. */
  omens: OmenId[]
}

// Minimum modifier levels are the wiki's data values (crafting_mod_level_min).
export const CURRENCIES: CurrencyInfo[] = [
  { id: 'transmute', name: 'Orb of Transmutation', ninja: 'Orb of Transmutation', omens: [] },
  { id: 'transmute2', name: 'Greater Orb of Transmutation', ninja: 'Greater Orb of Transmutation', minLevel: 44, omens: [] },
  { id: 'transmute3', name: 'Perfect Orb of Transmutation', ninja: 'Perfect Orb of Transmutation', minLevel: 70, omens: [] },
  { id: 'augment', name: 'Orb of Augmentation', ninja: 'Orb of Augmentation', omens: [] },
  { id: 'augment2', name: 'Greater Orb of Augmentation', ninja: 'Greater Orb of Augmentation', minLevel: 44, omens: [] },
  { id: 'augment3', name: 'Perfect Orb of Augmentation', ninja: 'Perfect Orb of Augmentation', minLevel: 70, omens: [] },
  { id: 'regal', name: 'Regal Orb', ninja: 'Regal Orb', omens: ['sinistralCoronation', 'dextralCoronation', 'homogenisingCoronation'] },
  { id: 'regal2', name: 'Greater Regal Orb', ninja: 'Greater Regal Orb', minLevel: 35, omens: ['sinistralCoronation', 'dextralCoronation', 'homogenisingCoronation'] },
  { id: 'regal3', name: 'Perfect Regal Orb', ninja: 'Perfect Regal Orb', minLevel: 50, omens: ['sinistralCoronation', 'dextralCoronation', 'homogenisingCoronation'] },
  { id: 'alchemy', name: 'Orb of Alchemy', ninja: 'Orb of Alchemy', omens: ['sinistralAlchemy', 'dextralAlchemy'] },
  { id: 'exalt', name: 'Exalted Orb', ninja: 'Exalted Orb', omens: ['sinistralExaltation', 'dextralExaltation', 'greaterExaltation', 'homogenisingExaltation'] },
  { id: 'exalt2', name: 'Greater Exalted Orb', ninja: 'Greater Exalted Orb', minLevel: 35, omens: ['sinistralExaltation', 'dextralExaltation', 'greaterExaltation', 'homogenisingExaltation'] },
  { id: 'exalt3', name: 'Perfect Exalted Orb', ninja: 'Perfect Exalted Orb', minLevel: 50, omens: ['sinistralExaltation', 'dextralExaltation', 'greaterExaltation', 'homogenisingExaltation'] },
  { id: 'chaos', name: 'Chaos Orb', ninja: 'Chaos Orb', omens: ['whittling', 'sinistralErasure', 'dextralErasure'] },
  { id: 'chaos2', name: 'Greater Chaos Orb', ninja: 'Greater Chaos Orb', minLevel: 35, omens: ['whittling', 'sinistralErasure', 'dextralErasure'] },
  { id: 'chaos3', name: 'Perfect Chaos Orb', ninja: 'Perfect Chaos Orb', minLevel: 50, omens: ['whittling', 'sinistralErasure', 'dextralErasure'] },
  { id: 'annul', name: 'Orb of Annulment', ninja: 'Orb of Annulment', omens: ['greaterAnnulment', 'sinistralAnnulment', 'dextralAnnulment'] },
  { id: 'divine', name: 'Divine Orb', ninja: 'Divine Orb', omens: [] },
  { id: 'fracture', name: 'Fracturing Orb', ninja: 'Fracturing Orb', omens: [] }
]

export const OMENS: Record<OmenId, { name: string; does: string }> = {
  sinistralExaltation: { name: 'Omen of Sinistral Exaltation', does: 'Exalted Orb adds only prefixes' },
  dextralExaltation: { name: 'Omen of Dextral Exaltation', does: 'Exalted Orb adds only suffixes' },
  greaterExaltation: { name: 'Omen of Greater Exaltation', does: 'Exalted Orb adds two mods' },
  homogenisingExaltation: { name: 'Omen of Homogenising Exaltation', does: 'Exalted Orb adds a mod of the same type as one on the item' },
  sinistralCoronation: { name: 'Omen of Sinistral Coronation', does: 'Regal Orb adds only a prefix' },
  dextralCoronation: { name: 'Omen of Dextral Coronation', does: 'Regal Orb adds only a suffix' },
  homogenisingCoronation: { name: 'Omen of Homogenising Coronation', does: 'Regal Orb adds a mod of the same type as one on the item' },
  sinistralAlchemy: { name: 'Omen of Sinistral Alchemy', does: 'Orb of Alchemy gives the most prefixes' },
  dextralAlchemy: { name: 'Omen of Dextral Alchemy', does: 'Orb of Alchemy gives the most suffixes' },
  whittling: { name: 'Omen of Whittling', does: 'Chaos Orb removes the lowest level mod' },
  sinistralErasure: { name: 'Omen of Sinistral Erasure', does: 'Chaos Orb removes only a prefix' },
  dextralErasure: { name: 'Omen of Dextral Erasure', does: 'Chaos Orb removes only a suffix' },
  greaterAnnulment: { name: 'Omen of Greater Annulment', does: 'Orb of Annulment removes two mods' },
  sinistralAnnulment: { name: 'Omen of Sinistral Annulment', does: 'Orb of Annulment removes only a prefix' },
  dextralAnnulment: { name: 'Omen of Dextral Annulment', does: 'Orb of Annulment removes only a suffix' }
}

/** Omens that cannot be used together (they ask for opposite things). */
const OMEN_CLASH: [OmenId, OmenId][] = [
  ['sinistralExaltation', 'dextralExaltation'],
  ['sinistralCoronation', 'dextralCoronation'],
  ['sinistralAlchemy', 'dextralAlchemy'],
  ['sinistralErasure', 'dextralErasure'],
  ['sinistralAnnulment', 'dextralAnnulment']
]
export function omensClash(omens: OmenId[]): boolean {
  return OMEN_CLASH.some(([a, b]) => omens.includes(a) && omens.includes(b))
}

export const currencyInfo = (id: CurrencyId): CurrencyInfo => CURRENCIES.find((c) => c.id === id)!
const kindOf = (id: CurrencyId): string => id.replace(/\d$/, '')

/* -------------------------------------------------------------- the bench */

export interface Bench {
  data: CraftData
  base: CraftBase
  pool: PoolMod[]
  byId: Map<string, PoolMod>
  weight: WeightModel
}

export function makeBench(data: CraftData, base: CraftBase, weight: WeightModel = EQUAL_WEIGHTS): Bench {
  const pool = poolFor(data, base)
  return { data, base, pool, byId: new Map(pool.map((m) => [m.id, m])), weight }
}

export const LIMITS: Record<Rarity, number> = { normal: 0, magic: 1, rare: 3 }

export function affixCounts(bench: Bench, item: CraftItem): { prefixes: number; suffixes: number } {
  let prefixes = 0
  let suffixes = 0
  for (const r of item.mods) {
    if (bench.byId.get(r.id)?.type === 'Prefix') prefixes++
    else suffixes++
  }
  return { prefixes, suffixes }
}

export interface AddRule {
  minLevel?: number
  only?: 'Prefix' | 'Suffix'
  /** Must share a tag with a mod already on the item (Homogenising omens). */
  sameType?: boolean
  /** Rarity the item will have when the mod is added (limits follow it). */
  rarity: Rarity
}

/**
 * Mods that could be added next, with weights. Applies item level, one mod per group, free
 * prefix / suffix slots and the minimum modifier level. When a minimum level would rule out a
 * whole kind of mod, that kind keeps its best tier the item can roll (the wiki says such kinds
 * are not excluded; which tiers remain is our reading).
 */
export function addable(bench: Bench, item: CraftItem, rule: AddRule): { mod: PoolMod; weight: number }[] {
  const taken = new Set(item.mods.map((r) => bench.byId.get(r.id)?.group))
  const { prefixes, suffixes } = affixCounts(bench, item)
  const limit = LIMITS[rule.rarity]
  const free = { Prefix: prefixes < limit, Suffix: suffixes < limit }
  const tagsOnItem = rule.sameType ? new Set(item.mods.flatMap((r) => bench.byId.get(r.id)?.tags ?? [])) : null

  const candidates = bench.pool.filter(
    (m) =>
      m.level <= item.itemLevel &&
      !taken.has(m.group) &&
      free[m.type] &&
      (!rule.only || m.type === rule.only) &&
      (!tagsOnItem || m.tags.some((t) => tagsOnItem.has(t)))
  )
  let chosen = candidates
  if (rule.minLevel) {
    const min = rule.minLevel
    const byFamily = new Map<string, PoolMod[]>()
    for (const m of candidates) {
      const list = byFamily.get(m.family)
      if (list) list.push(m)
      else byFamily.set(m.family, [m])
    }
    chosen = []
    for (const list of byFamily.values()) {
      const high = list.filter((m) => m.level >= min)
      if (high.length) chosen.push(...high)
      else chosen.push(list.reduce((a, b) => (b.level > a.level ? b : a)))
    }
  }
  return chosen.map((mod) => ({ mod, weight: bench.weight(mod) })).filter((e) => e.weight > 0)
}

/* ------------------------------------------------------------ apply rules */

export interface Check {
  ok: boolean
  reason?: string
}

function ruleFor(id: CurrencyId, omens: OmenId[], rarity: Rarity): AddRule {
  const minLevel = currencyInfo(id).minLevel
  const k = kindOf(id)
  const has = (o: OmenId): boolean => omens.includes(o)
  if (k === 'exalt')
    return {
      rarity,
      minLevel,
      only: has('sinistralExaltation') ? 'Prefix' : has('dextralExaltation') ? 'Suffix' : undefined,
      sameType: has('homogenisingExaltation')
    }
  if (k === 'regal')
    return {
      rarity,
      minLevel,
      only: has('sinistralCoronation') ? 'Prefix' : has('dextralCoronation') ? 'Suffix' : undefined,
      sameType: has('homogenisingCoronation')
    }
  return { rarity, minLevel }
}

/** Mods a removing currency may take off, given the omens in use. */
function removable(bench: Bench, item: CraftItem, id: CurrencyId, omens: OmenId[]): RolledMod[] {
  const k = kindOf(id)
  let list = item.mods.filter((r) => !r.fractured)
  const type = (r: RolledMod): string | undefined => bench.byId.get(r.id)?.type
  if (k === 'annul') {
    if (omens.includes('sinistralAnnulment')) list = list.filter((r) => type(r) === 'Prefix')
    if (omens.includes('dextralAnnulment')) list = list.filter((r) => type(r) === 'Suffix')
  }
  if (k === 'chaos') {
    if (omens.includes('sinistralErasure')) list = list.filter((r) => type(r) === 'Prefix')
    if (omens.includes('dextralErasure')) list = list.filter((r) => type(r) === 'Suffix')
    if (omens.includes('whittling') && list.length) {
      const lowest = Math.min(...list.map((r) => bench.byId.get(r.id)?.level ?? 0))
      list = list.filter((r) => (bench.byId.get(r.id)?.level ?? 0) === lowest)
    }
  }
  return list
}

export function canApply(bench: Bench, item: CraftItem, id: CurrencyId, omens: OmenId[] = []): Check {
  if (omensClash(omens)) return { ok: false, reason: 'Two of these omens ask for opposite things.' }
  const k = kindOf(id)
  const count = item.mods.length
  const need = (cond: boolean, reason: string): Check => (cond ? { ok: true } : { ok: false, reason })
  const canAdd = (rule: AddRule, n = 1): Check => {
    const options = addable(bench, item, rule)
    if (!options.length) return { ok: false, reason: 'No mod can be added: the slots it may use are full or nothing else can roll.' }
    if (n === 2 && options.length < 2) return { ok: false, reason: 'Needs room for two mods.' }
    return { ok: true }
  }
  switch (k) {
    case 'transmute':
      return item.rarity !== 'normal' ? { ok: false, reason: 'Needs a normal item.' } : canAdd(ruleFor(id, omens, 'magic'))
    case 'augment':
      if (item.rarity !== 'magic') return { ok: false, reason: 'Needs a magic item.' }
      return count >= 2 ? { ok: false, reason: 'Magic items hold two mods at most.' } : canAdd(ruleFor(id, omens, 'magic'))
    case 'regal':
      return item.rarity !== 'magic' ? { ok: false, reason: 'Needs a magic item.' } : canAdd(ruleFor(id, omens, 'rare'))
    case 'alchemy':
      return need(item.rarity !== 'rare', 'Needs a normal or magic item.')
    case 'exalt': {
      if (item.rarity !== 'rare') return { ok: false, reason: 'Needs a rare item.' }
      const n = omens.includes('greaterExaltation') ? 2 : 1
      if (count + n > 6) return { ok: false, reason: n === 2 ? 'Needs room for two more mods.' : 'Rare items hold six mods at most.' }
      return canAdd(ruleFor(id, omens, 'rare'), n)
    }
    case 'chaos':
      if (item.rarity !== 'rare') return { ok: false, reason: 'Needs a rare item.' }
      return need(removable(bench, item, id, omens).length > 0, 'No mod it may remove.')
    case 'annul':
      if (item.rarity === 'normal') return { ok: false, reason: 'Needs a magic or rare item.' }
      if (omens.includes('greaterAnnulment') && removable(bench, item, id, omens).length < 2) return { ok: false, reason: 'Needs two mods it may remove.' }
      return need(removable(bench, item, id, omens).length > 0, 'No mod it may remove.')
    case 'divine':
      return need(item.mods.some((r) => !r.fractured && rangesOf(bench.byId.get(r.id)!).length > 0), 'No mod with numbers to reroll.')
    case 'fracture':
      if (item.rarity !== 'rare') return { ok: false, reason: 'Needs a rare item.' }
      if (item.mods.some((r) => r.fractured)) return { ok: false, reason: 'The item already has a fractured mod.' }
      return need(count >= 4, 'Needs at least four mods.')
  }
  return { ok: false, reason: 'Unknown currency.' }
}

function addRandom(bench: Bench, item: CraftItem, rule: AddRule, rng: Rng): CraftItem {
  const mod = pickWeighted(addable(bench, item, rule).map((e) => ({ item: e.mod, weight: e.weight })), rng)
  if (!mod) return item
  return { ...item, rarity: rule.rarity, mods: [...item.mods, { id: mod.id, values: rollValues(mod, rng) }] }
}

function removeRandom(bench: Bench, item: CraftItem, id: CurrencyId, omens: OmenId[], rng: Rng): CraftItem {
  const target = pickOne(removable(bench, item, id, omens), rng)
  return target ? { ...item, mods: item.mods.filter((r) => r !== target) } : item
}

/** Uses the currency (with omens) on the item. Throws when it cannot be used. */
export function apply(bench: Bench, item: CraftItem, id: CurrencyId, omens: OmenId[], rng: Rng): CraftItem {
  const check = canApply(bench, item, id, omens)
  if (!check.ok) throw new Error(check.reason)
  return applyChecked(bench, item, id, omens, rng)
}

/** `apply` for callers that already know `canApply` passes (the simulator checks once per step). */
export function applyChecked(bench: Bench, item: CraftItem, id: CurrencyId, omens: OmenId[], rng: Rng): CraftItem {
  const k = kindOf(id)
  switch (k) {
    case 'transmute':
      return addRandom(bench, { ...item, rarity: 'magic', mods: [] }, ruleFor(id, omens, 'magic'), rng)
    case 'augment':
      return addRandom(bench, item, ruleFor(id, omens, 'magic'), rng)
    case 'regal':
      return addRandom(bench, { ...item, rarity: 'rare' }, ruleFor(id, omens, 'rare'), rng)
    case 'alchemy': {
      let next: CraftItem = { ...item, rarity: 'rare', mods: [] }
      // Sinistral / Dextral Alchemy: the most prefixes (or suffixes), so three of them and one other.
      const side = omens.includes('sinistralAlchemy') ? 'Prefix' : omens.includes('dextralAlchemy') ? 'Suffix' : null
      for (let i = 0; i < 4; i++) {
        const only = side ? (i < 3 ? side : side === 'Prefix' ? 'Suffix' : 'Prefix') : undefined
        next = addRandom(bench, next, { rarity: 'rare', only }, rng)
      }
      return next
    }
    case 'exalt': {
      let next = addRandom(bench, item, ruleFor(id, omens, 'rare'), rng)
      if (omens.includes('greaterExaltation')) next = addRandom(bench, next, ruleFor(id, omens, 'rare'), rng)
      return next
    }
    case 'chaos': {
      const removed = removeRandom(bench, item, id, omens, rng)
      return addRandom(bench, removed, ruleFor(id, omens, 'rare'), rng)
    }
    case 'annul': {
      let next = removeRandom(bench, item, id, omens, rng)
      if (omens.includes('greaterAnnulment')) next = removeRandom(bench, next, id, omens, rng)
      // A magic item left with nothing stays magic in PoE2.
      return next
    }
    case 'divine':
      return {
        ...item,
        mods: item.mods.map((r) => (r.fractured ? r : { ...r, values: rollValues(bench.byId.get(r.id)!, rng) }))
      }
    case 'fracture': {
      const target = pickOne(item.mods, rng)!
      return { ...item, mods: item.mods.map((r) => (r === target ? { ...r, fractured: true } : r)) }
    }
  }
  return item
}

/* ------------------------------------------------------------------ odds */

export interface ModOdds {
  mod: PoolMod
  /** Chance (0..1) that this exact mod is added by the next use. */
  chance: number
}

/**
 * Chance of each mod being added by the next use of the currency. For a Chaos Orb this averages
 * over which mod is removed first (each removable mod equally likely). Alchemy and Greater
 * Exaltation add more than one mod; the chance shown is for the first one.
 */
export function nextModOdds(bench: Bench, item: CraftItem, id: CurrencyId, omens: OmenId[] = []): ModOdds[] {
  if (!canApply(bench, item, id, omens).ok) return []
  const k = kindOf(id)
  const starts: CraftItem[] =
    k === 'chaos'
      ? removable(bench, item, id, omens).map((r) => ({ ...item, mods: item.mods.filter((x) => x !== r) }))
      : k === 'transmute' || k === 'alchemy'
        ? [{ ...item, mods: [] }]
        : [item]
  const rarity: Rarity = k === 'transmute' || k === 'augment' ? 'magic' : 'rare'
  if (!['transmute', 'augment', 'regal', 'alchemy', 'exalt', 'chaos'].includes(k)) return []
  const chances = new Map<string, ModOdds>()
  for (const start of starts) {
    const rule = k === 'alchemy' ? { rarity, only: omens.includes('sinistralAlchemy') ? 'Prefix' as const : omens.includes('dextralAlchemy') ? 'Suffix' as const : undefined } : ruleFor(id, omens, rarity)
    const options = addable(bench, start, rule)
    const total = options.reduce((s, e) => s + e.weight, 0)
    if (!total) continue
    for (const { mod, weight } of options) {
      const prev = chances.get(mod.id)
      const add = weight / total / starts.length
      if (prev) prev.chance += add
      else chances.set(mod.id, { mod, chance: add })
    }
  }
  return [...chances.values()].sort((a, b) => b.chance - a.chance)
}

/* ---------------------------------------------------------------- naming */

export function newItem(base: CraftBase, itemLevel: number): CraftItem {
  return { baseId: base.id, itemLevel, rarity: 'normal', mods: [] }
}

/** Magic items are named "Prefix Base of Suffix", like the game does. */
export function itemName(bench: Bench, item: CraftItem): string {
  if (item.rarity !== 'magic') return bench.base.name
  const pre = item.mods.map((r) => bench.byId.get(r.id)).find((m) => m?.type === 'Prefix')
  const suf = item.mods.map((r) => bench.byId.get(r.id)).find((m) => m?.type === 'Suffix')
  return [pre?.affix, bench.base.name, suf?.affix].filter(Boolean).join(' ')
}
