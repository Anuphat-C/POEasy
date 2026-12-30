import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getVersion: () => '0.0.0' } }))
import { PriceCheckService, defaultMax, lessIsMore } from '../src/main/pricecheck/service'
import { StatIndex, statVariant } from '../src/main/pricecheck/stats'
import { TradeData } from '../src/main/pricecheck/tradeData'

const STATS = JSON.parse(readFileSync(join(__dirname, 'fixtures/stats-relics.json'), 'utf8'))
const index = new StatIndex(STATS)
const find = (text: string) => index.match({ text, kind: 'explicit', values: [...text.matchAll(/[+-]?\d+(?:\.\d+)?/g)].map((m) => Number(m[0])) }, null, statVariant('Relics'))

/** Every mod a relic can have (poe2db, December 2026), as the game words it. */
const MODS = [
  '25% increased maximum Life', '30% increased maximum Honour', '29% increased Honour restored', 'Gain 59 Sacred Water at the start of the Trial',
  '70% increased Armour, Evasion and Energy Shield', 'Traps deal 10% reduced Damage', '7% increased Movement Speed',
  'Monsters have 15% chance to drop double Sacred Water', 'Fountains have 15% chance to grant double Sacred Water',
  '18% increased quantity of Relics dropped by Monsters', '+0.7 metres to Dodge Roll distance', '20% reduced Slowing Potency of Debuffs on You',
  'Hits against you have 25% reduced Critical Damage Bonus', '+22% to Honour Resistance', '25% increased quantity of Keys dropped by Monsters',
  'Rare Monsters deal 5% reduced Damage', 'Rare Monsters take 5% increased Damage', 'Bosses deal 5% reduced Damage', 'Bosses take 5% increased Damage'
]
const UNIQUE = [
  'Zarokh, the Temporal drops an additional Barya', 'Your Armour, Evasion and Energy Shield are zero', 'Zarokh, the Temporal drops Against the Darkness',
  'Zarokh, the Temporal deals 100% more Damage', 'Zarokh, the Temporal takes 75% less Damage', 'Zarokh, the Temporal drops Sandstorm Visage', 'Cannot restore Honour',
  "Zarokh, the Temporal drops Sekhema's Resolve", 'Rooms are unknown on the Trial Map', 'Zarokh, the Temporal drops Temporalis', 'Damage taken cannot be Absorbed',
  'Maximum Honour is 1', 'Cannot be used with Trials below level 80', 'Zarokh, the Temporal drops Blessed Bonds', 'Cannot have Boons', 'This item is destroyed when applied to a Trial'
]

describe('relics', () => {
  it('have every mod searched in the list of their own', () => {
    expect([...MODS, ...UNIQUE].filter((m) => !find(m)?.stat.id.startsWith('sanctum.'))).toEqual([])
    expect(find('7% increased Movement Speed')).toMatchObject({ stat: { id: 'sanctum.stat_1416455556' }, value: 7 })
    expect(find('20% reduced Slowing Potency of Debuffs on You')?.value).toBe(-20)
  })
  it('are searched for as much of a "reduced" mod or more, which is a lower number', () => {
    expect(lessIsMore('18% reduced Slowing Potency of Debuffs on You', -18)).toBe(true)
    expect(lessIsMore('Hits against you have 25% reduced Critical Damage Bonus', 25)).toBe(false)
    expect([defaultMax(-18), defaultMax(-18, 0), defaultMax(-8)]).toEqual([-16, -18, -7])
  })
  it('leave other gear with the plain mods', () => {
    expect(index.match({ text: '30% increased Movement Speed', kind: 'explicit', values: [30] }, 'armour', statVariant('Boots'))?.stat.id).toBe('explicit.stat_2250533757')
  })
  it('are searched on their base by what is ticked, not by item level', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'poeasy-relic-'))
    writeFileSync(join(dir, 'trade-stats.json'), JSON.stringify({ at: Date.now(), data: STATS }))
    writeFileSync(join(dir, 'trade-items.json'), JSON.stringify({ at: Date.now(), data: { result: [{ id: 'sanctum', label: 'Sanctum', entries: [{ type: 'Seal Relic' }] }] } }))
    const s = new PriceCheckService(new TradeData(dir), { get: () => undefined, uniques: () => [], toDivine: () => 1 } as never, () => 'Test')
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ id: 'x', total: 0, result: [] })))
    await s.open(
      'Item Class: Relics\nRarity: Magic\nHasted Seal Relic of Investigation\n--------\nItem Level: 82\n--------\n{ Prefix Modifier "Hasted" (Tier: 1) }\n7(7-10)% increased Movement Speed\n{ Suffix Modifier "of Investigation" (Tier: 1) }\n18(16-20)% increased quantity of Relics dropped by Monsters\n--------\nPlace this item on the Relic Altar at the start of the Trial of the Sekhemas\n'
    )
    vi.unstubAllGlobals()
    expect(s.view.filters!.stats.map((x) => [x.statId, x.enabled])).toEqual([['sanctum.stat_1416455556', false], ['sanctum.stat_1680962389', false]])
    expect(s.view.filters).toMatchObject({ useBaseType: true, useItemLevel: false })
    expect(s.view.baseType).toBe('Seal Relic')
  })
})
