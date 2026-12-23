import { type KeyEvent, VK, isDown, sendKeys } from './input'

/** Takes the player to their hideout, where the game allows it. */
export const HIDEOUT = '/hideout'

/** A held key repeats its hotkey; anything this soon after the last one is the same press. */
const SAME_PRESS_MS = 1000

/**
 * The keys for one chat command: Enter opens the chat, the command is typed, Enter sends it.
 * Modifiers the hotkey holds down are let go first: Ctrl+Enter would answer the last whisper.
 */
export function chatCommandKeys(command: string, held: number[]): KeyEvent[] {
  const tap = (vk: number): KeyEvent[] => [{ vk, up: false }, { vk, up: true }]
  return [
    ...held.map((vk) => ({ vk, up: true })),
    ...tap(VK.ENTER),
    // Typed as characters, not pasted: the clipboard is left alone, and what the player had copied
    // can never end up in chat. Works with any keyboard language.
    ...[...command].flatMap((char): KeyEvent[] => [{ char, up: false }, { char, up: true }]),
    ...tap(VK.ENTER)
  ]
}

/** Sends chat commands, one for each press of a hotkey however long it is held. */
export class ChatCommands {
  private lastAt = -Infinity

  constructor(
    private readonly send: (events: KeyEvent[]) => boolean = sendKeys,
    private readonly held: () => number[] = () => [VK.SHIFT, VK.CONTROL, VK.ALT].filter(isDown),
    private readonly now: () => number = Date.now
  ) {}

  run(command: string): boolean {
    const now = this.now()
    const repeat = now - this.lastAt < SAME_PRESS_MS
    this.lastAt = now
    return !repeat && this.send(chatCommandKeys(command, this.held()))
  }
}
