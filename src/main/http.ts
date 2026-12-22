import { app } from 'electron'

/**
 * Every request names the app honestly. poe.ninja and GGG both ask tools to identify
 * themselves, and block clients that pretend to be a browser and hammer endpoints.
 */
export function userAgent(): string {
  return `POEasy/${app.getVersion()} (PoE2 desktop helper; Electron ${process.versions.electron})`
}

/** Hosts that answered 429, and until when: no request goes to them before then (asking again can lengthen a lockout). */
const blockedUntil = new Map<string, number>()

export async function getJson(url: string, timeoutMs = 15000): Promise<unknown> {
  const host = new URL(url).host
  const until = blockedUntil.get(host) ?? 0
  if (Date.now() < until) throw new Error(`${host} asked to wait ${Math.ceil((until - Date.now()) / 1000)} s`)
  const res = await fetch(url, {
    headers: { 'User-Agent': userAgent(), Accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs)
  })
  if (res.status === 429) {
    const retry = Number(res.headers.get('retry-after'))
    blockedUntil.set(host, Date.now() + (Number.isFinite(retry) && retry > 0 ? retry : 60) * 1000)
  }
  if (!res.ok) throw new Error(`${host} answered HTTP ${res.status}`)
  return res.json()
}
