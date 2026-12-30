import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CheckFilters, StatFilter } from '../src/shared/pricecheck'

vi.mock('electron', () => ({ app: { getVersion: () => '0' } }))
import { parseItemText } from '../src/main/pricecheck/parser'
import { QueryLimit, complexity, fitSearch, passes } from '../src/main/pricecheck/queryLimit'

const RING = parseItemText('Item Class: Rings\nRarity: Rare\nGale Coil\nSapphire Ring\n--------\nItem Level: 81\n--------\n+69 to maximum Life\n')!
const CHARM = parseItemText('Item Class: Charms\nRarity: Unique\nRite of Passage\nGolden Charm\n--------\nItem Level: 80\n--------\nPossessed by Spirit Of The Ox for 19 seconds on use\n')!
const stat = (n: number, more: Partial<StatFilter> = {}): StatFilter => ({ key: `s${n}`, statId: `explicit.stat_${n}`, text: `mod ${n}`, kind: 'explicit', value: 9, enabled: true, min: 9, max: null, ...more })
const filters = (more: Partial<CheckFilters>): CheckFilters => ({ status: 'securable', useBaseType: true, useItemLevel: false, itemLevelMin: 80, corrupted: false, unidentified: null, equipment: [], stats: [], ...more })
const stats = (n: number): StatFilter[] => Array.from({ length: n }, (_, i) => stat(i + 1))

describe('how much of a search the trade site takes', () => {
  it('is counted as the site did on 30 December 2026', () => {
    const and = (n: number) => ({ type: 'and', filters: Array(n).fill({}) })
    const count = (n: number) => ({ type: 'count', filters: Array(n).fill({}) })
    const rarity = { type_filters: { filters: { rarity: 1 } } }
    const corrupted = { misc_filters: { filters: { corrupted: 1 } } }
    const cost = (query: object): number => complexity({ query })
    const taken = [
      { name: 'n', type: 't', filters: { ...rarity, ...corrupted } },
      { name: 'n', type: 't', stats: [and(0)], filters: rarity },
      { type: 't', stats: [and(5)] },
      { type: 't', stats: [and(2)], filters: rarity },
      { type: 't', stats: [and(2)], filters: corrupted },
      { type: 't', filters: { type_filters: { filters: { rarity: 1, ilvl: 1 } }, ...corrupted } },
      { type: 't', stats: [count(3)] },
      { stats: [and(3)], filters: { type_filters: { filters: { category: 1 } } } },
      { stats: [and(1)], filters: { type_filters: { filters: { category: 1 } }, equipment_filters: { filters: { ar: 1 } } } },
      { type: 't', stats: [and(3)], filters: { trade_filters: { filters: { price: 1 } } } }
    ]
    const refused = [
      { name: 'n', type: 't', stats: [and(0)], filters: { ...rarity, ...corrupted } },
      { type: 't', stats: [and(6)] },
      { type: 't', stats: [and(3)], filters: rarity },
      { type: 't', stats: [and(1)], filters: { ...rarity, ...corrupted } },
      { type: 't', stats: [and(3)], filters: { type_filters: { filters: { ilvl: 1 } } } },
      { type: 't', stats: [and(2), count(2)] }
    ]
    expect(Math.max(...taken.map(cost))).toBe(7)
    expect(Math.min(...refused.map(cost))).toBe(8)
  })
  it('is only guessed after a refusal, and forgotten after an hour', () => {
    let t = 0
    const limit = new QueryLimit(() => t)
    expect(limit.max).toBe(Infinity)
    limit.refused(20)
    expect(limit.max).toBe(7)
    limit.refused(7)
    expect(limit.max).toBe(6)
    t = 61 * 60_000
    expect(limit.max).toBe(Infinity)
  })
})

describe('a listing checked by POEasy', () => {
  const item = { rarity: 'Rare', corrupted: false, ilvl: 80 }
  const listing = (more = {}) => ({ item: { ...item, ...more }, indexed: '2026-12-30T00:00:00Z', currency: 'divine' })
  const now = Date.parse('2026-12-30T05:00:00Z')
  it('has what the search left out', () => {
    const own = new Set(['rarity', 'corrupted', 'itemLevel'] as const)
    const f = filters({})
    expect(passes(own, f, false, listing(), now)).toBe(true)
    expect(passes(own, f, false, listing({ rarity: 'Unique' }), now)).toBe(false)
    expect(passes(own, f, false, listing({ corrupted: true }), now)).toBe(false)
    expect(passes(own, f, false, listing({ ilvl: 79 }), now)).toBe(false)
    expect(passes(new Set(), f, false, listing({ corrupted: true }), now)).toBe(true)
    const when = new Set(['listedWithin', 'pricedIn'] as const)
    expect(passes(when, filters({ listedWithin: '3hours' }), false, listing(), now)).toBe(false)
    expect(passes(when, filters({ listedWithin: '12hours', pricedIn: 'exalted_divine' }), false, listing(), now)).toBe(true)
    expect(passes(when, filters({ pricedIn: 'exalted' }), false, listing(), now)).toBe(false)
  })
})

describe('a search the site finds too long', () => {
  let bodies: any[] = []
  let pages = 0
  const result = (id: string, i: number) => ({
    id,
    listing: { indexed: '2026-12-30T00:00:00Z', price: { amount: i, currency: 'divine', type: '~price' }, account: { name: `x${i}` } },
    item: { rarity: 'Rare', typeLine: 'Sapphire Ring', baseType: 'Sapphire Ring', ilvl: 81, corrupted: i % 2 === 0 }
  })
  let max = 7
  beforeEach(() => {
    vi.resetModules()
    bodies = []
    pages = 0
    max = 7
    vi.stubGlobal('fetch', async (url: string, init?: { body?: string }) => {
      if (init?.body) {
        const body = JSON.parse(init.body)
        bodies.push(body.query)
        if (complexity(body) > max)
          return new Response(JSON.stringify({ error: { code: 2, message: 'Query is too complex. Please reduce the amount of filters used.\nLogging in will increase this limit.' } }), { status: 400 })
        return new Response(JSON.stringify({ id: 'q', total: 500, result: Array.from({ length: 100 }, (_, i) => String(i)) }))
      }
      pages++
      const ids = url.match(/fetch\/([^?]+)/)![1].split(',')
      return new Response(JSON.stringify({ result: ids.map((id) => result(id, Number(id))) }))
    })
  })
  afterEach(() => vi.unstubAllGlobals())
  const search = async (item: typeof RING, f: CheckFilters, times = 1) => {
    const { searchTrade } = await import('../src/main/pricecheck/tradeApi')
    let r!: Awaited<ReturnType<typeof searchTrade>>
    for (let i = 0; i < times; i++) r = await searchTrade('L', { item, baseType: item.typeLine, category: 'accessory.ring', filters: f }, (n) => n)
    return r
  }

  it('goes through as it is when the site takes it', async () => {
    max = 99
    const r = await search(RING, filters({ stats: stats(8) }))
    expect(bodies).toHaveLength(1)
    expect(bodies[0].filters.misc_filters.filters.corrupted).toEqual({ option: 'false' })
    expect([r.leftOut, r.listings.length, pages]).toEqual([[], 10, 1])
  })
  it('of a unique with nothing ticked needs no shortening', async () => {
    await search(CHARM, filters({}))
    expect(bodies).toHaveLength(1)
    expect(bodies[0]).toMatchObject({ name: 'Rite of Passage', type: 'Golden Charm' })
    expect(bodies[0].stats).toBeUndefined()
  })
  it('loses what the listings can be checked for, and keeps five mods on one base', async () => {
    const r = await search(RING, filters({ stats: stats(5) }), 2)
    // Refused once; the next search is short from the start.
    expect(bodies).toHaveLength(3)
    expect(bodies[1].filters).toBeUndefined()
    expect(bodies[1].stats[0].filters).toHaveLength(5)
    expect(r.leftOut).toEqual([])
    // Half of these are corrupted: more are fetched until there are enough, and none is shown.
    expect(r.listings.map((l) => l.amount)).toEqual([1, 3, 5, 7, 9, 11, 13, 15, 17, 19])
  })
  it('says which mods had no room, the least wanted first', async () => {
    const r = await search(RING, filters({ useBaseType: false, stats: stats(5) }))
    expect(bodies.at(-1).stats[0].filters.map((s: { id: string }) => s.id)).toEqual(['explicit.stat_1', 'explicit.stat_2', 'explicit.stat_3'])
    expect(r.leftOut).toEqual(['mod 5', 'mod 4'])
  })
  it('keeps what buyers pay for, wherever it stands in the list', async () => {
    const list = ['+12 to Dexterity', '+40 to Stun Threshold', '+60 to maximum Life', '+30% to Fire Resistance', '30% increased Movement Speed'].map((text, i) => stat(i + 1, { text }))
    const r = await search(RING, filters({ useBaseType: false, stats: list }))
    expect(r.leftOut).toEqual(['+40 to Stun Threshold', '+12 to Dexterity'])
  })
  it('gets shorter again if the site takes even less, and stops when nothing can go', async () => {
    max = 5
    const r = await search(RING, filters({ stats: stats(5) }))
    expect(r.leftOut).toEqual(['mod 5', 'mod 4'])
    max = 0
    vi.resetModules()
    await expect(search(CHARM, filters({}))).rejects.toThrow(/short searches/)
  })
  it('keeps corrupted when the item is, for few others are', () => {
    const build = (f: CheckFilters, own: ReadonlySet<string>) => ({
      query: { type: 't', stats: [{ type: 'and', filters: f.stats.filter((s) => s.enabled) }], filters: { ...(own.has('corrupted') ? {} : { misc_filters: { filters: { c: 1 } } }) } }
    })
    const fitted = fitSearch(filters({ corrupted: true, stats: stats(4) }), build, 7)
    expect([...fitted.own]).toEqual([])
    expect(fitted.leftOut).toEqual(['mod 4'])
  })
})
