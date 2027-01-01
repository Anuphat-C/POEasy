import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
vi.mock('electron', () => ({ app: { getVersion: () => '0.0.0' } }))
// Each test stands for a start of its own; the limits between searches have their own tests.
vi.mock('../src/main/pricecheck/rateLimiter', async (original) => {
  const real = await original<typeof import('../src/main/pricecheck/rateLimiter')>()
  class NoLimit extends real.RateLimiter {
    override async acquire(): Promise<void> {}
  }
  return { ...real, RateLimiter: NoLimit }
})
import { PriceCheckService } from '../src/main/pricecheck/service'
import { TradeData } from '../src/main/pricecheck/tradeData'

const HOUR = 60 * 60 * 1000
const LISTS = ['stats', 'items', 'filters', 'static']
/** What the trade site answers; `more` is what a new league added. */
const site = (more = false): Record<string, unknown> => ({
  stats: { result: [{ id: 'explicit', entries: [{ id: 'explicit.life', text: '# to maximum Life' }, ...(more ? [{ id: 'explicit.reap', text: '#% increased Reaping' }] : [])] }] },
  items: { result: [{ entries: [{ type: 'Ruby' }, { type: 'Ruby', name: more ? 'New Unique' : 'Old Unique' }, ...(more ? [{ type: 'Bone Scythe' }] : [])] }] },
  filters: { result: [{ id: 'type_filters', filters: [{ id: 'category', option: { options: [{ id: null, text: 'Any' }, { id: 'weapon', text: 'Any Weapon' }, ...(more ? [{ id: 'weapon.scythe', text: 'Two-Handed Scythe' }] : [])] } }] }] },
  static: { result: [{ id: 'Currency', entries: [{ id: 'divine' }] }, ...(more ? [{ id: 'Scythes', entries: [{ id: 'x' }] }] : [])] }
})
let dir: string
const save = (age: number, lists = LISTS): void => {
  for (const n of lists) writeFileSync(join(dir, `trade-${n}.json`), JSON.stringify({ at: Date.now() - age, data: site()[n] }))
}
const answer = (lists: Record<string, unknown>) =>
  vi.fn(async (url: string, _init?: unknown) => {
    const name = String(url).split('/').at(-1)!
    return new Response(JSON.stringify(lists[name] ?? { id: 'x', total: 0, result: [] }), { headers: { 'content-type': 'application/json' } })
  })
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'poeasy-trade-'))))
afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

it('uses an old copy at once and replaces it in the background', async () => {
  save(24 * HOUR)
  let let_go = (): void => {}
  const held = new Promise<void>((r) => (let_go = r))
  const reply = answer(site(true))
  vi.stubGlobal('fetch', async (url: string) => (await held, reply(url)))
  const trade = new TradeData(dir)
  await trade.ready()
  expect(trade.uniquesOn('Ruby')).toEqual(['Old Unique'])
  let_go()
  await vi.waitFor(() => expect(trade.uniquesOn('Ruby')).toEqual(['New Unique']))
  expect(readFileSync(join(dir, 'trade-items.json'), 'utf8')).toContain('New Unique')
  expect(await trade.bulkGroups()).toEqual(['Currency', 'Scythes'])
})

it('does not ask the site while the copy is fresh, and looks again when the app stays open', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  save(1000)
  const fetch = answer(site(true))
  vi.stubGlobal('fetch', fetch)
  const trade = new TradeData(dir)
  await trade.ready()
  expect(fetch).not.toHaveBeenCalled()
  vi.setSystemTime(Date.now() + 7 * HOUR)
  await trade.ready()
  await vi.waitFor(() => expect(trade.uniquesOn('Ruby')).toEqual(['New Unique']))
  expect(fetch).toHaveBeenCalledTimes(LISTS.length)
  await trade.ready()
  expect(fetch).toHaveBeenCalledTimes(LISTS.length)
})

it('fetches the lists an older version did not keep, without waiting for them', async () => {
  save(1000, ['stats', 'items'])
  const fetch = answer(site())
  vi.stubGlobal('fetch', fetch)
  const trade = new TradeData(dir)
  expect((await trade.ready()).classes.size).toBe(0)
  await vi.waitFor(async () => expect(await trade.bulkGroups()).toEqual(['Currency']))
})

it('keeps the good copy when the site answers with nothing in it', async () => {
  save(24 * HOUR)
  vi.stubGlobal('fetch', answer({ ...site(true), stats: { result: [] } }))
  const trade = new TradeData(dir)
  await trade.ready()
  expect(await trade.lookForNew()).toBe(false)
  expect((await trade.ready()).stats.has('explicit.life')).toBe(true)
  expect(readFileSync(join(dir, 'trade-stats.json'), 'utf8')).toContain('explicit.life')
})

it('looks for newer lists when an item is new in the game, then reads it again', async () => {
  vi.useFakeTimers({ toFake: ['Date'] })
  save(2 * HOUR)
  const fetch = answer(site(true))
  vi.stubGlobal('fetch', fetch)
  const s = new PriceCheckService(new TradeData(dir), { get: () => undefined, uniques: () => [], toDivine: () => 1 } as never, () => 'Test')
  const scythe = (mod: string): string => `Item Class: Two Hand Scythes\nRarity: Rare\nDoom Reaper\nBone Scythe\n--------\nItem Level: 80\n--------\n{ Prefix Modifier "Reaping" (Tier: 1) }\n${mod}\n`
  await s.open(scythe('20(10-30)% increased Reaping'))
  expect(s.view).toMatchObject({ category: null, filters: { stats: [{ statId: null }] } })
  await vi.waitFor(() => expect(s.view).toMatchObject({ category: 'weapon.scythe', filters: { stats: [{ statId: 'explicit.reap' }] } }))
  const asked = (): number => fetch.mock.calls.filter(([u]) => String(u).includes('/data/')).length
  expect(asked()).toBe(LISTS.length)
  // A line the site never lists does not ask again every time.
  await s.open(scythe('20(10-30)% increased Nonsense'))
  await s.open(scythe('20(10-30)% increased Nonsense'))
  expect(asked()).toBe(LISTS.length)
})
