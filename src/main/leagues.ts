import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import type { League, LeagueList } from '@shared/types'
import { siteJson } from './pricecheck/tradeApi'
import { RateLimitedError } from './pricecheck/rateLimiter'
import { SiteWaitError } from './siteWaits'

const ADDRESS = 'https://www.pathofexile.com/api/trade2/data/leagues'
const FRESH_MS = 24 * 60 * 60 * 1000
/** Offline, or the site is in trouble. */
const TRY_AGAIN_MS = 60_000

interface Saved {
  at: number
  leagues: League[]
}

/**
 * PoE2 leagues from the official trade site. Public, no login needed. The last list is kept on this
 * computer: it is enough for hours, and still there when the site does not answer.
 */
export class Leagues {
  private saved: Saved | null = null
  private asking: Promise<LeagueList> | null = null

  constructor(
    private readonly file: string,
    private readonly ask: () => Promise<unknown> = () => siteJson(ADDRESS)
  ) {
    try {
      const read = JSON.parse(readFileSync(file, 'utf8')) as Saved
      if (Array.isArray(read.leagues) && read.leagues.length && read.leagues.every((l) => typeof l?.id === 'string' && typeof l.text === 'string')) this.saved = read
    } catch {
      // The first start.
    }
  }

  list(): Promise<LeagueList> {
    const age = this.saved ? Date.now() - this.saved.at : Infinity
    if (age >= 0 && age < FRESH_MS) return Promise.resolve({ leagues: this.saved!.leagues, problem: null, retryAt: null })
    return (this.asking ??= this.refresh().finally(() => (this.asking = null)))
  }

  private async refresh(): Promise<LeagueList> {
    try {
      const data = (await this.ask()) as { result?: { id: string; text: string; realm?: string }[] }
      const leagues = (data.result ?? []).filter((l) => !l.realm || l.realm === 'poe2').map((l) => ({ id: l.id, text: l.text }))
      if (!leagues.length) throw new Error('no leagues in the answer')
      this.saved = { at: Date.now(), leagues }
      this.write()
      return { leagues, problem: null, retryAt: null }
    } catch (err) {
      // Asked to wait by the site, or kept back here so that it never has to.
      const busy = err instanceof SiteWaitError || err instanceof RateLimitedError
      return {
        leagues: this.saved?.leagues ?? [],
        problem: busy ? 'busy' : 'unreachable',
        retryAt: Date.now() + (busy ? err.retryInSeconds * 1000 : TRY_AGAIN_MS)
      }
    }
  }

  private write(): void {
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      writeFileSync(this.file, JSON.stringify(this.saved))
    } catch (err) {
      console.warn('[leagues] could not save:', err instanceof Error ? err.message : err)
    }
  }
}
