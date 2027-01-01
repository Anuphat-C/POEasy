import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parseItemText } from '../src/main/pricecheck/parser'
import { StatIndex, localMods, template } from '../src/main/pricecheck/stats'
import { tradeCategory } from '../src/main/pricecheck/categories'
import { equipmentStats, isLocalDamageMod } from '../src/main/pricecheck/itemStats'
import { priceCheckBounds } from '../src/main/panelPlace'
import { defaultMin, rollMin } from '../src/main/pricecheck/service'
import { mergeConfig } from '../src/shared/config'

const stats = new StatIndex(JSON.parse(readFileSync(join(__dirname, 'fixtures/stats-sample.json'), 'utf8')))

const RING = `Item Class: Rings
Rarity: Rare
Gale Coil
Sapphire Ring
--------
Requires: Level 33
--------
Item Level: 45
--------
+22% to Cold Resistance (implicit)
--------
+69 to maximum Life
9% increased Cast Speed
+13 to Intelligence
2.7 Life Regeneration per second
`

const ARMOUR = `Item Class: Body Armours
Rarity: Rare
Doom Shell
Advanced Chain Mail
--------
Quality: +20% (augmented)
Armour: 612 (augmented)
Energy Shield: 120 (augmented)
--------
Requires: Level 65, 86 Str, 86 Int
--------
Sockets: S S
--------
Item Level: 79
--------
40% increased Armour and Energy Shield (rune)
--------
{ Prefix Modifier "Fortified" (Tier: 2) — Defences, Armour }
+120(101-130) to Armour
{ Suffix Modifier "of the Prodigy" (Tier: 6) }
+13(13-16) to Intelligence
20% reduced Mana Regeneration Rate
--------
Corrupted
`

const UNIQUE = `Item Class: Rings
Rarity: Unique
Andvarius
Gold Ring
--------
Requires: Level 8
--------
Item Level: 81
--------
10% increased Rarity of Items found (implicit)
--------
90% increased Rarity of Items found
-20% to Fire Resistance
--------
"Wealth beyond measure"
`

const CURRENCY = `Item Class: Stackable Currency
Rarity: Currency
Divine Orb
--------
Stack Size: 7/20
--------
Randomises the numeric values of the random modifiers on an item
--------
Right click this item then left click an item to apply it.
`

describe('parseItemText', () => {
  it('reads a rare ring', () => {
    const item = parseItemText(RING)!
    expect(item.rarity).toBe('Rare')
    expect(item.name).toBe('Gale Coil')
    expect(item.typeLine).toBe('Sapphire Ring')
    expect(item.itemLevel).toBe(45)
    expect(item.mods).toHaveLength(5)
    expect(item.mods[0]).toMatchObject({ kind: 'implicit', text: '+22% to Cold Resistance', values: [22] })
    expect(item.mods[4].values).toEqual([2.7])
  })

  it('reads properties, rune mods, advanced descriptions and flags', () => {
    const item = parseItemText(ARMOUR)!
    expect(item.quality).toBe(20)
    expect(item.properties['Armour']).toBe('612')
    expect(item.runeSockets).toBe(2)
    expect(item.corrupted).toBe(true)
    const [rune, armour, int] = item.mods
    expect(rune.kind).toBe('rune')
    expect(armour).toMatchObject({ text: '+120 to Armour', values: [120], affix: 'prefix', tier: 2 })
    expect(int).toMatchObject({ affix: 'suffix', tier: 6 })
  })

  it('keeps unique flavour text out of the mods', () => {
    const item = parseItemText(UNIQUE)!
    expect(item.name).toBe('Andvarius')
    expect(item.mods.map((m) => m.text)).toEqual([
      '10% increased Rarity of Items found',
      '90% increased Rarity of Items found',
      '-20% to Fire Resistance'
    ])
  })

  it('reads stack size and ignores usage hints', () => {
    const item = parseItemText(CURRENCY)!
    expect(item.rarity).toBe('Currency')
    expect(item.typeLine).toBe('Divine Orb')
    expect(item.stackSize).toBe(7)
  })

  it('rejects text that is not an item', () => {
    expect(parseItemText('hello world')).toBeNull()
  })
})

const BELT = `Item Class: Belts
Rarity: Rare
Corpse Snare
Ornate Belt
--------
Requires: Level 59
--------
Item Level: 80
--------
{ Implicit Modifier }
14(15-10)% reduced Charm Charges used
{ Implicit Modifier — Charm }
Has 2(1-3) Charm Slots
--------
{ Prefix Modifier "Fecund" (Tier: 1) — Life }
+161(150-174) to maximum Life
{ Fractured Suffix Modifier "of the Volcano" (Tier: 3) — Elemental, Fire, Resistance }
+32(31-35)% to Fire Resistance
{ Desecrated Suffix Modifier "of the Implicit" (Tier: 1) }
+33(31-33) to Strength
10% increased Test Value
{ Suffix Modifier "of Steel Skin" (Tier: 6) }
+20(18-22) to Stun Threshold
`

describe('advanced descriptions', () => {
  it('reads what kind of mod each header names, for every line under it', () => {
    const item = parseItemText(BELT)!
    expect(item.mods.map((m) => [m.kind, m.text])).toEqual([
      ['implicit', '14% reduced Charm Charges used'],
      ['implicit', 'Has 2 Charm Slots'],
      ['explicit', '+161 to maximum Life'],
      ['fractured', '+32% to Fire Resistance'],
      ['desecrated', '+33 to Strength'],
      ['desecrated', '10% increased Test Value'],
      ['explicit', '+20 to Stun Threshold']
    ])
    expect(item.mods[2]).toMatchObject({ affix: 'prefix', tier: 1 })
  })

  it('finds a trade stat that differs only in a plural, among the same kind', () => {
    const index = new StatIndex({
      result: [
        { id: 'explicit', entries: [{ id: 'explicit.stat_1', text: 'Has # Charm Slot', type: 'explicit' }] },
        { id: 'implicit', entries: [{ id: 'implicit.stat_1', text: 'Has # Charm Slot', type: 'implicit' }] }
      ]
    })
    expect(index.match(parseItemText(BELT)!.mods[1], null)).toMatchObject({ stat: { id: 'implicit.stat_1' }, value: 2 })
  })

  it('finds one with "are" for "is", and "fewer" as less than none additional (Ashcaller, Constricting Command)', () => {
    const boosted = 'The next # Fire Spell you cast after gaining a Fire Infusion is Ancestrally Boosted'
    const index = new StatIndex({
      result: [
        {
          id: 'explicit',
          entries: [
            { id: 'explicit.stat_1', text: boosted, type: 'explicit' },
            { id: 'explicit.stat_2', text: 'Require # additional enemies to be Surrounded', type: 'explicit' }
          ]
        }
      ]
    })
    const find = (text: string, value: number) => index.match({ text, kind: 'explicit', values: [value] }, null)
    expect(find('The next 3 Fire Spells you cast after gaining a Fire Infusion are Ancestrally Boosted', 3)).toMatchObject({ stat: { id: 'explicit.stat_1' }, value: 3 })
    expect(find('Require 4 fewer enemies to be Surrounded', 4)).toMatchObject({ stat: { id: 'explicit.stat_2' }, value: -4 })
  })

  it('finds one that differs in a plural and has an ending on the site (Pragmatism)', () => {
    const index = new StatIndex({
      result: [
        {
          id: 'explicit',
          entries: [
            { id: 'explicit.stat_1', text: 'Has # Charm Slot', type: 'explicit' },
            { id: 'explicit.stat_2', text: '# Charm Slot (Global)', type: 'explicit' }
          ]
        }
      ]
    })
    const armour = 'Item Class: Body Armours\nRarity: Unique\nPragmatism\nMaji Platemail\n--------\nItem Level: 81\n--------\n{ Unique Modifier — Charm }\n+2(1-3) Charm Slots\n'
    const mod = parseItemText(armour)!.mods[0]
    expect(mod).toMatchObject({ values: [2], ranges: [[1, 3]] })
    expect(index.match(mod, 'armour')).toMatchObject({ stat: { id: 'explicit.stat_2' }, value: 2 })
    expect(index.match({ ...mod, text: '+1 Charm Slot', values: [1] }, 'armour')).toMatchObject({ stat: { id: 'explicit.stat_2' }, value: 1 })
  })
})

describe('mods the game writes differently from the trade site', () => {
  const legacyBelt = (line: string): string =>
    `Item Class: Belts\nRarity: Rare\nSorrow Shackle\nHeavy Belt\n--------\nItem Level: 80\n--------\n${line}\n{ Prefix Modifier "Fecund" (Tier: 1) — Life }\n+161(150-174) to maximum Life\n`
  const entry = (id: string, text: string) => ({ id, text, type: id.split('.')[0] })
  const index = new StatIndex({
    result: [
      {
        id: 'explicit',
        entries: [
          entry('explicit.life', '# to maximum Life'),
          entry('explicit.nova', 'Trigger Blood Nova when you use a Life Flask'),
          entry('explicit.spread', 'Ignites you inflict spread to other Enemies that\nstay within # metres for # seconds')
        ]
      },
      { id: 'fractured', entries: [entry('fractured.legacy|14', 'Legacy of Topaz')] }
    ]
  })
  const idsOf = (text: string) => index.matchAll(parseItemText(text)!.mods, null).map((m) => m.match?.stat.id)

  it('finds a Mageblood legacy on a rare belt, however the item was copied', () => {
    const header = '{ Fractured Suffix Modifier "of Blood" (Tier: 1) }\n'
    for (const line of [
      header + 'Legacy of Topaz(...) — Unscalable Value',
      header + 'Legacy of Topaz(Amethyst-Topaz)',
      'Legacy of Topaz (fractured)',
      'Legacy of Topaz(...) — Unscalable Value (fractured)'
    ])
      expect(idsOf(legacyBelt(line)), line).toEqual(['fractured.legacy|14', 'explicit.life'])
  })

  it('looks among explicit stats for a fractured mod the site lists only there', () => {
    expect(idsOf(legacyBelt('Trigger Blood Nova when you use a Life Flask (fractured)'))).toEqual(['explicit.nova', 'explicit.life'])
  })

  it('searches fractured, desecrated and crafted mods as plain ones', () => {
    const kinds = ['fractured', 'desecrated', 'crafted'] as const
    const site = new StatIndex({
      result: [
        { id: 'explicit', entries: [entry('explicit.stat_1', '# to maximum Life'), entry('explicit.stat_2', 'Map is overrun by the Abyssal')] },
        ...kinds.map((k) => ({ id: k, entries: [entry(`${k}.stat_1`, '# to maximum Life'), entry(`${k}.stat_2`, 'Area is overrun by the Abyssal')] })),
        { id: 'rune', entries: [entry('rune.stat_1', '# to maximum Life')] }
      ]
    })
    const find = (text: string, kind: (typeof kinds)[number] | 'rune') => site.match({ text, kind, values: [] }, null)?.stat.id
    for (const kind of kinds) {
      expect(find('+133 to maximum Life', kind), kind).toBe('explicit.stat_1')
      // Worded differently among the explicit ones, but the same stat.
      expect(find('Area is overrun by the Abyssal', kind), kind).toBe('explicit.stat_2')
    }
    // Runes are not the item's own modifiers.
    expect(find('+40 to maximum Life', 'rune')).toBe('rune.stat_1')
  })

  it('knows the ways the site words a line differently', () => {
    const site = new StatIndex({
      result: [
        {
          id: 'explicit',
          entries: [
            entry('explicit.arrows', 'Bow Attacks fire # additional Arrows'),
            entry('explicit.bolt', 'Loads an additional bolt'),
            entry('explicit.leech', 'Leech Life #% faster'),
            entry('explicit.stat_3146310524', 'Dazes on Hit'),
            entry('explicit.mana', 'Recover #% of maximum Mana on Kill'),
            entry('explicit.manaJewel', 'Recover #% of maximum Mana on Kill (Jewel)'),
            entry('explicit.spirit1', '#% increased Spirit'),
            entry('explicit.spirit2', '#% increased Spirit')
          ]
        },
        { id: 'skill', entries: [entry('skill.spark', 'Grants Skill: Level # Spark')] }
      ]
    })
    const find = (text: string, kind: 'explicit' | 'implicit' = 'explicit', variant = '') => {
      const m = site.match({ text, kind, values: (text.match(/\d+/g) ?? []).map(Number) }, null, variant)
      return m && [m.stat.id, m.value, ...m.others]
    }
    expect(find('Bow Attacks fire an additional Arrow')).toEqual(['explicit.arrows', 1])
    expect(find('Loads 2 additional bolts')).toEqual(['explicit.bolt', 2])
    expect(find('Leech Life 20% slower')).toEqual(['explicit.leech', -20])
    expect(find('15% chance to Daze on Hit')).toEqual(['explicit.stat_3146310524', 15])
    expect(find('Recover 2% of maximum Mana on Kill')).toEqual(['explicit.mana', 2])
    expect(find('Recover 2% of maximum Mana on Kill', 'explicit', 'jewel')).toEqual(['explicit.manaJewel', 2])
    expect(find('10% increased Spirit')).toEqual(['explicit.spirit1', 10, 'explicit.spirit2'])
    expect(find('Grants Skill: Level 18 Spark', 'implicit')).toEqual(['skill.spark', 18])
  })

  it('reads the skill a base grants as an implicit', () => {
    const wand = parseItemText('Item Class: Wands\nRarity: Rare\nX\nY\n--------\nItem Level: 80\n--------\nGrants Skill: Level 18 Spark\n--------\n+10 to maximum Mana')!
    expect(wand.mods.map((m) => [m.kind, m.text])).toEqual([
      ['implicit', 'Grants Skill: Level 18 Spark'],
      ['explicit', '+10 to maximum Mana']
    ])
  })

  it('joins the lines of one mod', () => {
    const lines = 'Ignites you inflict spread to other Enemies that\nstay within 1.5 metres for 0.5 seconds'
    expect(idsOf(legacyBelt(lines))).toEqual(['explicit.spread', 'explicit.life'])
  })
})

describe('priceCheckBounds', () => {
  it('fills the game picture from top to bottom, in the middle', () => {
    expect(priceCheckBounds({ x: 0, y: 0, width: 1920, height: 1080 })).toEqual({ x: 730, y: 0, width: 460, height: 1080 })
    expect(priceCheckBounds({ x: 1920, y: -200, width: 2560.5, height: 1440.4 })).toEqual({ x: 2970, y: -200, width: 460, height: 1440 })
    expect(priceCheckBounds({ x: 10, y: 5, width: 400, height: 300 })).toEqual({ x: 10, y: 5, width: 400, height: 300 })
  })
})

describe('charms and flasks', () => {
  const charm = (quality: string) => `Item Class: Charms
Rarity: Magic
Hearty Silver Charm of the Copious
--------
${quality}Lasts 3.50 (augmented) Seconds
Consumes 20 of 58 (augmented) Charges on use
Currently has 0 Charges
Your speed is unaffected by Slows
--------
Requires: Level 37
--------
Item Level: 80
--------
{ Implicit Modifier }
Used when you are affected by a Slow
--------
{ Prefix Modifier "Hearty" (Tier: 5) }
Recover 106(96-130) Life when Used
{ Suffix Modifier "of the Copious" (Tier: 3) }
45(39-46)% increased Charges
--------
Used automatically when condition is met. Can only hold charges while in belt. Refill at Wells or by killing monsters.
`
  it('reads the quality above what the charm does, and only its real mods', () => {
    const item = parseItemText(charm('Quality: +17% (augmented)\n'))!
    expect(item).toMatchObject({ quality: 17, itemLevel: 80 })
    expect(item.mods.map((m) => [m.kind, m.text])).toEqual([
      ['implicit', 'Used when you are affected by a Slow'],
      ['explicit', 'Recover 106 Life when Used'],
      ['explicit', '45% increased Charges']
    ])
    expect(parseItemText(charm(''))!).toMatchObject({ quality: null, mods: { length: 3 } })
  })
  it('reads a flask the same way', () => {
    const item = parseItemText(`Item Class: Life Flasks\nRarity: Normal\nUltimate Life Flask\n--------\nQuality: +20% (augmented)\nRecovers 1104 (augmented) Life over 3 Seconds\nConsumes 10 of 75 Charges on use\nCurrently has 75 Charges\n--------\nRequires: Level 60\n--------\nItem Level: 65\n--------\nRight click to drink. Can only hold charges while in belt. Refill at Wells or by killing monsters.\n`)!
    expect(item).toMatchObject({ quality: 20, itemLevel: 65, mods: [] })
  })
})

describe('StatIndex', () => {
  it('normalises numbers and plus signs', () => {
    expect(template('+69 to maximum Life')).toBe('# to maximum life')
    expect(template('Adds 5 to 10.5 Physical Damage')).toBe('adds # to # physical damage')
  })

  it('matches explicit and implicit mods', () => {
    const item = parseItemText(RING)!
    const [implicit, life] = item.mods.map((m) => stats.match(m, null))
    expect(implicit?.stat.id).toMatch(/^implicit\./)
    expect(life).toMatchObject({ stat: { id: 'explicit.stat_3299347043' }, value: 69 })
  })

  it('prefers local stats on armour and weapons', () => {
    const item = parseItemText(ARMOUR)!
    expect(localMods(item.itemClass)).toBe('armour')
    const armour = stats.match(item.mods[1], 'armour')
    expect(armour?.stat.text).toBe('# to Armour (Local)')
  })

  it('searches both stats of a tablet mod the trade site has twice', () => {
    const one = (id: string, text: string) => ({ id: `explicit.${id}`, text, type: 'explicit' })
    const site = new StatIndex({
      result: [
        {
          id: 'explicit',
          entries: [
            one('box', 'Area contains an additional Strongbox'),
            one('box', 'Map contains # additional Strongboxes'),
            one('spirit', 'Map contains # additional Azmeri Spirit'),
            one('boxBoss', 'Map contains an additional Strongbox'),
            one('spiritBoss', 'Map contains an additional Azmeri Spirit'),
            one('shrine', 'Map contains # additional Shrines'),
            one('bolt', 'Loads an additional bolt')
          ]
        }
      ]
    })
    const find = (text: string) => {
      const mod = parseItemText(`Item Class: Tablet\nRarity: Rare\nX\nOverseer Tablet\n--------\nItem Level: 82\n--------\n{ Suffix Modifier "of Wisps" (Tier: 1) }\n${text}\n`)!.mods[0]
      const m = site.match(mod, null, 'tablets')
      return m && [m.value, ...[m.stat.id, ...m.others].sort()]
    }
    const spirit = ['explicit.spirit', 'explicit.spiritBoss']
    const box = ['explicit.box', 'explicit.boxBoss']
    expect(find('Map contains 2(1-2) additional Azmeri Spirits — Unscalable Value')).toEqual([2, ...spirit])
    expect(find('Map contains an additional Azmeri Spirit')).toEqual([1, ...spirit])
    expect(find('Map contains 2 additional Strongboxes')).toEqual([2, ...box])
    expect(find('Map contains an additional Strongbox')).toEqual([1, ...box])
    expect(find('Map contains 2 additional Shrines')).toEqual([2, 'explicit.shrine'])
    expect(find('Loads an additional bolt')).toEqual([null, 'explicit.bolt'])
  })

  it('takes attack speed and accuracy as local on weapons only', () => {
    const one = (id: string, text: string) => ({ id: `explicit.${id}`, text, type: 'explicit' })
    const site = new StatIndex({
      result: [
        {
          id: 'explicit',
          entries: [
            one('speed', '#% increased Attack Speed'),
            one('speedLocal', '#% increased Attack Speed (Local)'),
            one('acc', '# to Accuracy Rating'),
            one('accLocal', '# to Accuracy Rating (Local)'),
            one('es', '# to maximum Energy Shield'),
            one('esLocal', '# to maximum Energy Shield (Local)')
          ]
        }
      ]
    })
    const find = (itemClass: string) =>
      ['8% increased Attack Speed', '+200 to Accuracy Rating', '+40 to maximum Energy Shield'].map(
        (text) => site.match({ text, kind: 'explicit', values: [8] }, localMods(itemClass))?.stat.id
      )
    expect(find('Gloves')).toEqual(['explicit.speed', 'explicit.acc', 'explicit.esLocal'])
    expect(find('Bows').slice(0, 2)).toEqual(['explicit.speedLocal', 'explicit.accLocal'])
    expect(find('Rings')).toEqual(['explicit.speed', 'explicit.acc', 'explicit.es'])
  })

  it('maps "reduced" onto the "increased" stat with a negative value', () => {
    const item = parseItemText(ARMOUR)!
    const regen = stats.match(item.mods[3], 'armour')
    expect(regen?.stat.text).toBe('#% increased Mana Regeneration Rate')
    expect(regen?.value).toBe(-20)
  })

  it('averages two-number mods', () => {
    const m = stats.match({ text: 'Adds 5 to 11 Physical Damage', kind: 'explicit', values: [5, 11] }, 'weapon')
    expect(m?.value).toBe(8)
  })
})

describe('tradeCategory', () => {
  it('maps item classes', () => {
    expect(tradeCategory('Rings')).toBe('accessory.ring')
    expect(tradeCategory('Body Armours')).toBe('armour.chest')
    expect(tradeCategory('Quarterstaves')).toBe('weapon.warstaff')
    expect(tradeCategory('Stackable Currency')).toBeNull()
    expect(['Traps', 'Targes', 'Crest Shields'].map((c) => tradeCategory(c))).toEqual(['weapon.trap', 'armour.targe', 'armour.crestshield'])
    expect(['Traps', 'Targes', 'Crest Shields', 'Quivers'].map((c) => localMods(c, tradeCategory(c)))).toEqual(['weapon', 'armour', 'armour', null])
    // A class the app has never heard of is found by its name on the trade site.
    const site = new Map([['two hand scythe', 'weapon.scythe']])
    expect(tradeCategory('Two Hand Scythes', site)).toBe('weapon.scythe')
    expect(localMods('Two Hand Scythes', 'weapon.scythe')).toBe('weapon')
    expect(tradeCategory('Stackable Currency', site)).toBeNull()
  })
})

import { buildQuery, tradeSearchLink, typicalPrice } from '../src/main/pricecheck/tradeApi'
import { RateLimiter, RateLimitedError, parseRules } from '../src/main/pricecheck/rateLimiter'
import type { CheckFilters } from '../src/shared/pricecheck'

describe('typicalPrice', () => {
  const l = (...d: number[]) => d.map((divine) => ({ divine }))
  it('skips bait listings far below the rest', () => {
    expect(typicalPrice(l(0.1, 2, 2.1, 2.2, 2.5, 3))).toEqual({ typicalDivine: 2.2, ignoredCheap: 1 })
  })
  it('keeps honest cheap listings', () => {
    expect(typicalPrice(l(1.8, 2, 2.1, 2.2)).ignoredCheap).toBe(0)
  })
  it('handles no prices', () => {
    expect(typicalPrice([{ divine: null }])).toEqual({ typicalDivine: null, ignoredCheap: 0 })
  })
})

describe('buildQuery', () => {
  const filters: CheckFilters = {
    status: 'securable',
    useBaseType: false,
    useItemLevel: false,
    itemLevelMin: null,
    corrupted: null,
    unidentified: null,
    equipment: [],
    stats: [
      { key: 'a', statId: 'explicit.stat_1', text: '+69 to maximum Life', kind: 'explicit', value: 69, enabled: true, min: 62, max: null },
      { key: 'b', statId: 'explicit.stat_2', text: 'x', kind: 'explicit', value: 1, enabled: false, min: 1, max: null },
      { key: 'c', statId: null, text: 'lore', kind: 'explicit', value: null, enabled: true, min: null, max: null }
    ]
  }
  it('searches rares by category with enabled stats only', () => {
    const item = parseItemText(RING)!
    const q = buildQuery({ item, baseType: 'Sapphire Ring', category: 'accessory.ring', filters }) as any
    expect(q.query.type).toBeUndefined()
    expect(q.query.filters.type_filters.filters.category.option).toBe('accessory.ring')
    expect(q.query.stats[0].filters).toEqual([{ id: 'explicit.stat_1', value: { min: 62 } }])
    expect(q.query.status.option).toBe('securable')
  })
  it('adds up a stat the item has twice, as the trade site does', () => {
    const item = parseItemText(RING)!
    const life = filters.stats[0]
    const search = (stats: CheckFilters['stats']) =>
      (buildQuery({ item, baseType: 'Sapphire Ring', category: 'accessory.ring', filters: { ...filters, stats } }) as any).query.stats[0].filters
    const abyss = { ...life, key: 'd', kind: 'desecrated' as const, min: 119 }
    expect(search([life, abyss])).toEqual([{ id: 'explicit.stat_1', value: { min: 181 } }])
    expect(search([life, { ...abyss, enabled: false }])).toEqual([{ id: 'explicit.stat_1', value: { min: 62 } }])
    expect(search([life, { ...abyss, min: null }])).toEqual([{ id: 'explicit.stat_1', value: { min: 62 } }])
    expect(search([{ ...life, max: 80 }, abyss])).toEqual([{ id: 'explicit.stat_1', value: { min: 181 } }])
  })
  it('searches uniques by name and base', () => {
    const item = parseItemText(UNIQUE)!
    const q = buildQuery({ item, baseType: 'Gold Ring', category: 'accessory.ring', filters: { ...filters, stats: [] } }) as any
    expect(q.query.name).toBe('Andvarius')
    expect(q.query.type).toBe('Gold Ring')
  })
  it('adds weapon and armour numbers as equipment filters', () => {
    const item = parseItemText(RING)!
    const equipment = [
      { id: 'dps' as const, label: 'Total DPS', value: 300, enabled: true, min: 270, max: null },
      { id: 'aps' as const, label: 'Attacks per second', value: 1.5, enabled: false, min: 1.42, max: null }
    ]
    const q = buildQuery({ item, baseType: 'x', category: 'weapon.bow', filters: { ...filters, corrupted: false, equipment } }) as any
    expect(q.query.filters.equipment_filters.filters).toEqual({ dps: { min: 270 } })
    expect(q.query.filters.misc_filters.filters.corrupted).toEqual({ option: 'false' })
  })
  it('builds a trade site link with the same search filled in', () => {
    const item = parseItemText(RING)!
    const input = { item, baseType: 'Sapphire Ring', category: 'accessory.ring', filters }
    const link = new URL(tradeSearchLink('Rise of the Abyssal', input))
    expect(link.origin + link.pathname).toBe('https://www.pathofexile.com/trade2/search/poe2/Rise%20of%20the%20Abyssal')
    expect(JSON.parse(link.searchParams.get('q')!)).toEqual(buildQuery(input))
  })
})

describe('equipmentStats', () => {
  const BOW = `Item Class: Bows
Rarity: Rare
Doom Bane
Gemini Bow
--------
Quality: +20% (augmented)
Physical Damage: 100-200 (augmented)
Elemental Damage: 10-20 (augmented), 30-50 (augmented)
Critical Hit Chance: 5.00%
Attacks per Second: 1.20
--------
Item Level: 80
--------
Adds 10 to 20 Physical Damage
120% increased Physical Damage
+1 to Level of all Projectile Skills`
  it('works out weapon DPS, attack speed and crit like the trade site', () => {
    const got = equipmentStats(parseItemText(BOW)!)
    const by = Object.fromEntries(got.map((e) => [e.id, e]))
    expect(by.pdps.value).toBe(180)
    expect(by.edps.value).toBe(66)
    expect(by.dps).toMatchObject({ value: 246, enabled: true, min: 221 })
    expect(by.aps.value).toBe(1.2)
    expect(by.crit.value).toBe(5)
  })
  it('starts the minimums as far under the values as Settings says', () => {
    const at = (p: number) => Object.fromEntries(equipmentStats(parseItemText(BOW)!, p).map((e) => [e.id, e.min]))
    expect(at(0)).toMatchObject({ dps: 246, aps: 1.2 })
    expect(at(20)).toMatchObject({ dps: 196, aps: 1.08 })
  })
  it('reads armour defences and leaves them off by default', () => {
    const got = equipmentStats(parseItemText(`Item Class: Body Armours
Rarity: Rare
X
Grand Regalia
--------
Armour: 812 (augmented)
Energy Shield: 260
--------
Item Level: 82`)!)
    expect(got.map((e) => [e.id, e.value, e.enabled])).toEqual([['ar', 974, false], ['es', 312, false]])
  })
  it('offers the sockets, ticked when there are more than an Artificer\'s Orb gives', () => {
    const sockets = (itemClass: string, s: string) =>
      equipmentStats(parseItemText(`Item Class: ${itemClass}\nRarity: Normal\nX\n--------\nSockets: ${s} \n--------\nItem Level: 82`)!).find((e) => e.id === 'rune_sockets')
    expect(sockets('Body Armours', 'S S S')).toMatchObject({ label: 'Sockets', value: 3, min: 3, enabled: true })
    expect(sockets('Body Armours', 'S S')).toMatchObject({ min: 2, enabled: false })
    expect(sockets('Two Hand Maces', 'S S')).toMatchObject({ enabled: false })
    expect(sockets('Helmets', 'S S')).toMatchObject({ enabled: true })
    expect(sockets('Helmets', 'S')).toMatchObject({ enabled: false })
    expect(sockets('Rings', '')).toBeUndefined()
  })
  it('searches items with at least that many sockets', () => {
    const item = parseItemText(ARMOUR)!
    const equipment = equipmentStats(item).map((e) => ({ ...e, enabled: e.id === 'rune_sockets' }))
    const q = buildQuery({
      item, baseType: item.typeLine, category: 'armour.chest',
      filters: { status: 'securable', useBaseType: false, useItemLevel: false, itemLevelMin: null, corrupted: null, unidentified: null, equipment, stats: [] }
    }) as { query: { filters: Record<string, { filters: unknown }> } }
    expect(q.query.filters.equipment_filters.filters).toEqual({ rune_sockets: { min: 2 } })
  })
  it('knows which weapon mods only change its own damage', () => {
    expect(isLocalDamageMod('Adds 10 to 20 Physical Damage')).toBe(true)
    expect(isLocalDamageMod('120% increased Physical Damage')).toBe(true)
    expect(isLocalDamageMod('Adds 10 to 20 Physical Damage to Attacks')).toBe(false)
    expect(isLocalDamageMod('+1 to Level of all Projectile Skills')).toBe(false)
  })
})

describe('RateLimiter', () => {
  it("counts the trade site's own tally, so searches elsewhere are not forgotten", async () => {
    const t = 0
    const limiter = new RateLimiter([{ max: 5, periodMs: 10_000 }], () => t)
    const headers = new Headers({
      'x-rate-limit-rules': 'Ip',
      'x-rate-limit-ip': '5:10:60,15:60:300',
      'x-rate-limit-ip-state': '5:10:0,5:60:0'
    })
    limiter.update(headers, 200)
    await expect(limiter.acquire(1000)).rejects.toBeInstanceOf(RateLimitedError)
  })
  it('respects a lockout the trade site reports', () => {
    const limiter = new RateLimiter([{ max: 5, periodMs: 10_000 }], () => 0)
    limiter.update(new Headers({ 'x-rate-limit-rules': 'Ip', 'x-rate-limit-ip': '5:10:60', 'x-rate-limit-ip-state': '6:10:60' }), 200)
    expect(limiter.waitMs()).toBe(60_000)
  })
  it('reads rules from headers', () => {
    expect(parseRules('5:10:60,15:60:300')).toEqual([
      { max: 5, periodMs: 10_000 },
      { max: 15, periodMs: 60_000 }
    ])
  })
  it('refuses when the wait is long', async () => {
    let t = 0
    const limiter = new RateLimiter([{ max: 3, periodMs: 10_000 }], () => t)
    await limiter.acquire()
    await limiter.acquire()
    await limiter.acquire()
    await expect(limiter.acquire(1000)).rejects.toBeInstanceOf(RateLimitedError)
    t = 12_001
    await expect(limiter.acquire(1000)).resolves.toBeUndefined()
  })
})

describe('an item the character cannot use', () => {
  it('has its name and base under the warning', () => {
    const boots = (warning: string): string => `Item Class: Boots\nRarity: Rare\n${warning}Viper Slippers\nBlacksteel Sabatons\n--------\nArmour: 366 (augmented)\n--------\nItem Level: 82\n--------\n35% increased Movement Speed\n`
    const item = parseItemText(boots('You cannot use this item. Its stats will be ignored\n--------\n'))
    expect(item).toMatchObject({ name: 'Viper Slippers', typeLine: 'Blacksteel Sabatons', itemLevel: 82 })
    expect(item).toEqual(parseItemText(boots('')))
  })
})

describe('search minimums', () => {
  it('fill the mod values the chosen percent lower', () => {
    expect(defaultMin(160)).toBe(144)
    expect(defaultMin(160, 0)).toBe(160)
    expect(defaultMin(160, 25)).toBe(120)
    expect(defaultMin(9.1, 10)).toBe(8.1)
    expect(defaultMin(-5, 10)).toBe(-5)
  })
  it('keep the setting between 0 and 50, 0 when missing', () => {
    expect(mergeConfig({}).statFillPercent).toBe(0)
    expect(mergeConfig({ statFillPercent: 0 }).statFillPercent).toBe(0)
    expect(mergeConfig({ statFillPercent: 80 }).statFillPercent).toBe(50)
    expect(mergeConfig({ statFillPercent: 'x' }).statFillPercent).toBe(0)
  })
  it('move from the old default of 10 to 0 once, and leave every other choice', () => {
    const moved = mergeConfig({ statFillPercent: 10 })
    expect(moved.statFillPercent).toBe(0)
    expect(mergeConfig({ statFillPercent: 15 }).statFillPercent).toBe(15)
    expect(mergeConfig({ ...moved, statFillPercent: 10 }).statFillPercent).toBe(10)
  })
  it("at 0 are the item's own numbers, never above them", () => {
    expect(rollMin(8.25, { min: 5, max: 10 }, 0)).toBe(8.25)
    expect(defaultMin(8.25, 0)).toBe(8.25)
  })
})

describe('waystones', () => {
  const WAYSTONE = `Item Class: Waystones
Rarity: Rare
Forsaken Progression
Waystone (Tier 15)
--------
Waystone Tier: 15
Revives Available: 0
Waystone Drop Chance: +90% (augmented)
Item Rarity: +55% (augmented)
Monster Rarity: +23% (augmented)
Monster Effectiveness: +16% (augmented)
Monster Pack Size: +36% (augmented)
--------
Item Level: 81
--------
20% more Monster Life
Monsters deal 19% of Damage as Extra Fire`
  it('offer tier, drop chance and rarity instead of mods, all unticked', () => {
    const got = equipmentStats(parseItemText(WAYSTONE)!)
    expect(got.map((e) => [e.id, e.value, e.enabled, e.min, e.max])).toEqual([
      ['map_tier', 15, false, 15, 15],
      ['map_bonus', 90, false, 81, null],
      ['map_iir', 55, false, 49, null],
      ['map_rare_monsters', 23, false, 20, null],
      ['map_magic_monsters', 16, false, 14, null],
      ['map_packsize', 36, false, 32, null]
    ])
  })
  it('put ticked numbers in the map filters', () => {
    const item = parseItemText(WAYSTONE)!
    const ticked = equipmentStats(item).map((e) => ({ ...e, enabled: ['map_tier', 'map_bonus', 'map_iir'].includes(e.id) }))
    const q = buildQuery({
      item,
      baseType: 'Waystone (Tier 15)',
      category: 'map.waystone',
      filters: { status: 'securable', useBaseType: false, useItemLevel: false, itemLevelMin: 81, corrupted: false, unidentified: null, equipment: ticked, stats: [] }
    }) as any
    expect(q.query.filters.map_filters.filters).toEqual({ map_tier: { min: 15, max: 15 }, map_bonus: { min: 81 }, map_iir: { min: 49 } })
    expect(q.query.filters.equipment_filters).toBeUndefined()
  })
  it('use the Waystone category, not the "Waystone (Tier 15)" name the trade site cannot find', () => {
    const item = parseItemText(WAYSTONE)!
    const q = buildQuery({
      item,
      baseType: 'Waystone (Tier 15)',
      category: 'map.waystone',
      filters: { status: 'securable', useBaseType: false, useItemLevel: false, itemLevelMin: 81, corrupted: false, unidentified: null, equipment: equipmentStats(item), stats: [] }
    }) as any
    expect(q.query.type).toBeUndefined()
    expect(q.query.filters.type_filters.filters.category).toEqual({ option: 'map.waystone' })
  })
})
