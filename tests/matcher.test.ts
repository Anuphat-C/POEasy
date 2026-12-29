import { describe, expect, it } from 'vitest'
import { bestMatch, buildCatalog, distance, normalize, type OcrLine } from '../src/main/scan/matcher'
import { expeditionRows, rowItem } from '../src/main/scan/expedition'
import type { PriceEntry } from '../src/shared/types'

const entry = (name: string, divine: number | null): PriceEntry => ({
  id: name.toLowerCase().replace(/\W+/g, '-'),
  name,
  category: 'Currency',
  image: null,
  divine,
  exalted: divine === null ? null : divine * 300,
  chaos: null,
  volume: null,
  change7d: null
})

const catalog = buildCatalog([
  entry("Gemcutter's Prism", 0.004),
  entry('Divine Orb', 1),
  entry('Exalted Orb', 1 / 300),
  entry('Omen of Whittling', 0.6),
  entry('Omen of Light', 0.05),
  entry('Greater Essence of Ice', 0.02),
  entry('Unpriced Thing', null)
])

/** Builds an OCR line with words laid out left to right, 10 px per letter. */
function line(text: string, y = 100): OcrLine {
  let x = 50
  const words = text.split(' ').map((t) => {
    const w = { text: t, x, y, w: t.length * 10, h: 16 }
    x += w.w + 8
    return w
  })
  return { text, words }
}

describe('normalize and distance', () => {
  it('folds case, punctuation and curly quotes', () => {
    expect(normalize('Gemcutter\u2019s  Prism!')).toBe("gemcutter's prism")
  })
  it('stops early past the limit', () => {
    expect(distance('omen of light', 'omen of lighf', 2)).toBe(1)
    expect(distance('abcdef', 'uvwxyz', 2)).toBe(3)
  })
})

/** The rune page: rows end at the same place, whatever their length. */
function row(text: string, i: number, right = 485): OcrLine {
  const l = line(text, 80 + i * 42)
  const last = l.words[l.words.length - 1]
  const shift = right - (last.x + last.w)
  return { text, words: l.words.map((w) => ({ ...w, x: w.x + shift })) }
}
const page = (...texts: string[]): OcrLine[] => texts.map((t, i) => row(t, i))
const names = (ms: ReturnType<typeof expeditionRows>): string[] | null => ms && ms.map((m) => `${m.quantity}x ${m.entry.name} ${m.confidence}`)

describe('rowItem', () => {
  it('forgives OCR slips, but wants the whole name', () => {
    expect(rowItem('Gemcuttees Prism', catalog)?.entry.name).toBe("Gemcutter's Prism")
    expect(rowItem('Greater Esence of lce', catalog)?.entry.name).toBe('Greater Essence of Ice')
    expect(rowItem('Ancient Omen of Light', catalog)).toBeNull()
    expect(rowItem('Divine Orb juch', catalog)).toBeNull()
  })
  it('never takes one level for another', () => {
    const gems = buildCatalog([entry('Uncut Skill Gem (Level 5)', 0.1), entry('Uncut Skill Gem (Level 6)', 0.2), entry('Uncut Skill Gem (Level 15)', 2)])
    expect(rowItem("Uncut Skill Gem (Level 5'", gems)?.entry.name).toBe('Uncut Skill Gem (Level 5)')
    expect(rowItem('Uncut Skill Gem (Level l5)', gems)?.entry.name).toBe('Uncut Skill Gem (Level 15)')
    expect(rowItem('Uncut Skill Gem (Level 7)', gems)).toBeNull()
    expect(rowItem('Uncut Skill Gem (Level', gems)).toBeNull()
  })
})

describe('expeditionRows', () => {
  it('prices the rows, whatever OCR makes of "1x"', () => {
    const lines = [line('Rtmeshape Cowbimtiows', 40), ...page("3x Gemcutter•s Prism", 'lx Divine Orb', 'IX Omen of Light', "'x Omen of Whittling", '12 x Exalted Orb')]
    expect(names(expeditionRows([lines], catalog))).toEqual([
      "3x Gemcutter's Prism sure",
      '1x Divine Orb sure',
      '1x Omen of Light sure',
      '1x Omen of Whittling sure',
      '12x Exalted Orb sure'
    ])
  })
  it('puts every tag behind the same column', () => {
    const got = expeditionRows([[row('2x Divine Orb', 0), row('1x Omen of Light', 1, 480)]], catalog)!
    expect(got.map((m) => m.box.x + m.box.w)).toEqual([485, 485])
  })
  it('puts two reads together: a count from one, a name from the other', () => {
    const got = expeditionRows([page('Divine Orb', "3x Gmcttrs Prsm", 'lx Omen of Light'), page('5x Divine Orb', "3x Gemcutter's Prism")], catalog)
    expect(names(got)).toEqual(['5x Divine Orb sure', "3x Gemcutter's Prism sure", '1x Omen of Light sure'])
  })
  it('marks rows that have no price', () => {
    expect(names(expeditionRows([page('1x Unique Ring', '1x Divine Orb')], catalog))).toEqual(['1x Unique Ring unknown', '1x Divine Orb sure'])
  })
  it('needs more than one row, or a title', () => {
    expect(expeditionRows([page('1x Divine Orb')], catalog)).toBeNull()
    expect(expeditionRows([[line('IHflicit Iwscriptiow', 30), row('1x Divine Orb', 1)]], catalog)).toHaveLength(1)
  })
  it('shows nothing on the Currency Exchange, in the stash or for chat', () => {
    expect(expeditionRows([[line('I WANT', 10), ...page('1x Divine Orb', '2x Exalted Orb')]], catalog)).toBeNull()
    expect(expeditionRows([page('Divine Orb', 'Omen of Whittling', 'Exalted Orb')], catalog)).toBeNull()
    expect(expeditionRows([page('Kai: wts 1x Divine Orb', '#Trade: 3x Exalted Orb')], catalog)).toBeNull()
  })
  it('leaves out the description of an item beside the page', () => {
    const got = expeditionRows([[...page('1x Divine Orb', '1x Omen of Light'), line('OMEN OF WHITTLING', 122)]], catalog)
    expect(got).toHaveLength(2)
  })
})

describe('bestMatch', () => {
  it('picks the highest total value', () => {
    const ms = expeditionRows([page('1x Omen of Light', '2x Omen of Whittling', '5x Exalted Orb')], catalog)!
    expect(bestMatch(ms)).toBe(1)
    expect(bestMatch(ms.slice(0, 1))).toBe(-1)
  })
})
