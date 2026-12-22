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

export class RateLimiter {
  private history: number[] = []
  private blockedUntil = 0

  /** `rules` start as the known defaults and are replaced by what the server reports. */
  constructor(
    private rules: Rule[],
    private readonly now: () => number = Date.now
  ) {}

  /** Milliseconds to wait before the next request is allowed. */
  waitMs(): number {
    const t = this.now()
    let wait = Math.max(0, this.blockedUntil - t)
    for (const rule of this.rules) {
      // Keep one request of headroom: other trade tools may share the player's IP.
      const max = Math.max(1, rule.max - 1)
      const recent = this.history.filter((h) => t - h < rule.periodMs)
      if (recent.length >= max) {
        const oldest = recent[recent.length - max]
        wait = Math.max(wait, oldest + rule.periodMs - t)
      }
    }
    return wait
  }

  /** Waits up to `maxWaitMs` for a free slot, otherwise throws RateLimitedError. */
  async acquire(maxWaitMs = 2500): Promise<void> {
    const wait = this.waitMs()
    if (wait > maxWaitMs) throw new RateLimitedError(Math.ceil(wait / 1000))
    if (wait > 0) await new Promise((r) => setTimeout(r, wait))
    this.history.push(this.now())
    const longest = Math.max(0, ...this.rules.map((r) => r.periodMs))
    this.history = this.history.filter((h) => this.now() - h < longest)
  }

  /** Reads the limit headers of a response; handles 429 lockouts. */
  update(headers: Headers, status: number): void {
    const policyRules = headers.get('x-rate-limit-rules')?.split(',') ?? []
    const rules = policyRules.flatMap((name) => parseRules(headers.get(`x-rate-limit-${name.trim().toLowerCase()}`)))
    if (rules.length) this.rules = rules
    if (status === 429) {
      const retry = Number(headers.get('retry-after'))
      this.blockedUntil = this.now() + (Number.isFinite(retry) && retry > 0 ? retry : 60) * 1000
    }
  }
}
