import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('electron', () => ({ app: { getVersion: () => '0.0.0' } }))
import { parseItemText } from '../src/main/pricecheck/parser'
import { PriceCheckService, defaultMin } from '../src/main/pricecheck/service'
import { buildQuery } from '../src/main/pricecheck/tradeApi'
import { TradeData } from '../src/main/pricecheck/tradeData'

const stat = (type: string, id: string, text: string) => ({ id: `${type}.${id}`, text, type })
const STATS = {
  result: [
    {
      id: 'explicit',
      entries: [
        stat('explicit', 'life', '# to maximum Life'),
        stat('explicit', 'per10', '#% increased Attack Speed per 10 Dexterity'),
        stat('explicit', 'per20', '#% increased Attack Speed per 20 Dexterity'),
        stat('explicit', 'frenzy', 'Gain 1 Frenzy Charge every # second while at maximum Sacrificial Flame'),
        stat('explicit', 'flame', 'Gain #% of Damage as Extra Fire Damage per Sacrificial Flame'),
        stat('explicit', 'exp', '#% increased Experience gained per 5 Player levels'),
        stat('explicit', 'hides', 'Every 4 seconds, hide')
      ]
    },
    { id: 'fractured', entries: [stat('fractured', 'life', '# to maximum Life')] },
    { id: 'rune', entries: [stat('rune', 'per8', '# to maximum Life per 8 Armour on Equipped Helmet'), stat('rune', 'attr', '# to all Attributes')] }
  ]
}
async function open(text: string): Promise<PriceCheckService['view']> {
  const dir = mkdtempSync(join(tmpdir(), 'poeasy-num-'))
  writeFileSync(join(dir, 'trade-stats.json'), JSON.stringify({ at: Date.now(), data: STATS }))
  writeFileSync(join(dir, 'trade-items.json'), JSON.stringify({ at: Date.now(), data: { result: [{ entries: [{ type: 'Imperial Greathelm' }, { type: 'Leather Vest' }] }] } }))
  const s = new PriceCheckService(new TradeData(dir), { get: () => undefined, uniques: () => [], toDivine: () => 1 } as never, () => 'Test')
  await s.open(text)
  return s.view
}
const statsOf = (v: PriceCheckService['view'], pick: (s: any) => void): any =>
  ((f) => (f.stats.forEach(pick), (buildQuery({ item: v.item!, baseType: v.baseType, category: v.category, filters: f }).query as any).stats))(structuredClone(v.filters!))
beforeEach(() => void vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ id: 'x', total: 0, result: [] }))))
afterEach(() => vi.unstubAllGlobals())

const HELMET = `Item Class: Helmets\nRarity: Rare\nVortex Crown\nImperial Greathelm\n--------\nSockets: S S \n--------\nItem Level: 82\n--------\n+50 to all Attributes (rune)\n+1 to maximum Life per 8 Armour on Equipped Helmet (rune)\n--------\n{ Fractured Prefix Modifier "Fecund" (Tier: 1) — Life }\n+175(160-179) to maximum Life\n--------\nFractured Item\n`
const unique = (...mods: string[]): string => `Item Class: Body Armours\nRarity: Unique\nThe Wanderer\nLeather Vest\n--------\nItem Level: 79\n--------\n${mods.map((m) => `{ Unique Modifier }\n${m}\n`).join('')}--------\n"See how men of small ambition cling to the borders"\n- Serle, c. 399 BIC\n`

describe('the numbers a mod is searched by', () => {
  it('are those that roll, not the ones in its name', async () => {
    const v = await open(HELMET)
    expect(v.filters!.stats.map((s) => [s.statId, s.kind, s.value, s.min])).toEqual([
      ['rune.attr', 'rune', 50, 45],
      ['rune.per8', 'rune', 1, 1],
      ['explicit.life', 'fractured', 175, 157]
    ])
  })
  it('tell stats apart that differ in such a number only', async () => {
    const v = await open(unique('2% increased Attack Speed per 20 Dexterity', '4(3-5)% increased Attack Speed per 10 Dexterity'))
    expect(v.filters!.stats.map((s) => [s.statId, s.others, s.value, s.bounds])).toEqual([
      ['explicit.per20', undefined, 2, undefined],
      ['explicit.per10', undefined, 4, { min: 3, max: 5 }]
    ])
  })
  it('keep their sign, and are none when the stat has only numbers of its own', async () => {
    const v = await open(unique('1% reduced Experience gained per 5 Player levels', 'Every 4 seconds, hide'))
    expect(v.filters!.stats.map((s) => [s.statId, s.value])).toEqual([['explicit.exp', -1], ['explicit.hides', null]])
  })
  it('can be past the only roll there is, as corrupting makes them', async () => {
    const v = await open(unique('Gain 9(12)% of Damage as Extra Fire Damage per Sacrificial Flame', 'Gain 1 Frenzy Charge every 0.9(1) seconds while at maximum Sacrificial Flame'))
    expect(v.filters!.stats.map((s) => [s.statId, s.value, s.bounds, !!s.fixed])).toEqual([
      ['explicit.flame', 9, { min: 9, max: 12 }, false],
      ['explicit.frenzy', 0.9, { min: 0.9, max: 1 }, false]
    ])
  })
  it('start no whole step lower when they are small', () => {
    expect([1, 2, 3, 5, 8, 10].map((n) => defaultMin(n))).toEqual([1, 2, 3, 5, 7, 9])
    expect(defaultMin(3, 50)).toBe(2)
    expect(defaultMin(1, 90)).toBe(1)
  })
})

it('a number in the lore of a unique makes it no mod', () => {
  expect(parseItemText(unique('20% increased Experience gain'))!.mods.map((m) => m.text)).toEqual(['20% increased Experience gain'])
})

it('a fractured mod can be searched as fractured only', async () => {
  const v = await open(HELMET)
  const life = v.filters!.stats[2]
  expect(life.origin).toEqual({ id: 'fractured.life', only: false })
  const tick = (only: boolean) => (s: any) => s.key === life.key && ((s.enabled = true), (s.origin.only = only))
  expect(statsOf(v, tick(false))).toEqual([{ type: 'and', filters: [{ id: 'explicit.life', value: { min: 157 } }] }])
  expect(statsOf(v, tick(true))).toEqual([{ type: 'and', filters: [{ id: 'fractured.life', value: { min: 157 } }] }])
})
