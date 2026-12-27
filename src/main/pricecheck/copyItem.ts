import { clipboard } from 'electron'
import { type KeyEvent, VK, isDown, sendKeys } from '../input'
import { clipboardSequence } from '../win32'

/**
 * Exactly one Ctrl+C, the same key press a player would make; nothing reaches the server.
 * An Alt held for the hotkey stays down: the game copies with it too (with more details), and letting
 * it go would leave the game with only the letter of the hotkey, which may be a key to walk with.
 */
export function copyKeys(down: (vk: number) => boolean): KeyEvent[] {
  const events: KeyEvent[] = []
  if (down(VK.SHIFT)) events.push({ vk: VK.SHIFT, up: true })
  const ctrlHeld = down(VK.CONTROL)
  if (!ctrlHeld) events.push({ vk: VK.CONTROL, up: false })
  events.push({ vk: VK.C, up: false }, { vk: VK.C, up: true })
  if (!ctrlHeld) events.push({ vk: VK.CONTROL, up: true })
  return events
}

/** Meta gems (Cast on Critical) are copied without their class. */
const ITEM_TEXT = /^(Item Class: |Rarity: Gem)/

/** Putting the player's text back after the last copy; the next copy waits for it. */
let restoring: Promise<void> = Promise.resolve()

/**
 * Copies the hovered item and returns its text, or null if the game copied nothing
 * (no item under the mouse). The player's previous clipboard text is put back afterwards, without
 * keeping the panel waiting. While the game copies, the clipboard is only watched, never opened:
 * a program that has it open keeps the game from writing to it.
 */
export async function copyHoveredItem(timeoutMs = 600): Promise<string | null> {
  await restoring
  const previous = await clipboard.readText()
  const before = clipboardSequence()
  sendKeys(copyKeys(isDown))

  const started = Date.now()
  let text = ''
  while (Date.now() - started < timeoutMs) {
    await new Promise((r) => setTimeout(r, 5))
    if (clipboardSequence() === before) continue
    text = await clipboard.readText()
    if (text) break
  }

  if (clipboardSequence() !== before)
    restoring = (async () => {
      if (previous) await clipboard.writeText(previous)
      else await clipboard.clear()
    })().catch(() => undefined)
  return ITEM_TEXT.test(text) ? text : null
}

/** Item text already on the clipboard, e.g. copied from a trade chat or a website. */
export async function itemTextFromClipboard(): Promise<string | null> {
  const text = await clipboard.readText()
  return ITEM_TEXT.test(text) ? text : null
}
