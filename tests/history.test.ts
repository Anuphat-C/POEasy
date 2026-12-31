import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { PriceHistory } from '../src/main/pricecheck/history'
import { HISTORY_SIZE } from '../src/shared/history'
import type { PriceCheckView } from '../src/shared/pricecheck'

const RATES = { exaltedPerDivine: 300, chaosPerDivine: 20 }
const HOUR = 3_600_000
const folder = (): string => mkdtempSync(join(tmpdir(), 'poeasy-history-'))
let id = 0
const view = (over: Partial<PriceCheckView> = {}): PriceCheckView =>
  ({ id: ++id, phase: 'done', item: { rarity: 'Rare', name: 'Gale Coil' }, title: 'Gale Coil', baseType: 'Sapphire Ring', image: null, league: 'Test', choices: [], filters: null, ninja: null, bulk: null, result: { typicalDivine: 2, total: 40 }, ...over }) as never
const waiting = (over: Partial<PriceCheckView> = {}): PriceCheckView => view({ phase: 'ready', result: null, ...over })

describe('PriceHistory', () => {
  it('adds an item when it opens and its price when it is known', () => {
    const h = new PriceHistory(folder())
    const v = waiting()
    h.note(v, 'ring', RATES, 1000)
    expect(h.list).toMatchObject([{ title: 'Gale Coil', worth: null, from: null, before: null }])
    h.note({ ...v, phase: 'searching' }, 'ring', RATES, 1500)
    h.note({ ...v, phase: 'done', result: { typicalDivine: 2, total: 40 } as never }, 'ring', RATES, 2000)
    expect(h.list).toHaveLength(1)
    expect(h.list[0]).toMatchObject({ worth: { divine: 2, exalted: 600, chaos: 40 }, from: 'trade', listed: 40, before: null })
  })
  it("shows POEasy's own picture where an older version kept poe.ninja's", () => {
    const h = new PriceHistory(folder())
    h.note(view({ title: 'Divine Orb', image: 'https://assets.poe.ninja/poe2/items/x.webp' }), 'orb', RATES, 1000)
    expect(h.list[0].image).toBe('poeasy-art://item/Divine%20Orb')
  })
  it('says what kind of item it is', () => {
    const h = new PriceHistory(folder())
    h.note(view(), 'Item Class: Rings\r\nRarity: Rare\r\nGale Coil', RATES, 1000)
    expect(h.list[0]).toMatchObject({ itemClass: 'Rings' })
    expect(h.list[0]).not.toHaveProperty('text')
  })
  it('keeps the price when a stricter search finds nothing', () => {
    const h = new PriceHistory(folder())
    const v = view()
    h.note(v, 'ring', RATES, 1000)
    h.note({ ...v, result: { typicalDivine: null, total: 0 } as never }, 'ring', RATES, 60 * HOUR)
    expect(h.list[0]).toMatchObject({ worth: { divine: 2 }, listed: 40, before: null })
  })
  it('puts the earlier price beside the new one when it is checked again later', () => {
    const h = new PriceHistory(folder())
    h.note(view(), 'ring', RATES, 0)
    h.note(view({ title: 'Other' }), 'other', RATES, HOUR)
    h.note(view({ result: { typicalDivine: 3, total: 9 } as never }), 'ring', RATES, 2 * HOUR)
    expect(h.list.map((i) => i.title)).toEqual(['Gale Coil', 'Other'])
    expect(h.list[0]).toMatchObject({ worth: { divine: 3 }, before: { at: 0, worth: { divine: 2 } } })
    // A second look right after is not another check.
    h.note(view({ result: { typicalDivine: 4, total: 9 } as never }), 'ring', RATES, 2 * HOUR + 60_000)
    expect(h.list[0]).toMatchObject({ worth: { divine: 4 }, before: { at: 0 } })
  })
  it('counts the whole stack of a currency', () => {
    const h = new PriceHistory(folder())
    h.note(waiting({ ninja: { divine: 0.5 } as never, bulk: { size: 10 } as never }), 'orbs', RATES, 0)
    expect(h.list[0]).toMatchObject({ worth: { divine: 5 }, from: 'ninja', stack: 10 })
  })
  it('survives a restart, keeps no more than it should and hides the item text from the window', () => {
    const dir = folder()
    const h = new PriceHistory(dir)
    for (let i = 0; i < HISTORY_SIZE + 5; i++) h.note(view({ title: `Item ${i}` }), `item ${i}`, RATES, i)
    h.flush()
    const again = new PriceHistory(dir)
    expect(again.list).toHaveLength(HISTORY_SIZE)
    expect(again.list[0]).not.toHaveProperty('text')
    expect(again.get(again.list[0].id)?.text).toBe(`item ${HISTORY_SIZE + 4}`)
    expect(existsSync(join(dir, 'price-history.json.tmp'))).toBe(false)
  })
  it('forgets one or all, also what is still on screen', () => {
    const dir = folder()
    const h = new PriceHistory(dir)
    h.note(view(), 'a', RATES, 0)
    const v = view()
    h.note(v, 'b', RATES, 0)
    h.remove(h.list[0].id)
    h.note({ ...v, result: null }, 'b', RATES, 1)
    expect(h.list).toHaveLength(1)
    h.remove()
    h.flush()
    expect(JSON.parse(readFileSync(join(dir, 'price-history.json'), 'utf8'))).toEqual([])
  })
})
