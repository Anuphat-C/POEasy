import { clipboard } from 'electron'
import koffi from 'koffi'

/**
 * Copies the item under the mouse with exactly one Ctrl+C, the same key press a player
 * would make. POEasy sends nothing else to the game and nothing reaches the server.
 */
const user32 = koffi.load('user32.dll')

const KEYBDINPUT = koffi.struct('KEYBDINPUT', {
  wVk: 'uint16',
  wScan: 'uint16',
  dwFlags: 'uint32',
  time: 'uint32',
  dwExtraInfo: 'uintptr'
})
// INPUT is a tagged union; MOUSEINPUT is its largest member (32 bytes on x64), hence the padding.
const INPUT = koffi.struct('INPUT', {
  type: 'uint32',
  ki: KEYBDINPUT,
  _pad: koffi.array('uint8', 8)
})
const SendInput = user32.func('SendInput', 'uint32', ['uint32', koffi.pointer(INPUT), 'int'])
const GetAsyncKeyState = user32.func('GetAsyncKeyState', 'int16', ['int'])

const INPUT_KEYBOARD = 1
const KEYEVENTF_KEYUP = 0x0002
const VK_CONTROL = 0x11
const VK_MENU = 0x12 // Alt
const VK_SHIFT = 0x10
const VK_C = 0x43

const key = (vk: number, up: boolean): unknown => ({
  type: INPUT_KEYBOARD,
  ki: { wVk: vk, wScan: 0, dwFlags: up ? KEYEVENTF_KEYUP : 0, time: 0, dwExtraInfo: 0 },
  _pad: [0, 0, 0, 0, 0, 0, 0, 0]
})

const isDown = (vk: number): boolean => (GetAsyncKeyState(vk) & 0x8000) !== 0

function sendCtrlC(): void {
  const events: unknown[] = []
  // The hotkey itself may hold Alt or Shift down; Ctrl+Alt+C or Ctrl+Shift+C would not copy plain text.
  const alt = isDown(VK_MENU)
  const shift = isDown(VK_SHIFT)
  if (alt) events.push(key(VK_MENU, true))
  if (shift) events.push(key(VK_SHIFT, true))
  const ctrlHeld = isDown(VK_CONTROL)
  if (!ctrlHeld) events.push(key(VK_CONTROL, false))
  events.push(key(VK_C, false), key(VK_C, true))
  if (!ctrlHeld) events.push(key(VK_CONTROL, true))
  SendInput(events.length, events, koffi.sizeof(INPUT))
}

const ITEM_TEXT = /^Item Class: /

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
