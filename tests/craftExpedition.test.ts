import { describe, expect, it } from 'vitest'
import {
  type CraftBase,
  type CraftData,
  type CraftItem,
  type CraftMod,
  type RolledMod,
  apply,
  canApply,
  itemGameText,
  makeBench,
  nextModOdds,
  revealChoices,
  rollable,
  seededRng,
  upcoming
} from '../src/shared/craft'
import { addByHand, canAddByHand } from '../src/shared/craftEdit'
import { fluxed } from '../src/shared/craftExpedition'
import { parseGameItem } from '../src/shared/craftPaste'
import { nextMove } from '../src/shared/craftSim'

const base = (id: string, type: string, tags: string[]): CraftBase => ({ id, name: `Test ${type}`, type, tags: [...tags, 'default'], level: 1, implicits: [] })
const mod = (id: string, type: CraftMod['type'], group: string, line: string, more: Partial<CraftMod> = {}): CraftMod => ({
  id, type, affix: id, lines: [line], level: 1, group, statOrder: [group.length], weightKey: ['ring', 'gloves', 'body_armour', 'default'], weightVal: [1, 1, 1, 0], tags: [], pool: 'normal', ...more
})
const only = (...keys: string[]): Partial<CraftMod> => ({ weightKey: [...keys, 'default'], weightVal: [...keys.map(() => 1), 0] })
const resist = (id: string, name: string, tiers: number): CraftMod[] =>
  Array.from({ length: tiers }, (_, i) => mod(`${id}${i + 1}`, 'Suffix', `${id}Resistance`, `+(${i * 5 + 5}-${i * 5 + 9})% to ${name} Resistance`, { level: i * 10 + 1 }))

const DATA: CraftData = {
  pobVersion: null,
  bases: [base('ring', 'Ring', ['ring']), base('gloves', 'Gloves', ['gloves', 'armour']), base('body', 'Body Armour', ['body_armour', 'armour'])],
  mods: [
    ...resist('Fire', 'Fire', 8), ...resist('Cold', 'Cold', 8), ...resist('Lightning', 'Lightning', 8), ...resist('Chaos', 'Chaos', 6),
    mod('Life', 'Prefix', 'Life', '+(10-20) to maximum Life', { level: 5 }),
    mod('Mana', 'Prefix', 'Mana', '+(10-20) to maximum Mana', { level: 5 }),
    mod('Armour', 'Prefix', 'Armour', '+(10-20) to Armour', { level: 9 }),
    mod('Rare', 'Suffix', 'Rare', '(5-9)% increased Rarity of Items found', { level: 20 }),
    mod('Dex', 'Suffix', 'Dex', '+(5-9) to Dexterity', { level: 20 }),
    mod('Decay1', 'Suffix', 'Decay', '(5-9)% increased Curse Magnitudes', { level: 30, ...only('decay') }),
    mod('Mark1', 'Prefix', 'Mark', '(5-9)% increased Projectile Damage', { level: 30, ...only('marksman') }),
    mod('Abyss1', 'Suffix', 'Abyss', '+(5-9) to all Abyss', { pool: 'desecrated' }),
    mod('Other1', 'Suffix', 'Other', '+(5-9) to all Breach', { pool: 'desecrated', ...only('breach_desecration') }),
    mod('Born1', 'Prefix', 'Born', '(5-9)% increased Minion Life', only('genesis_tree_minion')),
    mod('AlloyMaximumRunicWard1', 'Prefix', 'Ward', '+(37-49) to maximum Runic Ward', { pool: 'alloy', ...only() }),
    mod('AlloyAttackSpeedRing1', 'Suffix', 'Speed', '(7-9)% increased Attack Speed', { pool: 'alloy', ...only() }),
    mod('AlloyCastSpeedGloves1', 'Suffix', 'CastSpeed', '(7-9)% increased Cast Speed', { pool: 'alloy', ...only() }),
    mod('EssSpirit', 'Suffix', 'EssSpirit', '(8-10)% increased Spirit', { pool: 'essence', ...only() })
  ],
  essences: [{ id: 'Perfect1', name: 'Perfect Essence of Tests', type: 'Tests', tier: 4, mods: { Ring: 'EssSpirit' } }]
}
DATA.bases[0].tags.push('genesis_tree_minion')
const on = (id: string): ReturnType<typeof makeBench> => makeBench(DATA, DATA.bases.find((b) => b.id === id)!)
const ring = on('ring')
const gloves = on('gloves')
const slots = (ids: string[]): RolledMod[] => ids.map((id) => ({ id, values: [6] }))
const rare = (baseId: string, ids: string[], more: Partial<CraftItem> = {}): CraftItem => ({ baseId, itemLevel: 80, rarity: 'rare', mods: slots(ids), ...more })
const ids = (item: CraftItem): string[] => item.mods.map((r) => r.id)
const seeds = Array.from({ length: 60 }, (_, i) => i + 1)

describe('Alloys', () => {
  it('swap a random mod of a rare item for their own', () => {
    const item = rare('ring', ['Life', 'Rare'])
    expect(canApply(ring, { ...item, rarity: 'magic' }, 'alloy:runic').ok).toBe(false)
    const gone = new Set<string>()
    for (const seed of seeds) {
      const next = apply(ring, item, 'alloy:runic', [], seededRng(seed))
      expect(next.mods).toHaveLength(2)
      expect(next.mods[1]).toMatchObject({ id: 'AlloyMaximumRunicWard1', alloy: true })
      gone.add(ids(item).find((id) => !ids(next).includes(id))!)
    }
    expect([...gone].sort()).toEqual(['Life', 'Rare'])
    expect(nextModOdds(ring, item, 'alloy:runic')).toMatchObject([{ mod: { id: 'AlloyMaximumRunicWard1' }, chance: 1 }])
  })
  it('take from the side the Crystallisation omen names, and from a full side when they must', () => {
    expect(upcoming(ring, rare('ring', ['Life', 'Rare']), 'alloy:runic', ['dextralCrystallisation'])?.mods).toEqual([1])
    expect(upcoming(ring, rare('ring', ['Life', 'Mana', 'Armour', 'Rare']), 'alloy:runic')?.mods).toEqual([0, 1, 2])
  })
  it('replace the one crafted modifier, or sit beside it with Astrid\'s Creativity', () => {
    const crafted = apply(ring, rare('ring', ['Life', 'Rare']), 'essence:Perfect1', ['sinistralCrystallisation'], seededRng(1))
    expect(ids(crafted)).toEqual(['Rare', 'EssSpirit'])
    expect(ids(apply(ring, crafted, 'alloy:runic', [], seededRng(2)))).toEqual(['Rare', 'AlloyMaximumRunicWard1'])
    const both = { ...crafted, sockets: 1, runes: ['astridsCreativity'] }
    expect(upcoming(ring, both, 'alloy:runic')?.mods).toEqual([0, 1])
  })
  it('are listed only on the item classes they work on', () => {
    expect([...ring.alloyInfo.keys()]).toEqual(['alloy:runic', 'alloy:swift'])
    expect([...gloves.alloyInfo.keys()]).toEqual(['alloy:swift'])
  })
})

describe('Fluxes', () => {
  it('turn one resistance into another at the same tier', () => {
    const next = apply(ring, rare('ring', ['Life', 'Cold6']), 'blazingFlux', [], seededRng(4))
    expect(ids(next)).toEqual(['Life', 'Fire6'])
    expect(next.mods[1].values[0]).toBeGreaterThanOrEqual(30)
  })
  it('follow the chaos tiers', () => {
    const tiers = [1, 2, 3, 4, 5, 6, 7, 8].map((t) => fluxed('FireResistance', t, 'chaos')!.tier)
    expect(tiers).toEqual([1, 2, 2, 3, 3, 4, 5, 6])
  })
  it('never make a second mod of a kind, and leave fractured ones alone', () => {
    expect(canApply(ring, rare('ring', ['Cold6', 'Fire2']), 'blazingFlux').ok).toBe(false)
    const item = rare('ring', ['Cold6', 'Lightning2'])
    expect(upcoming(ring, item, 'blazingFlux')).toMatchObject({ verb: 'transform', mods: [0, 1], count: 1 })
    expect(upcoming(ring, { ...item, mods: [{ ...item.mods[0], fractured: true }, item.mods[1]] }, 'blazingFlux')?.mods).toEqual([1])
  })
})

describe('Expedition runes', () => {
  it('open their mods to ordinary currency', () => {
    const item = rare('gloves', ['Life'])
    expect(rollable(gloves, item).some((m) => m.id === 'Decay1')).toBe(false)
    const with1 = apply(gloves, item, 'katlasGloom', [], seededRng(1))
    expect(with1.runes).toEqual(['katlasGloom'])
    const odds = nextModOdds(gloves, with1, 'exalt').map((o) => o.mod.id)
    expect(odds).toContain('Decay1')
    expect(odds).not.toContain('Mark1')
    expect(canApply(gloves, with1, 'kolrsHunt').ok).toBe(false)
    expect(canApply(ring, rare('ring', ['Life']), 'katlasGloom').ok).toBe(false)
  })
  it('stay for good, except Astrid\'s Creativity', () => {
    const swapped = apply(gloves, rare('gloves', ['Life'], { runes: ['astridsCreativity'] }), 'katlasGloom', [], seededRng(1))
    expect(swapped.runes).toEqual(['katlasGloom'])
  })
  it('Serle\'s Triumph makes room for a fourth suffix', () => {
    const full = rare('gloves', ['Fire1', 'Cold1', 'Rare', 'Life', 'Mana', 'Armour'])
    expect(canApply(gloves, full, 'exalt').ok).toBe(false)
    const roomy = { ...full, runes: ['serlesTriumph'] }
    for (const seed of seeds) {
      const next = apply(gloves, roomy, 'exalt', [], seededRng(seed))
      expect(next.mods).toHaveLength(7)
      expect(gloves.byId.get(next.mods[6].id)!.type).toBe('Suffix')
      expect(canApply(gloves, next, 'exalt').ok).toBe(false)
    }
  })
  it('go in first when the goal wants their mods', () => {
    const wanted = gloves.runeMods.find((m) => m.id === 'Decay1')!
    const move = nextMove(gloves, rare('gloves', ['Life']), new Map([[wanted.family, 1]]), 'exaltAnnul', { grade: 1, omens: false })
    expect(move).toEqual({ currency: 'katlasGloom', omens: [] })
  })
  it('are written on the item and read back', () => {
    const item = rare('gloves', ['Life', 'Decay1'], { runes: ['katlasGloom'] })
    const text = itemGameText(gloves, { ...item, mods: item.mods.map((r) => ({ ...r, values: [r.id === 'Life' ? 15 : 6] })) })
    expect(text).toContain('Can roll Decay modifiers (rune)')
    const read = parseGameItem(text, DATA)
    if ('error' in read) throw new Error(read.error)
    expect(read.item.runes).toEqual(['katlasGloom'])
    expect(ids(read.item)).toEqual(['Life', 'Decay1'])
    expect(read.unmatched).toEqual([])
  })
})

describe('Altered Collarbone', () => {
  const offered = (bone: string): Set<string> => {
    const seen = new Set<string>()
    for (const seed of seeds) {
      const cut = apply(ring, rare('ring', ['Life']), bone, ['dextralNecromancy'], seededRng(seed))
      for (const o of revealChoices(ring, cut, 1, seededRng(seed)).mods[1].unrevealed!.options!) seen.add(o.id)
    }
    return seen
  }
  it('is the only bone with otherworldly mods', () => {
    expect(offered('alteredCollarbone').has('Other1')).toBe(true)
    expect(offered('alteredCollarbone').has('Abyss1')).toBe(true)
    expect(offered('preservedCollarbone').has('Other1')).toBe(false)
  })
  it('does not take lord omens', () => {
    expect(canApply(ring, rare('ring', ['Life']), 'alteredCollarbone', ['liege']).ok).toBe(false)
  })
})

describe('Genesis Tree mods', () => {
  it('never come from currency but can be put on by hand', () => {
    const born = ring.byId.get('Born1')!
    expect(born.pool).toBe('genesis')
    expect(ring.pool).not.toContainEqual(expect.objectContaining({ id: 'Born1' }))
    expect(canAddByHand(ring, rare('ring', []), born).ok).toBe(true)
    expect(ids(addByHand(ring, rare('ring', []), born, seededRng(1)))).toEqual(['Born1'])
  })
})

describe('mods about to change', () => {
  const item = rare('ring', ['Life', 'Mana', 'Armour', 'Rare'])
  it('with Whittling are all those of the lowest level, and one of them goes at random', () => {
    expect(upcoming(ring, item, 'chaos', ['whittling'])).toEqual({ verb: 'replace', mods: [0, 1], count: 1, maybe: undefined })
    const gone = seeds.map((s) => ids(item).filter((id) => !apply(ring, item, 'chaos', ['whittling'], seededRng(s)).mods.some((r) => r === item.mods[ids(item).indexOf(id)])))
    expect(gone.every((g) => g.length === 1)).toBe(true)
    const life = gone.filter((g) => g[0] === 'Life').length
    expect(new Set(gone.flat())).toEqual(new Set(['Life', 'Mana']))
    expect(life).toBeGreaterThan(15)
    expect(life).toBeLessThan(45)
  })
  it('follow the side omens and spare fractured mods', () => {
    expect(upcoming(ring, item, 'annul', ['dextralAnnulment'])).toMatchObject({ verb: 'remove', mods: [3] })
    const locked = { ...item, mods: item.mods.map((r, i) => (i === 0 ? { ...r, fractured: true } : r)) }
    expect(upcoming(ring, locked, 'chaos', ['whittling'])?.mods).toEqual([1])
    expect(upcoming(ring, item, 'exalt')).toBeNull()
  })
  it('say when a bone may use a free slot instead', () => {
    expect(upcoming(ring, item, 'preservedCollarbone')).toMatchObject({ mods: [0, 1, 2], maybe: true })
    expect(upcoming(ring, item, 'preservedCollarbone', ['dextralNecromancy'])).toBeNull()
  })
})
