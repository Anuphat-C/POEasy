import { app } from 'electron'
import { SiteWaitError, noteWait, siteWaitMs } from './siteWaits'

/**
 * Every request names the app honestly. poe.ninja and GGG both ask tools to identify
 * themselves, and block clients that pretend to be a browser and hammer endpoints.
 */
export function userAgent(): string {
  return `POEasy/${app.getVersion()} (PoE2 desktop helper; Electron ${process.versions.electron})`
}

export async function getJson(url: string, timeoutMs = 15000): Promise<unknown> {
  const host = new URL(url).host
  const wait = siteWaitMs(host)
  if (wait > 0) throw new SiteWaitError(host, Math.ceil(wait / 1000))
  const res = await fetch(url, {
    headers: { 'User-Agent': userAgent(), Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs)
  })
  if (res.status === 429) throw new SiteWaitError(host, noteWait(host, res.headers))
  if (!res.ok) throw new Error(`${host} answered HTTP ${res.status}`)
  return res.json()
}
