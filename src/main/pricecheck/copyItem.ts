import { clipboard } from 'electron'
import { type KeyEvent, VK, isDown, sendKeys } from '../input'

/** Exactly one Ctrl+C, the same key press a player would make; nothing reaches the server. */
function sendCtrlC(): void {
  const events: KeyEvent[] = []
  // The hotkey itself may hold Alt or Shift down; Ctrl+Alt+C or Ctrl+Shift+C would not copy plain text.
  if (isDown(VK.ALT)) events.push({ vk: VK.ALT, up: true })
  if (isDown(VK.SHIFT)) events.push({ vk: VK.SHIFT, up: true })
  const ctrlHeld = isDown(VK.CONTROL)
  if (!ctrlHeld) events.push({ vk: VK.CONTROL, up: false })
  events.push({ vk: VK.C, up: false }, { vk: VK.C, up: true })
  if (!ctrlHeld) events.push({ vk: VK.CONTROL, up: true })
  sendKeys(events)
}

/** Meta gems (Cast on Critical) are copied without their class. */
const ITEM_TEXT = /^(Item Class: |Rarity: Gem)/

/**
 * Copies the hovered item and returns its text, or null if the game copied nothing
 * (no item under the mouse). The player's previous clipboard text is put back.
 */
export async function copyHoveredItem(timeoutMs = 600): Promise<string | null> {
  const previous = await clipboard.readText()
  await clipboard.writeText('')
  sendCtrlC()

  const started = Date.now()
  let text = ''
  while (Date.now() - started < timeoutMs) {
    await new Promise((r) => setTimeout(r, 25))
    text = await clipboard.readText()
    if (text) break
  }

  if (previous) await clipboard.writeText(previous)
  else clipboard.clear()
  return ITEM_TEXT.test(text) ? text : null
}

/** Item text already on the clipboard, e.g. copied from a trade chat or a website. */
export async function itemTextFromClipboard(): Promise<string | null> {
  const text = await clipboard.readText()
  return ITEM_TEXT.test(text) ? text : null
}
