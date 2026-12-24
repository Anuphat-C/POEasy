/** A stretch of Path of Building text in one colour; no colour means ordinary text. */
export interface PobSpan {
  text: string
  color?: string
}

/** PoB's colours that POEasy already has its own shade for, so both read the same on every page. */
const OWN_SHADE: Record<string, string> = {
  B97123: '#e8885a', // fire
  '3F6DB3': '#8ec9e8', // cold
  ADAA47: '#e8d77a', // lightning
  D02090: '#c18ad8', // chaos
  E05030: '#e27a6c', // life
  '7070FF': '#7f9cf0', // mana
  '88FFFF': '#9fc3e6', // energy shield
  F5D076: '#cfc39a', // spirit
  C8C8C8: '#c9c9c9', // normal
  '8888FF': '#8c9bff', // magic
  FFFF77: '#e8d25a', // rare
  AF6025: '#d07a3a' // unique
}
/** "^0" to "^9"; 7 is PoB's ordinary text. */
const SHORT: Record<string, string> = {
  1: '#e26b5a',
  2: '#7bc08a',
  3: '#7f9cf0',
  4: '#e8d25a',
  5: '#c18ad8',
  6: '#9fc3e6',
  8: '#94a29f',
  9: '#c9c9c9'
}

export function pobColor(hex: string): string {
  const key = hex.replace('#', '').toUpperCase()
  return OWN_SHADE[key] ?? `#${key.toLowerCase()}`
}

/** Splits text with PoB colour codes ("^xRRGGBB", "^7") into coloured spans. */
export function pobSpans(raw: string): PobSpan[] {
  const spans: PobSpan[] = []
  let color: string | undefined
  let from = 0
  const add = (text: string): void => {
    if (text) spans.push(color ? { text, color } : { text })
  }
  for (const m of raw.matchAll(/\^(?:x([0-9A-Fa-f]{6})|(\d))/g)) {
    add(raw.slice(from, m.index))
    color = m[1] ? pobColor(m[1]) : SHORT[m[2]]
    from = m.index + m[0].length
  }
  add(raw.slice(from))
  return spans
}

export const pobPlain = (raw: string): string => raw.replace(/\^(?:x[0-9A-Fa-f]{6}|\d)/g, '')
