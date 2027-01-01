import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('electron', () => ({ app: { getVersion: () => '0.0.0' } }))
import type { CheckFilters, StatFilter } from '../src/shared/pricecheck'
import type { SellerItem, SellerMod } from '../src/shared/sellerItem'
import { closest, elementCut, numberCut, statCut } from '../src/main/pricecheck/listingCheck'
import { parseItemText } from '../src/main/pricecheck/parser'
import { complexity } from '../src/main/pricecheck/queryLimit'

const line = (statId: string, text: string, value: number, more: Partial<StatFilter> = {}): StatFilter => ({ key: statId, statId, text, kind: 'explicit', value, enabled: true, min: value, max: null, ...more })
const seller = (mods: Partial<SellerMod>[], more: Partial<SellerItem> = {}): SellerItem =>
  ({ title: 'x', baseType: 'x', rarity: 'Rare', itemLevel: 80, quality: null, marks: [], numbers: [], mods: mods.map((m) => ({ text: '', kind: 'explicit', stat: null, ...m })), ...more }) as SellerItem

describe('a ticked line looked for on a listing', () => {
  const level = line('explicit.stat_1', '+3 to Level of all Attack Skills', 3)
  it('is there with a roll that is high enough, however the item got it', () => {
    const has = statCut(level).has!
    expect(has(seller([{ text: '+3 to Level of all Attack Skills', stat: 'stat_1' }]))).toBe(true)
    expect(has(seller([{ text: '+4 to Level of all Attack Skills', stat: 'stat_1', kind: 'crafted' }]))).toBe(true)
    expect(has(seller([{ text: '+2 to Level of all Attack Skills', stat: 'stat_1' }]))).toBe(false)
    expect(has(seller([{ text: '+3 to Level of all Attack Skills', stat: 'stat_1', kind: 'rune' }]))).toBe(false)
    expect(has(seller([]))).toBe(false)
  })
  it('counts only the same way of getting it when that was asked for', () => {
    const has = statCut({ ...level, origin: { id: 'fractured.stat_1', only: true } }).has!
    expect(has(seller([{ text: '+3 to Level of all Attack Skills', stat: 'stat_1', kind: 'fractured' }]))).toBe(true)
    expect(has(seller([{ text: '+3 to Level of all Attack Skills', stat: 'stat_1' }]))).toBe(false)
  })
  it('reads two numbers as their average, and leaves numbers that do not roll alone', () => {
    const adds = statCut(line('explicit.stat_2', 'Adds 10 to 20 Fire Damage', 15)).has!
    expect([adds(seller([{ text: 'Adds 12 to 18 Fire Damage', stat: 'stat_2' }])), adds(seller([{ text: 'Adds 10 to 19 Fire Damage', stat: 'stat_2' }]))]).toEqual([true, false])
    const per = statCut(line('explicit.stat_3', '2% increased Damage per 8 Armour', 2)).has!
    expect([per(seller([{ text: '2% increased Damage per 8 Armour', stat: 'stat_3' }])), per(seller([{ text: '1% increased Damage per 8 Armour', stat: 'stat_3' }]))]).toEqual([true, false])
  })
  it('reads other words for the same stat', () => {
    const arrow = statCut(line('explicit.stat_4', 'Bow Attacks fire an additional Arrow', 1, { min: 2 })).has!
    expect([arrow(seller([{ text: 'Bow Attacks fire 2 additional Arrows', stat: 'stat_4' }])), arrow(seller([{ text: 'Bow Attacks fire an additional Arrow', stat: 'stat_4' }]))]).toEqual([true, false])
    const requires = statCut(line('explicit.stat_5', '20% increased Attribute Requirements', 20, { min: 10 })).has!
    expect(requires(seller([{ text: '20% reduced Attribute Requirements', stat: 'stat_5' }]))).toBe(false)
  })
  it('adds up a total the way the site does, also over one line', () => {
    const has = statCut(line('pseudo.pseudo_total_elemental_resistance', '+40% total Elemental Resistance', 40, { kind: 'pseudo' })).has!
    expect(has(seller([{ text: '+45% to Fire Resistance' }]))).toBe(true)
    expect(has(seller([{ text: '+15% to Fire Resistance' }, { text: '+20% to Cold Resistance' }]))).toBe(false)
  })
  it('is not guessed at when it cannot be told', () => {
    expect(statCut({ ...level, repeats: ['a'] }).has).toBeNull()
    expect(statCut({ ...level, open: true }).has).toBeNull()
  })
  it('knows numbers and elements', () => {
    const dps = numberCut({ id: 'dps', label: 'Total DPS', value: 540.1, enabled: true, min: 540, max: null })
    const weapon = (value: number): SellerItem => seller([], { numbers: [{ id: 'dps', label: 'Total DPS', value }] })
    expect([dps.text, dps.has!(weapon(589)), dps.has!(weapon(531)), dps.has!(seller([]))]).toEqual(['Total DPS 540', true, false, false])
    expect(elementCut('fire').has!(seller([{ stat: 'stat_1037193709' }]))).toBe(false)
  })
})

it('shows the listings short of the least, and of what matters least', () => {
  const cut = (text: string) => ({ text, has: (i: SellerItem) => i.mods.some((m) => m.text === text) })
  const cuts = [cut('sockets'), cut('dps')]
  const l = (...texts: string[]) => ({ texts, item: seller(texts.map((text) => ({ text }))) })
  const got = (...list: ReturnType<typeof l>[]) => { const r = closest(list, cuts); return [r.shown.map((x) => x.texts.join()), r.short] }
  expect(got(l('dps'), l('dps', 'sockets'), l())).toEqual([['dps,sockets'], []])
  expect(got(l('sockets'), l('dps'), l())).toEqual([['dps'], [0]])
  expect(got(l())).toEqual([[''], [0, 1]])
})

describe('a crossbow with more ticked than fits in a search', () => {
  const BOW = parseItemText('Item Class: Crossbows\nRarity: Rare\nHorror Core\nEsoteric Crossbow\n--------\nItem Level: 81\n')!
  const MODS: [string, string, number][] = [
    ['explicit.stat_387439868', '133% increased Elemental Damage with Attacks', 133],
    ['explicit.stat_2523260499', '24% chance to double Projectiles of Merging Skills', 24],
    ['explicit.stat_3035140377', '+3 to Level of all Attack Skills', 3],
    ['explicit.stat_1303248024', '28% increased Magnitude of Ailments you inflict', 28]
  ]
  const FILTERS: CheckFilters = {
    status: 'securable', useBaseType: false, useItemLevel: false, itemLevelMin: 81, corrupted: null, unidentified: null,
    equipment: [{ id: 'dps', label: 'Total DPS', value: 540.1, enabled: true, min: 540, max: null }, { id: 'rune_sockets', label: 'Sockets', value: 3, enabled: true, min: 3, max: null }],
    stats: MODS.map(([id, text, value]) => line(id, text, value, { tier: 1 }))
  }
  /** One listing: its price, damage a second, sockets, and whether it has the ailment mod. */
  let market: [number, number, number, boolean][] = []
  let total = 0
  let bodies: any[] = []
  beforeEach(() => {
    vi.resetModules()
    bodies = []
    vi.stubGlobal('fetch', async (url: string, init?: { body?: string }) => {
      if (init?.body) {
        bodies.push(JSON.parse(init.body))
        return new Response(JSON.stringify({ id: 'q', total: total || market.length, result: market.map((_, i) => String(i)) }))
      }
      const ids = url.match(/fetch\/([^?]+)/)![1].split(',').map(Number)
      return new Response(JSON.stringify({ result: ids.map((i) => {
        const [amount, dps, sockets, ailments] = market[i]
        return {
          id: String(i), listing: { indexed: '2026-12-30T00:00:00Z', price: { amount, currency: 'divine', type: '~price' }, account: { name: `x${i}` } },
          item: {
            rarity: 'Rare', typeLine: 'Esoteric Crossbow', baseType: 'Esoteric Crossbow', ilvl: 81, sockets: Array(sockets).fill({}),
            properties: [{ name: '[Fire] Damage', values: [[`${dps}-${dps}`, 4]] }, { name: 'Attacks per Second', values: [['1.00', 0]] }],
            explicitMods: MODS.slice(0, ailments ? 4 : 3).map(([id, description]) => ({ description, hash: `stat.${id}` }))
          }
        }
      }) }))
    })
  })
  afterEach(() => { vi.unstubAllGlobals(); total = 0 })
  const search = async () => (await import('../src/main/pricecheck/tradeApi')).searchTrade('L', { item: BOW, baseType: BOW.typeLine, category: 'weapon.crossbow', filters: FILTERS }, (n) => n)

  it('searches for its mods, not for its damage and sockets', async () => {
    market = [[100, 589, 3, true]]
    const r = await search()
    expect(bodies).toHaveLength(1)
    expect(complexity(bodies[0])).toBeLessThanOrEqual(7)
    expect(bodies[0].query.filters.equipment_filters).toBeUndefined()
    expect(bodies[0].query.stats[0].filters.map((f: { id: string }) => f.id)).toEqual(MODS.slice(0, 3).map(([id]) => id))
    expect(r).toMatchObject({ total: 1, shortened: true, among: null, leftOut: [], typicalDivine: 100 })
  })
  it('prices it by the listings that have the rest too', async () => {
    market = [[15, 240, 3, true], [80, 589, 3, true], [90, 569, 2, true], [100, 560, 3, true]]
    expect(await search()).toMatchObject({ total: 2, leftOut: [], listings: [{ amount: 80 }, { amount: 100 }] })
  })
  it('says what the closest ones are short of when nobody sells its like', async () => {
    market = [[15, 240, 3, true], [80, 589, 2, true], [100, 569, 2, true]]
    const r = await search()
    expect(r).toMatchObject({ total: 2, leftOut: ['Sockets 3'], listings: [{ amount: 80 }, { amount: 100 }] })
    expect(r.typicalDivine).not.toBeNull()
  })
  it('gives no price when only cheaper ones were looked at', async () => {
    market = Array.from({ length: 100 }, (_, i) => [i + 1, 200, 2, false])
    total = 2445
    expect(await search()).toMatchObject({ among: { looked: 20, total: 2445 }, typicalDivine: null, leftOut: ['Sockets 3', 'Total DPS 540', '28% increased Magnitude of Ailments you inflict'] })
  })
})
