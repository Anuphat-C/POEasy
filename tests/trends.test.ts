import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('electron', () => ({ app: { getVersion: () => '0.0.0' } }))
import { parseExchange } from '../src/main/prices/ninja'
import { PriceTrends, dailyPoints, dailyRates } from '../src/main/prices/trends'
import { dayChange, niceTicks, sparkIn, unitFor, valuesIn } from '../src/shared/trend'
import { formatPercent } from '../src/shared/format'
import type { PriceEntry } from '../src/shared/types'

const HOUR = 3_600_000
const entry = (id: string, divine: number | null, more: Partial<PriceEntry> = {}): PriceEntry => ({ id, name: id, category: 'Currency', image: null, divine, exalted: null, chaos: null, volume: null, change7d: null, page: `page-${id}`, ...more })
const pair = (id: string, ...days: [string, number, number][]) => ({ id, history: days.map(([d, rate, volume]) => ({ timestamp: `2026-12-${d}T00:00:00Z`, rate, volumePrimaryValue: volume })) })
const ORB = { pairs: [pair('exalted', ['31', 300, 9], ['30', 200, 9]), pair('chaos', ['31', 20, 9], ['30', 10, 9])] }
const at = (d: string): number => Date.parse(`2026-12-${d}T00:00:00Z`)

let dir: string
beforeEach(() => void (dir = mkdtempSync(join(tmpdir(), 'poeasy-trends-'))))

describe('daily prices', () => {
  const rates = dailyRates(ORB)
  it('go by what most of it was paid with that day, in every currency, oldest first', () => {
    const json = { pairs: [pair('divine', ['31', 0.5, 1], ['30', 0.2, 50]), pair('chaos', ['31', 8, 40], ['30', 3, 2])] }
    expect(dailyPoints(json, rates)).toEqual([
      { at: at('30'), divine: 0.2, exalted: 40, chaos: 2 },
      { at: at('31'), divine: 0.4, exalted: 120, chaos: 8 }
    ])
  })
  it('have quiet days too, by what it is mostly paid with, and survive garbage', () => {
    const quiet = { pairs: [pair('divine', ['30', 90, 0]), pair('chaos', ['31', 8, 3], ['30', 5, 0])] }
    expect(dailyPoints(quiet, rates).map((p) => p.chaos)).toEqual([5, 8])
    for (const bad of [null, {}, { pairs: 'x' }, { pairs: [null, { id: 'divine', history: [null, { timestamp: 'x', rate: 1 }] }] }]) expect(dailyPoints(bad, rates)).toEqual([])
  })
  it('of a divine orb are what it was worth in the others', () => {
    expect(dailyPoints(null, rates, true)).toEqual([
      { at: at('30'), divine: 1, exalted: 200, chaos: 10 },
      { at: at('31'), divine: 1, exalted: 300, chaos: 20 }
    ])
  })
})

describe('hourly prices', () => {
  const offline = async (): Promise<never> => Promise.reject(new Error('offline'))
  it('are noted each hour, kept on disk, and shown also when poe.ninja does not answer', async () => {
    const now = Date.now()
    const first = new PriceTrends(dir, offline)
    await first.note('L', now - 2 * HOUR, [entry('a', 2)], 300, 20)
    await first.note('L', now - HOUR, [entry('a', 3), entry('new', 1)], 310, 20)
    const again = new PriceTrends(dir, offline)
    const trend = await again.of('L', entry('a', 3))
    expect(trend.hourly).toEqual([
      { at: now - 2 * HOUR, divine: 2, exalted: 600, chaos: 40 },
      { at: now - HOUR, divine: 3, exalted: 930, chaos: 60 }
    ])
    expect(trend.error).toContain('offline')
    expect((await again.of('L', entry('new', 1))).hourly).toHaveLength(1)
    expect((await again.of('Other', entry('a', 3))).hourly).toEqual([])
  })
  it('count a second look in the same hour once, drop what is over three days old, and items that are gone', async () => {
    const now = Date.now()
    const t = new PriceTrends(dir, offline)
    await t.note('L', now - 80 * HOUR, [entry('a', 1), entry('gone', 1)], 300, 20)
    await t.note('L', now - 5 * 60_000, [entry('a', 2)], 300, 20)
    await t.note('L', now, [entry('a', 2.5)], null, null)
    expect((await t.of('L', entry('a', 2))).hourly).toMatchObject([{ divine: 2.5, exalted: 750 }])
    const saved = JSON.parse(readFileSync(join(dir, 'trends-l.json'), 'utf8'))
    expect([saved.at.length, Object.keys(saved.divine)]).toEqual([1, ['a']])
  })
  it('start anew over a broken file', async () => {
    writeFileSync(join(dir, 'trends-l.json'), JSON.stringify({ league: 'L', at: [1, 2], exalted: [1], chaos: [1, 2], divine: {} }))
    const t = new PriceTrends(dir, offline)
    expect((await t.of('L', entry('a', 2))).hourly).toEqual([])
  })
})

it('asks poe.ninja for an item once, and again after it failed', async () => {
  let fail = true
  const ask = vi.fn(async (url: string) => {
    if (fail) throw new Error('down')
    return url.includes('divine-orb') ? ORB : { pairs: [pair('divine', ['31', 5, 3])] }
  })
  const t = new PriceTrends(dir, ask)
  expect((await t.of('L', entry('a', 5))).daily).toEqual([])
  fail = false
  await Promise.all([t.of('L', entry('a', 5)), t.of('L', entry('a', 5))])
  expect((await t.of('L', entry('a', 5))).daily).toHaveLength(1)
  expect(ask).toHaveBeenCalledTimes(4)
  expect(ask.mock.calls.at(-2)![0]).toContain('id=page-a')
})

describe('the graph', () => {
  it("reads yesterday's change from the seven day line", () => {
    const { entries } = parseExchange({ core: { primary: 'divine', rates: {} }, items: [{ id: 'm', name: 'M', detailsId: 'mm' }], lines: [{ id: 'm', primaryValue: 1, sparkline: { totalChange: 50, data: [0, null, 100, 50] } }] }, 'Currency')
    expect(entries[0]).toMatchObject({ page: 'mm', spark: [0, null, 100, 50] })
    expect(dayChange(entries[0].spark)).toBeCloseTo(-25)
    expect([dayChange(undefined), dayChange([5]), dayChange([null, 5])]).toEqual([null, null, null])
  })
  it('counts the seven days in the currency the price is shown in', () => {
    const chaos = entry('chaos', 0.05, { spark: [0, 100], tradedIn: 'divine' })
    const exalted = entry('exalted', 0.003, { spark: [0, 25], tradedIn: 'divine' })
    const alch = entry('alch', 0.004, { spark: [10, -50], tradedIn: 'chaos' })
    const close = (got: unknown, want: number[]): void => (got as number[]).forEach((v, i) => expect(v).toBeCloseTo(want[i]))
    close(sparkIn(alch, 'chaos', { chaos, exalted }), [10, -50])
    close(sparkIn(alch, 'divine', { chaos, exalted }), [10, 0])
    close(sparkIn(alch, 'exalted', { chaos, exalted }), [10, -20])
    // An orb paid for in the other one, and two that only know each other.
    const viaChaos = entry('exalted', 0.003, { spark: [0, -50], tradedIn: 'chaos' })
    close(sparkIn(entry('x', 1, { spark: [0, 0], tradedIn: 'divine' }), 'exalted', { chaos, exalted: viaChaos }), [0, 0])
    expect(sparkIn(alch, 'divine', { exalted: viaChaos, chaos: entry('chaos', 1, { spark: [1, 1], tradedIn: 'exalted' }) })).toEqual([10, -50])
    expect(sparkIn(alch, 'exalted', {})).toEqual([10, -50])
  })
  it('follows a price in a currency that is not the item itself', () => {
    expect(unitFor({ id: 'mirror', divine: 3000 }, 'exalted')).toBe('divine')
    expect(unitFor({ id: 'divine', divine: 1 }, 'exalted')).toBe('exalted')
    expect(unitFor({ id: 'exalted', divine: 0.003 }, 'exalted')).toBe('chaos')
    expect(unitFor({ id: 'chaos', divine: 0.05 }, 'chaos')).toBe('exalted')
    expect(unitFor({ id: 'alch', divine: 0.003 }, 'chaos')).toBe('chaos')
  })
  it('writes a change with its sign', () => {
    expect([formatPercent(null), formatPercent(0.04), formatPercent(-0.2, 0), formatPercent(-4.66), formatPercent(74.3)]).toEqual(['', '0%', '0%', '−4.7%', '+74%'])
  })
  it('has round numbers at the side that hold every price', () => {
    expect(niceTicks(1969, 3659)).toEqual([1500, 2000, 2500, 3000, 3500, 4000])
    expect(niceTicks(0.0021, 0.0034)[0]).toBeLessThanOrEqual(0.0021)
    for (const [a, b] of [[5, 5], [0, 0], [0.07, 0.3], [99, 101]]) {
      const t = niceTicks(a, b)
      expect(t.length).toBeGreaterThan(1)
      expect(t.length).toBeLessThan(8)
      expect(t[0]).toBeLessThanOrEqual(a)
      expect(t.at(-1)).toBeGreaterThanOrEqual(b)
    }
  })
  it('keeps the change of its first point, from the one before the range', () => {
    const p = [1, 2, 3].map((v, i) => ({ at: i, divine: v, exalted: v === 2 ? null : v, chaos: null }))
    expect(valuesIn(p, 'divine', 1)).toEqual([{ at: 1, value: 2, change: 100 }, { at: 2, value: 3, change: 50 }])
    expect(valuesIn(p, 'exalted').map((x) => x.at)).toEqual([0, 2])
  })
})
