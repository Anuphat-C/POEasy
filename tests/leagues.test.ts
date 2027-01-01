import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('electron', () => ({ app: { getVersion: () => '0.0.0' } }))

const HOUR = 3600_000
const ANSWER = { result: [{ id: 'New League', text: 'New League', realm: 'poe2' }, { id: 'Old Game', text: 'Old Game', realm: 'pc' }, { id: 'Standard', text: 'Standard' }] }
const tooMany = (seconds?: string): Response => new Response('{}', { status: 429, headers: seconds ? { 'retry-after': seconds } : {} })
const good = (): Response => new Response(JSON.stringify(ANSWER), { headers: { 'content-type': 'application/json' } })

let dir: string
/** As after starting POEasy: nothing in memory, only what is on disk. */
async function start(log: string[] = []) {
  vi.resetModules()
  const waits = await import('../src/main/siteWaits')
  waits.keepWaitsIn(join(dir, 'site-waits.json'), (l) => log.push(l))
  const { Leagues } = await import('../src/main/leagues')
  const api = await import('../src/main/pricecheck/tradeApi')
  return { waits, api, leagues: new Leagues(join(dir, 'leagues.json')) }
}
beforeEach(() => (dir = mkdtempSync(join(tmpdir(), 'poeasy-leagues-'))))
afterEach(() => vi.unstubAllGlobals())

describe('the league list', () => {
  it('is asked once, kept on disk and used by the next start', async () => {
    const site = vi.fn(async () => good())
    vi.stubGlobal('fetch', site)
    const first = (await start()).leagues
    const [a, b] = await Promise.all([first.list(), first.list()])
    expect(a).toEqual({ leagues: [{ id: 'New League', text: 'New League' }, { id: 'Standard', text: 'Standard' }], problem: null, retryAt: null })
    expect(b).toEqual(a)
    expect(await (await start()).leagues.list()).toEqual(a)
    expect(site).toHaveBeenCalledTimes(1)
  })

  it('shows the last list when the site asks to wait, and does not ask again before then, not even after a restart', async () => {
    writeFileSync(join(dir, 'leagues.json'), JSON.stringify({ at: Date.now() - 24 * HOUR, leagues: [{ id: 'Last', text: 'Last' }] }))
    const site = vi.fn(async () => tooMany('330'))
    vi.stubGlobal('fetch', site)
    const log: string[] = []
    const list = await (await start(log)).leagues.list()
    expect(list).toMatchObject({ leagues: [{ id: 'Last' }], problem: 'busy' })
    expect(list.retryAt! - Date.now()).toBeGreaterThan(325_000)
    expect(log).toEqual(['trade site: list leagues', 'www.pathofexile.com asked to wait 330 s'])
    const again = await start()
    expect(await again.leagues.list()).toMatchObject({ leagues: [{ id: 'Last' }], problem: 'busy' })
    expect(again.api.searchWaitSeconds()).toBeGreaterThan(325)
    expect(site).toHaveBeenCalledTimes(1)
  })

  it('tells when there is no list at all and the site is out of reach', async () => {
    vi.stubGlobal('fetch', async () => {
      throw new TypeError('fetch failed')
    })
    const list = await (await start()).leagues.list()
    expect(list).toMatchObject({ leagues: [], problem: 'unreachable' })
    expect(list.retryAt! - Date.now()).toBeLessThanOrEqual(60_000)
    expect(existsSync(join(dir, 'leagues.json'))).toBe(false)
  })

  it('keeps the good list when the answer is empty, and ignores a broken file', async () => {
    writeFileSync(join(dir, 'leagues.json'), '{"at":1,"leagues":[{"id":5}]}')
    writeFileSync(join(dir, 'site-waits.json'), 'nonsense')
    vi.stubGlobal('fetch', async () => new Response('{"result":[]}'))
    expect(await (await start()).leagues.list()).toMatchObject({ leagues: [], problem: 'unreachable' })
  })
})

describe('waits a site asked for', () => {
  it('end, are never shortened, and a wait from a wrong clock is dropped', async () => {
    writeFileSync(join(dir, 'site-waits.json'), JSON.stringify({ 'a.test': Date.now() - 1000, 'b.test': Date.now() + 90 * 24 * HOUR, 'c.test': Date.now() + 60_000 }))
    const { waits } = await start()
    expect(waits.siteWaitMs('a.test')).toBe(0)
    expect(waits.siteWaitMs('b.test')).toBe(0)
    expect(waits.siteWaitMs('c.test')).toBeGreaterThan(55_000)
    expect(waits.noteWait('c.test', new Headers({ 'retry-after': '5' }))).toBeGreaterThan(55)
    expect(waits.noteWait('d.test', new Headers())).toBe(60)
    expect(Object.keys(JSON.parse(readFileSync(join(dir, 'site-waits.json'), 'utf8')))).toEqual(['c.test', 'd.test'])
  })

  it('a refused search holds the lists back too', async () => {
    const site = vi.fn(async () => tooMany('120'))
    vi.stubGlobal('fetch', site)
    const { api, leagues } = await start()
    await expect(api.request('https://www.pathofexile.com/api/trade2/search/poe2/X', api.siteLimiter([{ max: 5, periodMs: 10_000 }]))).rejects.toThrow('Try again in 120 s')
    expect(await leagues.list()).toMatchObject({ problem: 'busy' })
    expect(site).toHaveBeenCalledTimes(1)
  })

  it('lists count as searches: after five the next one has to wait', async () => {
    vi.stubGlobal('fetch', async () => good())
    const { api } = await start()
    for (let i = 0; i < 4; i++) await api.siteJson('https://www.pathofexile.com/api/trade2/data/x')
    expect(api.searchWaitSeconds()).toBe(0)
    await api.siteJson('https://www.pathofexile.com/api/trade2/data/x')
    expect(api.searchWaitSeconds()).toBeGreaterThan(5)
  })
})
