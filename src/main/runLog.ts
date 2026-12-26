import { appendFileSync, renameSync, statSync } from 'node:fs'

const MAX_BYTES = 200_000

/**
 * A short diary of when POEasy started, why it stopped and how long each price check took to open,
 * kept on this computer only. A start with
 * no stop before the next one means it was killed or crashed outright.
 */
export class RunLog {
  private reason = 'asked to quit'
  private stopped = false

  constructor(
    private readonly path: string,
    private readonly now: () => Date = () => new Date()
  ) {}

  write(line: string): void {
    try {
      const size = statSync(this.path, { throwIfNoEntry: false })?.size ?? 0
      if (size > MAX_BYTES) renameSync(this.path, `${this.path}.old`)
      appendFileSync(this.path, `${this.now().toISOString()} ${line.replace(/\s+/g, ' ').slice(0, 500)}\n`)
    } catch {
      // A diary that cannot be written must not get in the way.
    }
  }

  /** Why the quit that follows happens. */
  because(reason: string): void {
    this.reason = reason
  }

  stop(): void {
    if (this.stopped) return
    this.stopped = true
    this.write(`stop: ${this.reason}`)
  }
}
