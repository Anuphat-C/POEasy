import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getVersion: () => '0.0.0' } }))
import { parseItemText } from '../src/main/pricecheck/parser'
import { PriceCheckService } from '../src/main/pricecheck/service'
import { StatIndex } from '../src/main/pricecheck/stats'
import { TradeData } from '../src/main/pricecheck/tradeData'

const LORE = 'Her endeavours to halt the Waking Decay demanded blood,\nand the nations fell over themselves to answer her call.'
const HINT = 'Place into an allocated Jewel Socket on the Passive Skill Tree. Right click to remove from the Socket.'
const jewel = (name: string, mods: string): string =>
  `Item Class: Jewels\nRarity: Unique\n${name}\nDiamond\n--------\nLimited to: 1\n--------\nItem Level: 82\n--------\n${mods}\n--------\n${LORE}\n--------\n${HINT}\n`
const NAMES = ['Grants Lesser Resilience Affinity', 'Grants Moderate Resilience Affinity', 'Grants Greater Vitae Affinity']
const DETAILED = jewel("Pale Sovereign's Demand", NAMES.map((n) => `{ Unique Modifier }\n${n}(...) — Unscalable Value`).join('\n'))
const PLAIN = jewel("Pale Sovereign's Demand", NAMES.join('\n'))

describe('uniques whose mods have no numbers', () => {
  it('list their mods, and keep the lore apart', () => {
    for (const text of [DETAILED, PLAIN]) {
      const item = parseItemText(text)!
      expect(item.mods.map((m) => m.text)).toEqual(NAMES)
      expect(item.other).toEqual([...LORE.split('\n'), HINT])
    }
  })
  it('leave other uniques as they were', () => {
    const item = parseItemText(jewel('Some Jewel', '+10 to Strength\nOnslaught'))!
    expect(item.mods.map((m) => m.text)).toEqual(['+10 to Strength', 'Onslaught'])
    const unknown = parseItemText(`Item Class: Jewels\nRarity: Unique\nDiamond\n--------\nItem Level: 82\n--------\nUnidentified\n--------\n${HINT}\n`)!
    expect(unknown.mods).toEqual([])
  })
  it('can be ticked, each as what the site calls it', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'poeasy-wordy-'))
    const start = "Can Allocate Passive Skills from the Ranger's starting point"
    const entries = [...NAMES, start].map((text, i) => ({ id: `explicit.stat_1|${i}`, text, type: 'explicit' }))
    writeFileSync(join(dir, 'trade-stats.json'), JSON.stringify({ at: Date.now(), data: { result: [{ id: 'explicit', entries }] } }))
    writeFileSync(join(dir, 'trade-items.json'), JSON.stringify({ at: Date.now(), data: { result: [{ id: 'jewel', label: 'Jewels', entries: [{ type: 'Diamond' }] }] } }))
    vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ id: 'x', total: 0, result: [] })))
    const s = new PriceCheckService(new TradeData(dir), { get: () => undefined, uniques: () => [], toDivine: () => 1 } as never, () => 'Test')
    await s.open(DETAILED)
    expect(s.view.filters!.stats.map((x) => [x.statId, x.enabled, !!x.fixed])).toEqual([0, 1, 2].map((i) => [`explicit.stat_1|${i}`, false, false]))
    await s.open(jewel('Split Personality', `{ Unique Modifier }\n${start}`))
    expect(s.view.filters!.stats.map((x) => [x.statId, !!x.fixed])).toEqual([['explicit.stat_1|3', false]])
    vi.unstubAllGlobals()
  })
})

describe('mods the trade site words in another way', () => {
  const index = new StatIndex({
    result: [
      {
        id: 'explicit',
        entries: [
          ['2626360934', 'Wind Skills which can be boosted by Elemental Ground Surfaces count\nas being boosted by Chilled Ground'],
          ['4224965099', 'Lightning Damage of Enemies Hitting you is Lucky'],
          ['3386654651', 'Hits with this Weapon Impale'],
          ['1509134228', '#% increased Physical Damage'],
          ['153446468', '-# seconds to Minion Revival timer when you cast Bunkerbuster']
        ].map(([n, text]) => ({ id: `explicit.stat_${n}`, text, type: 'explicit' }))
      }
    ]
  })
  it.each([
    ['Wind Skills which can be boosted by Elemental Ground Surfaces count\nas being boosted by Shocked Ground', '2626360934'],
    ['Lightning Damage of Enemies Hitting you is Unlucky', '4224965099'],
    ['Hits with this Weapon Impale 5 times', '3386654651'],
    ['No Physical Damage', '1509134228'],
    ['-1.5 seconds to Minion Revival timer when you cast Bunkerbuster', '153446468']
  ])('%s', (text, number) => {
    const item = parseItemText(`Item Class: Rings\nRarity: Unique\nX\nRing\n--------\nItem Level: 82\n--------\n{ Unique Modifier }\n${text}\n`)!
    const found = index.matchAll(item.mods, null)
    // The numbers on the item are not the site's, so none is searched with.
    expect(found.map((f) => [f.match?.stat.id, f.match?.value])).toEqual([[`explicit.stat_${number}`, null]])
  })
})
