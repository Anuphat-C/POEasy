import type { OverlayHud } from '@shared/tools'

/** The stopwatch over the game. The time is counted from when it started, so nothing ticks here. */
export class Stopwatch {
  private value: OverlayHud['timer'] = null

  constructor(private readonly now: () => number = Date.now) {}

  get state(): OverlayHud['timer'] {
    return this.value
  }

  toggle(): void {
    const t = this.value ?? { startedAt: null, elapsed: 0 }
    this.value =
      t.startedAt === null ? { ...t, startedAt: this.now() } : { startedAt: null, elapsed: t.elapsed + this.now() - t.startedAt }
  }

  reset(): void {
    this.value = null
  }
}
