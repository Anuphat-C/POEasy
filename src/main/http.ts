import { app } from 'electron'

/**
 * Every request names the app honestly. poe.ninja and GGG both ask tools to identify
 * themselves, and block clients that pretend to be a browser and hammer endpoints.
 */
export function userAgent(): string {
  return `POEasy/${app.getVersion()} (PoE2 desktop helper; Electron ${process.versions.electron})`
}

export async function getJson(url: string, timeoutMs = 15000): Promise<unknown> {
  const res = await fetch(url, {
    headers: { 'User-Agent': userAgent(), Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs)
  })
  if (!res.ok) throw new Error(`${new URL(url).host} answered HTTP ${res.status}`)
  return res.json()
}
