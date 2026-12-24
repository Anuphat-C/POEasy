import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RateLimiter } from '../src/main/pricecheck/rateLimiter'

const RULES = [
  { max: 5, periodMs: 10_000, lock: 60 },
  { max: 15, periodMs: 60_000, lock: 300 },
  { max: 30, periodMs: 300_000, lock: 1800 },
  { max: 600, periodMs: 21_600_000, lock: 3600 }
]

/** The trade site as its headers describe it: every tool on the PC counts against the same tally. */
class Site {
  hits: number[] = []
  lockouts = 0
  ask(): Headers {
    const t = Date.now()
    this.hits.push(t)
    const state = RULES.map((r) => {
      const n = this.hits.filter((h) => t - h < r.periodMs).length
      if (n > r.max) this.lockouts++
      return `${n}:${r.periodMs / 1000}:${n > r.max ? r.lock : 0}`
    })
    return new Headers({
      'x-rate-limit-rules': 'Ip',
      'x-rate-limit-ip': RULES.map((r) => `${r.max}:${r.periodMs / 1000}:${r.lock}`).join(','),
      'x-rate-limit-ip-state': state.join(',')
    })
  }
}

describe('searching quickly', () => {
  beforeEach(() => void vi.useFakeTimers({ now: 1_000_000_000 }))
  afterEach(() => void vi.useRealTimers())

  /** One search: waits its turn, reaches the site a little later, and is answered. Returns the wait. */
  async function search(limiter: RateLimiter, site: Site, latency = 150): Promise<number> {
    const wait = limiter.waitMs()
    const go = limiter.acquire(3_600_000)
    await vi.advanceTimersByTimeAsync(wait)
    await go
    await vi.advanceTimersByTimeAsync(latency)
    limiter.update(site.ask(), 200)
    return wait
  }
  const fresh = () => new RateLimiter(RULES.map(({ max, periodMs }) => ({ max, periodMs })))

  it('does not wait for searches another tool made long ago', async () => {
    const site = new Site()
    // An evening with another trade tool: 60 searches, the last one 6 minutes ago.
    for (let i = 0; i < 60; i++) site.hits.push(Date.now() - 360_000 - i * 120_000)
    const limiter = fresh()
    expect(await search(limiter, site)).toBe(0)
    expect(limiter.waitMs()).toBe(0)
    expect(await search(limiter, site)).toBe(0)
  })

  it('makes five searches in a row without waiting, then waits for the ten seconds only', async () => {
    const site = new Site()
    const limiter = fresh()
    const waits: number[] = []
    for (let i = 0; i < 6; i++) {
      waits.push(await search(limiter, site))
      await vi.advanceTimersByTimeAsync(1500)
    }
    expect(waits.slice(0, 5)).toEqual([0, 0, 0, 0, 0])
    expect(waits[5]).toBeGreaterThan(0)
    expect(waits[5]).toBeLessThan(5000)
    expect(site.lockouts).toBe(0)
  })

  it('is never locked out, however fast and slow the answers come', async () => {
    const site = new Site()
    const limiter = fresh()
    for (let i = 0; i < 80; i++) await search(limiter, site, [40, 900, 150, 1800, 60][i % 5])
    expect(site.lockouts).toBe(0)
  })

  it('leaves room for searches another tool is making right now', async () => {
    const site = new Site()
    const limiter = fresh()
    await search(limiter, site)
    site.ask()
    site.ask()
    site.ask()
    await search(limiter, site)
    // Five on the tally: the next one must wait.
    expect(limiter.waitMs()).toBeGreaterThan(5000)
    await search(limiter, site)
    expect(site.lockouts).toBe(0)
  })

  it('keeps places free only while another tool searches, and as many as it uses', async () => {
    const quick = async (limiter: RateLimiter, site: Site): Promise<number> => {
      let n = 0
      while (limiter.waitMs() === 0) {
        await search(limiter, site)
        n++
      }
      return n
    }
    const site = new Site()
    const limiter = fresh()
    await search(limiter, site)
    site.ask()
    await search(limiter, site)
    // Three on the tally, one of them not ours: the last two places stay free.
    expect(await quick(limiter, site)).toBe(0)
    expect(limiter.waitMs()).toBeLessThanOrEqual(12_000)
    await vi.advanceTimersByTimeAsync(75_000)
    expect(await quick(limiter, site)).toBe(5)
    expect(site.lockouts).toBe(0)
  })

  it('lets only as many through as fit when several wait at once', async () => {
    const limiter = new RateLimiter([{ max: 2, periodMs: 10_000 }])
    const went: number[] = []
    const start = Date.now()
    const all = Promise.all([1, 2, 3, 4, 5].map(() => limiter.acquire(120_000).then(() => went.push(Date.now() - start))))
    await vi.advanceTimersByTimeAsync(60_000)
    await all
    for (const t of went) expect(went.filter((x) => x >= t && x - t < 10_000).length).toBeLessThanOrEqual(2)
  })
})
