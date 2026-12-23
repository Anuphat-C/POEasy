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

export const VK = { ENTER: 0x0d, SHIFT: 0x10, CONTROL: 0x11, ALT: 0x12, C: 0x43 } as const

/** One key going down or up: a key code, or a character typed whatever the keyboard layout is. */
export type KeyEvent = { vk: number; up: boolean } | { char: string; up: boolean }

export const isDown = (vk: number): boolean => (GetAsyncKeyState(vk) & 0x8000) !== 0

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
