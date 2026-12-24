/**
 * Goals and costs for the crafting bench: which mods the player wants, whether the item can still
 * get them, and what a few common ways of crafting cost on average (simulated many times with the
 * rules in craft.ts, so it carries the same weight estimate).
 */
import {
  type Bench,
  type CraftItem,
  type CurrencyId,
  type OmenId,
  type PoolMod,
  type Rng,
  OMENS,
  applyChecked,
  modOf,
  slotType,
  canApply,
  currencyInfo,
  limitsOf,
  newItem,
  nextModOdds
} from './craft'
import { runeSockets } from './craftExpedition'

/** A wanted mod: any tier of the family from 1 up to `maxTier` counts. */
export interface Target {
  family: string
  maxTier: number
}

export type StrategyId = 'chaos' | 'exaltAnnul' | 'restart'
export type Grade = 1 | 2 | 3

export interface SimOptions {
  /** Normal, Greater or Perfect orbs where a currency has grades. */
  grade: Grade
  /** Use side omens (Sinistral / Dextral) where they keep the hits safe or aim the next mod. */
  omens: boolean
}

export const STRATEGIES: { id: StrategyId; name: string; does: string }[] = [
  {
    id: 'exaltAnnul',
    name: 'Exalt and annul',
    does: 'Make it rare, add mods with Exalted Orbs, and use an Orb of Annulment when a mod is in the way.'
  },
  {
    id: 'restart',
    name: 'Build up, start again on a miss',
    does: 'Transmute, augment, regal and exalt; take a new base whenever the wanted mods no longer fit.'
  },
  {
    id: 'chaos',
    name: 'Chaos Orb spam',
    does: 'Orb of Alchemy if the item is not rare, then Chaos Orbs until it has everything.'
  }
]

/* ---------------------------------------------------------------- goals */

export type Targets = Map<string, number>

const hitBy = (targets: Targets, mod: PoolMod | undefined): boolean =>
  !!mod && (targets.get(mod.family) ?? 0) >= mod.tier

export function isHit(bench: Bench, targets: Targets, modId: string): boolean {
  return !!modId && hitBy(targets, bench.byId.get(modId))
}

/** Mods a goal can ask for: what ordinary currency rolls, with or without an Expedition rune. */
export const wantable = (bench: Bench): PoolMod[] => (bench.runeMods.length ? [...bench.pool, ...bench.runeMods] : bench.pool)

/** Families the item still lacks (at a good enough tier). */
export function unmet(bench: Bench, item: CraftItem, targets: Targets): PoolMod[] {
  const have = new Set(item.mods.map((r) => modOf(bench, r)).filter((m) => hitBy(targets, m)).map((m) => m!.family))
  const out: PoolMod[] = []
  for (const family of targets.keys()) {
    if (have.has(family)) continue
    const any = wantable(bench).find((m) => m.family === family)
    if (any) out.push(any)
  }
  return out
}

export const meets = (bench: Bench, item: CraftItem, targets: Targets): boolean =>
  targets.size > 0 && unmet(bench, item, targets).length === 0

/**
 * Whether the missing mods still fit: a free prefix or suffix for each, and no other mod of the
 * same group on the item. With `keepRemovable` false, mods that currency can remove (anything not
 * fractured and not wanted) are treated as gone, which tells whether the goal is reachable at all.
 */
export function stillPossible(bench: Bench, item: CraftItem, targets: Targets, keepRemovable = true): boolean {
  const staying = item.mods.filter((r) => keepRemovable || r.fractured || r.mark || isHit(bench, targets, r.id))
  const missing = unmet(bench, { ...item, mods: staying }, targets)
  const groups = new Set(staying.map((r) => modOf(bench, r)?.group))
  if (missing.some((m) => groups.has(m.group))) return false
  const used = { Prefix: 0, Suffix: 0 }
  for (const r of staying) used[slotType(bench, r)]++
  const need = { Prefix: 0, Suffix: 0 }
  for (const m of missing) need[m.type as 'Prefix' | 'Suffix']++
  const limit = limitsOf(item, 'rare')
  return need.Prefix <= limit.Prefix - used.Prefix && need.Suffix <= limit.Suffix - used.Suffix
}

/** Reasons the goal cannot be reached on this item, in words the player can act on. */
export function targetProblems(bench: Bench, item: CraftItem, targets: Targets): string[] {
  const out: string[] = []
  const picked = [...targets].map(([family, maxTier]) => ({ maxTier, tiers: wantable(bench).filter((m) => m.family === family) }))
  const side = { Prefix: 0, Suffix: 0 }
  const groups = new Map<string, number>()
  for (const { maxTier, tiers } of picked) {
    if (!tiers.length) continue
    side[tiers[0].type as 'Prefix' | 'Suffix']++
    groups.set(tiers[0].group, (groups.get(tiers[0].group) ?? 0) + 1)
    const ok = tiers.filter((m) => m.tier <= maxTier)
    if (ok.every((m) => m.level > item.itemLevel)) {
      const lowest = Math.min(...ok.map((m) => m.level))
      out.push(`${hashed(tiers[0])} at tier ${maxTier} or better needs item level ${lowest}.`)
    }
  }
  const limit = limitsOf(item, 'rare')
  if (side.Prefix > limit.Prefix) out.push('More than three wanted prefixes: an item holds three.')
  if (side.Suffix > limit.Suffix)
    out.push(limit.Suffix === 4 ? 'More than four wanted suffixes: this item holds four.' : "More than three wanted suffixes: an item holds three (four with Serle's Triumph).")
  const lacking = [...new Set(picked.flatMap((p) => p.tiers[0]?.rune ?? []))].filter((r) => !item.runes?.includes(r))
  if (lacking.length > runeSockets(bench.base, item.sockets) - (item.runes?.length ?? 0))
    out.push('The runes these mods need do not all fit in the sockets.')
  if ([...groups.values()].some((n) => n > 1)) out.push('Two wanted mods are of the same group and cannot both be on an item.')
  if (!out.length && !stillPossible(bench, item, targets, false))
    out.push('A fractured mod is in the way: start again on a new base to reach this goal.')
  return out
}

export const hashed = (m: PoolMod): string =>
  m.lines.join(', ').replace(/\((-?[\d.]+)-(-?[\d.]+)\)/g, '#').replace(/\d+(\.\d+)?/g, '#')

/** Chance that the next use of the currency adds a wanted mod. */
export function nextHitChance(bench: Bench, item: CraftItem, id: CurrencyId, omens: OmenId[], targets: Targets): number {
  const missing = new Set(unmet(bench, item, targets).map((m) => m.family))
  return nextModOdds(bench, item, id, omens)
    .filter((o) => missing.has(o.mod.family) && hitBy(targets, o.mod))
    .reduce((s, o) => s + o.chance, 0)
}

/* ----------------------------------------------------------- strategies */

export type Move = { currency: CurrencyId; omens: OmenId[] } | { currency: 'base'; omens: [] }

const graded = (kind: 'transmute' | 'augment' | 'regal' | 'exalt' | 'chaos', grade: Grade): CurrencyId =>
  (grade === 1 ? kind : `${kind}${grade}`) as CurrencyId

/** The side ('Prefix' / 'Suffix') holding mods a removal may take but no wanted mod, if only one does. */
function safeSide(bench: Bench, item: CraftItem, targets: Targets): 'Prefix' | 'Suffix' | null {
  const sides = { Prefix: { junk: 0, hit: 0 }, Suffix: { junk: 0, hit: 0 } }
  for (const r of item.mods) {
    if (r.fractured || r.mark) continue
    const type = slotType(bench, r)
    if (hitBy(targets, modOf(bench, r))) sides[type].hit++
    else sides[type].junk++
  }
  const ok = (['Prefix', 'Suffix'] as const).filter((s) => sides[s].junk > 0 && sides[s].hit === 0)
  return ok.length === 1 ? ok[0] : null
}

/** What the strategy does next, or 'done' / 'stuck'. */
export function nextMove(
  bench: Bench,
  item: CraftItem,
  targets: Targets,
  strategy: StrategyId,
  opts: SimOptions
): Move | 'done' | 'stuck' {
  if (meets(bench, item, targets)) return 'done'
  const can = (m: Move): Move | 'stuck' =>
    m.currency === 'base' || canApply(bench, item, m.currency, m.omens).ok ? m : 'stuck'
  const missing = unmet(bench, item, targets)
  // A wanted mod only a rune opens: the rune goes in first.
  const rune = missing.find((m) => m.rune && !item.runes?.includes(m.rune))?.rune
  if (rune) return can({ currency: rune, omens: [] })
  const oneSide = missing.length && missing.every((m) => m.type === missing[0].type) ? missing[0].type : null

  const { Prefix, Suffix } = limitsOf(item, 'rare')
  const full = Prefix + Suffix

  switch (strategy) {
    case 'chaos': {
      if (item.rarity !== 'rare') return can({ currency: 'alchemy', omens: [] })
      const omens: OmenId[] = []
      if (opts.omens) {
        const s = safeSide(bench, item, targets)
        if (s) omens.push(s === 'Prefix' ? 'sinistralErasure' : 'dextralErasure')
      }
      return can({ currency: graded('chaos', opts.grade), omens })
    }
    case 'exaltAnnul': {
      if (item.rarity === 'normal') return can({ currency: graded('transmute', opts.grade), omens: [] })
      if (item.rarity === 'magic')
        return can({ currency: item.mods.length < 2 ? graded('augment', opts.grade) : graded('regal', opts.grade), omens: [] })
      if (item.mods.length >= full || !stillPossible(bench, item, targets)) {
        const omens: OmenId[] = []
        if (opts.omens) {
          const s = safeSide(bench, item, targets)
          if (s) omens.push(s === 'Prefix' ? 'sinistralAnnulment' : 'dextralAnnulment')
        }
        return can({ currency: 'annul', omens })
      }
      const omens: OmenId[] = []
      if (opts.omens && oneSide) omens.push(oneSide === 'Prefix' ? 'sinistralExaltation' : 'dextralExaltation')
      const exalt: Move = { currency: graded('exalt', opts.grade), omens }
      if (canApply(bench, item, exalt.currency, omens).ok) return exalt
      return can({ currency: 'annul', omens: [] })
    }
    case 'restart': {
      const fresh: Move = { currency: 'base', omens: [] }
      if (!stillPossible(bench, item, targets) || (item.rarity === 'rare' && item.mods.length >= full)) {
        // What this item has room for only thanks to a rune, a new base would not.
        return stillPossible(bench, newItem(bench.base, item.itemLevel), targets) ? fresh : 'stuck'
      }
      const pick: CurrencyId =
        item.rarity === 'normal'
          ? graded('transmute', opts.grade)
          : item.rarity === 'magic'
            ? item.mods.length < 2
              ? graded('augment', opts.grade)
              : graded('regal', opts.grade)
            : graded('exalt', opts.grade)
      return canApply(bench, item, pick, []).ok ? { currency: pick, omens: [] } : fresh
    }
  }
}

export function makeMove(bench: Bench, item: CraftItem, move: Move, rng: Rng): CraftItem {
  if (move.currency === 'base') return newItem(bench.base, item.itemLevel)
  // nextMove only returns moves that pass canApply.
  return applyChecked(bench, item, move.currency, move.omens, rng)
}

/* ------------------------------------------------------------ the sim */

export interface StrategyStats {
  strategy: StrategyId
  runs: number
  done: number
  /** Runs that hit the use limit, and runs where nothing could be used. */
  capped: number
  stuck: number
  /** Total uses over finished runs, by currency / omen name ("New base" for restarts). */
  uses: Map<string, number>
  /** Cost of each finished run in divine orbs (priced items only), sorted when read. */
  costs: number[]
}

export const NEW_BASE = 'New base'

export function moveNames(move: Move): string[] {
  if (move.currency === 'base') return [NEW_BASE]
  return [currencyInfo(move.currency).ninja, ...move.omens.map((o) => OMENS[o].name)]
}

/**
 * Runs the strategies many times from the item, a slice at a time so the page stays responsive.
 * `price` gives the divine value of a currency or omen by name (null when poe.ninja has none).
 */
export class Simulation {
  readonly stats: StrategyStats[]
  private turn = 0

  constructor(
    private readonly bench: Bench,
    private readonly start: CraftItem,
    private readonly targets: Targets,
    private readonly opts: SimOptions,
    private readonly price: (name: string) => number | null,
    private readonly rng: Rng,
    readonly maxRuns = 500,
    readonly maxUses = 10000,
    strategies: StrategyId[] = STRATEGIES.map((s) => s.id)
  ) {
    this.stats = strategies.map((strategy) => ({ strategy, runs: 0, done: 0, capped: 0, stuck: 0, uses: new Map(), costs: [] }))
  }

  get finished(): boolean {
    return this.stats.every((s) => s.runs >= this.maxRuns)
  }

  /** Runs until `budgetMs` has passed (at least one run). Returns true when every strategy is done. */
  step(budgetMs: number, now: () => number = () => performance.now()): boolean {
    const until = now() + budgetMs
    do {
      const open = this.stats.filter((s) => s.runs < this.maxRuns)
      if (!open.length) return true
      this.runOnce(open[this.turn++ % open.length])
    } while (now() < until)
    return this.finished
  }

  private runOnce(s: StrategyStats): void {
    let item = this.start
    const used = new Map<string, number>()
    let result: 'done' | 'stuck' | 'capped' = 'capped'
    for (let n = 0; n < this.maxUses; n++) {
      const move = nextMove(this.bench, item, this.targets, s.strategy, this.opts)
      if (move === 'done' || move === 'stuck') {
        result = move
        break
      }
      item = makeMove(this.bench, item, move, this.rng)
      for (const name of moveNames(move)) used.set(name, (used.get(name) ?? 0) + 1)
    }
    s.runs++
    if (result !== 'done') {
      s[result]++
      return
    }
    s.done++
    let cost = 0
    for (const [name, n] of used) {
      s.uses.set(name, (s.uses.get(name) ?? 0) + n)
      cost += (this.price(name) ?? 0) * n
    }
    s.costs.push(cost)
  }
}

/** Cost at a share of finished runs (0.5 = half the runs cost this or less). */
export function percentile(costs: number[], share: number): number | null {
  if (!costs.length) return null
  const sorted = [...costs].sort((a, b) => a - b)
  return sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))]
}
