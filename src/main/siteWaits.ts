import { readFileSync, writeFileSync } from 'node:fs'

/**
 * Sites that answered "too many requests", and until when. Nothing is asked of them before then:
 * asking again can lengthen a lockout. Kept on disk, so starting POEasy again does not forget it.
 */
const waits = new Map<string, number>()
/** No site asks for longer; more would be a wrong clock or a broken file. */
const LONGEST_MS = 24 * 3600_000
/** When the answer does not say how long. */
const UNSAID_S = 60
let file: string | null = null
let tell: (line: string) => void = () => undefined

/** A site is not asked, because it wants to be left alone for a while. */
export class SiteWaitError extends Error {
  constructor(
    readonly host: string,
    readonly retryInSeconds: number
  ) {
    super(`${host} asked to wait ${retryInSeconds} s`)
  }
}

/** Reads the waits of the last run and keeps new ones there; `log` gets a line for each new one. */
export function keepWaitsIn(path: string, log: (line: string) => void = () => undefined): void {
  file = path
  tell = log
  try {
    const now = Date.now()
    for (const [host, until] of Object.entries(JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>))
      if (typeof until === 'number' && until > now && until - now <= LONGEST_MS) waits.set(host, until)
  } catch {
    // None yet.
  }
}

/** A line for the diary, so that the next lockout can be traced to what was asked before it. */
export const noteAsked = (line: string): void => tell(line)

/** Milliseconds until the site may be asked again; 0 when it may be now. */
export const siteWaitMs = (host: string): number => Math.max(0, (waits.get(host) ?? 0) - Date.now())

/** Notes a 429 answer. Returns the seconds to wait. */
export function noteWait(host: string, headers: Headers): number {
  const said = Number(headers.get('retry-after'))
  const ms = Math.min((Number.isFinite(said) && said > 0 ? said : UNSAID_S) * 1000, LONGEST_MS)
  if (ms > siteWaitMs(host)) {
    waits.set(host, Date.now() + ms)
    tell(`${host} asked to wait ${Math.ceil(ms / 1000)} s`)
    try {
      if (file) writeFileSync(file, JSON.stringify(Object.fromEntries([...waits].filter(([, until]) => until > Date.now()))))
    } catch {
      // Then it is known until POEasy closes.
    }
  }
  return Math.ceil(siteWaitMs(host) / 1000)
}
