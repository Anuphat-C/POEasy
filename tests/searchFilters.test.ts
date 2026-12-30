import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getVersion: () => '0.0.0' } }))

import { stepped } from '../src/shared/format'
import { equipmentStats, weaponElement } from '../src/main/pricecheck/itemStats'
import { openAffixes } from '../src/main/pricecheck/openAffixes'
import { parseItemText } from '../src/main/pricecheck/parser'
import { buildQuery } from '../src/main/pricecheck/tradeApi'
import type { CheckFilters } from '../src/shared/pricecheck'

const item = (text: string) => parseItemText(text)!
const BOW = (extra = '', flags = '') =>
  item(`Item Class: Bows
Rarity: Rare
Doom Wing
Warmonger Bow
--------
${extra}Physical Damage: 77-140
Cold Damage: 10-20 (augmented)
Attacks per Second: 1.18
--------
Item Level: 82
--------
{ Prefix Modifier "Heavy" (Tier: 5) — Damage, Physical, Attack }
50(40-59)% increased Physical Damage
{ Prefix Modifier "Frosted" (Tier: 5) — Damage, Elemental, Cold, Attack }
Adds 10 to 20 Cold Damage
{ Suffix Modifier "of Skill" (Tier: 5) — Attack, Speed }
8% increased Attack Speed
${flags}`)

describe('numbers at 20% quality', () => {
  const dps = (i: ReturnType<typeof BOW>) => equipmentStats(i).filter((e) => /dps$/.test(e.id)).map((e) => [e.id, e.value, e.own])
  it('counts physical damage as the trade site does, and says what it is now', () => {
    // 77-140 becomes 92-168; the cold damage stays.
    expect(dps(BOW())).toEqual([['dps', 171.1, 145.7], ['pdps', 153.4, 128], ['edps', 17.7, undefined]])
  })
  it('leaves better quality and corrupted items as they are', () => {
    expect(dps(BOW('Quality: +28% (augmented)\n'))[1]).toEqual(['pdps', 128, undefined])
    expect(dps(BOW('', '--------\nCorrupted\n'))[1]).toEqual(['pdps', 128, undefined])
  })
  it('knows a weapon with one element', () => {
    expect(weaponElement(BOW())).toBe('cold')
    expect(weaponElement(BOW('Fire Damage: 1-2 (augmented)\n'))).toBeNull()
  })
})

describe('room for more modifiers', () => {
  it('counts modifiers, not lines', () => {
    expect(openAffixes(BOW())).toEqual({ prefix: 1, suffix: 2 })
    expect(openAffixes(item('Item Class: Jewels\nRarity: Rare\nX\nRuby\n--------\nItem Level: 80\n--------\n{ Prefix Modifier "A" (Tier: 1) }\n5% increased Damage\n10% increased Area\n'))).toEqual({ prefix: 1, suffix: 2 })
  })
  it('follows a base that allows another number', () => {
    expect(openAffixes(item('Item Class: Rings\nRarity: Rare\nX\nRing\n--------\nItem Level: 80\n--------\n{ Implicit Modifier }\n+1 Suffix Modifier allowed\n--------\n{ Prefix Modifier "A" (Tier: 1) }\n+50 to maximum Life\n'))).toEqual({ prefix: 2, suffix: 4 })
  })
  it('says nothing when nothing can be added or the text does not tell', () => {
    expect(openAffixes(BOW('', '--------\nCorrupted\n'))).toBeNull()
    expect(openAffixes(BOW('', '--------\nMirrored\n'))).toBeNull()
    expect(openAffixes(item('Item Class: Rings\nRarity: Rare\nX\nRing\n--------\nItem Level: 80\n--------\n+50 to maximum Life\n'))).toBeNull()
  })
})

describe('catalyst quality', () => {
  it('adds what the header says to the roll and its range', () => {
    const ring = item(`Item Class: Rings
Rarity: Rare
Gale Coil
Sapphire Ring
--------
Quality (Life Modifiers): +20% (augmented)
--------
Item Level: 80
--------
{ Prefix Modifier "Hale" (Tier: 5) — Life — 20% Increased }
+69(60-79) to maximum Life
{ Suffix Modifier "of Regrowth" (Tier: 5) — Life — 20% Increased }
2.7(2.1-3) Life Regeneration per second
{ Suffix Modifier "of the Ice" (Tier: 5) — Elemental, Cold, Resistance }
+22(20-25)% to Cold Resistance
`)
    expect([ring.quality, ring.catalyst]).toEqual([20, 'Life'])
    expect(ring.mods.map((m) => [m.text, m.ranges?.[0], m.tags])).toEqual([
      ['+82 to maximum Life', [72, 94], ['Life']],
      ['3.24 Life Regeneration per second', [2.52, 3.6], ['Life']],
      ['+22% to Cold Resistance', [20, 25], ['Elemental', 'Cold', 'Resistance']]
    ])
  })
})

describe('the search', () => {
  const filters = (more: Partial<CheckFilters>): CheckFilters => ({ status: 'securable', useBaseType: false, useItemLevel: false, itemLevelMin: null, corrupted: null, unidentified: null, equipment: [], stats: [], ...more })
  const query = (more: Partial<CheckFilters>) => (buildQuery({ item: BOW(), baseType: 'Warmonger Bow', category: 'weapon.bow', filters: filters(more) }) as never as { query: { stats: unknown[]; filters: Record<string, { filters: unknown }> } }).query
  it('asks for quality, mirrored and sanctified items', () => {
    const f = query({ quality: { on: true, min: 28 }, mirrored: true, sanctified: true }).filters
    expect(f.type_filters.filters).toMatchObject({ quality: { min: 28 } })
    expect(f.misc_filters.filters).toEqual({ mirrored: { option: 'true' }, sanctified: { option: 'true' } })
    expect(query({ quality: { on: false, min: 28 }, mirrored: false }).filters.misc_filters).toBeUndefined()
  })
  it('leaves out weapons with the other elements', () => {
    expect(query({ element: { type: 'cold', on: true } }).stats[0]).toEqual({
      type: 'not',
      filters: ['explicit.stat_709508406', 'rune.stat_709508406', 'explicit.stat_3336890334', 'rune.stat_3336890334'].map((id) => ({ id }))
    })
    expect(query({ element: { type: 'cold', on: false } }).stats).toBeUndefined()
  })
  it('asks for new listings, a currency and one per seller, and only what the site knows', () => {
    expect(query({ listedWithin: '3days', pricedIn: 'divine', onePerSeller: true }).filters.trade_filters.filters).toEqual({
      indexed: { option: '3days' },
      price: { option: 'divine' },
      collapse: { option: 'true' }
    })
    expect(query({ listedWithin: 'x', pricedIn: 'y' }).filters.trade_filters).toBeUndefined()
  })
})

it('steps whole numbers by one, others by a tenth, and ten times that with Shift', () => {
  expect([stepped(62, 1), stepped(62, -1, true), stepped(2.4, 1), stepped(1.05, -1), stepped(2.4, 1, true)]).toEqual([63, 52, 2.5, 0.95, 3.4])
})
