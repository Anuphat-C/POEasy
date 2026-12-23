import { describe, expect, it } from 'vitest'
import { bestMatch, buildCatalog, distance, matchLines, normalize, panelKind, type OcrLine } from '../src/main/scan/matcher'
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

describe('matchLines', () => {
  it('reads quantity prefixes', () => {
    const [m] = matchLines([line("3x Gemcutter's Prism")], catalog)
    expect(m.entry.name).toBe("Gemcutter's Prism")
    expect(m.quantity).toBe(3)
    expect(m.confidence).toBe('sure')
    expect(m.box.x).toBe(50)
  })
  it('reads a split "3 x" quantity and a trailing "x3"', () => {
    expect(matchLines([line('12 x Exalted Orb')], catalog)[0].quantity).toBe(12)
    expect(matchLines([line('Divine Orb x2')], catalog)[0].quantity).toBe(2)
  })
  it('forgives small OCR slips but marks heavier ones unsure', () => {
    expect(matchLines([line('Omen of Whitt1ing')], catalog)[0].confidence).toBe('sure')
    const [m] = matchLines([line('Greater Esence of lce')], catalog)
    expect(m.entry.name).toBe('Greater Essence of Ice')
  })
  it('prefers the longer name when both match exactly', () => {
    expect(matchLines([line('Omen of Light')], catalog)[0].entry.name).toBe('Omen of Light')
  })
  it('finds the name among other words on the line', () => {
    const [m] = matchLines([line('Buy Divine Orb for 120')], catalog)
    expect(m.entry.name).toBe('Divine Orb')
    expect(m.box.x).toBe(50 + 30 + 8)
  })
  it('ignores unrelated text, short words and unpriced items', () => {
    expect(matchLines([line('Press I to open your inventory'), line('Orb'), line('Unpriced Thing')], catalog)).toEqual([])
  })
})

describe('bestMatch', () => {
  it('picks the highest total value', () => {
    const ms = matchLines([line('1x Omen of Light'), line('2x Omen of Whittling'), line('5x Exalted Orb')], catalog)
    expect(bestMatch(ms)).toBe(1)
    expect(bestMatch(ms.slice(0, 1))).toBe(-1)
  })
})

describe('panel noise', () => {
  it('skips titles, costs and chat', () => {
    const lines = [line('DIVINE ORB EXCHANGE'), line('120 Exalted Orb'), line('#Trade: anyone selling Omen of Light?'), line('Kai: wts Divine Orb')]
    expect(matchLines(lines, catalog)).toEqual([])
  })
  it('skips names buried in long sentences', () => {
    expect(matchLines([line('I think the Divine Orb price will go up soon')], catalog)).toEqual([])
  })
})

describe('panelKind', () => {
  const read = (...texts: string[]): OcrLine[] => texts.map((t, i) => line(t, 40 * i))
  it('knows the Ritual favours window and the Expedition vendors', () => {
    expect(panelKind(read('FAVOURS', 'Omen of Light', 'Tribute: 1,240', 'Reroll Favours'))).toBe('ritual')
    expect(panelKind(read('Tujen, the Haggler', '3x Divine Orb', 'Exotic Coinage'))).toBe('expedition')
    expect(panelKind(read('VERISIUM EXCHANGE', "3x Gemcutter's Prism", '120 Verisium'))).toBe('expedition')
  })
  it('shows nothing on the Currency Exchange, even with its Ritual and Expedition tabs', () => {
    expect(panelKind(read('I WANT', 'Popular', 'Divine Orb', 'Ritual', 'Expedition', 'Omen of Light'))).toBeNull()
  })
  it('shows nothing on other screens or for names said in chat', () => {
    expect(panelKind(read('Divine Orb', 'Omen of Whittling', 'Inventory'))).toBeNull()
    expect(panelKind(read('Player: anyone selling stuff from Tujen the haggler today'))).toBeNull()
  })
})
