import { describe, expect, it } from 'vitest'
import { DEFAULT_CONFIG, mergeConfig } from '../src/shared/config'
import type { MarkedMod } from '../src/shared/tools'
import { waystoneMods, waystoneSearch } from '../src/shared/waystoneSearch'

const KNOWN = [
  '#% more Monster Life',
  'Monsters deal #% of Damage as Extra Fire',
  'Monsters deal #% of Damage as Extra Cold',
  'Monsters deal #% of Damage as Extra Lightning',
  'Area has patches of Chilled Ground',
  'Area has patches of Shocked Ground',
  '+#% Monster Elemental Resistances',
  'Players have #% less Recovery Rate of Life and Energy Shield',
  'Players are periodically Cursed with Temporal Chains',
  'Players are periodically Cursed with Enfeeble',
  '#% increased Magic Pack Size',
  '#% increased Pack Size',
  'Map has #% increased Magic Monsters',
  '#% increased Rarity of Items found in this Area'
]
const mark = (text: string, m: MarkedMod['mark'] = 'danger'): MarkedMod => ({ text, mark: m })
const map = (...mods: string[]): string => ['Forsaken Progression', 'Waystone (Tier 15)', 'Waystone Tier: 15', 'Item Rarity: +55%', 'Monster Pack Size: +36%', 'Item Level: 81', ...mods].join('\n')
/** The game's search: words and quoted patterns, all of which must fit; "!" turns one around. */
const finds = (search: string, item: string): boolean =>
  (search.match(/"[^"]*"|\S+/g) ?? []).every((t) => {
    const p = t.replaceAll('"', '')
    return p.startsWith('!') ? !new RegExp(p.slice(1), 'i').test(item) : new RegExp(p, 'i').test(item)
  })
const rolled = (t: string): string => t.replace(/#/g, '27')
const NONE = { careful: false, good: false }

describe('waystoneSearch', () => {
  it('asks for nothing without marks', () => {
    expect(waystoneSearch([], NONE, KNOWN)).toEqual({ text: null, leftOut: [] })
    expect(waystoneSearch([mark('Area has patches of Chilled Ground', 'good')], NONE, KNOWN).text).toBeNull()
  })
  it('leaves out exactly the waystones with a dangerous mod', () => {
    for (const bad of KNOWN) {
      const { text, leftOut } = waystoneSearch([mark(bad)], NONE, KNOWN)
      expect(leftOut).toEqual([])
      expect(text!.length).toBeLessThan(80)
      // "Map has #% increased Magic Monsters" and the like: every other mod still shows.
      for (const m of KNOWN) expect([bad, m, finds(text!, map(rolled(m)))]).toEqual([bad, m, m !== bad])
    }
  })
  it('leaves out unidentified ones and other items', () => {
    const { text } = waystoneSearch([mark(KNOWN[0])], NONE, KNOWN)
    expect(finds(text!, map('Unidentified'))).toBe(false)
    expect(finds(text!, map())).toBe(true)
    expect(finds(text!, 'Exalted Orb')).toBe(false)
  })
  it('takes careful and good marks in when asked', () => {
    const marks = [mark(KNOWN[1]), mark(KNOWN[4], 'warn'), mark(KNOWN[13], 'good')]
    const calm = waystoneSearch(marks, NONE, KNOWN).text!
    expect(finds(calm, map(KNOWN[4]))).toBe(true)
    const strict = waystoneSearch(marks, { careful: true, good: true }, KNOWN).text!
    expect(finds(strict, map(KNOWN[4], rolled(KNOWN[13])))).toBe(false)
    expect(finds(strict, map())).toBe(false)
    expect(finds(strict, map(rolled(KNOWN[13])))).toBe(true)
    expect(finds(strict, map(rolled(KNOWN[13]), rolled(KNOWN[1])))).toBe(false)
  })
  it('never grows past the search box, and says what it left out, dangerous mods last', () => {
    const marks = KNOWN.map((t, i) => mark(t, i < 4 ? 'danger' : 'warn'))
    for (const most of [60, 90, 120, 250]) {
      const { text, leftOut } = waystoneSearch(marks, { careful: true, good: false }, KNOWN, most)
      expect(text!.length).toBeLessThanOrEqual(most)
      const out = new Set(leftOut.map((m) => m.text))
      for (const t of KNOWN) if (!out.has(t)) expect(finds(text!, map(rolled(t)))).toBe(false)
      if (leftOut.some((m) => m.mark === 'danger')) expect(most).toBeLessThan(90)
    }
    expect(waystoneSearch(marks, { careful: true, good: true }, KNOWN).leftOut).toEqual([])
  })
  it('works from the marks alone until the trade site list is there', () => {
    const { text } = waystoneSearch([mark(KNOWN[2]), mark(KNOWN[1], 'warn')], NONE, [])
    expect(finds(text!, map(rolled(KNOWN[2])))).toBe(false)
    expect(finds(text!, map(rolled(KNOWN[1])))).toBe(true)
  })
  it('picks waystone mods out of all mods', () => {
    expect(waystoneMods([...KNOWN, '# to maximum Life', 'Allocates Pack Encouragement', 'Slam Skills you use yourself have #% increased Area of Effect'])).toEqual(KNOWN)
  })
})

describe('the settings', () => {
  it('have a key from the start, which can be taken away', () => {
    expect(mergeConfig({}).waystoneSearch).toEqual(DEFAULT_CONFIG.waystoneSearch)
    expect(mergeConfig({ waystoneSearch: { hotkey: null, careful: true, good: 'x' } }).waystoneSearch).toEqual({ hotkey: null, careful: true, good: false })
  })
})
