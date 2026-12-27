import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getVersion: () => '0.0.0' } }))

import { equipmentStats } from '../src/main/pricecheck/itemStats'
import { parseItemText } from '../src/main/pricecheck/parser'
import { type Augment, applyTry, augmentIn, catalystLines, tryKind } from '../src/main/pricecheck/tryOn'

const slot = (lines: string[], more = {}) => ({ lines, level: 1, localMod: true, corrupted: true, ...more })
const AUGMENTS: Augment[] = [
  { name: 'Iron Rune', slots: { weapon: slot(['20% increased Physical Damage']), armour: slot(['20% increased Armour, Evasion and Energy Shield']), wand: slot(['50% increased Spell Damage']) } },
  { name: 'Desert Rune', slots: { weapon: slot(['Adds 10 to 20 Fire Damage']) } },
  { name: 'Bow Core', slots: { bow: slot(['+2 to Level of all Projectile Skills'], { limit: 1, corrupted: false }) } },
  { name: 'Robust Rune', slots: { 'body armour': slot(['+100 to Armour']) } }
]
const BOW = `Item Class: Bows
Rarity: Rare
Doom Wing
Warmonger Bow
--------
Quality: +20% (augmented)
Physical Damage: 180-360 (augmented)
Critical Hit Chance: 5.00%
Attacks per Second: 1.20
--------
Requires: Level 77
--------
Sockets: S S 
--------
Item Level: 82
--------
20% increased Physical Damage (rune)
--------
{ Prefix Modifier "Heavy" (Tier: 5) — Damage, Physical, Attack }
80(75-84)% increased Physical Damage
`
const CHEST = `Item Class: Body Armours
Rarity: Rare
Doom Shell
Grand Regalia
--------
Armour: 300 (augmented)
Energy Shield: 60 (augmented)
--------
Sockets: S 
--------
Item Level: 82
--------
{ Prefix Modifier "Thick" (Tier: 5) — Defences }
50(45-55)% increased Armour and Energy Shield
`
const RING = `Item Class: Rings
Rarity: Rare
Gale Coil
Sapphire Ring
--------
Requires: Level 60
--------
Item Level: 81
--------
{ Prefix Modifier "Hale" (Tier: 5) — Life }
+70(60-79) to maximum Life
{ Suffix Modifier "of the Ice" (Tier: 5) — Elemental, Cold, Resistance }
+20(20-25)% to Cold Resistance
`
const read = (text: string) => parseItemText(text)!
const runes = (text: string, ...sockets: (string | null)[]) => applyTry(text, { kind: 'rune', sockets }, AUGMENTS)

describe('trying runes', () => {
  it('puts new runes in place of the old ones and works out the damage', () => {
    // The base deals 75-150 with quality and no increases: 180 / 1.2 / 2 = 75; two runes make +120%.
    const out = read(runes(BOW, 'Iron Rune', 'Iron Rune'))
    expect(out.properties['Physical Damage']).toBe('198-396')
    expect(out.mods.map((m) => [m.text, m.kind])).toEqual([
      ['40% increased Physical Damage', 'rune'],
      ['80% increased Physical Damage', 'explicit']
    ])
    expect(out.runeSockets).toBe(2)
  })
  it('adds a kind of damage the weapon did not have, and takes the old rune out', () => {
    const out = read(runes(BOW, 'Desert Rune', null))
    expect(out.properties['Fire Damage']).toBe('10-20')
    expect(out.properties['Physical Damage']).toBe('162-324')
    expect(equipmentStats(out).find((e) => e.id === 'edps')?.value).toBe(18)
  })
  it('works on defences, percent and flat', () => {
    expect(read(runes(CHEST, 'Iron Rune')).properties).toMatchObject({ Armour: '340', 'Energy Shield': '68' })
    // 200 on the base and 100 from the rune, both raised by the item's 50%.
    expect(read(runes(CHEST, 'Robust Rune')).properties).toMatchObject({ Armour: '450', 'Energy Shield': '60 (augmented)'.replace(' (augmented)', '') })
  })
  it('knows what fits: the broad kind and the item class, and what corrupted items take', () => {
    expect(AUGMENTS.filter((a) => augmentIn(a, read(BOW))).map((a) => a.name)).toEqual(['Iron Rune', 'Desert Rune', 'Bow Core'])
    expect(augmentIn(AUGMENTS[2], read(BOW))?.single).toBe(true)
    expect(augmentIn(AUGMENTS[2], read(`${BOW}--------\nCorrupted\n`))).toBeNull()
    expect(augmentIn(AUGMENTS[0], read(CHEST))?.lines).toEqual(['20% increased Armour, Evasion and Energy Shield'])
  })
})

describe('trying a catalyst', () => {
  const life = (quality: number, text = RING) => applyTry(text, { kind: 'catalyst', name: 'Flesh Catalyst', quality }, [])
  it('raises the mods it is made for', () => {
    const out = read(life(20))
    expect([out.quality, out.catalyst]).toEqual([20, 'Life'])
    expect(out.mods.map((m) => m.text)).toEqual(['+84 to maximum Life', '+20% to Cold Resistance'])
    expect(catalystLines(read(RING), "Tul's Catalyst")).toEqual(['+20% to Cold Resistance'])
  })
  it('replaces the quality the item had', () => {
    const cold = read(applyTry(life(20), { kind: 'catalyst', name: "Tul's Catalyst", quality: 10 }, []))
    expect([cold.quality, cold.catalyst]).toEqual([10, 'Cold'])
    expect(cold.mods.map((m) => m.text)).toEqual(['+70 to maximum Life', '+22% to Cold Resistance'])
    expect(read(life(20, life(20))).mods[0].text).toBe('+84 to maximum Life')
  })
  it('is offered only where it can be used', () => {
    expect([tryKind(read(RING)), tryKind(read(BOW)), tryKind(read(`${RING}--------\nCorrupted\n`))]).toEqual(['catalyst', 'rune', null])
    expect(tryKind(read(BOW.replace('Rarity: Rare', 'Rarity: Unique')))).toBeNull()
  })
})
