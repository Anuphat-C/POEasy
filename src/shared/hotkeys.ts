import type { AppConfig, HotkeyConfig } from './config'

/** What a hotkey does, as the settings and the overview call it. */
export const HOTKEY_LABELS: Record<keyof HotkeyConfig, string> = {
  priceCheck: 'Price check the item under the mouse',
  panelPrices: 'Prices on Ritual and Expedition',
  hideout: 'Go to your hideout',
  openApp: 'Open or hide POEasy',
  overlayCheck: 'Check overlay position',
  timer: 'Start or stop the stopwatch',
  timerReset: 'Reset the stopwatch',
  reference: 'Notes and pictures over the game',
  craftLog: 'Write the item into the craft log'
}

/** The parts of a key press that say which keys were down. */
export interface KeyPress {
  code: string
  key: string
  ctrlKey: boolean
  altKey: boolean
  shiftKey: boolean
}

/** Keys by their place on the keyboard, so Alt+D stays Alt+D while the keyboard types Thai. */
const BY_CODE: Record<string, string> = {
  Space: 'Space', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Escape: 'Esc',
  Insert: 'Insert', Delete: 'Delete', Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
  Backspace: 'Backspace', Tab: 'Tab', Enter: 'Enter',
  Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\',
  Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/'
}
function nameOf(code: string): string | null {
  const plain = code.match(/^(?:Key([A-Z])|Digit(\d)|(F\d{1,2}))$/)
  if (plain) return plain[1] ?? plain[2] ?? plain[3]!
  const pad = code.match(/^Numpad(\d)$/)
  return pad ? `num${pad[1]}` : (BY_CODE[code] ?? null)
}

/** Keys that type nothing, so they are safe alone: any other would be lost to chat and to the game. */
const ALONE = /^(F\d{1,2}|Insert|Home|End|PageUp|PageDown)$/

/**
 * The hotkey a key press makes, in Electron's form ("Alt+Shift+P"); `needs` names a key that only
 * works together with Ctrl, Alt or Shift. Null while only those are down, or for a key without a name.
 */
export function hotkeyFrom(e: KeyPress): { combo: string } | { needs: string } | null {
  if (['Control', 'Alt', 'AltGraph', 'Shift', 'Meta'].includes(e.key)) return null
  const name = nameOf(e.code)
  if (!name) return null
  const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean)
  return mods.length || ALONE.test(name) ? { combo: [...mods, name].join('+') } : { needs: name }
}

/** What else in POEasy has the same key as this one; null when it is free. */
export function sharedWith(config: AppConfig, key: keyof HotkeyConfig): string | null {
  const combo = config.hotkeys[key].toLowerCase()
  const same = (k: string | null): boolean => k?.toLowerCase() === combo
  const other = (Object.keys(HOTKEY_LABELS) as (keyof HotkeyConfig)[]).find((k) => k !== key && same(config.hotkeys[k]))
  if (other) return HOTKEY_LABELS[other]
  if (same(config.waystoneSearch.hotkey)) return 'Find the waystones you can run'
  const search = config.searches.find((s) => same(s.hotkey))
  if (search) return search.name || 'one of your stash searches'
  return config.commands.find((c) => same(c.hotkey))?.text ?? null
}
