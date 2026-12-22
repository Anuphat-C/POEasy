import { describe, expect, it } from 'vitest'
import {
  type CraftData,
  type CraftItem,
  type CraftMod,
  addable,
  apply,
  canApply,
  makeBench,
  modText,
  nextModOdds,
  newItem,
  poolFor,
  rollValues,
  seededRng,
  spawnWeight
} from '../src/shared/craft'

const mod = (id: string, type: 'Prefix' | 'Suffix', group: string, level: number, line: string, keys = ['ring', 'default'], vals = [1, 0], tags: string[] = []): CraftMod => ({
  id, type, affix: id, lines: [line], level, group, statOrder: [group.length], weightKey: keys, weightVal: vals, tags
})

const DATA: CraftData = {
  pobVersion: 'test',
  bases: [
    { id: 'ring', name: 'Test Ring', type: 'Ring', tags: ['default', 'ring', 'genesis_tree_caster'], level: 1, implicits: [] },
    { id: 'belt', name: 'Test Belt', type: 'Belt', tags: ['default', 'belt'], level: 1, implicits: [] }
  ],
  mods: [
    mod('Life1', 'Prefix', 'Life', 1, '+(10-19) to maximum Life', undefined, undefined, ['life']),
    mod('Life2', 'Prefix', 'Life', 40, '+(20-29) to maximum Life', undefined, undefined, ['life']),
    mod('Life3', 'Prefix', 'Life', 75, '+(30-39) to maximum Life', undefined, undefined, ['life']),
    mod('Mana1', 'Prefix', 'Mana', 1, '+(10-19) to maximum Mana', undefined, undefined, ['mana']),
    mod('Flat1', 'Prefix', 'Flat', 1, 'Adds (1-2) to (3-4) Physical Damage to Attacks'),
    mod('Fire1', 'Suffix', 'Fire', 1, '+(6-10)% to Fire Resistance', undefined, undefined, ['elemental']),
    mod('Fire2', 'Suffix', 'Fire', 60, '+(11-15)% to Fire Resistance', undefined, undefined, ['elemental']),
    mod('Cold1', 'Suffix', 'Cold', 1, '+(6-10)% to Cold Resistance', undefined, undefined, ['elemental']),
    mod('Str1', 'Suffix', 'Str', 1, '+(5-8) to Strength'),
    mod('Regen1', 'Suffix', 'Regen', 1, '(1.1-2.5) Life Regeneration per second', undefined, undefined, ['life']),
    // Reaches rings only through a Genesis Tree tag: never rolls from currency.
    mod('Spell1', 'Prefix', 'Spell', 1, '(6-9)% increased Spell Damage', ['belt', 'genesis_tree_caster', 'default'], [1, 1, 0])
  ]
}
const ring = DATA.bases[0]
const bench = makeBench(DATA, ring)
const item = (over: Partial<CraftItem>): CraftItem => ({ ...newItem(ring, 80), ...over })
const rolled = (...ids: string[]): CraftItem['mods'] => ids.map((id) => ({ id, values: [1] }))

describe('mod pool', () => {
  it('follows spawn tags and skips Genesis Tree tags', () => {
    expect(spawnWeight(DATA.mods[10], ring)).toBe(0)
    expect(spawnWeight(DATA.mods[10], DATA.bases[1])).toBe(1)
    expect(poolFor(DATA, ring).map((m) => m.id)).not.toContain('Spell1')
  })
  it('numbers tiers from the best', () => {
    const life = bench.pool.filter((m) => m.group === 'Life').sort((a, b) => a.tier - b.tier)
    expect(life.map((m) => [m.id, m.tier, m.tiers])).toEqual([['Life3', 1, 3], ['Life2', 2, 3], ['Life1', 3, 3]])
  })
  it('rolls and writes values, decimals included', () => {
    const rng = seededRng(1)
    for (let i = 0; i < 50; i++) {
      const [lo, hi] = rollValues(DATA.mods[4], rng)
      expect(lo).toBeGreaterThanOrEqual(1)
      expect(hi).toBeLessThanOrEqual(4)
      const [regen] = rollValues(DATA.mods[9], rng)
      expect(Math.round(regen * 10)).toBe(regen * 10)
    }
    expect(modText(DATA.mods[4], [2, 3])).toEqual(['Adds 2 to 3 Physical Damage to Attacks'])
  })
})

describe('adding mods', () => {
  it('respects item level, groups and free slots', () => {
    const low = { ...item({ rarity: 'rare', mods: rolled('Mana1') }), itemLevel: 50 }
    const ids = addable(bench, low, { rarity: 'rare' }).map((e) => e.mod.id)
    expect(ids).not.toContain('Life3')
    expect(ids).not.toContain('Mana1')
    expect(ids).toContain('Life2')
    const magicFull = item({ rarity: 'magic', mods: rolled('Life1') })
    expect(addable(bench, magicFull, { rarity: 'magic' }).every((e) => e.mod.type === 'Suffix')).toBe(true)
  })
  it('applies the minimum modifier level, keeping kinds that would vanish', () => {
    const ids = addable(bench, item({ rarity: 'rare' }), { rarity: 'rare', minLevel: 50 }).map((e) => e.mod.id).sort()
    // Life keeps only tiers at 50+, Fire keeps its level 60 tier, low-only kinds keep their best tier.
    expect(ids).toEqual(['Cold1', 'Fire2', 'Flat1', 'Life3', 'Mana1', 'Regen1', 'Str1'])
  })
  it('homogenising omens only add mods that share a tag', () => {
    const it2 = item({ rarity: 'rare', mods: rolled('Fire1') })
    const ids = addable(bench, it2, { rarity: 'rare', sameType: true }).map((e) => e.mod.id)
    expect(ids).toEqual(['Cold1'])
  })
})

describe('currencies', () => {
  const rng = seededRng(7)
  it('takes an item from normal to rare', () => {
    let it2 = newItem(ring, 80)
    it2 = apply(bench, it2, 'transmute', [], rng)
    expect(it2.rarity).toBe('magic')
    expect(it2.mods).toHaveLength(1)
    it2 = apply(bench, it2, 'augment', [], rng)
    expect(it2.mods).toHaveLength(2)
    expect(canApply(bench, it2, 'augment').ok).toBe(false)
    it2 = apply(bench, it2, 'regal', [], rng)
    expect(it2.rarity).toBe('rare')
    expect(it2.mods).toHaveLength(3)
    const groups = it2.mods.map((r) => bench.byId.get(r.id)!.group)
    expect(new Set(groups).size).toBe(groups.length)
  })
  it('alchemy gives four mods; sinistral alchemy gives three prefixes', () => {
    const a = apply(bench, newItem(ring, 80), 'alchemy', ['sinistralAlchemy'], rng)
    expect(a.mods).toHaveLength(4)
    expect(a.mods.filter((r) => bench.byId.get(r.id)!.type === 'Prefix')).toHaveLength(3)
  })
  it('exalt omens pick the side and greater exaltation adds two', () => {
    const base = item({ rarity: 'rare', mods: rolled('Life1', 'Fire1') })
    for (let i = 0; i < 20; i++) {
      const out = apply(bench, base, 'exalt', ['dextralExaltation'], rng)
      expect(bench.byId.get(out.mods[2].id)!.type).toBe('Suffix')
    }
    expect(apply(bench, base, 'exalt', ['greaterExaltation'], rng).mods).toHaveLength(4)
    expect(canApply(bench, base, 'exalt', ['sinistralExaltation', 'dextralExaltation']).ok).toBe(false)
  })
  it('chaos keeps fractured mods, whittling removes the lowest level mod', () => {
    const base = item({ rarity: 'rare', mods: [{ id: 'Life3', values: [35], fractured: true }, { id: 'Fire2', values: [12] }, { id: 'Cold1', values: [7] }] })
    for (let i = 0; i < 20; i++) {
      const out = apply(bench, base, 'chaos', ['whittling'], rng)
      expect(out.mods.some((r) => r.id === 'Life3' && r.fractured)).toBe(true)
      expect(out.mods.some((r) => r.id === 'Fire2')).toBe(true)
      expect(out.mods).toHaveLength(3)
    }
  })
  it('annulment omens choose the side; divine leaves fractured values', () => {
    const base = item({ rarity: 'rare', mods: [{ id: 'Life3', values: [35], fractured: true }, { id: 'Mana1', values: [11] }, { id: 'Fire1', values: [6] }] })
    const out = apply(bench, base, 'annul', ['sinistralAnnulment'], rng)
    expect(out.mods.map((r) => r.id)).toEqual(['Life3', 'Fire1'])
    const div = apply(bench, base, 'divine', [], rng)
    expect(div.mods[0].values).toEqual([35])
  })
  it('fracturing needs four mods and only once', () => {
    const three = item({ rarity: 'rare', mods: rolled('Life1', 'Fire1', 'Str1') })
    expect(canApply(bench, three, 'fracture').ok).toBe(false)
    const four = item({ rarity: 'rare', mods: rolled('Life1', 'Fire1', 'Str1', 'Mana1') })
    const out = apply(bench, four, 'fracture', [], rng)
    expect(out.mods.filter((r) => r.fractured)).toHaveLength(1)
    expect(canApply(bench, out, 'fracture').ok).toBe(false)
  })
})

describe('odds', () => {
  it('adds up to one and matches the pool', () => {
    const odds = nextModOdds(bench, item({ rarity: 'rare', mods: rolled('Life1') }), 'exalt')
    expect(odds.reduce((s, o) => s + o.chance, 0)).toBeCloseTo(1, 6)
    expect(odds.some((o) => o.mod.group === 'Life')).toBe(false)
  })
  it('agrees with many simulated exalts', () => {
    const base = item({ rarity: 'rare', mods: rolled('Life1', 'Mana1') })
    const odds = nextModOdds(bench, base, 'exalt')
    const rng = seededRng(3)
    const counts = new Map<string, number>()
    const n = 20000
    for (let i = 0; i < n; i++) {
      const id = apply(bench, base, 'exalt', [], rng).mods[2].id
      counts.set(id, (counts.get(id) ?? 0) + 1)
    }
    for (const o of odds) expect(Math.abs((counts.get(o.mod.id) ?? 0) / n - o.chance)).toBeLessThan(0.02)
  })
})
