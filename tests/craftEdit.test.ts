import { describe, expect, it } from 'vitest'
import { type CraftData, type CraftItem, type CraftMod, craftableBases, itemGameText, makeBench, newItem, seededRng } from '../src/shared/craft'
import { addByHand, canAddByHand, removeByHand, removeEnchant, setValues, toggleFlag } from '../src/shared/craftEdit'
import { parseGameItem } from '../src/shared/craftPaste'
import { type TagFilter, cycleTag, passesTags, tagsIn } from '../src/shared/craftTags'
import { DATA } from './craftFixture'

const extra = (id: string, type: CraftMod['type'], line: string, pool: CraftMod['pool'], level = 1): CraftMod => ({
  id, type, affix: id, lines: [line], level, group: id, statOrder: [id.length + 50], weightKey: ['ring', 'default'], weightVal: [1, 0], tags: ['unveiled_mod'], pool
})
const FULL: CraftData = {
  ...DATA,
  mods: [
    ...DATA.mods,
    extra('AbyssPre', 'Prefix', '(10-20)% increased Spirit', 'desecrated', 65),
    extra('AbyssSuf', 'Suffix', '+(9-15) to Dexterity and Intelligence', 'desecrated', 65),
    extra('Corr1', 'Corrupted', '+(1-2)% to all Elemental Resistances', 'corrupted')
  ]
}
const base = craftableBases(FULL).find((b) => b.id === 'ring')!
const bench = makeBench(FULL, base)
const mod = (id: string) => bench.byId.get(id)!
const rng = seededRng(3)
const put = (item: CraftItem, ...ids: string[]): CraftItem => ids.reduce((it, id) => addByHand(bench, it, mod(id), rng), item)
const blank = newItem(base, 80)

describe('editing by hand', () => {
  it('puts a mod on with a rolled number and raises the rarity only as needed', () => {
    const one = put(blank, 'Life1')
    expect(one.rarity).toBe('magic')
    expect(one.mods[0].values[0]).toBeGreaterThanOrEqual(10)
    expect(one.mods[0].values[0]).toBeLessThanOrEqual(19)
    expect(put(one, 'Fire1').rarity).toBe('magic')
    expect(put(one, 'Mana1').rarity).toBe('rare')
    expect(blank.mods).toHaveLength(0)
  })

  it('swaps tiers of a mod in place, keeping how it is marked', () => {
    const item = toggleFlag(put(blank, 'Life1', 'Fire1'), 0, 'fractured')
    const next = put(item, 'Life3')
    expect(next.mods.map((m) => m.id)).toEqual(['Life3', 'Fire1'])
    expect(next.mods[0].fractured).toBe(true)
  })

  it('says why a mod does not fit', () => {
    expect(canAddByHand(bench, { ...blank, itemLevel: 50 }, mod('Life3')).reason).toMatch(/item level 75/)
    const full = put(blank, 'Life1', 'Mana1', 'Flat1')
    expect(canAddByHand(bench, full, mod('AbyssPre')).reason).toMatch(/three prefixes/)
    expect(canAddByHand(bench, full, mod('Life2')).ok).toBe(true)
    expect(put(full, 'AbyssPre')).toBe(full)
    expect(canAddByHand(bench, put(blank, 'AbyssPre'), mod('AbyssSuf')).reason).toMatch(/Desecrated/)
  })

  it('marks Abyss mods Desecrated and sets corruption enchantments', () => {
    expect(put(blank, 'AbyssPre')).toMatchObject({ rarity: 'rare', mods: [{ desecrated: true }] })
    const corrupted = put(blank, 'Corr1')
    expect(corrupted).toMatchObject({ corrupted: true, enchant: { id: 'Corr1' }, mods: [] })
    expect(removeEnchant(corrupted).corrupted).toBeUndefined()
  })

  it('keeps numbers inside the tier and to its decimals', () => {
    const item = put(blank, 'Life1', 'Regen1')
    expect(setValues(bench, item, 0, [99]).mods[0].values).toEqual([19])
    expect(setValues(bench, item, 0, [NaN]).mods[0].values).toEqual([10])
    expect(setValues(bench, item, 1, [1.26]).mods[1].values).toEqual([1.3])
  })

  it('writes and reads back crafted, fractured and Desecrated mods', () => {
    let item = put(blank, 'Life1', 'Fire1', 'Cold1')
    item = toggleFlag(toggleFlag(toggleFlag(item, 0, 'crafted'), 1, 'fractured'), 2, 'desecrated')
    const text = itemGameText(bench, item, 'Doom Loop')
    expect(text).toMatch(/maximum Life \(crafted\)/)
    const read = parseGameItem(text, FULL)
    if ('error' in read) throw new Error(read.error)
    const flags = Object.fromEntries(read.item.mods.map((m) => [m.id, [!!m.crafted, !!m.fractured, !!m.desecrated]]))
    expect(flags).toEqual({ Life1: [true, false, false], Fire1: [false, true, false], Cold1: [false, false, true] })
    expect(removeByHand(item, 1).mods.map((m) => m.id)).toEqual(['Life1', 'Cold1'])
  })
})

describe('tag filter', () => {
  it('goes only, not, off, and needs every tag to agree', () => {
    let f: TagFilter = cycleTag(new Map(), 'life')
    expect(DATA.mods.filter((m) => passesTags(m, f)).map((m) => m.id)).toEqual(['Life1', 'Life2', 'Life3', 'Regen1'])
    expect(DATA.mods.filter((m) => passesTags(m, cycleTag(f, 'mana')))).toEqual([])
    f = cycleTag(f, 'life')
    expect(DATA.mods.filter((m) => passesTags(m, f)).some((m) => m.tags.includes('life'))).toBe(false)
    expect(cycleTag(f, 'life').size).toBe(0)
  })
  it('lists only tags players know', () => {
    expect(tagsIn(FULL.mods).map((t) => t.id)).toEqual(['life', 'mana', 'elemental'])
  })
})
