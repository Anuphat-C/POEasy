import { describe, expect, it } from 'vitest'
import type { EquipmentFilter, StatFilter } from '../src/shared/pricecheck'
import { compareWithSeller, wordsOf } from '../src/shared/sellerItem'
import { plainWords, readSellerItem } from '../src/main/pricecheck/sellerItem'

const mod = (description: string, hash: string, tier?: string, flags?: Record<string, boolean>) => ({
  description,
  hash: `stat.${hash}`,
  domain: hash.split('.')[0],
  ...(flags ? { flags } : {}),
  mods: tier ? tier.split(' ').map((t) => ({ tier: t })) : [{}]
})
const bow = {
  name: 'Brimstone Mark',
  typeLine: 'Artillery Bow',
  baseType: 'Artillery Bow',
  rarity: 'Rare',
  ilvl: 49,
  identified: true,
  corrupted: true,
  sockets: [{}, {}],
  properties: [
    { name: '[Bow]', values: [] },
    { name: '[Quality]', values: [['+20%', 1]] as [string, number][] },
    { name: '[Physical] Damage', values: [['110-190', 1]] as [string, number][] },
    { name: '[ElementalDamage|Elemental] Damage', values: [['20-30', 4], ['5-15', 5]] as [string, number][] },
    { name: '[Critical|Critical Hit] Chance', values: [['5.00%', 0]] as [string, number][] },
    { name: 'Attacks per Second', values: [['1.10', 0]] as [string, number][] }
  ],
  runeMods: [mod('34% increased [Physical] Damage', 'rune.stat_1509134228')],
  explicitMods: [
    mod('Adds 11 to 19 [Physical|Physical] Damage', 'fractured.stat_1940865751', 'P6', { fractured: true }),
    mod('84% increased [Physical] Damage', 'explicit.stat_1509134228', 'P6'),
    mod('+103 to [Accuracy|Accuracy] Rating', 'explicit.stat_691932474', 'P9 S1')
  ]
}
const own = (statId: string | null, text: string, kind: StatFilter['kind'] = 'explicit', more: Partial<StatFilter> = {}): StatFilter => ({
  key: text, statId, text, kind, value: null, enabled: false, min: null, max: null, ...more
})
const row = (c: ReturnType<typeof compareWithSeller>, text: RegExp) => c.lines.find((l) => text.test(l.text))

describe('a seller\'s item', () => {
  it('reads as the game writes it', () => {
    expect(plainWords('[LifeLeech|Leeches] 7% of [Physical|Physical] Damage as [Life]')).toBe('Leeches 7% of Physical Damage as Life')
    const item = readSellerItem(bow)!
    expect(item).toMatchObject({ title: 'Brimstone Mark', baseType: 'Artillery Bow', itemLevel: 49, quality: 20, marks: ['Corrupted'] })
    expect(item.numbers.map((n) => [n.id, n.value])).toEqual([['dps', 203.5], ['pdps', 165], ['edps', 38.5], ['aps', 1.1], ['crit', 5], ['rune_sockets', 2]])
    expect(item.mods.map((m) => [m.kind, m.text, m.tiers])).toEqual([
      ['rune', '34% increased Physical Damage', undefined],
      ['fractured', 'Adds 11 to 19 Physical Damage', ['P6']],
      ['explicit', '84% increased Physical Damage', ['P6']],
      ['explicit', '+103 to Accuracy Rating', ['P9', 'S1']]
    ])
  })

  it('keeps the properties, requirements and words the game shows', () => {
    const look = readSellerItem({
      ...bow,
      requirements: [{ name: 'Level', values: [['45', 0]], displayMode: 0 }, { name: '[Dexterity|Dex]', values: [['80', 0]], displayMode: 1 }],
      flavourText: ['Rivers of power.\r', 'Now it is yours.']
    })!.look
    const text = (l: (typeof look.properties)[number]) => wordsOf(l).map((w) => w.text).join('')
    expect(look.properties.map(text)).toEqual(['Bow', 'Quality: +20%', 'Physical Damage: 110-190', 'Elemental Damage: 20-30, 5-15', 'Critical Hit Chance: 5.00%', 'Attacks per Second: 1.10'])
    expect(wordsOf(look.properties[3]).map((w) => w.type)).toEqual([null, 4, null, 5])
    expect(look.requires.map(text)).toEqual(['Level: 45', '80 Dex'])
    expect(look.flavour).toEqual(['Rivers of power.', 'Now it is yours.'])
    expect(wordsOf({ name: 'Uses {0} of {1} charges', mode: 3, values: [{ text: '10', type: 1 }, { text: '60', type: 0 }] }).map((w) => w.text).join('')).toBe('Uses 10 of 60 charges')
  })

  it('says what a charm does by itself', () => {
    const { look } = readSellerItem({ typeLine: 'Topaz Charm', rarity: 'Magic', properties: [{ name: 'Lasts {0} Seconds', values: [['4.60', 1]], displayMode: 3 }], utilityMods: ['+25% to [Resistances|Lightning Resistance]'] })!
    expect(look.effects).toEqual(['+25% to Lightning Resistance'])
    expect(wordsOf(look.properties[0]).map((w) => w.text).join('')).toBe('Lasts 4.60 Seconds')
  })

  it('names a skill\'s forms only when it has several', () => {
    const gem = (pages: object[]) => readSellerItem({ typeLine: 'Spark', frameTypeId: 'Gem', gemSkill: 'https://example.com/x.png', gemTabs: [{ pages }] })!.look
    const page = (skillName: string) => ({ skillName, stats: ['Deals 10 to 193 [Lightning] Damage'] })
    expect(gem([page('Base')])).toMatchObject({ pages: [{ name: '', stats: ['Deals 10 to 193 Lightning Damage'] }], skillIcon: null })
    expect(gem([page('Base'), page('Cold-Infused')]).pages.map((p) => p.name)).toEqual(['Base', 'Cold-Infused'])
  })

  it('is left out for currency and for a form POEasy does not know', () => {
    expect(readSellerItem(undefined)).toBeNull()
    expect(readSellerItem({ typeLine: 'Divine Orb', frameTypeId: 'Currency' })).toBeNull()
    expect(readSellerItem({ ...bow, properties: [null] } as never)).toBeNull()
  })

  it('counts a Legacy that is there twice, and names a gem\'s numbers', () => {
    const ruby = mod('Legacy of [LegacyOfRuby|Ruby]', 'explicit.stat_264262054|9')
    expect(readSellerItem({ name: 'Mageblood', typeLine: 'Utility Belt', rarity: 'Unique', explicitMods: [ruby, ruby] })!.mods).toEqual([
      { text: 'Legacy of Ruby', kind: 'explicit', stat: 'stat_264262054|9', copies: 2 }
    ])
    const gem = readSellerItem({ typeLine: 'Spark', frameTypeId: 'Gem', gemSockets: ['W', 'W', 'W'], sockets: [{}, {}, {}], properties: [{ name: 'Level', values: [['19', 0]] }, { name: '[Quality]', values: [['+20%', 1]] }] })!
    expect(gem.numbers.map((n) => [n.id, n.value])).toEqual([['gem_level', 19], ['gem_quality', 20], ['gem_sockets', 3]])
  })
})

describe('next to the player\'s item', () => {
  const theirs = readSellerItem(bow)!
  const equipment = [{ id: 'dps', label: 'Total DPS', value: 250, enabled: true, min: 225, max: null }] as EquipmentFilter[]

  it('shows what both have, and what only the player\'s has', () => {
    const c = compareWithSeller(theirs, {
      equipment,
      stats: [
        // Fractured there and plain here is the same mod; a rune with the same words is not.
        own('explicit.stat_1940865751', 'Adds 10 to 15 Physical Damage'),
        own('explicit.stat_1509134228', '171% increased Physical Damage'),
        own('explicit.stat_328541901', '+20 to Intelligence')
      ]
    })
    expect(row(c, /^Total DPS/)).toMatchObject({ yours: '250', verdict: 'better' })
    expect(row(c, /^Critical/)!.text).toBe('Critical hit chance 5%')
    expect(row(c, /^Physical DPS/)).toMatchObject({ yours: null, verdict: null })
    expect(row(c, /^Adds 11/)).toMatchObject({ yours: '10–15', verdict: 'worse' })
    expect(row(c, /^84%/)).toMatchObject({ yours: '171%', verdict: 'better' })
    expect(row(c, /^34%/)).toMatchObject({ kind: 'rune', yours: null })
    expect(c.missing).toEqual([{ text: '+20 to Intelligence', kind: 'explicit' }])
  })

  it('adds up one stat on two lines of the player\'s item', () => {
    const c = compareWithSeller(theirs, { equipment: [], stats: [own('explicit.stat_691932474', '+60 to Accuracy Rating'), own('explicit.stat_691932474', '+43 to Accuracy Rating', 'desecrated')] })
    expect(row(c, /Accuracy/)).toMatchObject({ yours: '103', verdict: 'same' })
    expect(c.missing).toEqual([])
  })

  it('does not call a number better when more of it may be bad', () => {
    const item = readSellerItem({ typeLine: 'Ring', rarity: 'Magic', explicitMods: [mod('10% reduced Movement Speed', 'explicit.stat_1'), mod('16% reduced Critical Damage Bonus', 'explicit.stat_2'), mod('5% increased Mana Cost', 'explicit.stat_3')] })!
    const stats = [own('explicit.stat_1', '15% reduced Movement Speed'), own('explicit.stat_2', '20% reduced Critical Damage Bonus'), own('explicit.stat_3', '9% increased Mana Cost')]
    expect(compareWithSeller(item, { equipment: [], stats }).lines.map((l) => [l.yours, l.verdict])).toEqual([['15%', null], ['20%', 'better'], ['9%', null]])
    expect(compareWithSeller(item, { equipment: [], stats }, false).lines.every((l) => l.verdict === null)).toBe(true)
  })

  it('compares totals only when both items have one', () => {
    const res = (el: string, v: number, id: number) => mod(`+${v}% to [Resistances|${el} Resistance]`, `explicit.stat_${id}`)
    const ring = readSellerItem({ typeLine: 'Ring', rarity: 'Rare', explicitMods: [res('Fire', 30, 1), res('Cold', 20, 2)] })!
    const total = own('pseudo.pseudo_total_elemental_resistance', '+70% total Elemental Resistance', 'pseudo')
    expect(row(compareWithSeller(ring, { equipment: [], stats: [total] }), /total/)).toMatchObject({ text: '+50% total Elemental Resistance', yours: '70%', verdict: 'better' })
    expect(row(compareWithSeller(ring, { equipment: [], stats: [] }), /total/)).toBeUndefined()
    expect(compareWithSeller(theirs, { equipment: [], stats: [total] }).missing).toEqual([])
  })

  it('compares Legacies by how often each is there', () => {
    const legacy = (n: number, name: string) => mod(`Legacy of ${name}`, `explicit.stat_264262054|${n}`)
    const belt = readSellerItem({ name: 'Mageblood', typeLine: 'Utility Belt', rarity: 'Unique', explicitMods: [legacy(9, 'Ruby'), legacy(9, 'Ruby'), legacy(8, 'Quicksilver')] })!
    const c = compareWithSeller(belt, { equipment: [], stats: [own('explicit.stat_264262054|9', 'Legacy of Ruby', 'explicit', { copies: 3 }), own('explicit.stat_264262054|2', 'Legacy of Basalt', 'explicit', { copies: 2 }), own('explicit.stat_264262054|1', 'Duplicates', 'explicit', { repeats: ['x'] })] })
    expect(c.lines.map((l) => [l.text, l.copies, l.yours])).toEqual([['Legacy of Ruby', 2, '×3'], ['Legacy of Quicksilver', undefined, null]])
    expect(c.missing).toEqual([{ text: 'Legacy of Basalt', kind: 'explicit', copies: 2 }])
  })
})
