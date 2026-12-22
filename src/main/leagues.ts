import type { League } from '@shared/types'
import { getJson } from './http'

let cache: { at: number; leagues: League[] } | null = null

/** PoE2 leagues from the official trade site. Public, no login needed. */
export async function listLeagues(): Promise<League[]> {
  if (cache && Date.now() - cache.at < 6 * 60 * 60 * 1000) return cache.leagues
  const data = (await getJson('https://www.pathofexile.com/api/trade2/data/leagues')) as {
    result?: { id: string; text: string; realm?: string }[]
  }
  const leagues = (data.result ?? [])
    .filter((l) => !l.realm || l.realm === 'poe2')
    .map((l) => ({ id: l.id, text: l.text }))
  cache = { at: Date.now(), leagues }
  return leagues
}
