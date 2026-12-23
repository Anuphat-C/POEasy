import { describe, expect, it } from 'vitest'
import {
  type CraftData,
  type CraftItem,
  type CraftMod,
  apply,
  canApply,
  canReforge,
  chooseReveal,
  craftableBases,
  itemGameText,
  makeBench,
  measuredWeights,
  modOf,
  pickableBases,
  poolFor,
  reforge,
  rerollReveal,
  seededRng,
  startReveal
} from '../src/shared/craft'
import { parseGameItem } from '../src/shared/craftPaste'
import { extractModsView, parseModsView } from '../src/main/craft/poe2db'
import { DATA } from './craftFixture'

/** The toy mods plus Abyss, Bloodmark, corruption and essence mods. */
const extra = (id: string, type: CraftMod['type'], group: string, line: string, pool: CraftMod['pool'], tags: string[] = [], level = 1): CraftMod => ({
  id, type, affix: id, lines: [line], level, group, statOrder: [group.length + 50], weightKey: ['ring', 'default'], weightVal: [1, 0], tags, pool
})
const FULL: CraftData = {
  ...DATA,
  mods: [
    ...DATA.mods,
    extra('AbyssPre', 'Prefix', 'AbyssPre', '(10-20)% increased Spirit', 'desecrated', ['unveiled_mod', 'amanamu_mod'], 65),
    extra('AbyssSuf', 'Suffix', 'AbyssSuf', '+(9-15) to Dexterity and Intelligence', 'desecrated', ['unveiled_mod', 'kurgal_mod'], 65),
    extra('Blood1', 'Suffix', 'Blood1', '(5-8)% increased Rarity of Items found', 'bloodmark', ['conquerors_maraketh_mod']),
    extra('Corr1', 'Corrupted', 'Corr1', '+(1-2)% to all Elemental Resistances', 'corrupted'),
    extra('EssLife', 'Prefix', 'EssLife', '(8-10)% increased maximum Life', 'essence')
  ],
  essences: [
    { id: 'Metadata/Ess/Body', name: 'Essence of the Body', type: 'Life', tier: 2, mods: { Ring: 'Life2' } },
    { id: 'Metadata/Ess/PerfectBody', name: 'Perfect Essence of the Body', type: 'Life', tier: 4, mods: { Ring: 'EssLife' } },
    { id: 'Metadata/Ess/Abyss', name: 'Essence of the Abyss', type: 'Abyss', tier: 1, mods: {} }
  ]
}
const ring = craftableBases(FULL).find((b) => b.id === 'ring')!
const bench = makeBench(FULL, ring)
const rare = (ids: string[], extraFlags: Partial<CraftItem> = {}): CraftItem => ({
  baseId: 'ring',
  itemLevel: 80,
  rarity: 'rare',
  mods: ids.map((id) => ({ id, values: [] })),
  ...extraFlags
})

describe('essences', () => {
  it('make a magic item rare with their mod', () => {
    const magic: CraftItem = { baseId: 'ring', itemLevel: 80, rarity: 'magic', mods: [{ id: 'Fire1', values: [8] }] }
    const next = apply(bench, magic, 'essence:Metadata/Ess/Body', [], seededRng(1))
    expect(next.rarity).toBe('rare')
    expect(next.mods.map((r) => r.id)).toEqual(['Fire1', 'Life2'])
    expect(next.mods[1].essence).toBe(true)
    expect(canApply(bench, rare(['Fire1']), 'essence:Metadata/Ess/Body').ok).toBe(false)
  })
  it('Perfect essences swap a mod on a rare, on the side the crystallisation omen says', () => {
    const item = rare(['Mana1', 'Flat1', 'Fire1', 'Cold1'])
    for (let seed = 1; seed < 20; seed++) {
      const next = apply(bench, item, 'essence:Metadata/Ess/PerfectBody', ['dextralCrystallisation'], seededRng(seed))
      expect(next.mods).toHaveLength(4)
      expect(next.mods.some((r) => r.id === 'EssLife')).toBe(true)
      expect(next.mods.filter((r) => r.id === 'Mana1' || r.id === 'Flat1')).toHaveLength(2)
    }
  })
  it('Essence of the Abyss leaves a mark the next bone replaces', () => {
    const marked = apply(bench, rare(['Life1', 'Fire1']), 'essence:Metadata/Ess/Abyss', [], seededRng(3))
    expect(marked.mods.filter((r) => r.mark?.kind === 'abyss')).toHaveLength(1)
    const boned = apply(bench, marked, 'preservedCollarbone', [], seededRng(3))
    expect(boned.mods.some((r) => r.mark)).toBe(false)
    expect(boned.mods.filter((r) => r.unrevealed)).toHaveLength(1)
  })
})

describe('bones and the Well of Souls', () => {
  it('only fit their item class and need a rare item', () => {
    expect(canApply(bench, rare(['Life1']), 'preservedRib').reason).toMatch(/Armour/)
    expect(canApply(bench, { ...rare([]), rarity: 'magic' }, 'preservedCollarbone').ok).toBe(false)
  })
  it('add an unrevealed mod, revealed as one of three choices with an Abyss mod at item level 65+', () => {
    const boned = apply(bench, rare(['Life1', 'Fire1']), 'preservedCollarbone', ['sinistralNecromancy'], seededRng(5))
    const at = boned.mods.findIndex((r) => r.unrevealed)
    expect(boned.mods[at].unrevealed!.type).toBe('Prefix')
    expect(canApply(bench, boned, 'preservedCollarbone').reason).toMatch(/Desecrated/)
    const opened = startReveal(bench, boned, at, ['abyssalEchoes'], seededRng(5))
    const options = opened.mods[at].unrevealed!.options!
    expect(options.length).toBeGreaterThan(1)
    expect(options.some((o) => o.id === 'AbyssPre')).toBe(true)
    expect(opened.mods[at].unrevealed!.rerolls).toBe(1)
    const rerolled = rerollReveal(bench, opened, at, seededRng(6))
    expect(rerolled.mods[at].unrevealed!.rerolls).toBe(0)
    const chosen = chooseReveal(rerolled, at, 0)
    expect(chosen.mods[at].desecrated).toBe(true)
    expect(modOf(bench, chosen.mods[at])?.type).toBe('Prefix')
  })
  it('Omen of Putrefaction fills every slot with unrevealed mods and corrupts', () => {
    const item = rare(['Life1', 'Fire1'])
    item.mods[1].fractured = true
    const next = apply(bench, item, 'preservedCollarbone', ['putrefaction'], seededRng(1))
    expect(next.corrupted).toBe(true)
    expect(next.mods.filter((r) => r.unrevealed)).toHaveLength(5)
    expect(next.mods.some((r) => r.id === 'Fire1' && r.fractured)).toBe(true)
  })
})

describe('Forgemarks, Bloodmarks and the Reforging Bench', () => {
  it('replace the mod the player points at; Bloodvials only take suffixes', () => {
    const item = rare(['Life1', 'Fire1'])
    expect(canApply(bench, item, 'bloodvialRithva', [], { mod: 0 }).reason).toMatch(/suffix/)
    const marked = apply(bench, item, 'vermilionGold', [], seededRng(1), { mod: 0 })
    expect(marked.mods[0].mark).toMatchObject({ kind: 'forge', type: 'Prefix', replaced: { id: 'Life1' } })
    expect(canApply(bench, { ...item, mods: [{ ...item.mods[0], fractured: true }] }, 'vermilionGold').reason).toMatch(/fractured/)
  })
  it('the bench turns marks into fractured mods, once per item', () => {
    let item = apply(bench, rare(['Life1', 'Fire1']), 'vermilionGold', [], seededRng(1), { mod: 0 })
    item = apply(bench, item, 'bloodvialRithva', [], seededRng(1), { mod: 1 })
    expect(canReforge(item).ok).toBe(true)
    const done = reforge(bench, item, seededRng(2))
    expect(done.reforged).toBe(true)
    expect(done.mods.every((r) => r.fractured && r.reforged && !r.mark)).toBe(true)
    expect(done.mods[1].id).toBe('Blood1')
    expect(modOf(bench, done.mods[0])?.type).toBe('Prefix')
    expect(canReforge(done).ok).toBe(false)
  })
  it('an Upgrading Forgemark raises the mod one tier', () => {
    const item = apply(bench, rare(['Life2']), 'sanguarOil', [], seededRng(1), { mod: 0 })
    expect(reforge(bench, item, seededRng(1)).mods[0].id).toBe('Life3')
  })
})

describe('Vaal Orb', () => {
  it('always corrupts, and corrupted items take no more currency', () => {
    for (let seed = 1; seed < 12; seed++) {
      const next = apply(bench, rare(['Life1']), 'vaal', [], seededRng(seed))
      expect(next.corrupted).toBe(true)
      expect(canApply(bench, next, 'exalt').ok).toBe(false)
    }
  })
})

describe('measured weights', () => {
  it('match by affix and level, with the median for the rest', () => {
    const pool = poolFor(FULL, ring)
    const { model, matched, missing } = measuredWeights(pool, [
      { type: 'Prefix', affix: 'Life1', level: 1, family: 'Life', text: '', weight: 1000 },
      { type: 'Prefix', affix: 'Life3', level: 75, family: 'Life', text: '', weight: 100 },
      { type: 'Suffix', affix: 'Fire1', level: 1, family: 'Fire', text: '', weight: 500 }
    ])
    expect(matched).toBe(3)
    expect(missing).toBe(pool.length - 3)
    expect(model(pool.find((m) => m.id === 'Life3')!)).toBe(100)
    expect(model(pool.find((m) => m.id === 'Cold1')!)).toBe(500)
  })
  it('read the ModsView object from a poe2db page', () => {
    const html = `<script>var x = new ModsView({"normal":[{"Name":"Hale","Level":"1","ModGenerationTypeID":"1","ModFamilyList":["IncreasedLife"],"DropChance":"1000","str":"+(10-19) to maximum Life {x}"}],"desecrated":[]}); foo()</script>`
    const view = extractModsView(html)
    const parsed = parseModsView(view)
    expect(parsed.normal).toEqual([expect.objectContaining({ type: 'Prefix', affix: 'Hale', level: 1, weight: 1000, family: 'IncreasedLife' })])
  })
})

describe('items pasted from the game', () => {
  it('reads base, rarity, item level and mods, fractured and desecrated included', () => {
    const text = [
      'Item Class: Rings',
      'Rarity: Rare',
      'Storm Loop',
      'Test Ring',
      '--------',
      'Item Level: 77',
      '--------',
      '+25 to maximum Life (fractured)',
      '+12% to Fire Resistance',
      '+11 to Dexterity and Intelligence (desecrated)',
      'Something POEasy does not know',
      '--------',
      'Corrupted'
    ].join('\n')
    const got = parseGameItem(text, FULL)
    if ('error' in got) throw new Error(got.error)
    expect(got.base.id).toBe('ring')
    expect(got.item).toMatchObject({ itemLevel: 77, rarity: 'rare', corrupted: true })
    expect(got.item.mods).toEqual([
      expect.objectContaining({ id: 'Life2', values: [25], fractured: true }),
      expect.objectContaining({ id: 'Fire2', values: [12] }),
      expect.objectContaining({ id: 'AbyssSuf', values: [11], desecrated: true })
    ])
    expect(got.unmatched).toEqual(['Something POEasy does not know'])
  })
  it('uses Ctrl+Alt+C headers and refuses uniques', () => {
    const text = ['Rarity: Magic', 'Test Ring', '--------', 'Item Level: 50', '--------', '{ Prefix Modifier "Life1" (Tier: 3) }', '+15(10-19) to maximum Life'].join('\n')
    const got = parseGameItem(text, FULL)
    if ('error' in got) throw new Error(got.error)
    expect(got.item.mods).toEqual([expect.objectContaining({ id: 'Life1', values: [15] })])
    expect(parseGameItem('Rarity: Unique\nTest Ring\n--------', FULL)).toEqual({ error: expect.stringMatching(/Unique/) })
  })
})

describe('base picker', () => {
  it('leaves out bases only unique items use, by name', () => {
    const ringBase = DATA.bases.find((b) => b.id === 'ring')!
    const data: CraftData = {
      ...FULL,
      bases: [
        ...FULL.bases,
        { ...ringBase, id: 'hoop', name: 'Golden Hoop', tags: [...ringBase.tags, 'not_for_sale', 'demigods'] },
        { ...ringBase, id: 'hoop2', name: 'Golden Hoop' }
      ]
    }
    expect(craftableBases(data).some((b) => b.name === 'Golden Hoop')).toBe(true)
    expect(pickableBases(data).some((b) => b.name === 'Golden Hoop')).toBe(false)
    expect(pickableBases(data).some((b) => b.id === 'ring')).toBe(true)
  })
})

describe('item text', () => {
  it('writes the item the way the game copies it, and reads back the same', () => {
    const mods = bench.pool.filter((m) => m.type === 'Prefix').slice(0, 1).concat(bench.pool.filter((m) => m.type === 'Suffix').slice(0, 1))
    const item: CraftItem = { baseId: 'ring', itemLevel: 80, rarity: 'rare', corrupted: true, mods: mods.map((m) => ({ id: m.id, values: [] })) }
    const text = itemGameText(bench, item, 'Doom Loop')
    expect(text.split('\n').slice(0, 3)).toEqual(['Rarity: Rare', 'Doom Loop', 'Test Ring'])
    expect(text).toContain('Item Level: 80')
    expect(text.endsWith('--------\nCorrupted')).toBe(true)
    const back = parseGameItem(text, FULL)
    if ('error' in back) throw new Error(back.error)
    expect(back.item.mods.map((r) => r.id).sort()).toEqual(mods.map((m) => m.id).sort())
  })
  it('leaves out marks and bones not revealed yet', () => {
    const item: CraftItem = {
      baseId: 'ring', itemLevel: 80, rarity: 'magic',
      mods: [{ id: '', values: [], mark: { kind: 'forge', type: 'Prefix' } }]
    }
    expect(itemGameText(bench, item)).toBe('Rarity: Magic\nTest Ring\n--------\nItem Level: 80')
  })
})
