import { edge } from '../input'

/** How long tags stay when nothing else takes them away. */
export const SHOWN_MS = 30_000
const CHECK_MS = 50
const LEFT_BUTTON = 0x01
/** Esc closes the panel, Space rolls away from it and W, A, S, D walk away from it. */
const LEAVING = [0x1b, 0x20, 0x57, 0x41, 0x53, 0x44]

/**
 * Tells when price tags are out of date without looking at the screen again: the player leaves the
 * panel or clicks. Asks Windows about these few keys only, and only while tags are on screen.
 */
export class Dismiss {
  private timer: NodeJS.Timeout | null = null
  private until = 0

  constructor(
    private readonly leave: () => void,
    private readonly click: () => void
  ) {}

  /** Starts watching, or starts the time over. */
  watch(now = Date.now()): void {
    this.until = now + SHOWN_MS
    if (this.timer) return
    // A key held since before counts only when it is pressed again.
    for (const vk of [LEFT_BUTTON, ...LEAVING]) edge(vk)
    this.timer = setInterval(() => {
      // Every key is asked about each time, so none is remembered from before.
      const left = LEAVING.filter((vk) => edge(vk)).length > 0
      const clicked = edge(LEFT_BUTTON)
      if (left || Date.now() > this.until) this.leave()
      else if (clicked) this.click()
    }, CHECK_MS)
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }
}
