import { type KeyEvent, VK, isDown, sendKeys, whenReleased } from './input'

/** Takes the player to their hideout, where the game allows it. */
export const HIDEOUT = '/hideout'

/** Pressing again and again works up to five times a second. */
const MIN_GAP_MS = 200
/** For a key POEasy cannot watch: a held one repeats, so anything this soon after the last is the same press. */
const SAME_PRESS_MS = 1000

/**
 * The keys for one chat command: Enter opens the chat, the command is typed, Enter sends it.
 * Modifiers the hotkey holds down are let go first: Ctrl+Enter would answer the last whisper.
 */
export function chatCommandKeys(command: string, held: number[]): KeyEvent[] {
  return [...release(held), ...tap(VK.ENTER), ...typed(command), ...tap(VK.ENTER)]
}

const tap = (vk: number): KeyEvent[] => [{ vk, up: false }, { vk, up: true }]
const release = (held: number[]): KeyEvent[] => held.map((vk) => ({ vk, up: true }))
/**
 * Typed as characters, not pasted: the clipboard is left alone, and what the player had copied can
 * never end up in chat. Works with any keyboard language. Letters outside the first 65,536 take two.
 */
const typed = (text: string): KeyEvent[] => text.split('').flatMap((char): KeyEvent[] => [{ char, up: false }, { char, up: true }])

/** The keys that put a text in the search box of an open stash or vendor: Ctrl+F, the text, Enter. */
export function searchKeys(text: string, held: number[]): KeyEvent[] {
  return [...release(held), { vk: VK.CONTROL, up: false }, ...tap(VK.F), { vk: VK.CONTROL, up: true }, ...typed(text), ...tap(VK.ENTER)]
}

/** Sends chat commands, one for each press of a hotkey however long it is held; the key must come up in between. */
export class ChatCommands {
  private lastAt = -Infinity
  private sentAt = -Infinity
  /** Keys that have not been let go since they last did something. */
  private readonly down = new Set<number>()

  constructor(
    private readonly send: (events: KeyEvent[]) => boolean = sendKeys,
    private readonly held: () => number[] = () => [VK.SHIFT, VK.CONTROL, VK.ALT].filter(isDown),
    private readonly now: () => number = Date.now,
    private readonly released: (vk: number, done: () => void) => void = whenReleased
  ) {}

  /** `key` is the hotkey's own key (see keyOf), watched to tell a new press from a held one. */
  run(command: string, key: number | null = null): boolean {
    return this.once((held) => chatCommandKeys(command, held), key)
  }

  /** Searches the open stash or vendor window for a text. */
  search(text: string, key: number | null = null): boolean {
    return this.once((held) => searchKeys(text, held), key)
  }

  private once(keys: (held: number[]) => KeyEvent[], key: number | null): boolean {
    const now = this.now()
    const repeat = key === null ? now - this.lastAt < SAME_PRESS_MS : this.down.has(key)
    this.lastAt = now
    if (key !== null && !repeat) {
      this.down.add(key)
      this.released(key, () => this.down.delete(key))
    }
    if (repeat || now - this.sentAt < MIN_GAP_MS) return false
    this.sentAt = now
    return this.send(keys(this.held()))
  }
}
