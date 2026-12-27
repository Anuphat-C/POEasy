import koffi from 'koffi'

/** Key presses sent to the active window: the only thing POEasy ever sends to the game. */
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
const KEYEVENTF_UNICODE = 0x0004

export const VK = { ENTER: 0x0d, SHIFT: 0x10, CONTROL: 0x11, ALT: 0x12, C: 0x43, F: 0x46 } as const

const NAMED_KEYS: Record<string, number> = {
  space: 0x20, pageup: 0x21, pagedown: 0x22, end: 0x23, home: 0x24, left: 0x25, up: 0x26, right: 0x27, down: 0x28, insert: 0x2d, delete: 0x2e
}
/** The key of a hotkey like "Alt+Shift+T" without its modifiers; null for one POEasy cannot tell. */
export function keyOf(accelerator: string): number | null {
  const name = accelerator.split('+').at(-1)!.toLowerCase()
  const f = name.match(/^f(\d{1,2})$/)
  if (f) return Number(f[1]) >= 1 && Number(f[1]) <= 24 ? 0x6f + Number(f[1]) : null
  if (/^[a-z0-9]$/.test(name)) return name.toUpperCase().charCodeAt(0)
  return NAMED_KEYS[name] ?? null
}

/** One key going down or up: a key code, or a character typed whatever the keyboard layout is. */
export type KeyEvent = { vk: number; up: boolean } | { char: string; up: boolean }

export const isDown = (vk: number): boolean => (GetAsyncKeyState(vk) & 0x8000) !== 0

const WATCH_MS = 10
/** Calls back once the key is let go. */
export function whenReleased(vk: number, released: () => void): void {
  const timer = setInterval(() => {
    if (isDown(vk)) return
    clearInterval(timer)
    released()
  }, WATCH_MS)
}

/**
 * Tells the game a hotkey's own key is up again, its modifiers left as they are. The game sees keys
 * even when Windows keeps them for a hotkey: with Alt+D it would walk on D, which closes the
 * stash and moves the item from under the mouse.
 */
export function letGo(accelerator: string, send: (events: KeyEvent[]) => boolean = sendKeys): void {
  const vk = keyOf(accelerator)
  if (vk !== null) send([{ vk, up: true }])
}

/** An action that runs once for each press, however long the key is held. */
export function oncePerPress(key: () => number | null, run: () => void, released = whenReleased): () => void {
  const down = new Set<number>()
  return () => {
    const vk = key()
    if (vk !== null) {
      if (down.has(vk)) return
      down.add(vk)
      released(vk, () => down.delete(vk))
    }
    run()
  }
}

/** Sends the events in one go, so no other input gets in between. */
export function sendKeys(events: KeyEvent[]): boolean {
  const inputs = events.map((e) => ({
    type: INPUT_KEYBOARD,
    ki: {
      wVk: 'vk' in e ? e.vk : 0,
      wScan: 'char' in e ? e.char.charCodeAt(0) : 0,
      dwFlags: ('char' in e ? KEYEVENTF_UNICODE : 0) | (e.up ? KEYEVENTF_KEYUP : 0),
      time: 0,
      dwExtraInfo: 0
    },
    _pad: [0, 0, 0, 0, 0, 0, 0, 0]
  }))
  return SendInput(inputs.length, inputs, koffi.sizeof(INPUT)) === inputs.length
}
