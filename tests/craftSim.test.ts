import { describe, expect, it } from 'vitest'
import { type CraftItem, makeBench, newItem, seededRng } from '../src/shared/craft'
import {
  type Targets,
  Simulation,
  makeMove,
  meets,
  nextHitChance,
  nextMove,
  percentile,
  stillPossible,
  targetProblems
} from '../src/shared/craftSim'
import { DATA } from './craftFixture'

const ring = DATA.bases[0]
const bench = makeBench(DATA, ring)
const fam = (id: string): string => bench.byId.get(id)!.family
const item = (over: Partial<CraftItem>): CraftItem => ({ ...newItem(ring, 80), ...over })
const rolled = (...ids: string[]): CraftItem['mods'] => ids.map((id) => ({ id, values: [1] }))
const opts = { grade: 1 as const, omens: false }

describe('goals', () => {
  const targets: Targets = new Map([
    [fam('Life1'), 2],
    [fam('Fire1'), 2]
  ])
  it('counts a tier as good enough when it is at or above the wanted tier', () => {
    expect(meets(bench, item({ rarity: 'rare', mods: rolled('Life2', 'Fire1') }), targets)).toBe(true)
    expect(meets(bench, item({ rarity: 'rare', mods: rolled('Life1', 'Fire1') }), targets)).toBe(false)
  })
  it('knows when the goal no longer fits', () => {
    // A low life roll takes the Life group.
    expect(stillPossible(bench, item({ rarity: 'rare', mods: rolled('Life1') }), targets)).toBe(false)
    expect(stillPossible(bench, item({ rarity: 'rare', mods: rolled('Life1') }), targets, false)).toBe(true)
    const fracturedLow = item({ rarity: 'rare', mods: [{ id: 'Life1', values: [12], fractured: true }] })
    expect(targetProblems(bench, fracturedLow, targets)[0]).toMatch(/fractured/)
  })
  it('says when the item level is too low', () => {
    const t: Targets = new Map([[fam('Life1'), 1]])
    expect(targetProblems(bench, { ...newItem(ring, 60) }, t)[0]).toMatch(/item level 75/)
  })
  it('gives the chance of the next use adding a wanted mod', () => {
    const it2 = item({ rarity: 'rare', mods: rolled('Mana1') })
    const p = nextHitChance(bench, it2, 'exalt', [], targets)
    expect(p).toBeGreaterThan(0)
    expect(p).toBeLessThan(1)
  })
})

describe('strategies', () => {
  const targets: Targets = new Map([[fam('Life1'), 1]])
  it('annuls a mod in the way and exalts otherwise', () => {
    expect(nextMove(bench, item({ rarity: 'rare', mods: rolled('Life2') }), targets, 'exaltAnnul', opts)).toMatchObject({ currency: 'annul' })
    expect(nextMove(bench, item({ rarity: 'rare', mods: rolled('Fire1') }), targets, 'exaltAnnul', opts)).toMatchObject({ currency: 'exalt' })
    expect(nextMove(bench, item({ rarity: 'rare', mods: rolled('Life3') }), targets, 'exaltAnnul', opts)).toBe('done')
  })
  it('protects hits with side omens', () => {
    const t: Targets = new Map([[fam('Life1'), 1]])
    const m = nextMove(bench, item({ rarity: 'rare', mods: rolled('Life3', 'Fire1', 'Cold1', 'Str1', 'Mana1', 'Flat1') }), new Map([...t, [fam('Regen1'), 1]]), 'exaltAnnul', { grade: 1, omens: true })
    // Prefixes hold the wanted life; the suffixes are all junk, so annul only a suffix.
    expect(m).toMatchObject({ currency: 'annul', omens: ['dextralAnnulment'] })
    const m2 = nextMove(bench, item({ rarity: 'rare', mods: rolled('Life3', 'Fire1', 'Cold1', 'Str1') }), new Map([...t, [fam('Mana1'), 1]]), 'exaltAnnul', { grade: 1, omens: true })
    expect(m2).toMatchObject({ currency: 'exalt', omens: ['sinistralExaltation'] })
  })
  it('starts again when the goal no longer fits', () => {
    expect(nextMove(bench, item({ rarity: 'magic', mods: rolled('Life2') }), targets, 'restart', opts)).toMatchObject({ currency: 'base' })
    expect(makeMove(bench, item({ rarity: 'rare', mods: rolled('Life2') }), { currency: 'base', omens: [] }, seededRng(1))).toEqual(newItem(ring, 80))
  })
  it('simulates every strategy to the goal', () => {
    const sim = new Simulation(bench, newItem(ring, 80), new Map([[fam('Life1'), 1], [fam('Fire1'), 1]]), opts, (n) => (n === 'Exalted Orb' ? 0.01 : 0), seededRng(5), 200)
    let guard = 0
    while (!sim.step(50) && guard++ < 100);
    for (const s of sim.stats) {
      expect(s.runs).toBe(200)
      expect(s.done).toBe(200)
      expect(s.uses.size).toBeGreaterThan(0)
    }
    const ea = sim.stats.find((s) => s.strategy === 'exaltAnnul')!
    expect(percentile(ea.costs, 0.5)).toBeGreaterThanOrEqual(0)
    expect(sim.stats.find((s) => s.strategy === 'restart')!.uses.get('New base')).toBeGreaterThan(0)
  })
})
