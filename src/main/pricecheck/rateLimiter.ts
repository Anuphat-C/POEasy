/**
 * Client-side limiter for one trade API policy. The trade site states its limits in
 * response headers, e.g. "X-Rate-Limit-Ip: 5:10:60,15:60:300" = 5 requests per 10 s
 * (60 s lockout when exceeded), 15 per 60 s, ... POEasy stays under them so a player
 * is never locked out by the tool.
 */
export interface Rule {
  max: number
  periodMs: number
}

export class RateLimitedError extends Error {
  constructor(readonly retryInSeconds: number) {
    super(`The trade site limits searches. Try again in ${retryInSeconds} s.`)
  }
}

export function parseRules(header: string | null): Rule[] {
  if (!header) return []
  return header
    .split(',')
    .map((r) => r.split(':').map(Number))
    .filter((p) => p.length >= 2 && p.every(Number.isFinite))
    .map(([max, period]) => ({ max, periodMs: period * 1000 }))
}

/**
 * Added to every window: a request counts from when it reaches the trade site, a little after it was
 * sent, so a slow one must not make a quick later one land inside the same window.
 */
const LATENCY_MS = 2000

/**
 * While another tool on this PC searches as well, places are left free in each window: one more than
 * its requests in the last minute, up to this many. Its latest ones only show in the trade site's
 * next answer, so going to the very limit would lock both tools out.
 */
const RESERVE = 3
const OTHERS_MS = 60_000

export class RateLimiter {
  /** When each request was made, oldest first. */
  private history: number[] = []
  private blockedUntil = 0
  /** When another tool's requests were noticed. */
  private others: number[] = []

  /** `rules` start as the known defaults and are replaced by what the server reports. */
  constructor(
    private rules: Rule[],
    private readonly now: () => number = Date.now,
    private readonly reserve = RESERVE,
    /** Milliseconds the whole site asked to be left alone for. */
    private readonly siteWaitMs: () => number = () => 0
  ) {}

  /** Milliseconds to wait before the next request is allowed. */
  waitMs(): number {
    const t = this.now()
    let wait = Math.max(0, this.blockedUntil - t, this.siteWaitMs())
    const others = this.others.filter((o) => t - o < OTHERS_MS).length
    const kept = others ? Math.min(this.reserve, others + 1) : 0
    for (const rule of this.rules) {
      const max = Math.max(1, rule.max - kept)
      const window = rule.periodMs + LATENCY_MS
      const recent = this.history.filter((h) => t - h < window)
      if (recent.length >= max) wait = Math.max(wait, recent[recent.length - max] + window - t)
    }
    return wait
  }

  /** Waits up to `maxWaitMs` for a free slot, otherwise throws RateLimitedError. */
  async acquire(maxWaitMs = 2500): Promise<void> {
    const until = this.now() + maxWaitMs
    // Looked at again after each wait: another search in line may have taken the free place.
    for (let wait = this.waitMs(); wait > 0; wait = this.waitMs()) {
      if (this.now() + wait > until) throw new RateLimitedError(Math.ceil(wait / 1000))
      await new Promise((r) => setTimeout(r, wait))
    }
    this.history.push(this.now())
    const longest = Math.max(0, ...this.rules.map((r) => r.periodMs))
    this.history = this.history.filter((h) => this.now() - h < longest + LATENCY_MS)
  }

  /**
   * Reads the limit headers of a response. Besides the rules, the trade site says how many
   * requests it has counted in each window ("X-Rate-Limit-Ip-State: 3:10:0,9:60:0"): searches made
   * in the browser, by another trade tool or before POEasy started all count against the same IP.
   * POEasy takes the server's count when it is higher than its own, so it stops before the limit
   * instead of walking into a lockout. The third number is an active lockout in seconds.
   */
  update(headers: Headers, status: number): void {
    const t = this.now()
    const policyRules = headers.get('x-rate-limit-rules')?.split(',') ?? []
    const rules = policyRules.flatMap((name) => parseRules(headers.get(`x-rate-limit-${name.trim().toLowerCase()}`)))
    if (rules.length) this.rules = rules
    for (const name of policyRules) {
      const state = headers.get(`x-rate-limit-${name.trim().toLowerCase()}-state`)
      const windows = (state?.split(',') ?? [])
        .map((part) => part.split(':').map(Number))
        .filter(([hits, period]) => Number.isFinite(hits) && Number.isFinite(period))
        .sort((a, b) => a[1] - b[1])
      let shorter = 0
      for (const [hits, period, restricted] of windows) {
        const periodMs = period * 1000
        const mine = this.history.filter((h) => t - h < periodMs + LATENCY_MS).length
        // Requests made elsewhere: as recent as they can be, which is before the next shorter window,
        // because that one did not count them. Ones from an hour ago must not hold up a search now.
        const at = shorter ? t - shorter - LATENCY_MS : t
        for (let i = mine; i < hits; i++) {
          this.history.push(at)
          this.others.push(at)
        }
        this.history.sort((a, b) => a - b)
        this.others = this.others.filter((o) => t - o < OTHERS_MS)
        shorter = periodMs
        if (restricted > 0) this.blockedUntil = Math.max(this.blockedUntil, t + restricted * 1000)
      }
    }
    if (status === 429) {
      const retry = Number(headers.get('retry-after'))
      this.blockedUntil = this.now() + (Number.isFinite(retry) && retry > 0 ? retry : 60) * 1000
    }
  }
}
