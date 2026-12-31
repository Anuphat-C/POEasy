import { describe, expect, it, vi } from 'vitest'
import { type HotkeyActions, Hotkeys } from '../src/main/hotkeys'
import { keyOf } from '../src/main/input'
import { DEFAULT_CONFIG } from '../src/shared/config'
import { hotkeyFrom, type KeyPress, sharedWith } from '../src/shared/hotkeys'

const press = (code: string, key: string, mods: Partial<KeyPress> = {}): KeyPress => ({ code, key, ctrlKey: false, altKey: false, shiftKey: false, ...mods })

describe('a hotkey from a key press', () => {
  it('goes by the place of the key, whatever language the keyboard types', () => {
    expect(hotkeyFrom(press('KeyD', 'ก', { altKey: true }))).toEqual({ combo: 'Alt+D' })
    expect(hotkeyFrom(press('KeyD', 'D', { ctrlKey: true, shiftKey: true }))).toEqual({ combo: 'Ctrl+Shift+D' })
    expect(hotkeyFrom(press('Digit1', '!', { shiftKey: true }))).toEqual({ combo: 'Shift+1' })
    expect(hotkeyFrom(press('Backquote', '%', { altKey: true }))).toEqual({ combo: 'Alt+`' })
    expect(hotkeyFrom(press('Space', ' ', { shiftKey: true }))).toEqual({ combo: 'Shift+Space' })
  })
  it('takes keys that type nothing alone, and says what the others need', () => {
    expect(hotkeyFrom(press('F6', 'F6'))).toEqual({ combo: 'F6' })
    expect(hotkeyFrom(press('Home', 'Home'))).toEqual({ combo: 'Home' })
    expect(hotkeyFrom(press('KeyD', 'ก'))).toEqual({ needs: 'D' })
    expect(hotkeyFrom(press('AltLeft', 'Alt', { altKey: true }))).toBeNull()
  })
  it('keeps the number pad apart from the digits', () => {
    expect(hotkeyFrom(press('Numpad5', '5', { ctrlKey: true }))).toEqual({ combo: 'Ctrl+num5' })
  })
  it('gives only keys whose release POEasy can follow', () => {
    const codes = ['KeyD', 'Digit0', 'F1', 'F12', 'Numpad5', 'Space', 'ArrowUp', 'Insert', 'Delete', 'Home', 'End', 'PageUp', 'PageDown', 'Backspace', 'Tab', 'Enter', 'Escape', 'Backquote', 'Minus', 'Equal', 'BracketLeft', 'BracketRight', 'Backslash', 'Semicolon', 'Quote', 'Comma', 'Period', 'Slash']
    for (const code of codes) {
      const made = hotkeyFrom(press(code, '', { altKey: true })) as { combo: string }
      expect(keyOf(made.combo), code).not.toBeNull()
    }
  })
})

describe('the same key twice', () => {
  it('names what else has it', () => {
    expect(sharedWith(DEFAULT_CONFIG, 'panelPrices')).toBeNull()
    expect(DEFAULT_CONFIG.hotkeys.openApp).toBe('Shift+Space')
    expect(sharedWith(DEFAULT_CONFIG, 'openApp')).toBeNull()
    expect(sharedWith({ ...DEFAULT_CONFIG, hotkeys: { ...DEFAULT_CONFIG.hotkeys, panelPrices: 'f5' } }, 'panelPrices')).toBe('Go to your hideout')
    expect(sharedWith({ ...DEFAULT_CONFIG, hotkeys: { ...DEFAULT_CONFIG.hotkeys, priceCheck: 'F7' } }, 'priceCheck')).toBe('Find the waystones you can run')
  })
})

const taken = new Set<string>()
vi.mock('electron', () => ({
  globalShortcut: { isRegistered: () => false, register: (k: string) => !taken.has(k), unregisterAll: () => undefined }
}))
describe('a key another program has', () => {
  it('is told until another key is chosen', () => {
    taken.add('F6')
    const actions = Object.fromEntries(Object.keys(DEFAULT_CONFIG.hotkeys).map((k) => [k, () => undefined])) as unknown as HotkeyActions
    const all = new Hotkeys(DEFAULT_CONFIG.hotkeys, actions, () => undefined)
    all.setActive(true)
    all.setActive(false)
    expect(all.state.failed).toEqual({ panelPrices: 'F6 is already used by another program.' })
    all.setConfig({ ...DEFAULT_CONFIG.hotkeys, panelPrices: 'F8' })
    expect(all.state.failed).toEqual({})
  })
})
