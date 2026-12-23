import { describe, expect, it } from 'vitest'
import { ChatCommands, HIDEOUT, chatCommandKeys } from '../src/main/chatCommand'
import { type KeyEvent, VK } from '../src/main/input'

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
})
