import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getVersion: () => '0.0.0' } }))

import { listingRows, percentText } from '../src/shared/listingOrder'
import { readSellerItem } from '../src/main/pricecheck/sellerItem'
import { sellerText } from '../src/main/pricecheck/sellerText'
import { PriceCheckService } from '../src/main/pricecheck/service'
import { TradeData } from '../src/main/pricecheck/tradeData'
import { type BuildStatRow, type ListingSlot, impactOf } from '../src/shared/build'
import type { Listing } from '../src/shared/pricecheck'

const RAW = {
  name: 'Vengeance Knot',
  typeLine: 'Sapphire Ring',
  baseType: 'Sapphire Ring',
  rarity: 'Rare',
  ilvl: 38,
  corrupted: true,
  properties: [{ name: 'Quality (Life Modifiers)', values: [['+20%', 1]] as [string, number][], displayMode: 0 }],
  implicitMods: ['+27% to [Resistances|Cold Resistance]'],
  explicitMods: [
    { description: '+69 to maximum [Life|Life]', hash: 'stat.explicit.stat_1' },
    { description: '9% increased [CastSpeed|Cast Speed]', hash: 'stat.explicit.stat_2', flags: { fractured: true } }
  ]
}

describe('sellerText', () => {
  it('writes a listing the way the game copies an item', () => {
    expect(sellerText(readSellerItem(RAW)!, 'Rings')).toBe(
      [
        'Item Class: Rings\nRarity: Rare\nVengeance Knot\nSapphire Ring',
        'Quality (Life Modifiers): +20%',
        'Item Level: 38',
        '+27% to Cold Resistance (implicit)',
        '+69 to maximum Life\n9% increased Cast Speed (fractured)',
        'Corrupted'
      ].join('\n--------\n')
    )
  })
  it('leaves unidentified items out', () => {
    expect(sellerText(readSellerItem({ ...RAW, identified: false })!, 'Rings')).toBeNull()
  })
})

const row = (stat: string, before: number, after: number): BuildStatRow => ({ group: 'player', stat, label: stat, diff: after - before, before, after, fmt: 'd', better: after > before })

describe('impactOf', () => {
  it('gives damage and effective HP in percent, and nothing for what does not move', () => {
    expect(impactOf([row('FullDPS', 200, 250), row('TotalEHP', 1000, 900)], 'FullDPS')).toEqual({ dps: 25, ehp: -10 })
    expect(impactOf([row('Life', 10, 20)], 'FullDPS')).toEqual({ dps: 0, ehp: 0 })
    expect(impactOf([row('FullDPS', 0, 250)], 'FullDPS').dps).toBeNull()
  })
})

const listing = (id: string, divine: number | null): Listing => ({ id, amount: 1, currency: 'divine', divine, indexed: '', seller: 'x', stack: null, itemLevel: null, item: null })
const slot = (dps: number, ehp: number, name = 'Ring 1'): ListingSlot => ({ slot: name, label: name, dps, ehp, chips: [] })

describe('listingRows', () => {
  const listings = [listing('bait', 0.01), listing('cheap', 1), listing('strong', 10), listing('tough', 4), listing('bad', 5), listing('unread', 6)]
  const impacts = {
    loading: false,
    by: { bait: [slot(50, 50)], cheap: [slot(5, 0)], strong: [slot(20, 0)], tough: [slot(1, 15)], bad: [slot(-5, -5)], unread: null }
  }
  const ids = (order: 'price' | 'dps' | 'ehp' | 'value'): string[] => listingRows(listings, 1, impacts, 'Ring 1', order).map((r) => r.listing.id)

  it('sorts by price, damage, effective HP and gain for the price, with bait last', () => {
    expect(ids('price')).toEqual(['bait', 'cheap', 'strong', 'tough', 'bad', 'unread'])
    expect(ids('dps')).toEqual(['strong', 'cheap', 'tough', 'bad', 'unread', 'bait'])
    expect(ids('ehp')).toEqual(['tough', 'cheap', 'strong', 'bad', 'unread', 'bait'])
    expect(ids('value')).toEqual(['cheap', 'tough', 'strong', 'bad', 'unread', 'bait'])
  })
  it('shows the slot the player looks at', () => {
    const two = { loading: false, by: { cheap: [slot(5, 0, 'Ring 1'), slot(-8, 0, 'Ring 2')] } }
    expect(listingRows([listings[1]], 0, two, 'Ring 2', 'price')[0].impact?.dps).toBe(-8)
    expect(listingRows([listings[1]], 0, two, null, 'price')[0].impact?.dps).toBe(5)
  })
  it('writes percentages short', () => {
    expect([4.23, -12.4, 0.01, null].map(percentText)).toEqual(['+4.2%', '−12%', '0%', ''])
  })
})

describe('listings on the build', () => {
  afterEach(() => vi.unstubAllGlobals())
  const STATS = { result: [{ id: 'explicit', entries: [{ id: 'explicit.stat_1', text: '# to maximum Life', type: 'explicit' }] }] }
  const ITEM = 'Item Class: Rings\nRarity: Rare\nGale Coil\nSapphire Ring\n--------\nItem Level: 45\n--------\n+69 to maximum Life\n'

  it('tries each one without asking the trade site for more', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'poeasy-li-'))
    writeFileSync(join(dir, 'trade-stats.json'), JSON.stringify({ at: Date.now(), data: STATS }))
    writeFileSync(join(dir, 'trade-items.json'), JSON.stringify({ at: Date.now(), data: { result: [{ entries: [{ type: 'Sapphire Ring' }] }] } }))
    const asked: string[] = []
    vi.stubGlobal('fetch', async (url: string, init?: { body?: string }) => {
      if (/\/api\/trade2\/(search|fetch)/.test(url)) asked.push(url)
      if (init?.body) return new Response(JSON.stringify({ id: 'q', total: 2, result: ['a', 'b'] }))
      return new Response(JSON.stringify({ result: ['a', 'b'].map((id) => ({ id, listing: { indexed: '2026-12-01T00:00:00Z', price: { amount: 1, currency: 'divine', type: '~price' } }, item: id === 'a' ? RAW : { ...RAW, identified: false } })) }))
    })
    const compare = vi.fn(async () => ({ item: { name: '', rarity: '' }, mainSkill: null, ms: 1, slots: [{ slot: 'Ring 1', label: 'Ring 1', rows: [row('FullDPS', 100, 110)] }] }))
    const prices = { get: () => undefined, uniques: () => [], toDivine: () => 1 }
    const s = new PriceCheckService(new TradeData(dir), prices as never, () => 'Test', { current: () => ({ name: 'Mine', dpsStat: 'FullDPS' }), compare })
    await s.open(ITEM)
    const filters = structuredClone(s.view.filters!)
    filters.stats.forEach((f) => (f.enabled = !!f.statId))
    await s.search(filters)
    await vi.waitFor(() => expect(s.view.impacts?.loading).toBe(false))
    expect(s.view.impacts!.by.a![0]).toMatchObject({ slot: 'Ring 1', dps: 10, ehp: 0 })
    expect(s.view.impacts!.by.b).toBeNull()
    // The player's own item and one listing: the other is unidentified.
    expect(compare).toHaveBeenCalledTimes(2)
    expect(asked).toHaveLength(2)

    // A rune put on or taken off keeps the ticks and spends no search until the player asks.
    await s.tryOn(null, filters)
    expect(s.view).toMatchObject({ phase: 'ready', result: null, filters: { stats: [{ enabled: true }] } })
    expect(asked).toHaveLength(2)

    // Opened again from the history: ticked as it was left, with the same minimums.
    const left = structuredClone(s.view.filters!)
    left.stats[0].min = 33
    await s.open(ITEM.replace('Gale Coil', 'Other Coil'))
    await s.open(ITEM, { chosen: null, filters: left })
    expect(s.view.filters!.stats[0]).toMatchObject({ enabled: true, min: 33 })
    expect(s.view.impacts).toBeNull()
  })
})
