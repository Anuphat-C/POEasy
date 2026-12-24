/**
 * Crafting rules for Path of Exile 2 equipment, on Path of Building's mod data.
 *
 * What is exact: which prefixes and suffixes can roll on a base (GGG's spawn tags, first matching
 * tag wins), their tiers and item level, mod groups (one mod per group), affix limits, which mod
 * each essence gives, the desecrated, Bloodmark and corruption pools, and what each currency and
 * omen does as the game and the community wiki describe it. What is not: GGG hides the real roll
 * weights in PoE2 (every mod ships with weight 1); measured weights from poe2db are plugged in
 * through `WeightModel`, and without them every tier counts as equally likely.
 *
 * Where the game's rules are not published (Vaal Orb outcome chances, the levels Greater and
 * Perfect Forgemarks guarantee, what a bone does on a full item), the choice made here is written
 * in the currency's description so the player can see it.
 */
import { ALLOYS, type Alloy, EXTRA_ESSENCES, EXTRA_MODS, FLUX, RUNE, RUNES, fluxed, runeSockets } from './craftExpedition'

export type Affix = 'Prefix' | 'Suffix'
/**
 * Where a mod comes from. "rune" mods roll like normal ones once an Expedition rune is in the item,
 * "otherworldly" ones come from an Altered Collarbone, and "genesis" ones only on jewellery born
 * from the Genesis Tree, never from currency.
 */
export type ModPool = 'normal' | 'desecrated' | 'bloodmark' | 'corrupted' | 'essence' | 'alloy' | 'rune' | 'otherworldly' | 'genesis'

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
  /** Prefix or Suffix; "Corrupted" for Vaal Orb enchantments. */
  type: Affix | 'Corrupted'
  affix: string
  lines: string[]
  level: number
  group: string
  statOrder: number[]
  weightKey: string[]
  weightVal: number[]
  tags: string[]
  pool?: ModPool
}

export interface CraftEssence {
  id: string
  name: string
  /** Kind of essence, e.g. "Life" or "Hysteria". */
  type: string
  tier: number
  /** Mod id by the essence's item class key ("Ring", "TowerShield", ...). */
  mods: Record<string, string>
}

export interface CraftData {
  pobVersion: string | null
  bases: CraftBase[]
  mods: CraftMod[]
  essences?: CraftEssence[]
}

export type Rarity = 'normal' | 'magic' | 'rare'
export type Lord = 'amanamu' | 'kurgal' | 'ulaman'
export type MarkKind = 'forge' | 'greater' | 'perfect' | 'upgrade' | 'blood' | 'abyss'
export type Vial = 'eldra' | 'komaki' | 'rithva' | 'sevira'

export interface Rolled {
  id: string
  values: number[]
}

/** One prefix or suffix slot on the item. */
export interface RolledMod extends Rolled {
  /** One rolled number per "(a-b)" range in the mod's lines, in order. Empty for marks. */
  fractured?: boolean
  /** Revealed from a bone (shown with the game's green abyssal edge). */
  desecrated?: boolean
  /** Added by an essence. */
  essence?: boolean
  /** Added by an Alloy. */
  alloy?: boolean
  /** Marked as a crafted modifier. */
  crafted?: boolean
  /** Made by the Reforging Bench from a Forgemark or Bloodmark. */
  reforged?: boolean
  /** A bone was used and the mod waits to be revealed at the Well of Souls (id is empty). */
  unrevealed?: Unrevealed
  /** A Forgemark, Bloodmark or Mark of the Abyssal Lord in place of a mod (id is empty). */
  mark?: Mark
}

export interface Unrevealed {
  type: Affix
  minLevel?: number
  maxLevel?: number
  lord?: Lord
  /** From an Altered Collarbone: otherworldly mods can show up too. */
  altered?: boolean
  /** The three choices once the player looks at the Well of Souls. */
  options?: Rolled[]
  /** Rerolls of the choices left (Omen of Abyssal Echoes). */
  rerolls?: number
}

export interface Mark {
  kind: MarkKind
  type: Affix
  /** The mod it replaced (Upgrading Forgemarks raise its tier). */
  replaced?: Rolled
  vial?: Vial
}

export interface CraftItem {
  baseId: string
  itemLevel: number
  rarity: Rarity
  mods: RolledMod[]
  corrupted?: boolean
  /** Corruption enchantment from a Vaal Orb. */
  enchant?: Rolled
  /** Extra sockets from a Vaal Orb. */
  sockets?: number
  /** The Reforging Bench has been used (only once per item). */
  reforged?: boolean
  /** Expedition runes in its sockets that change what it can roll or hold. */
  runes?: string[]
}

/** A mod that can roll on the chosen base, with its tier among mods of the same kind. */
export interface PoolMod extends CraftMod {
  /** Mods of the same kind (group and stats) share a family; tiers count within it. */
  family: string
  /** 1 is the best tier. */
  tier: number
  tiers: number
  /** The Expedition rune that lets the item roll it (pool "rune"). */
  rune?: string
}

/* ------------------------------------------------------------------ data */

/**
 * Tags only the Genesis Tree (Breach) adds to an item: mods reached through them never roll from
 * ordinary currency, so they are skipped when matching.
 */
const SPECIAL_TAG = /^genesis_tree/

/** GGG's spawn rule: walk the mod's tags in order, the first one the base has decides. */
export function spawnWeight(mod: CraftMod, base: CraftBase, genesis = false): number {
  const tags = new Set(base.tags)
  for (let i = 0; i < mod.weightKey.length; i++) {
    const key = mod.weightKey[i]
    if (SPECIAL_TAG.test(key) && !genesis) continue
    if (tags.has(key)) return mod.weightVal[i] ?? 0
  }
  return 0
}

export const familyOf = (mod: CraftMod): string => `${mod.type}|${mod.group}|${mod.statOrder.join(',')}`
const poolOf = (m: CraftMod): ModPool => m.pool ?? 'normal'

function withTiers(mods: CraftMod[]): PoolMod[] {
  const families = new Map<string, CraftMod[]>()
  for (const m of mods) {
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

/** Every prefix and suffix that ordinary currency can roll on the base, with tiers. */
export function poolFor(data: CraftData, base: CraftBase, pool: ModPool = 'normal'): PoolMod[] {
  return withTiers(data.mods.filter((m) => poolOf(m) === pool && spawnWeight(m, base) > 0))
}

/** The mods one more tag on the base opens, without those it can have anyway. */
export function openedBy(data: CraftData, base: CraftBase, tag: string, pool: 'rune' | 'otherworldly', rune?: string): PoolMod[] {
  const from: ModPool = pool === 'rune' ? 'normal' : 'desecrated'
  const wider = { ...base, tags: [...base.tags, tag] }
  const mods = data.mods.filter((m) => poolOf(m) === from && m.weightKey.includes(tag) && spawnWeight(m, base) <= 0 && spawnWeight(m, wider) > 0)
  // Their tiers count apart from the ordinary mods of the same kind.
  return withTiers(mods).map((m) => ({ ...m, pool, rune, family: `${pool}|${m.family}` }))
}

/** Bases worth crafting: equipment with at least one mod that ordinary currency can roll. */
export function craftableBases(data: CraftData): CraftBase[] {
  const skip = new Set(['Flask', 'Charm', 'Jewel', 'Fishing Rod', "Prospero's Coin", 'Transcendent Limb'])
  return data.bases
    .filter((b) => !skip.has(b.type) && data.mods.some((m) => poolOf(m) === 'normal' && spawnWeight(m, b) > 0))
    .sort((a, b) => a.type.localeCompare(b.type) || a.level - b.level || a.name.localeCompare(b.name))
}

/**
 * Bases a player can find and craft: craftable bases without the ones only unique items use
 * (Path of Building tags them not_for_sale / demigods, e.g. Golden Hoop). A name counts as
 * unique-only when any of its entries is.
 */
export function pickableBases(data: CraftData): CraftBase[] {
  const uniqueOnly = new Set(
    data.bases.filter((b) => b.tags.includes('not_for_sale') || b.tags.includes('demigods')).map((b) => b.name)
  )
  return craftableBases(data).filter((b) => !uniqueOnly.has(b.name))
}

/** The key essences use for the base's item class. */
export function essenceClass(base: CraftBase): string {
  if (base.tags.includes('shield')) {
    if (base.tags.includes('buckler')) return 'Buckler'
    if (base.tags.includes('targe')) return 'Targe'
    if (base.tags.includes('crest')) return 'CrestShield'
    return 'TowerShield'
  }
  if (base.tags.includes('warstaff')) return 'Warstaff'
  if (base.type === 'Trap') return 'TrapTool'
  return base.type
}

/** poe2db's page for the base's item class, where measured weights are listed. */
export function poe2dbPage(base: CraftBase): string | null {
  const attr = ['str_dex_int', 'str_dex', 'str_int', 'dex_int', 'str', 'dex', 'int'].find((a) => base.tags.includes(`${a}_armour`))
  const armour: Record<string, string> = { 'Body Armour': 'Body_Armours', Helmet: 'Helmets', Gloves: 'Gloves', Boots: 'Boots' }
  if (armour[base.type]) return attr ? `${armour[base.type]}_${attr}` : null
  const plain: Record<string, string> = {
    Buckler: 'Bucklers', Targe: 'Targes', CrestShield: 'Crest_Shields', TowerShield: 'Tower_Shields',
    Staff: 'Staves', Warstaff: 'Quarterstaves', Ring: 'Rings', Amulet: 'Amulets', Belt: 'Belts', Focus: 'Foci', Quiver: 'Quivers', Bow: 'Bows', Crossbow: 'Crossbows',
    Claw: 'Claws', Dagger: 'Daggers', Wand: 'Wands', Sceptre: 'Sceptres', Spear: 'Spears', Flail: 'Flails', Talisman: 'Talismans',
    'One Hand Mace': 'One_Hand_Maces', 'Two Hand Mace': 'Two_Hand_Maces', 'One Hand Sword': 'One_Hand_Swords',
    'Two Hand Sword': 'Two_Hand_Swords', 'One Hand Axe': 'One_Hand_Axes', 'Two Hand Axe': 'Two_Hand_Axes', TrapTool: 'Traps'
  }
  return plain[essenceClass(base)] ?? null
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

/** A mod with its measured weight, as poe2db lists it. */
export interface MeasuredMod {
  type: Affix
  affix: string
  level: number
  /** Mod family (GGG's group), comma separated when several. */
  family: string
  text: string
  weight: number
}

export interface MeasuredWeights {
  page: string
  fetchedAt: number
  source: string
  normal: MeasuredMod[]
  desecrated: MeasuredMod[]
}

/**
 * Weights from poe2db matched to Path of Building's mods by affix name, level and family. Mods
 * poe2db does not list get the median weight, and are counted in `missing`.
 */
export function measuredWeights(pool: PoolMod[], measured: MeasuredMod[]): { model: WeightModel; matched: number; missing: number } {
  const exact = new Map<string, number>()
  const loose = new Map<string, number>()
  for (const m of measured) {
    exact.set(`${m.type}|${m.affix}|${m.level}|${m.family.split(',')[0]}`, m.weight)
    loose.set(`${m.type}|${m.affix}|${m.level}`, m.weight)
  }
  const byId = new Map<string, number>()
  for (const m of pool) {
    const w = exact.get(`${m.type}|${m.affix}|${m.level}|${m.group}`) ?? loose.get(`${m.type}|${m.affix}|${m.level}`)
    if (w !== undefined) byId.set(m.id, w)
  }
  const sorted = [...byId.values()].sort((a, b) => a - b)
  const median = sorted.length ? sorted[Math.floor(sorted.length / 2)] : 1
  return {
    model: (mod) => byId.get(mod.id) ?? median,
    matched: byId.size,
    missing: pool.length - byId.size
  }
}

/* ----------------------------------------------------------- currencies */

export type CurrencyId = string
export type CurrencyGroup = 'currency' | 'essence' | 'expedition' | 'abyss' | 'conquerors'

export type OmenId =
  | 'sinistralExaltation' | 'dextralExaltation' | 'greaterExaltation' | 'homogenisingExaltation'
  | 'sinistralCoronation' | 'dextralCoronation' | 'homogenisingCoronation'
  | 'sinistralAlchemy' | 'dextralAlchemy'
  | 'whittling' | 'sinistralErasure' | 'dextralErasure'
  | 'greaterAnnulment' | 'sinistralAnnulment' | 'dextralAnnulment' | 'light'
  | 'sinistralCrystallisation' | 'dextralCrystallisation'
  | 'sinistralNecromancy' | 'dextralNecromancy' | 'putrefaction'
  | 'liege' | 'sovereign' | 'blackblooded' | 'abyssalEchoes'

export interface CurrencyInfo {
  id: CurrencyId
  name: string
  /** Name on poe.ninja, for the icon and price. */
  ninja: string
  group: CurrencyGroup
  /** What it does, as the game says it, plus any rule POEasy had to assume. */
  does: string
  /** Added mods are at least this level (Greater and Perfect orbs, Ancient bones, Forgemarks). */
  minLevel?: number
  /** Omens that change this currency. */
  omens: OmenId[]
  /** Used on one mod the player picks (Forgemarks and Bloodvials). */
  target?: 'mod' | 'suffix'
}

const EXALT_OMENS: OmenId[] = ['sinistralExaltation', 'dextralExaltation', 'greaterExaltation', 'homogenisingExaltation']
const REGAL_OMENS: OmenId[] = ['sinistralCoronation', 'dextralCoronation', 'homogenisingCoronation']
const CHAOS_OMENS: OmenId[] = ['whittling', 'sinistralErasure', 'dextralErasure']
const BONE_OMENS: OmenId[] = ['sinistralNecromancy', 'dextralNecromancy', 'putrefaction', 'liege', 'sovereign', 'blackblooded']
const LORD_OMENS: OmenId[] = ['liege', 'sovereign', 'blackblooded']
const ESSENCE_OMENS: OmenId[] = ['sinistralCrystallisation', 'dextralCrystallisation']

const orb = (id: string, name: string, does: string, omens: OmenId[] = [], minLevel?: number): CurrencyInfo => ({
  id, name, ninja: name, group: 'currency', does, omens, minLevel
})

// Minimum modifier levels are the wiki's data values (crafting_mod_level_min).
export const CURRENCIES: CurrencyInfo[] = [
  orb('transmute', 'Orb of Transmutation', 'Upgrades a Normal item to a Magic item with one modifier'),
  orb('transmute2', 'Greater Orb of Transmutation', 'Upgrades a Normal item to a Magic item; the modifier is at least level 44', [], 44),
  orb('transmute3', 'Perfect Orb of Transmutation', 'Upgrades a Normal item to a Magic item; the modifier is at least level 70', [], 70),
  orb('augment', 'Orb of Augmentation', 'Adds a modifier to a Magic item (up to two)'),
  orb('augment2', 'Greater Orb of Augmentation', 'Adds a modifier of at least level 44 to a Magic item', [], 44),
  orb('augment3', 'Perfect Orb of Augmentation', 'Adds a modifier of at least level 70 to a Magic item', [], 70),
  orb('regal', 'Regal Orb', 'Upgrades a Magic item to a Rare item, adding a modifier', REGAL_OMENS),
  orb('regal2', 'Greater Regal Orb', 'Upgrades a Magic item to Rare, adding a modifier of at least level 35', REGAL_OMENS, 35),
  orb('regal3', 'Perfect Regal Orb', 'Upgrades a Magic item to Rare, adding a modifier of at least level 50', REGAL_OMENS, 50),
  orb('alchemy', 'Orb of Alchemy', 'Upgrades a Normal or Magic item to a Rare item with four modifiers', ['sinistralAlchemy', 'dextralAlchemy']),
  orb('exalt', 'Exalted Orb', 'Adds a modifier to a Rare item (up to six)', EXALT_OMENS),
  orb('exalt2', 'Greater Exalted Orb', 'Adds a modifier of at least level 35 to a Rare item', EXALT_OMENS, 35),
  orb('exalt3', 'Perfect Exalted Orb', 'Adds a modifier of at least level 50 to a Rare item', EXALT_OMENS, 50),
  orb('chaos', 'Chaos Orb', 'Removes a random modifier from a Rare item and adds a new one', CHAOS_OMENS),
  orb('chaos2', 'Greater Chaos Orb', 'Removes a random modifier and adds one of at least level 35', CHAOS_OMENS, 35),
  orb('chaos3', 'Perfect Chaos Orb', 'Removes a random modifier and adds one of at least level 50', CHAOS_OMENS, 50),
  orb('annul', 'Orb of Annulment', 'Removes a random modifier from a Magic or Rare item', ['greaterAnnulment', 'sinistralAnnulment', 'dextralAnnulment', 'light']),
  orb('divine', 'Divine Orb', 'Rerolls the numbers of the modifiers on an item'),
  orb('fracture', 'Fracturing Orb', 'Fractures a random modifier on a Rare item with at least four modifiers, locking it in place'),
  orb('vaal', 'Vaal Orb', 'Modifies an item unpredictably and Corrupts it. POEasy counts its four outcomes as equally likely: no change, a corruption enchantment, rerolled numbers, or an extra socket'),
  // Abyss: bones desecrate a Rare item with an unrevealed modifier, revealed at the Well of Souls.
  ...(['Rib', 'Collarbone', 'Jawbone'] as const).flatMap((bone) => {
    const on = { Rib: 'Armour', Collarbone: 'Amulet, Ring or Belt', Jawbone: 'Weapon or Quiver' }[bone]
    const list: CurrencyInfo[] = [
      { id: `gnawed${bone}`, name: `Gnawed ${bone}`, ninja: `Gnawed ${bone}`, group: 'abyss', does: `Desecrates a Rare ${on}. Its modifier is at most level 64 (community guides)`, omens: BONE_OMENS },
      { id: `preserved${bone}`, name: `Preserved ${bone}`, ninja: `Preserved ${bone}`, group: 'abyss', does: `Desecrates a Rare ${on}`, omens: BONE_OMENS },
      { id: `ancient${bone}`, name: `Ancient ${bone}`, ninja: `Ancient ${bone}`, group: 'abyss', does: `Desecrates a Rare ${on}. Its modifier is at least level 40`, omens: BONE_OMENS, minLevel: 40 }
    ]
    if (bone === 'Collarbone')
      list.push({ id: 'alteredCollarbone', name: 'Altered Collarbone', ninja: 'Altered Collarbone', group: 'abyss', does: 'Desecrates a Rare Amulet, Ring or Belt with a chance for otherworldly modifiers, which nothing else gives', omens: BONE_OMENS.filter((o) => !LORD_OMENS.includes(o)) })
    return list
  }),
  // Expedition: Fluxes change a resistance, runes change what the item can have (Alloys depend on the base).
  ...(
    [
      ['blazingFlux', 'Blazing Flux', 'Cold or Lightning', 'Fire'],
      ['chillingFlux', 'Chilling Flux', 'Fire or Lightning', 'Cold'],
      ['cracklingFlux', 'Crackling Flux', 'Fire or Cold', 'Lightning'],
      ['voidFlux', 'Void Flux', 'Fire, Cold or Lightning', 'Chaos']
    ] as const
  ).map(([id, name, from, to]): CurrencyInfo => ({
    id,
    name,
    ninja: name,
    group: 'expedition',
    omens: [],
    does: `Transforms a random ${from} Resistance modifier on a Magic or Rare item into an equivalent ${to} Resistance modifier, with new numbers`
  })),
  ...RUNES.map((r): CurrencyInfo => ({ id: r.id, name: r.name, ninja: r.name, group: 'expedition', omens: [], does: r.does })),
  // Conquerors of Wraeclast: marks replace a modifier of your choice; the Reforging Bench turns them into fractured modifiers.
  ...(
    [
      ['crimsonIron', 'Crimson Iron', 'forge', 'Weapon or Quiver'],
      ['sanguineIron', 'Sanguine Iron', 'greater', 'Weapon or Quiver'],
      ['sovereignIron', 'Sovereign Iron', 'perfect', 'Weapon or Quiver'],
      ['scarletHide', 'Scarlet Hide', 'forge', 'Armour or Belt'],
      ['incurableHide', 'Incurable Hide', 'greater', 'Armour or Belt'],
      ['undyingHide', 'Undying Hide', 'perfect', 'Armour or Belt'],
      ['vermilionGold', 'Vermilion Gold', 'forge', 'Amulet or Ring'],
      ['auricGold', 'Auric Gold', 'greater', 'Amulet or Ring'],
      ['eternalGold', 'Eternal Gold', 'perfect', 'Amulet or Ring'],
      ['sanguarResin', 'Sanguar Resin', 'upgrade', 'Weapon or Quiver'],
      ['sanguarThread', 'Sanguar Thread', 'upgrade', 'Armour or Belt'],
      ['sanguarOil', 'Sanguar Oil', 'upgrade', 'Amulet or Ring']
    ] as const
  ).map(([id, name, kind, on]): CurrencyInfo => ({
    id,
    name,
    ninja: name,
    group: 'conquerors',
    target: 'mod',
    omens: [],
    minLevel: kind === 'greater' ? 35 : kind === 'perfect' ? 50 : undefined,
    does:
      kind === 'upgrade'
        ? `Applies an Upgrading Forgemark to a modifier of your choice on an ${on}; the Reforging Bench raises that modifier one tier`
        : `Applies a${kind === 'forge' ? '' : kind === 'greater' ? ' Greater' : ' Perfect'} Forgemark in place of a modifier of your choice on an ${on}; the Reforging Bench turns it into a random fractured modifier` +
          (kind === 'forge' ? '' : ` of at least level ${kind === 'greater' ? 35 : 50} (POEasy's guess: the game does not say which level)`)
  })),
  ...(
    [
      ['bloodvialEldra', 'Bloodvial of Eldra', 'eldra', 'Armour Item'],
      ['bloodvialKomaki', 'Bloodvial of Komaki', 'komaki', 'Weapon'],
      ['bloodvialRithva', 'Bloodvial of Rithva', 'rithva', 'Amulet or Ring'],
      ['bloodvialSevira', 'Bloodvial of Sevira', 'sevira', 'Amulet or Belt']
    ] as const
  ).map(([id, name, , on]): CurrencyInfo => ({
    id,
    name,
    ninja: name,
    group: 'conquerors',
    target: 'suffix',
    omens: [],
    does: `Applies a Bloodmark in place of a suffix modifier of your choice on an ${on}; the Reforging Bench turns it into one of its exclusive bloodforged modifiers`
  }))
]

const STATIC = new Map(CURRENCIES.map((c) => [c.id, c]))
const MARK_KIND: Record<string, MarkKind> = {
  crimsonIron: 'forge', scarletHide: 'forge', vermilionGold: 'forge',
  sanguineIron: 'greater', incurableHide: 'greater', auricGold: 'greater',
  sovereignIron: 'perfect', undyingHide: 'perfect', eternalGold: 'perfect',
  sanguarResin: 'upgrade', sanguarThread: 'upgrade', sanguarOil: 'upgrade'
}
const VIAL: Record<string, Vial> = { bloodvialEldra: 'eldra', bloodvialKomaki: 'komaki', bloodvialRithva: 'rithva', bloodvialSevira: 'sevira' }
const VIAL_TAG: Record<Vial, string> = { eldra: 'ezomyte', komaki: 'karui', rithva: 'maraketh', sevira: 'vampire' }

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
  dextralAnnulment: { name: 'Omen of Dextral Annulment', does: 'Orb of Annulment removes only a suffix' },
  light: { name: 'Omen of Light', does: 'Orb of Annulment removes only Desecrated mods' },
  sinistralCrystallisation: { name: 'Omen of Sinistral Crystallisation', does: 'Perfect or Corrupted Essence, or an Alloy, removes only a prefix' },
  dextralCrystallisation: { name: 'Omen of Dextral Crystallisation', does: 'Perfect or Corrupted Essence, or an Alloy, removes only a suffix' },
  sinistralNecromancy: { name: 'Omen of Sinistral Necromancy', does: 'The next bone adds only a prefix' },
  dextralNecromancy: { name: 'Omen of Dextral Necromancy', does: 'The next bone adds only a suffix' },
  putrefaction: { name: 'Omen of Putrefaction', does: 'The next bone replaces every mod with unrevealed ones (up to six) and Corrupts the item' },
  liege: { name: 'Omen of the Liege', does: 'The next bone on a Weapon or Jewellery gives an Amanamu mod' },
  sovereign: { name: 'Omen of the Sovereign', does: 'The next bone on a Weapon or Jewellery gives an Ulaman mod' },
  blackblooded: { name: 'Omen of the Blackblooded', does: 'The next bone on a Weapon or Jewellery gives a Kurgal mod' },
  abyssalEchoes: { name: 'Omen of Abyssal Echoes', does: 'The next reveal at the Well of Souls can reroll the choices once' }
}

/** Omens that cannot be used together (they ask for opposite things). */
const OMEN_CLASH: OmenId[][] = [
  ['sinistralExaltation', 'dextralExaltation'],
  ['sinistralCoronation', 'dextralCoronation'],
  ['sinistralAlchemy', 'dextralAlchemy'],
  ['sinistralErasure', 'dextralErasure'],
  ['sinistralAnnulment', 'dextralAnnulment'],
  ['sinistralCrystallisation', 'dextralCrystallisation'],
  ['sinistralNecromancy', 'dextralNecromancy'],
  ['liege', 'sovereign', 'blackblooded']
]
export function omensClash(omens: OmenId[]): boolean {
  return OMEN_CLASH.some((set) => set.filter((o) => omens.includes(o)).length > 1)
}

/** The currency's description; essences and Alloys come from the bench, the rest are fixed. */
export function currencyInfo(id: CurrencyId, bench?: Bench): CurrencyInfo {
  const found = STATIC.get(id) ?? bench?.essenceInfo.get(id) ?? bench?.alloyInfo.get(id)
  if (found) return found
  return { id, name: id, ninja: id, group: 'currency', does: '', omens: [] }
}
const kindOf = (id: CurrencyId): string => {
  if (id.startsWith('essence:')) return 'essence'
  if (id.startsWith('alloy:')) return 'alloy'
  if (FLUX[id]) return 'flux'
  if (RUNE.has(id)) return 'rune'
  if (/^(gnawed|preserved|ancient|altered)(Rib|Collarbone|Jawbone)$/.test(id)) return 'bone'
  if (VIAL[id]) return 'blood'
  const info = STATIC.get(id)
  if (info?.group === 'conquerors') return 'mark'
  return id.replace(/\d$/, '')
}

/** What happens at the limit is our reading: the game only says how many an item holds. */
const ONE_CRAFTED = 'An item holds one crafted modifier; when it has one, POEasy takes that one off to make room'

/** Essence currencies for the data, Lesser to Perfect and the corrupted ones. */
export function essenceCurrencies(data: CraftData): CurrencyInfo[] {
  return (data.essences ?? [])
    .map((e): CurrencyInfo => {
      const replaces = isReplacingEssence(e)
      return {
        id: `essence:${e.id}`,
        name: e.name,
        ninja: e.name,
        group: 'essence',
        omens: replaces ? ESSENCE_OMENS : [],
        does:
          e.type === 'Abyss'
            ? 'Removes a random modifier from a Rare item and adds the Mark of the Abyssal Lord; the next bone replaces the Mark'
            : replaces
              ? `Removes a random modifier and augments a Rare item with a new guaranteed modifier. ${ONE_CRAFTED}`
              : 'Upgrades a Magic item to a Rare item, adding a guaranteed modifier'
      }
    })
    .sort((a, b) => essenceOrder(a.name) - essenceOrder(b.name) || a.name.localeCompare(b.name))
}
const isReplacingEssence = (e: CraftEssence): boolean => e.name.startsWith('Perfect') || /Corrupted/.test(e.id)
function essenceOrder(name: string): number {
  if (name.startsWith('Lesser')) return 0
  if (name.startsWith('Greater')) return 2
  if (name.startsWith('Perfect')) return 3
  return /Hysteria|Delirium|Horror|Insanity|Abyss|Breach|Sanguar|Bloodbound/.test(name) ? 4 : 1
}

/** The Alloys that work on this base, each saying what it adds. */
function alloyCurrencies(base: CraftBase, byId: Map<string, PoolMod>): CurrencyInfo[] {
  return ALLOYS.flatMap((a): CurrencyInfo[] => {
    const mod = byId.get(a.mods[essenceClass(base)] ?? '')
    if (!mod) return []
    return [
      {
        id: a.id,
        name: a.name,
        ninja: a.name,
        group: 'expedition',
        omens: ESSENCE_OMENS,
        does: `Removes a random modifier from a Rare item and adds this ${mod.type.toLowerCase()}: ${mod.lines.join(', ')}. ${ONE_CRAFTED}`
      }
    ]
  })
}

/* -------------------------------------------------------------- the bench */

export interface Bench {
  data: CraftData
  base: CraftBase
  /** What ordinary currency can roll. */
  pool: PoolMod[]
  /** Desecrated-only mods for this base (Abyss). */
  desecrated: PoolMod[]
  /** Mods the Expedition runes that fit this base open, whether or not one is in the item. */
  runeMods: PoolMod[]
  /** Mods only an Altered Collarbone gives. */
  otherworldly: PoolMod[]
  /** Every mod the item can have, by id (all pools). */
  byId: Map<string, PoolMod>
  weight: WeightModel
  essences: CraftEssence[]
  essenceInfo: Map<string, CurrencyInfo>
  alloyInfo: Map<string, CurrencyInfo>
}

export function makeBench(source: CraftData, base: CraftBase, weight: WeightModel = EQUAL_WEIGHTS): Bench {
  const all = new Map([...EXTRA_MODS, ...source.mods].map((m) => [m.id, m]))
  const data = { ...source, mods: [...all.values()] }
  const pool = poolFor(data, base)
  const desecrated = poolFor(data, base, 'desecrated')
  const byId = new Map<string, PoolMod>()
  for (const m of pool) byId.set(m.id, m)
  for (const m of desecrated) byId.set(m.id, m)
  const runeMods = RUNES.filter((r) => r.tag && r.fits(base)).flatMap((r) => openedBy(data, base, r.tag!, 'rune', r.id))
  const otherworldly = openedBy(data, base, 'breach_desecration', 'otherworldly')
  for (const m of [...runeMods, ...otherworldly]) byId.set(m.id, m)
  const born = data.mods.filter((m) => poolOf(m) === 'normal' && spawnWeight(m, base) <= 0 && spawnWeight(m, base, true) > 0)
  for (const m of withTiers(born)) byId.set(m.id, { ...m, pool: 'genesis', family: `genesis|${m.family}` })
  for (const m of poolFor(data, base, 'bloodmark')) byId.set(m.id, m)
  for (const m of poolFor(data, base, 'corrupted')) byId.set(m.id, m)
  // Essence and Alloy mods: some come from nothing else.
  const cls = essenceClass(base)
  const listed = data.essences ?? []
  const unlisted = EXTRA_ESSENCES.filter((e) => all.has(e.mods[cls]) && !listed.some((x) => x.name === e.name))
  const essences = [...listed, ...unlisted].filter((e) => e.type === 'Abyss' || e.mods[cls])
  for (const e of [...essences, ...ALLOYS]) {
    const id = e.mods[cls]
    if (!id || byId.has(id)) continue
    const m = all.get(id)
    if (m) byId.set(id, { ...m, family: familyOf(m), tier: 1, tiers: 1 })
  }
  const essenceInfo = new Map(essenceCurrencies({ ...data, essences }).map((c) => [c.id, c]))
  const alloyInfo = new Map(alloyCurrencies(base, byId).map((c) => [c.id, c]))
  return { data, base, pool, desecrated, runeMods, otherworldly, byId, weight, essences, essenceInfo, alloyInfo }
}

/** The mod a slot holds (undefined for unrevealed mods and marks). */
export const modOf = (bench: Bench, r: RolledMod): PoolMod | undefined => (r.id ? bench.byId.get(r.id) : undefined)
export const slotType = (bench: Bench, r: RolledMod): Affix =>
  r.unrevealed?.type ?? r.mark?.type ?? ((modOf(bench, r)?.type as Affix | undefined) ?? 'Prefix')
const isRealMod = (r: RolledMod): boolean => !r.unrevealed && !r.mark && !!r.id

/** What ordinary currency can roll on the item, with the mods its runes open. */
export function rollable(bench: Bench, item: CraftItem): PoolMod[] {
  if (!item.runes?.length) return bench.pool
  return [...bench.pool, ...bench.runeMods.filter((m) => item.runes!.includes(m.rune!))]
}

const LIMITS: Record<Rarity, number> = { normal: 0, magic: 1, rare: 3 }
/** Prefixes and suffixes the item can hold; Serle's Triumph makes room for one more suffix. */
export function limitsOf(item: Pick<CraftItem, 'rarity' | 'runes'>, rarity: Rarity = item.rarity): Record<Affix, number> {
  const n = LIMITS[rarity]
  return { Prefix: n, Suffix: n + (n && item.runes?.includes('serlesTriumph') ? 1 : 0) }
}

/** Essences and Alloys add crafted modifiers. An item holds one, or two with Astrid's Creativity. */
export const isCrafted = (r: RolledMod): boolean => !!(r.crafted || r.essence || r.alloy)
const craftedFull = (item: CraftItem): boolean =>
  item.mods.filter(isCrafted).length >= (item.runes?.includes('astridsCreativity') ? 2 : 1)

export function affixCounts(bench: Bench, item: CraftItem): { prefixes: number; suffixes: number } {
  let prefixes = 0
  let suffixes = 0
  for (const r of item.mods) {
    if (slotType(bench, r) === 'Prefix') prefixes++
    else suffixes++
  }
  return { prefixes, suffixes }
}

export interface AddRule {
  minLevel?: number
  maxLevel?: number
  only?: Affix
  /** Must share a tag with a mod already on the item (Homogenising omens). */
  sameType?: boolean
  /** Rarity the item will have when the mod is added (limits follow it). */
  rarity: Rarity
  /** Ignore free slots (the slot is already taken by what is being replaced). */
  anySlot?: boolean
}

/** Applies the minimum modifier level: kinds that would vanish keep their best tier. */
function atLeast(list: PoolMod[], min: number | undefined): PoolMod[] {
  if (!min) return list
  const byFamily = new Map<string, PoolMod[]>()
  for (const m of list) {
    const l = byFamily.get(m.family)
    if (l) l.push(m)
    else byFamily.set(m.family, [m])
  }
  const out: PoolMod[] = []
  for (const l of byFamily.values()) {
    const high = l.filter((m) => m.level >= min)
    if (high.length) out.push(...high)
    else out.push(l.reduce((a, b) => (b.level > a.level ? b : a)))
  }
  return out
}

/**
 * Mods that could be added next, with weights. Applies item level, one mod per group, free
 * prefix / suffix slots and the minimum modifier level. When a minimum level would rule out a
 * whole kind of mod, that kind keeps its best tier the item can roll (the wiki says such kinds
 * are not excluded; which tiers remain is our reading).
 */
export function addable(bench: Bench, item: CraftItem, rule: AddRule, from: PoolMod[] = rollable(bench, item)): { mod: PoolMod; weight: number }[] {
  const taken = new Set(item.mods.map((r) => modOf(bench, r)?.group))
  const { prefixes, suffixes } = affixCounts(bench, item)
  const limit = limitsOf(item, rule.rarity)
  const free = { Prefix: rule.anySlot || prefixes < limit.Prefix, Suffix: rule.anySlot || suffixes < limit.Suffix }
  const tagsOnItem = rule.sameType ? new Set(item.mods.flatMap((r) => modOf(bench, r)?.tags ?? [])) : null

  const candidates = from.filter(
    (m) =>
      m.level <= item.itemLevel &&
      (!rule.maxLevel || m.level <= rule.maxLevel) &&
      !taken.has(m.group) &&
      free[m.type as Affix] &&
      (!rule.only || m.type === rule.only) &&
      (!tagsOnItem || m.tags.some((t) => tagsOnItem.has(t)))
  )
  return atLeast(candidates, rule.minLevel)
    .map((mod) => ({ mod, weight: bench.weight(mod) }))
    .filter((e) => e.weight > 0)
}

/* ------------------------------------------------------------ apply rules */

export interface Check {
  ok: boolean
  reason?: string
}

/** What the player points the currency at: a mod (by index) for Forgemarks and Bloodvials. */
export interface Aim {
  mod?: number
}

function ruleFor(id: CurrencyId, omens: OmenId[], rarity: Rarity): AddRule {
  const minLevel = STATIC.get(id)?.minLevel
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
  let list = item.mods.filter((r) => !r.fractured && !r.mark)
  const side = (s: Affix): void => {
    list = list.filter((r) => slotType(bench, r) === s)
  }
  if (k === 'annul') {
    if (omens.includes('light')) list = list.filter((r) => r.desecrated || r.unrevealed)
    if (omens.includes('sinistralAnnulment')) side('Prefix')
    if (omens.includes('dextralAnnulment')) side('Suffix')
  }
  if (k === 'chaos') {
    if (omens.includes('sinistralErasure')) side('Prefix')
    if (omens.includes('dextralErasure')) side('Suffix')
    if (omens.includes('whittling') && list.length) {
      const level = (r: RolledMod): number => modOf(bench, r)?.level ?? 0
      const lowest = Math.min(...list.map(level))
      list = list.filter((r) => level(r) === lowest)
    }
  }
  if (k === 'essence' || k === 'alloy') {
    if (omens.includes('sinistralCrystallisation')) side('Prefix')
    if (omens.includes('dextralCrystallisation')) side('Suffix')
  }
  return list
}

const has = (base: CraftBase, ...tags: string[]): boolean => tags.some((t) => base.tags.includes(t))
const isWeapon = (b: CraftBase): boolean => has(b, 'weapon', 'wand', 'staff', 'sceptre')
const isArmour = (b: CraftBase): boolean => has(b, 'armour')

/** Whether a Conquerors or Abyss item works on this base. */
function fitsBase(id: CurrencyId, base: CraftBase): boolean {
  if (/Rib$/.test(id)) return isArmour(base)
  if (/Collarbone$/.test(id)) return has(base, 'amulet', 'ring', 'belt')
  if (/Jawbone$/.test(id)) return isWeapon(base) || has(base, 'quiver')
  if (/Iron$|Resin$/.test(id)) return isWeapon(base) || has(base, 'quiver')
  if (/Hide$|Thread$/.test(id)) return isArmour(base) || has(base, 'belt')
  if (/Gold$|Oil$/.test(id)) return has(base, 'amulet', 'ring')
  const vial = VIAL[id]
  if (vial === 'eldra') return isArmour(base)
  if (vial === 'komaki') return isWeapon(base)
  if (vial === 'rithva') return has(base, 'amulet', 'ring')
  if (vial === 'sevira') return has(base, 'amulet', 'belt')
  return true
}
const ON_WHAT: Record<string, string> = {
  Rib: 'an Armour', Collarbone: 'an Amulet, Ring or Belt', Jawbone: 'a Weapon or Quiver', Iron: 'a Weapon or Quiver', Resin: 'a Weapon or Quiver',
  Hide: 'Armour or a Belt', Thread: 'Armour or a Belt', Gold: 'an Amulet or Ring', Oil: 'an Amulet or Ring'
}
function fitReason(id: CurrencyId): string {
  const vial = VIAL[id]
  if (vial) return `Works only on ${{ eldra: 'Armour', komaki: 'a Weapon', rithva: 'an Amulet or Ring', sevira: 'an Amulet or Belt' }[vial]}.`
  const key = Object.keys(ON_WHAT).find((k) => id.endsWith(k))
  return `Works only on ${key ? ON_WHAT[key] : 'other items'}.`
}

function essenceFor(bench: Bench, id: CurrencyId): { essence: CraftEssence; mod?: PoolMod } | null {
  const essence = bench.essences.find((e) => `essence:${e.id}` === id)
  if (!essence) return null
  const modId = essence.mods[essenceClass(bench.base)]
  return { essence, mod: modId ? bench.byId.get(modId) : undefined }
}

const alloyFor = (id: CurrencyId): Alloy | undefined => ALLOYS.find((a) => a.id === id)
const alloyMod = (bench: Bench, id: CurrencyId): PoolMod | undefined => bench.byId.get(alloyFor(id)?.mods[essenceClass(bench.base)] ?? '')

/** The mods a Flux may transform, with what each becomes. Never into a kind the item has already. */
function fluxTargets(bench: Bench, item: CraftItem, id: CurrencyId): { slot: RolledMod; into: PoolMod }[] {
  const out: { slot: RolledMod; into: PoolMod }[] = []
  const groups = new Set(item.mods.map((r) => modOf(bench, r)?.group))
  for (const slot of item.mods) {
    const mod = slot.fractured || !isRealMod(slot) ? undefined : modOf(bench, slot)
    const want = mod && fluxed(mod.group, mod.tier, FLUX[id])
    if (!want || groups.has(want.group)) continue
    const from = want.anyPool ? 'normal' : poolOf(mod)
    const options = [...bench.byId.values()].filter((m) => m.group === want.group && poolOf(m) === from)
    const into = options.sort((a, b) => Math.abs(a.tier - want.tier) - Math.abs(b.tier - want.tier))[0]
    if (into) out.push({ slot, into })
  }
  return out
}

/** The rune a new one would take the place of: only Astrid's Creativity can be replaced. */
const replaceableRune = (item: CraftItem): string | undefined => item.runes?.find((r) => RUNE.get(r)?.replaceable)

const hasDesecration = (item: CraftItem): boolean => item.mods.some((r) => r.desecrated || r.unrevealed)
const conquerorsItem = (item: CraftItem): boolean => !!item.reforged || item.mods.some((r) => r.mark && r.mark.kind !== 'abyss')

function lordOf(omens: OmenId[]): Lord | undefined {
  if (omens.includes('liege')) return 'amanamu'
  if (omens.includes('sovereign')) return 'ulaman'
  if (omens.includes('blackblooded')) return 'kurgal'
  return undefined
}

export function canApply(bench: Bench, item: CraftItem, id: CurrencyId, omens: OmenId[] = [], aim: Aim = {}): Check {
  if (omensClash(omens)) return { ok: false, reason: 'Two of these omens ask for opposite things.' }
  if (item.corrupted) return { ok: false, reason: 'Corrupted items cannot be changed.' }
  const k = kindOf(id)
  const count = item.mods.length
  const holds = (rarity: Rarity): number => limitsOf(item, rarity).Prefix + limitsOf(item, rarity).Suffix
  const need = (cond: boolean, reason: string): Check => (cond ? { ok: true } : { ok: false, reason })
  const canAdd = (rule: AddRule, n = 1): Check => {
    const options = addable(bench, item, rule)
    if (!options.length) return { ok: false, reason: 'No mod can be added: the slots it may use are full or nothing else can roll.' }
    if (n === 2 && options.length < 2) return { ok: false, reason: 'Needs room for two mods.' }
    return { ok: true }
  }
  if (!fitsBase(id, bench.base)) return { ok: false, reason: fitReason(id) }
  switch (k) {
    case 'transmute':
      return item.rarity !== 'normal' ? { ok: false, reason: 'Needs a normal item.' } : canAdd(ruleFor(id, omens, 'magic'))
    case 'augment':
      if (item.rarity !== 'magic') return { ok: false, reason: 'Needs a magic item.' }
      return count >= holds('magic') ? { ok: false, reason: `Magic items hold ${holds('magic') === 3 ? 'three mods at most with this rune' : 'two mods at most'}.` } : canAdd(ruleFor(id, omens, 'magic'))
    case 'regal':
      return item.rarity !== 'magic' ? { ok: false, reason: 'Needs a magic item.' } : canAdd(ruleFor(id, omens, 'rare'))
    case 'alchemy':
      return need(item.rarity !== 'rare', 'Needs a normal or magic item.')
    case 'exalt': {
      if (item.rarity !== 'rare') return { ok: false, reason: 'Needs a rare item.' }
      const n = omens.includes('greaterExaltation') ? 2 : 1
      if (count + n > holds('rare')) return { ok: false, reason: n === 2 ? 'Needs room for two more mods.' : `Rare items hold ${holds('rare') === 7 ? 'seven mods at most with this rune' : 'six mods at most'}.` }
      return canAdd(ruleFor(id, omens, 'rare'), n)
    }
    case 'chaos':
      if (item.rarity !== 'rare') return { ok: false, reason: 'Needs a rare item.' }
      return need(removable(bench, item, id, omens).length > 0, 'No mod it may remove.')
    case 'annul':
      if (item.rarity === 'normal') return { ok: false, reason: 'Needs a magic or rare item.' }
      if (omens.includes('greaterAnnulment') && removable(bench, item, id, omens).length < 2) return { ok: false, reason: 'Needs two mods it may remove.' }
      return need(removable(bench, item, id, omens).length > 0, omens.includes('light') ? 'No Desecrated mod to remove.' : 'No mod it may remove.')
    case 'divine':
      return need(item.mods.some((r) => !r.fractured && isRealMod(r) && rangesOf(modOf(bench, r)!).length > 0), 'No mod with numbers to reroll.')
    case 'fracture':
      if (item.rarity !== 'rare') return { ok: false, reason: 'Needs a rare item.' }
      if (item.mods.some((r) => r.fractured)) return { ok: false, reason: 'The item already has a fractured mod.' }
      return need(item.mods.filter(isRealMod).length >= 4, 'Needs at least four fracturable mods.')
    case 'vaal':
      return { ok: true }
    case 'essence': {
      const found = essenceFor(bench, id)
      if (!found) return { ok: false, reason: 'This essence does nothing on this item class.' }
      const { essence, mod } = found
      if (essence.type === 'Abyss') {
        if (item.rarity !== 'rare') return { ok: false, reason: 'Needs a rare item.' }
        if (item.mods.some((r) => r.mark?.kind === 'abyss')) return { ok: false, reason: 'The item already has the Mark of the Abyssal Lord.' }
        return need(removable(bench, item, id, omens).length > 0, 'No mod it may remove.')
      }
      if (!mod) return { ok: false, reason: 'This essence does nothing on this item class.' }
      if (item.mods.some((r) => modOf(bench, r)?.group === mod.group)) return { ok: false, reason: 'The item already has a mod of this kind.' }
      if (!isReplacingEssence(essence)) {
        if (item.rarity !== 'magic') return { ok: false, reason: 'Needs a magic item.' }
        return need(!craftedFull(item), 'The item already has a crafted modifier.')
      }
      if (item.rarity !== 'rare') return { ok: false, reason: 'Needs a rare item.' }
      return need(essenceRemovable(bench, item, id, omens, mod).length > 0, 'No mod it may remove to make room.')
    }
    case 'alloy': {
      const mod = alloyMod(bench, id)
      if (!mod) return { ok: false, reason: 'This Alloy does nothing on this item class.' }
      if (item.rarity !== 'rare') return { ok: false, reason: 'Needs a rare item.' }
      if (item.mods.some((r) => modOf(bench, r)?.group === mod.group)) return { ok: false, reason: 'The item already has a mod of this kind.' }
      return need(essenceRemovable(bench, item, id, omens, mod).length > 0, 'No mod it may remove to make room.')
    }
    case 'flux':
      if (item.rarity === 'normal') return { ok: false, reason: 'Needs a magic or rare item.' }
      return need(fluxTargets(bench, item, id).length > 0, 'No resistance it can transform.')
    case 'rune': {
      const rune = RUNE.get(id)!
      if (!rune.fits(bench.base)) return { ok: false, reason: `Goes only in ${rune.where}.` }
      const sockets = runeSockets(bench.base, item.sockets)
      if (!sockets) return { ok: false, reason: 'This item has no rune socket.' }
      if (item.runes?.includes(id)) return { ok: false, reason: 'This rune is in the item already.' }
      return need((item.runes?.length ?? 0) < sockets || !!replaceableRune(item), 'No free socket, and the rune in it cannot be taken out.')
    }
    case 'bone': {
      if (item.rarity !== 'rare') return { ok: false, reason: 'Needs a rare item.' }
      if (hasDesecration(item) && !conquerorsItem(item)) return { ok: false, reason: 'The item already has a Desecrated mod.' }
      if (lordOf(omens) && id === 'alteredCollarbone') return { ok: false, reason: 'Lord omens do not work with an Altered Collarbone.' }
      if (lordOf(omens) && !(isWeapon(bench.base) || has(bench.base, 'amulet', 'ring', 'belt'))) return { ok: false, reason: 'Lord omens work only on Weapons and Jewellery.' }
      if (omens.includes('putrefaction')) return { ok: true }
      if (item.mods.some((r) => r.mark?.kind === 'abyss')) return { ok: true }
      return need(boneSlot(bench, item, omens) !== null, 'No slot it may use: every mod on that side is fractured.')
    }
    case 'mark':
    case 'blood': {
      if (item.rarity === 'normal') return { ok: false, reason: 'Needs an item with mods.' }
      if (item.mods.some((r) => r.fractured)) return { ok: false, reason: 'Items that are already fractured cannot be Forgemarked.' }
      if (item.reforged) return { ok: false, reason: 'The item has been reforged already.' }
      if (aim.mod === undefined) {
        const any = item.mods.some((r) => isRealMod(r) && (k !== 'blood' || slotType(bench, r) === 'Suffix'))
        return need(any, k === 'blood' ? 'Needs a suffix to replace.' : 'Needs a mod to replace.')
      }
      const target = item.mods[aim.mod]
      if (!target || !isRealMod(target)) return { ok: false, reason: 'Pick a mod to replace.' }
      if (k === 'blood' && slotType(bench, target) !== 'Suffix') return { ok: false, reason: 'Bloodvials replace only suffixes.' }
      return { ok: true }
    }
  }
  return { ok: false, reason: 'Unknown currency.' }
}

/**
 * Mods a Perfect or Corrupted Essence or an Alloy may remove so its mod fits. When the item holds
 * all the crafted modifiers it can, only one of those makes room (see ONE_CRAFTED).
 */
function essenceRemovable(bench: Bench, item: CraftItem, id: CurrencyId, omens: OmenId[], mod: PoolMod): RolledMod[] {
  let list = removable(bench, item, id, omens)
  if (craftedFull(item)) list = list.filter(isCrafted)
  const counts = affixCounts(bench, item)
  const full = (mod.type === 'Prefix' ? counts.prefixes : counts.suffixes) >= limitsOf(item, 'rare')[mod.type as Affix]
  return full ? list.filter((r) => slotType(bench, r) === mod.type) : list
}

/**
 * The side a bone desecrates and the mod it pushes out, if any. With a free slot nothing is
 * removed; on a full item POEasy removes a random mod on that side (our reading of the game).
 */
function boneSlot(bench: Bench, item: CraftItem, omens: OmenId[]): { type: Affix; remove: RolledMod | null }[] | null {
  const counts = affixCounts(bench, item)
  const sides: Affix[] = omens.includes('sinistralNecromancy') ? ['Prefix'] : omens.includes('dextralNecromancy') ? ['Suffix'] : ['Prefix', 'Suffix']
  const out: { type: Affix; remove: RolledMod | null }[] = []
  for (const s of sides) {
    const used = s === 'Prefix' ? counts.prefixes : counts.suffixes
    if (used < limitsOf(item, 'rare')[s]) out.push({ type: s, remove: null })
    else for (const r of item.mods) if (!r.fractured && !r.mark && slotType(bench, r) === s) out.push({ type: s, remove: r })
  }
  return out.length ? out : null
}

function addRandom(bench: Bench, item: CraftItem, rule: AddRule, rng: Rng, flags: Partial<RolledMod> = {}): CraftItem {
  const mod = pickWeighted(addable(bench, item, rule).map((e) => ({ item: e.mod, weight: e.weight })), rng)
  if (!mod) return item
  return { ...item, rarity: rule.rarity, mods: [...item.mods, { id: mod.id, values: rollValues(mod, rng), ...flags }] }
}

function removeRandom(bench: Bench, item: CraftItem, id: CurrencyId, omens: OmenId[], rng: Rng): CraftItem {
  const target = pickOne(removable(bench, item, id, omens), rng)
  return target ? { ...item, mods: item.mods.filter((r) => r !== target) } : item
}

/** Uses the currency (with omens) on the item. Throws when it cannot be used. */
export function apply(bench: Bench, item: CraftItem, id: CurrencyId, omens: OmenId[], rng: Rng, aim: Aim = {}): CraftItem {
  const check = canApply(bench, item, id, omens, aim)
  if (!check.ok) throw new Error(check.reason)
  return applyChecked(bench, item, id, omens, rng, aim)
}

/** `apply` for callers that already know `canApply` passes (the simulator checks once per step). */
export function applyChecked(bench: Bench, item: CraftItem, id: CurrencyId, omens: OmenId[], rng: Rng, aim: Aim = {}): CraftItem {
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
      return { ...item, mods: item.mods.map((r) => (r.fractured || !isRealMod(r) ? r : { ...r, values: rollValues(modOf(bench, r)!, rng) })) }
    case 'fracture': {
      const target = pickOne(item.mods.filter(isRealMod), rng)!
      return { ...item, mods: item.mods.map((r) => (r === target ? { ...r, fractured: true } : r)) }
    }
    case 'vaal':
      return vaal(bench, item, rng)
    case 'essence': {
      const { essence, mod } = essenceFor(bench, id)!
      if (essence.type === 'Abyss') {
        const target = pickOne(removable(bench, item, id, omens), rng)!
        return { ...item, mods: item.mods.map((r) => (r === target ? { id: '', values: [], mark: { kind: 'abyss', type: slotType(bench, r) } } : r)) }
      }
      const m = mod!
      const added: RolledMod = { id: m.id, values: rollValues(m, rng), essence: true }
      // The Essence of the Breach's quality modifier comes fractured.
      if (essence.type === 'Breach') added.fractured = true
      if (!isReplacingEssence(essence)) return { ...item, rarity: 'rare', mods: [...item.mods, added] }
      const target = pickOne(essenceRemovable(bench, item, id, omens, m), rng)!
      return { ...item, mods: [...item.mods.filter((r) => r !== target), added] }
    }
    case 'alloy': {
      const mod = alloyMod(bench, id)!
      const target = pickOne(essenceRemovable(bench, item, id, omens, mod), rng)!
      return { ...item, mods: [...item.mods.filter((r) => r !== target), { id: mod.id, values: rollValues(mod, rng), alloy: true }] }
    }
    case 'flux': {
      const { slot, into } = pickOne(fluxTargets(bench, item, id), rng)!
      return { ...item, mods: item.mods.map((r) => (r === slot ? { ...r, id: into.id, values: rollValues(into, rng) } : r)) }
    }
    case 'rune': {
      const runes = item.runes ?? []
      const out = runes.length < runeSockets(bench.base, item.sockets) ? undefined : replaceableRune(item)
      return { ...item, runes: [...runes.filter((r) => r !== out), id] }
    }
    case 'bone':
      return desecrate(bench, item, id, omens, rng)
    case 'mark':
    case 'blood': {
      const index = aim.mod ?? item.mods.findIndex((r) => isRealMod(r) && (k !== 'blood' || slotType(bench, r) === 'Suffix'))
      const target = item.mods[index]
      const kind: MarkKind = k === 'blood' ? 'blood' : (MARK_KIND[id] ?? 'forge')
      const mark: Mark = { kind, type: slotType(bench, target), replaced: { id: target.id, values: target.values }, vial: VIAL[id] }
      return { ...item, mods: item.mods.map((r, i) => (i === index ? { id: '', values: [], mark } : r)) }
    }
  }
  return item
}

function vaal(bench: Bench, item: CraftItem, rng: Rng): CraftItem {
  const corrupted = { ...item, corrupted: true }
  const outcome = Math.floor(rng() * 4)
  if (outcome === 1) {
    const options = [...bench.byId.values()].filter((m) => m.pool === 'corrupted' && m.level <= item.itemLevel)
    const mod = pickWeighted(options.map((m) => ({ item: m, weight: spawnWeight(m, bench.base) })), rng)
    if (mod) return { ...corrupted, enchant: { id: mod.id, values: rollValues(mod, rng) } }
  }
  if (outcome === 2)
    return { ...corrupted, mods: item.mods.map((r) => (r.fractured || !isRealMod(r) ? r : { ...r, values: rollValues(modOf(bench, r)!, rng) })) }
  if (outcome === 3) return { ...corrupted, sockets: (item.sockets ?? 0) + 1 }
  return corrupted
}

function desecrate(bench: Bench, item: CraftItem, id: CurrencyId, omens: OmenId[], rng: Rng): CraftItem {
  const minLevel = STATIC.get(id)?.minLevel
  const maxLevel = id.startsWith('gnawed') ? 64 : undefined
  const lord = lordOf(omens)
  const altered = id === 'alteredCollarbone' || undefined
  const hidden = (type: Affix): RolledMod => ({ id: '', values: [], unrevealed: { type, minLevel, maxLevel, lord, altered } })
  if (omens.includes('putrefaction')) {
    const kept = item.mods.filter((r) => r.fractured)
    const counts = { Prefix: 0, Suffix: 0 }
    for (const r of kept) counts[slotType(bench, r)]++
    const added: RolledMod[] = []
    for (const s of ['Prefix', 'Suffix'] as const) for (let i = counts[s]; i < limitsOf(item, 'rare')[s]; i++) added.push(hidden(s))
    return { ...item, corrupted: true, mods: [...kept, ...added] }
  }
  // Essence of the Abyss: the next desecration replaces the Mark.
  const markAt = item.mods.findIndex((r) => r.mark?.kind === 'abyss')
  if (markAt >= 0) return { ...item, mods: item.mods.map((r, i) => (i === markAt ? hidden(r.mark!.type) : r)) }
  const choice = pickOne(boneSlot(bench, item, omens)!, rng)!
  const mods = choice.remove ? item.mods.filter((r) => r !== choice.remove) : item.mods
  return { ...item, mods: [...mods, hidden(choice.type)] }
}

/* ------------------------------------------------- Well of Souls (reveal) */

const LORD_TAG: Record<Lord, string> = { amanamu: 'amanamu_mod', kurgal: 'kurgal_mod', ulaman: 'ulaman_mod' }

/** Rolls the three choices for an unrevealed mod; one is an Abyss-only mod when the item allows. */
export function revealChoices(bench: Bench, item: CraftItem, index: number, rng: Rng): CraftItem {
  const slot = item.mods[index]
  const u = slot?.unrevealed
  if (!u) return item
  const rest = { ...item, mods: item.mods.filter((_, i) => i !== index) }
  const rule: AddRule = { rarity: 'rare', only: u.type, minLevel: u.minLevel, maxLevel: u.maxLevel, anySlot: true }
  let exclusive = addable(bench, rest, rule, u.altered ? [...bench.desecrated, ...bench.otherworldly] : bench.desecrated)
  if (u.lord) exclusive = exclusive.filter((e) => e.mod.tags.includes(LORD_TAG[u.lord!]))
  const normal = addable(bench, rest, rule)
  const options: Rolled[] = []
  const used = new Set<string>()
  const take = (mod: PoolMod | null): void => {
    if (!mod || used.has(mod.group)) return
    used.add(mod.group)
    options.push({ id: mod.id, values: rollValues(mod, rng) })
  }
  // At least one Abyss-only mod from item level 65 (the wiki's reading), or always with a lord omen.
  if (exclusive.length && (item.itemLevel >= 65 || u.lord)) take(pickOne(exclusive, rng)?.mod ?? null)
  // The rest: ordinary mods at their usual weights, Abyss-only mods at a typical weight.
  const typical = normal.length ? normal.map((e) => e.weight).sort((a, b) => a - b)[Math.floor(normal.length / 2)] : 1
  const mixed = [...normal.map((e) => ({ item: e.mod, weight: e.weight })), ...exclusive.map((e) => ({ item: e.mod, weight: typical }))]
  for (let guard = 0; options.length < 3 && guard < 40; guard++) {
    const left = mixed.filter((e) => !used.has(e.item.group))
    if (!left.length) break
    take(pickWeighted(left, rng))
  }
  return { ...item, mods: item.mods.map((r, i) => (i === index ? { ...r, unrevealed: { ...u, options } } : r)) }
}

/** Opens the Well of Souls on a slot: rolls choices the first time (Abyssal Echoes gives a reroll). */
export function startReveal(bench: Bench, item: CraftItem, index: number, omens: OmenId[], rng: Rng): CraftItem {
  const u = item.mods[index]?.unrevealed
  if (!u || u.options) return item
  const withRerolls = { ...item, mods: item.mods.map((r, i) => (i === index ? { ...r, unrevealed: { ...u, rerolls: omens.includes('abyssalEchoes') ? 1 : 0 } } : r)) }
  return revealChoices(bench, withRerolls, index, rng)
}

export function rerollReveal(bench: Bench, item: CraftItem, index: number, rng: Rng): CraftItem {
  const u = item.mods[index]?.unrevealed
  if (!u?.options || !u.rerolls) return item
  const spent = { ...item, mods: item.mods.map((r, i) => (i === index ? { ...r, unrevealed: { ...u, rerolls: u.rerolls! - 1 } } : r)) }
  return revealChoices(bench, spent, index, rng)
}

export function chooseReveal(item: CraftItem, index: number, option: number): CraftItem {
  const pick = item.mods[index]?.unrevealed?.options?.[option]
  if (!pick) return item
  return { ...item, mods: item.mods.map((r, i) => (i === index ? { id: pick.id, values: pick.values, desecrated: true } : r)) }
}

/* -------------------------------------------------------- Reforging Bench */

export function canReforge(item: CraftItem): Check {
  if (item.corrupted) return { ok: false, reason: 'Corrupted items cannot be changed.' }
  if (item.reforged) return { ok: false, reason: 'An item can be reforged only once.' }
  if (!item.mods.some((r) => r.mark && r.mark.kind !== 'abyss')) return { ok: false, reason: 'Needs a Forgemark or Bloodmark.' }
  return { ok: true }
}

/** Turns every Forgemark and Bloodmark into a fractured mod, as the Reforging Bench does. */
export function reforge(bench: Bench, item: CraftItem, rng: Rng): CraftItem {
  if (!canReforge(item).ok) return item
  let next: CraftItem = { ...item, reforged: true }
  for (let i = 0; i < next.mods.length; i++) {
    const r = next.mods[i]
    const mark = r.mark
    if (!mark || mark.kind === 'abyss') continue
    const others = { ...next, mods: next.mods.filter((_, j) => j !== i) }
    let made: RolledMod | null = null
    if (mark.kind === 'upgrade' && mark.replaced) {
      // One tier up when there is one, ignoring the item level; the mod stays otherwise.
      const old = bench.byId.get(mark.replaced.id)
      const better = old && rollable(bench, item).find((m) => m.family === old.family && m.tier === old.tier - 1)
      const mod = better ?? old
      if (mod) made = { id: mod.id, values: better ? rollValues(mod, rng) : mark.replaced.values }
    } else if (mark.kind === 'blood') {
      const vialTag = mark.vial ? VIAL_TAG[mark.vial] : ''
      const options = [...bench.byId.values()].filter(
        (m) => m.pool === 'bloodmark' && m.type === 'Suffix' && m.tags.some((t) => t.includes(vialTag)) && !others.mods.some((o) => modOf(bench, o)?.group === m.group)
      )
      const mod = pickOne(options, rng)
      if (mod) made = { id: mod.id, values: rollValues(mod, rng) }
    } else {
      const minLevel = mark.kind === 'greater' ? 35 : mark.kind === 'perfect' ? 50 : undefined
      const mod = pickWeighted(
        addable(bench, others, { rarity: 'rare', only: mark.type, minLevel, anySlot: true }).map((e) => ({ item: e.mod, weight: e.weight })),
        rng
      )
      if (mod) made = { id: mod.id, values: rollValues(mod, rng) }
    }
    const slot: RolledMod = made ? { ...made, fractured: true, reforged: true } : mark.replaced ? { ...mark.replaced, fractured: true, reforged: true } : r
    next = { ...next, mods: next.mods.map((x, j) => (j === i ? slot : x)) }
  }
  return next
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
 * Exaltation add more than one mod; the chance shown is for the first one. Essences add their
 * mod for certain.
 */
export function nextModOdds(bench: Bench, item: CraftItem, id: CurrencyId, omens: OmenId[] = []): ModOdds[] {
  if (!canApply(bench, item, id, omens).ok) return []
  const k = kindOf(id)
  if (k === 'essence') {
    const mod = essenceFor(bench, id)?.mod
    return mod ? [{ mod, chance: 1 }] : []
  }
  if (k === 'alloy') return [{ mod: alloyMod(bench, id)!, chance: 1 }]
  if (k === 'flux') {
    const list = fluxTargets(bench, item, id)
    return list.map((t) => ({ mod: t.into, chance: 1 / list.length }))
  }
  if (!['transmute', 'augment', 'regal', 'alchemy', 'exalt', 'chaos'].includes(k)) return []
  const starts: CraftItem[] =
    k === 'chaos'
      ? removable(bench, item, id, omens).map((r) => ({ ...item, mods: item.mods.filter((x) => x !== r) }))
      : k === 'transmute' || k === 'alchemy'
        ? [{ ...item, mods: [] }]
        : [item]
  const rarity: Rarity = k === 'transmute' || k === 'augment' ? 'magic' : 'rare'
  const chances = new Map<string, ModOdds>()
  for (const start of starts) {
    const rule: AddRule =
      k === 'alchemy'
        ? { rarity, only: omens.includes('sinistralAlchemy') ? 'Prefix' : omens.includes('dextralAlchemy') ? 'Suffix' : undefined }
        : ruleFor(id, omens, rarity)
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

/* ------------------------------------------------ what is about to change */

export interface Upcoming {
  /** What happens to the marked mods. */
  verb: 'replace' | 'remove' | 'reroll' | 'transform' | 'fracture'
  /** Places in `item.mods` of the mods it can happen to, each as likely as the next. */
  mods: number[]
  /** How many of them it happens to. */
  count: number
  /** It may also find a free slot and leave them all alone. */
  maybe?: boolean
}

/**
 * The mods on the item the next use of the currency can change, as the game marks them: with an
 * Omen of Whittling, every mod sharing the lowest level. The same lists decide what `apply` does.
 */
export function upcoming(bench: Bench, item: CraftItem, id: CurrencyId, omens: OmenId[] = []): Upcoming | null {
  if (!canApply(bench, item, id, omens).ok) return null
  const mark = (verb: Upcoming['verb'], list: RolledMod[], count = 1, maybe?: boolean): Upcoming | null =>
    list.length ? { verb, mods: list.map((r) => item.mods.indexOf(r)), count: Math.min(count, list.length), maybe } : null
  switch (kindOf(id)) {
    case 'alchemy':
      return mark('replace', item.mods, item.mods.length)
    case 'chaos':
      return mark('replace', removable(bench, item, id, omens))
    case 'annul':
      return mark('remove', removable(bench, item, id, omens), omens.includes('greaterAnnulment') ? 2 : 1)
    case 'divine': {
      const list = item.mods.filter((r) => !r.fractured && isRealMod(r) && rangesOf(modOf(bench, r)!).length)
      return mark('reroll', list, list.length)
    }
    case 'fracture':
      return mark('fracture', item.mods.filter(isRealMod))
    case 'essence': {
      const { essence, mod } = essenceFor(bench, id)!
      if (essence.type === 'Abyss') return mark('replace', removable(bench, item, id, omens))
      return isReplacingEssence(essence) ? mark('replace', essenceRemovable(bench, item, id, omens, mod!)) : null
    }
    case 'alloy':
      return mark('replace', essenceRemovable(bench, item, id, omens, alloyMod(bench, id)!))
    case 'flux':
      return mark('transform', fluxTargets(bench, item, id).map((t) => t.slot))
    case 'bone': {
      if (omens.includes('putrefaction')) {
        const list = item.mods.filter((r) => !r.fractured)
        return mark('replace', list, list.length)
      }
      const abyss = item.mods.filter((r) => r.mark?.kind === 'abyss')
      if (abyss.length) return mark('replace', abyss.slice(0, 1))
      const slots = boneSlot(bench, item, omens) ?? []
      return mark('replace', slots.flatMap((s) => (s.remove ? [s.remove] : [])), 1, slots.some((s) => !s.remove))
    }
  }
  return null
}

/* ---------------------------------------------------------------- naming */

export function newItem(base: CraftBase, itemLevel: number): CraftItem {
  return { baseId: base.id, itemLevel, rarity: 'normal', mods: [] }
}

/** Magic items are named "Prefix Base of Suffix", like the game does. */
export function itemName(bench: Bench, item: CraftItem): string {
  if (item.rarity !== 'magic') return bench.base.name
  const mods = item.mods.map((r) => modOf(bench, r))
  const pre = mods.find((m) => m?.type === 'Prefix')
  const suf = mods.find((m) => m?.type === 'Suffix')
  return [pre?.affix, bench.base.name, suf?.affix].filter(Boolean).join(' ')
}

/* ------------------------------------------------------------ item text */

/** A range "(20-30)" as one number, the middle of it, for lines nothing has rolled. */
const middleOfRanges = (line: string): string =>
  line.replace(RANGE, (_, a: string, b: string) => {
    const decimals = Math.max((a.split('.')[1] ?? '').length, (b.split('.')[1] ?? '').length)
    const mid = (Number(a) + Number(b)) / 2
    return decimals ? mid.toFixed(decimals) : String(Math.round(mid))
  })

/**
 * The item as the game writes it when copied (Ctrl+C), so Path of Building can read it, e.g. to
 * try it on a build. Base implicits, which crafting never rolls, take the middle of their range.
 * Marks and bones still waiting at the Well of Souls are not mods yet and are left out.
 */
export function itemGameText(bench: Bench, item: CraftItem, title = 'Crafted Item'): string {
  const base = bench.base
  const rarity = item.rarity === 'rare' ? 'Rare' : item.rarity === 'magic' ? 'Magic' : 'Normal'
  const head = item.rarity === 'rare' ? [title, base.name] : [itemName(bench, item)]
  const sections: string[][] = [[`Rarity: ${rarity}`, ...head], [`Item Level: ${item.itemLevel}`]]

  const skills = base.implicits.filter((l) => l.startsWith('Grants Skill:'))
  if (skills.length) sections.push(skills.map(middleOfRanges))
  const implicits: string[] = []
  const enchant = item.enchant?.id ? bench.byId.get(item.enchant.id) : undefined
  if (enchant) implicits.push(...modText(enchant, item.enchant!.values).map((l) => `${middleOfRanges(l)} (enchant)`))
  implicits.push(...base.implicits.filter((l) => !l.startsWith('Grants Skill:')).map((l) => `${middleOfRanges(l)} (implicit)`))
  implicits.unshift(...(item.runes ?? []).flatMap((id) => (RUNE.has(id) ? [`${RUNE.get(id)!.line} (rune)`] : [])))
  if (implicits.length) sections.push(implicits)

  const explicits: string[] = []
  for (const r of item.mods) {
    const mod = isRealMod(r) ? modOf(bench, r) : undefined
    if (!mod) continue
    const flag = r.fractured ? ' (fractured)' : r.desecrated ? ' (desecrated)' : isCrafted(r) ? ' (crafted)' : ''
    explicits.push(...modText(mod, r.values).map((l) => middleOfRanges(l) + flag))
  }
  if (explicits.length) sections.push(explicits)
  if (item.corrupted) sections.push(['Corrupted'])
  return sections.map((s) => s.join('\n')).join('\n--------\n')
}
