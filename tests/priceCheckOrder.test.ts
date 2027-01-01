import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getVersion: () => '0.0.0' } }))
// Each test stands for a start of its own; the limits between searches have their own tests.
vi.mock('../src/main/pricecheck/rateLimiter', async (original) => {
  const real = await original<typeof import('../src/main/pricecheck/rateLimiter')>()
  class NoLimit extends real.RateLimiter {
    override async acquire(): Promise<void> {}
  }
  return { ...real, RateLimiter: NoLimit }
})

import { importance, modRank } from '../src/main/pricecheck/importance'
import { parseItemText } from '../src/main/pricecheck/parser'
import { PriceCheckService, rollMin } from '../src/main/pricecheck/service'
import { buildQuery } from '../src/main/pricecheck/tradeApi'
import { TradeData } from '../src/main/pricecheck/tradeData'
import { uniquePrice } from '../src/main/pricecheck/uniques'

const unique = (id: string, name: string, divine: number): never =>
  ({ id: `unique:${id}`, name, divine, exalted: divine * 300, chaos: null, change7d: 5, image: `https://web.poecdn.com/${id}.png` }) as never
const UNIQUES = [
  unique('grand-spectrum-ruby', 'Grand Spectrum', 32),
  unique('grand-spectrum-emerald', 'Grand Spectrum', 6),
  unique('prism-of-belief-diamond', 'Prism of Belief', 0.003),
  unique('pale-sovereigns-demand-diamond', "Pale Sovereign's Demand", 27)
]

const stat = (id: string, text: string) => ({ id: `explicit.${id}`, text, type: 'explicit' })
const STATS = {
  result: [
    {
      id: 'explicit',
      entries: [
        stat('life', '# to maximum Life'),
        stat('regen', '# Life Regeneration per second'),
        stat('cast', '#% increased Cast Speed'),
        stat('int', '# to Intelligence'),
        stat('es', '#% increased Energy Shield'),
        stat('max', '+#% to Maximum Lightning Resistance'),
        stat('light', '#% to Lightning Resistance'),
        stat('mage', "All Mage's Legacies have #% increased effect per duplicate Mage's Legacy you have"),
        ...['Amethyst', 'Gold', 'Topaz'].map((n, i) => stat(`legacy|${i + 1}`, `Legacy of ${n}`))
      ]
    },
    { id: 'rune', entries: [{ id: 'rune.life', text: '# to maximum Life', type: 'rune' }] }
  ]
}
const ITEMS = {
  result: [
    {
      entries: [
        { type: 'Ruby' },
        { type: 'Diamond' },
        { type: 'Emerald' },
        { type: 'Ruby', name: 'Grand Spectrum' },
        { type: 'Ruby', name: 'Split Personality' },
        { type: 'Emerald', name: 'Grand Spectrum' },
        { type: 'Diamond', name: 'Prism of Belief' },
        { type: 'Diamond', name: "Pale Sovereign's Demand" },
        { type: 'Diamond', name: 'INCOMPLETE' }
      ]
    }
  ]
}

const bodies: { query: Record<string, any> }[] = []
function service(): PriceCheckService {
  const dir = mkdtempSync(join(tmpdir(), 'poeasy-pc-'))
  writeFileSync(join(dir, 'trade-stats.json'), JSON.stringify({ at: Date.now(), data: STATS }))
  writeFileSync(join(dir, 'trade-items.json'), JSON.stringify({ at: Date.now(), data: ITEMS }))
  const prices = { get: () => undefined, uniques: () => UNIQUES, toDivine: () => 1 }
  return new PriceCheckService(new TradeData(dir), prices as never, () => 'Test')
}
const settled = (s: PriceCheckService): Promise<unknown> => vi.waitFor(() => expect(['done', 'choose']).toContain(s.view.phase))

beforeEach(() => {
  bodies.length = 0
  vi.stubGlobal('fetch', async (_url: string, init?: { body?: string }) => {
    if (init?.body) bodies.push(JSON.parse(init.body))
    return new Response(JSON.stringify({ id: 'x', total: 0, result: [] }))
  })
})
afterEach(() => vi.unstubAllGlobals())

const jewel = (base: string, flag = 'Unidentified'): string =>
  `Item Class: Jewels\nRarity: Unique\n${base}\n--------\nItem Level: 80\n--------\n${flag}\n--------\nPlace into an allocated Jewel Socket on the Passive Skill Tree.\n`

describe('unidentified uniques', () => {
  it('ask which unique it is, dearest first, before searching anything', async () => {
    const s = service()
    await s.open(jewel('Diamond'))
    expect(s.view.phase).toBe('choose')
    expect(s.view.choices.map((c) => c.name)).toEqual(["Pale Sovereign's Demand", 'Prism of Belief'])
    expect(s.view.choices[0]).toMatchObject({ image: 'https://web.poecdn.com/pale-sovereigns-demand-diamond.png', price: { divine: 27 } })
    expect(bodies).toHaveLength(0)
  })

  it('search the chosen one by name, among unidentified listings, with its price on its own base', async () => {
    const s = service()
    await s.open(jewel('Superior Ruby', 'Unidentified (Tier 3)'))
    // No price yet for one of them: it goes last but can still be picked.
    expect(s.view.choices.map((c) => [c.name, c.price?.divine])).toEqual([['Grand Spectrum', 32], ['Split Personality', undefined]])
    await s.choose('Grand Spectrum')
    await settled(s)
    expect(s.view).toMatchObject({ title: 'Grand Spectrum', baseType: 'Ruby', ninja: { divine: 32 } })
    expect(bodies[0].query).toMatchObject({ name: 'Grand Spectrum', type: 'Ruby' })
    expect(bodies[0].query.filters.misc_filters.filters.identified).toEqual({ option: 'false' })
    await s.choose(null)
    expect(s.view).toMatchObject({ phase: 'choose', title: 'Ruby' })
    await s.choose('Not on the list')
    expect(s.view.phase).toBe('choose')
  })

  it('go straight to the search when only one is made on the base', async () => {
    const s = service()
    await s.open(jewel('Emerald'))
    await settled(s)
    expect(s.view).toMatchObject({ title: 'Grand Spectrum', choices: [], ninja: { divine: 6 } })
    expect(bodies[0].query.type).toBe('Emerald')
  })

  it('leave identified ones alone', async () => {
    const s = service()
    await s.open('Item Class: Jewels\nRarity: Unique\nGrand Spectrum\nRuby\n--------\nItem Level: 80\n--------\n2% increased Spirit per socketed Grand Spectrum\n')
    await settled(s)
    expect(s.view.filters!.unidentified).toBeNull()
    expect(bodies[0].query.filters.misc_filters.filters.identified).toBeUndefined()
  })
})

describe('the order of mods', () => {
  it('knows what buyers pay for, for when a search has no room for every tick', () => {
    expect(importance('30% increased Movement Speed')).toBe(3)
    expect(importance('+13 to Intelligence')).toBe(2)
    expect(importance('+90 to Stun Threshold')).toBe(1)
    expect(importance('+64 to maximum Life per Socket filled')).toBe(4)
    expect(modRank({ text: '+69 to maximum Life', tier: 1 })).toBeGreaterThan(modRank({ text: '9% increased Cast Speed', tier: 4 }))
    expect(modRank({ text: '+13 to Intelligence', tier: 1 })).toBeLessThan(modRank({ text: '+69 to maximum Life', tier: 9 }))
  })

  it('is the one in the game, with nothing ticked, and searches once a mod is picked', async () => {
    const s = service()
    await s.open(
      `Item Class: Rings\nRarity: Rare\nGale Coil\nSapphire Ring\n--------\nItem Level: 81\n--------\n{ Suffix Modifier "of the Lizard" (Tier: 1) }\n2.7(2.1-3) Life Regeneration per second\n{ Suffix Modifier "of the Philosopher" (Tier: 6) }\n+13(13-16) to Intelligence\n{ Prefix Modifier "Hale" (Tier: 5) }\n+69(60-79) to maximum Life\n{ Suffix Modifier "of Skill" (Tier: 2) }\n9(9-12)% increased Cast Speed\n`
    )
    expect(s.view.filters!.stats.map((x) => [x.text, x.enabled, x.tier])).toEqual([
      ['2.7 Life Regeneration per second', false, 1],
      ['+13 to Intelligence', false, 6],
      ['+69 to maximum Life', false, 5],
      ['9% increased Cast Speed', false, 2]
    ])
    // The bar goes from nothing to the best roll of the tier; the minimum still starts by Settings.
    expect(s.view.filters!.stats.map((x) => [x.bounds, x.min])).toEqual([
      [{ min: 0, max: 3 }, 2.4],
      [{ min: 0, max: 16 }, 11],
      [{ min: 0, max: 79 }, 62],
      [{ min: 0, max: 12 }, 8]
    ])
    expect(s.view.phase).toBe('ready')
    expect(bodies).toHaveLength(0)
    const filters = structuredClone(s.view.filters!)
    filters.stats[2].enabled = true
    await s.search(filters)
    expect(s.view.phase).toBe('done')
    expect(bodies[0].query.stats).toEqual([{ type: 'and', filters: [{ id: 'explicit.life', value: { min: 62 } }] }])
  })
  it('still searches a rare by itself when it is unidentified, and a weapon by its damage', async () => {
    const s = service()
    await s.open('Item Class: Rings\nRarity: Rare\nSapphire Ring\n--------\nItem Level: 81\n--------\nUnidentified\n')
    // Searching, not waiting for a pick; the shared rate limit decides when the site is asked.
    expect(s.view.phase).not.toBe('ready')
    await s.open('Item Class: Bows\nRarity: Rare\nDoom Wing\nWarmonger Bow\n--------\nPhysical Damage: 180-320\nAttacks per Second: 1.38\n--------\nItem Level: 82\n--------\n{ Prefix Modifier "Hale" (Tier: 5) }\n+69(60-79) to maximum Life\n')
    expect(s.view.phase).not.toBe('ready')
    expect(s.view.filters!.equipment.filter((e) => e.enabled)).toMatchObject([{ id: 'dps', min: 372 }])
  })
})

describe('rolls of a unique', () => {
  const SPARK = `Item Class: Foci\nRarity: Unique\nThe Eternal Spark\nCrystal Focus\n--------\nItem Level: 81\n--------\n{ Unique Modifier — Resistance }\n+5% to Maximum Lightning Resistance\n(Maximum Resistances cannot be raised above 90%)\n{ Unique Modifier — Defences }\n56(50-70)% increased Energy Shield\n{ Unique Modifier — Resistance }\n+26(20-30)% to Lightning Resistance\n`
  it('are told from the mods every copy has, with what they can roll', async () => {
    const s = service()
    await s.open(SPARK)
    expect(s.view.filters!.stats.map((x) => [x.text, x.bounds, !!x.fixed])).toEqual([
      ['+5% to Maximum Lightning Resistance', undefined, true],
      ['56% increased Energy Shield', { min: 50, max: 70 }, false],
      ['+26% to Lightning Resistance', { min: 20, max: 30 }, false]
    ])
  })
  it('start their minimum a part of the roll range lower, never under the lowest roll', () => {
    expect(rollMin(56, { min: 50, max: 70 })).toBe(54)
    expect(rollMin(51, { min: 50, max: 70 }, 25)).toBe(50)
    expect(rollMin(-15, { min: -20, max: -10 })).toBe(-16)
    expect(rollMin(2.7, { min: 2.1, max: 3 })).toBe(2.6)
    // A roll of a few steps is not taken down a whole one.
    expect(rollMin(2, { min: 1, max: 2 })).toBe(2)
  })
  it('reach as far as a copy whose roll corrupting pushed past them', async () => {
    const s = service()
    await s.open(
      `Item Class: Foci\nRarity: Unique\nThe Eternal Spark\nCrystal Focus\n--------\nItem Level: 81\n--------\n{ Unique Modifier — Defences }\n74(50-70)% increased Energy Shield\n{ Unique Modifier — Resistance }\n+18(20-30)% to Lightning Resistance\n--------\nCorrupted\n`
    )
    // The minimum never leaves the item itself out of its own search.
    expect(s.view.filters!.stats.map((x) => [x.bounds, x.min])).toEqual([
      [{ min: 50, max: 74 }, 72],
      [{ min: 18, max: 30 }, 18]
    ])
  })
  it('are read from the text, words that were picked included', () => {
    const [, es] = parseItemText(SPARK)!.mods
    expect(es).toMatchObject({ values: [56], ranges: [[50, 70]] })
    const belt = parseItemText('Item Class: Belts\nRarity: Unique\nMageblood\nUtility Belt\n--------\n{ Unique Modifier }\nLegacy of Topaz(Amethyst-Topaz) — Unscalable Value\n{ Unique Modifier }\nAdds 5(3-7) to 10(9-12) Fire Damage\n--------\n')!
    expect(belt.mods[0]).toMatchObject({ text: 'Legacy of Topaz', choice: true })
    expect(belt.mods[1].ranges).toEqual([[3, 7], [9, 12]])
  })
})

it('finds a price by name and base', () => {
  expect(uniquePrice(UNIQUES, 'Grand Spectrum', 'Emerald')?.divine).toBe(6)
  expect(uniquePrice(UNIQUES, 'Grand Spectrum', 'Sapphire')).toBeNull()
})

describe('the Legacies of a Mageblood', () => {
  const belt = (...names: string[]): string =>
    `Item Class: Belts\nRarity: Unique\nMageblood\nUtility Belt\n--------\nItem Level: 81\n--------\n${names.map((n) => `{ Unique Modifier }\nLegacy of ${n}(Amethyst-Topaz) — Unscalable Value\n`).join('')}{ Unique Modifier }\nAll Mage's Legacies have 40(25-50)% increased effect per duplicate Mage's Legacy you have\n`
  const open = async (...names: string[]): Promise<PriceCheckService['view']> => {
    const s = service()
    await s.open(belt(...names))
    return s.view
  }
  const statsOf = (v: PriceCheckService['view'], change: (s: any) => void = () => {}): any[] => {
    const filters = structuredClone(v.filters!)
    filters.stats.forEach(change)
    return (buildQuery({ item: v.item!, baseType: v.baseType, category: v.category, filters }).query as any).stats
  }
  const ids = ['explicit.legacy|1', 'explicit.legacy|2', 'explicit.legacy|3']
  const atLeast = (min: number): unknown[] => ids.map((id) => ({ id, value: { min } }))

  it('are listed once and ticked, with the number of duplicates', async () => {
    const v = await open('Topaz', 'Gold', 'Topaz', 'Topaz')
    expect(v.filters!.stats.map((x) => [x.text, x.enabled, x.min])).toEqual([
      ['Duplicates: 2', true, 2],
      ['Legacy of Topaz', true, null],
      ['Legacy of Gold', true, null],
      ["All Mage's Legacies have 40% increased effect per duplicate Mage's Legacy you have", false, 38]
    ])
    // Three of a kind passes both steps for one Legacy, two pairs pass the first step twice.
    expect(statsOf(v)).toEqual([
      { type: 'and', filters: [{ id: 'explicit.legacy|3' }, { id: 'explicit.legacy|2' }] },
      { type: 'count', value: { min: 2 }, filters: [...atLeast(2), ...atLeast(3)] }
    ])
  })
  it('are searched by the one that repeats when its number is given', async () => {
    const v = await open('Topaz', 'Gold', 'Topaz', 'Topaz')
    expect(statsOf(v, (s) => { if (s.statId === 'explicit.legacy|3') s.min = s.copies })).toEqual([
      { type: 'and', filters: [{ id: 'explicit.legacy|3', value: { min: 3 } }, { id: 'explicit.legacy|2' }] }
    ])
  })
  it('take one filter a Legacy for one duplicate and for four of a kind', async () => {
    const pair = await open('Topaz', 'Gold', 'Topaz', 'Amethyst')
    expect(pair.filters!.stats[0].text).toBe('Duplicates: 1')
    expect(statsOf(pair)[1]).toEqual({ type: 'count', value: { min: 1 }, filters: atLeast(2) })
    expect(statsOf(await open('Gold', 'Gold', 'Gold', 'Gold'))[1]).toEqual({ type: 'count', value: { min: 1 }, filters: atLeast(4) })
  })
  it('have no line for duplicates on a belt without any', async () => {
    const v = await open('Topaz', 'Gold', 'Amethyst')
    expect(v.filters!.stats.some((s) => s.repeats)).toBe(false)
    expect(statsOf(v)).toEqual([{ type: 'and', filters: [{ id: 'explicit.legacy|3' }, { id: 'explicit.legacy|2' }, { id: 'explicit.legacy|1' }] }])
  })
})
