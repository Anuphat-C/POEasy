import { describe, expect, it } from 'vitest'
import { ChatCommands, HIDEOUT, chatCommandKeys } from '../src/main/chatCommand'
import { type KeyEvent, VK, keyOf, letGo, oncePerPress } from '../src/main/input'

const show = (events: KeyEvent[]): string =>
  events.map((e) => `${'vk' in e ? `#${e.vk}` : e.char}${e.up ? '^' : ''}`).join(' ')

describe('chat commands', () => {
  it('opens chat, types the command and sends it', () => {
    expect(show(chatCommandKeys('/hi', []))).toBe('#13 #13^ / /^ h h^ i i^ #13 #13^')
  })
  it('lets go of the modifiers of the hotkey first', () => {
    expect(show(chatCommandKeys('/', [VK.CONTROL, VK.ALT]))).toBe('#17^ #18^ #13 #13^ / /^ #13 #13^')
  })
  it('sends one command per press, however long the key is held', () => {
    let now = 0
    const sent: KeyEvent[][] = []
    const chat = new ChatCommands((e) => sent.push(e) > 0, () => [], () => now)
    expect(chat.run(HIDEOUT)).toBe(true)
    for (now = 500; now < 4000; now += 33) expect(chat.run(HIDEOUT)).toBe(false)
    now += 1500
    expect(chat.run(HIDEOUT)).toBe(true)
    expect(sent).toHaveLength(2)
  })
  it('takes five presses a second, but a held key only once', () => {
    let now = 0
    let letGo = (): void => {}
    let sent = 0
    const chat = new ChatCommands(() => ++sent > 0, () => [], () => now, (_vk, done) => (letGo = done))
    const F5 = keyOf('F5')
    for (now = 0; now < 1000; now += 200) {
      expect(chat.run(HIDEOUT, F5)).toBe(true)
      letGo()
    }
    expect(sent).toBe(5)
    // Faster than that: every other one is left out, and it goes on for as long as the player presses.
    for (now = 1000; now < 2000; now += 100) {
      chat.run(HIDEOUT, F5)
      letGo()
    }
    expect(sent).toBe(10)
    // Held: Windows repeats it after half a second, then thirty times a second.
    now = 3000
    expect(chat.run(HIDEOUT, F5)).toBe(true)
    for (now = 3500; now < 9000; now += 33) expect(chat.run(HIDEOUT, F5)).toBe(false)
    letGo()
    expect(chat.run(HIDEOUT, F5)).toBe(true)
  })
  it('tells the game the letter of a hotkey is up, and only that', () => {
    const sent: KeyEvent[][] = []
    for (const accel of ['Alt+D', 'Alt+MediaPlayPause']) letGo(accel, (e) => sent.push(e) > 0)
    expect(sent).toEqual([[{ vk: 0x44, up: true }]])
  })
  it('runs once while a key is held', () => {
    let up = (): void => {}
    let ran = 0
    const press = oncePerPress(() => 0x54, () => ran++, (_vk, done) => (up = done))
    press()
    press()
    up()
    press()
    expect(ran).toBe(2)
  })
  it('knows the key of a hotkey', () => {
    expect(['F5', 'F24', 'Alt+Shift+T', 'Ctrl+1', 'Alt+Space', 'Alt+MediaPlayPause'].map(keyOf)).toEqual([0x74, 0x87, 0x54, 0x31, 0x20, null])
  })
})
