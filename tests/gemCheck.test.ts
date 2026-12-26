import { describe, expect, it } from 'vitest'
import { equipmentStats } from '../src/main/pricecheck/itemStats'
import { parseItemText } from '../src/main/pricecheck/parser'
import { buildQuery } from '../src/main/pricecheck/tradeApi'
import type { CheckFilters, EquipmentFilter } from '../src/shared/pricecheck'

const RAGE = `Item Class: Skill Gems
Rarity: Gem
Eternal Rage
--------
Buff, Persistent
Level: 18
Quality: +19% (augmented)
Reservation: 100 Spirit
--------
Requires: Level 78, 100 Str
--------
Sockets: G G
--------
While active, you Regenerate Rage.
--------
Regenerate 4.97 Rage per second
--------
Corrupted
`
/** The game leaves "Item Class" out for meta gems. */
const META = `Rarity: Gem
Cast on Critical
--------
Buff, Persistent, Trigger, Meta
Level: 20 (Max)
Reservation: 100 Spirit
--------
Requires: Level 84, 147 Int
--------
Sockets: G\u200b G G G G 
--------
54% increased Energy gained
--------
Support
--------
Has 10 maximum Energy per 0.1 seconds of base cast time of Socketed Spells
`
const SUPPORT = `Item Class: Support Gems
Rarity: Gem
Martial Tempo
--------
Support, Attack
--------
Support Requirements: +5 Dex
--------
Supported Skills have 25% more Attack Speed
`

const read = (text: string): NonNullable<ReturnType<typeof parseItemText>> => parseItemText(text)!
const rows = (text: string): [string, number, boolean, number | null][] => equipmentStats(read(text)).map((e) => [e.id, e.value, e.enabled, e.min])
const queryFor = (text: string, change: (e: EquipmentFilter[]) => void = () => {}): { type: string; stats: unknown; filters: Record<string, { filters: unknown }> } => {
  const item = read(text)
  const equipment = equipmentStats(item)
  change(equipment)
  const filters: CheckFilters = { status: 'securable', useBaseType: true, useItemLevel: false, itemLevelMin: null, corrupted: item.corrupted, unidentified: null, equipment, stats: [] }
  return buildQuery({ item, baseType: item.typeLine, category: 'gem.activegem', filters }).query as never
}

describe('skill gems in the price check', () => {
  it('are read by level, quality and sockets, with no mods', () => {
    expect(read(RAGE)).toMatchObject({ typeLine: 'Eternal Rage', gemLevel: 18, quality: 19, gemSockets: 2, runeSockets: 0, corrupted: true, mods: [] })
    expect(read(META)).toMatchObject({ itemClass: 'Skill Gems', typeLine: 'Cast on Critical', gemLevel: 20, quality: null, gemSockets: 5, corrupted: false, mods: [] })
    expect(parseItemText('Rarity: Rare\nDoom Shell\nAdvanced Chain Mail\n')).toBeNull()
  })
  it('offer the exact numbers, the valuable ones ticked', () => {
    expect(rows(RAGE)).toEqual([['gem_level', 18, false, 18], ['gem_quality', 19, true, 19], ['gem_sockets', 2, false, 2]])
    expect(rows(META)).toEqual([['gem_level', 20, true, 20], ['gem_quality', 0, false, null], ['gem_sockets', 5, true, 5]])
    expect(rows(SUPPORT)).toEqual([])
  })
  it('are searched with the trade site\'s own gem filters', () => {
    expect(queryFor(RAGE)).toMatchObject({
      type: 'Eternal Rage',
      stats: [{ type: 'and', filters: [] }],
      filters: { type_filters: { filters: { quality: { min: 19 } } }, misc_filters: { filters: { corrupted: { option: 'true' } } } }
    })
    const all = queryFor(RAGE, (list) => list.forEach((e) => (e.enabled = true)))
    expect(all.filters.misc_filters.filters).toEqual({ gem_level: { min: 18 }, gem_sockets: { min: 2 }, corrupted: { option: 'true' } })
    expect(all.filters.equipment_filters).toBeUndefined()
    // Ticked with nothing filled in searches for nothing.
    expect(queryFor(META, (list) => (list[1].enabled = true)).filters.type_filters).toBeUndefined()
  })
})
