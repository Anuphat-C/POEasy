import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
vi.mock('electron', () => ({ app: { getVersion: () => '0.0.0' } }))
import { TradeData } from '../src/main/pricecheck/tradeData'

const DAY = 24 * 60 * 60 * 1000
const items = (name: string): unknown => ({ result: [{ entries: [{ type: 'Ruby' }, { type: 'Ruby', name }] }] })
let dir: string
const save = (age: number): void => {
  writeFileSync(join(dir, 'trade-stats.json'), JSON.stringify({ at: Date.now() - age, data: { result: [] } }))
  writeFileSync(join(dir, 'trade-items.json'), JSON.stringify({ at: Date.now() - age, data: items('Old Unique') }))
}
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'poeasy-trade-'))))
afterEach(() => vi.unstubAllGlobals())

it('uses a copy older than a day at once and replaces it in the background', async () => {
  save(2 * DAY)
  let answer = (): void => {}
  const held = new Promise<void>((r) => (answer = r))
  vi.stubGlobal('fetch', async (url: string) => {
    await held
    return new Response(JSON.stringify(String(url).endsWith('items') ? items('New Unique') : { result: [] }), { headers: { 'content-type': 'application/json' } })
  })
  const trade = new TradeData(dir)
  await trade.ready()
  expect(trade.uniquesOn('Ruby')).toEqual(['Old Unique'])
  answer()
  await vi.waitFor(() => expect(trade.uniquesOn('Ruby')).toEqual(['New Unique']))
  expect(readFileSync(join(dir, 'trade-items.json'), 'utf8')).toContain('New Unique')
})

it('does not ask the site while the copy is fresh', async () => {
  save(1000)
  const fetch = vi.fn()
  vi.stubGlobal('fetch', fetch)
  await new TradeData(dir).ready()
  expect(fetch).not.toHaveBeenCalled()
})
