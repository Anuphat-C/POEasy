import type { PriceEntry } from '@shared/types'
import { type Catalog, type OcrLine, type OcrWord, type PanelMatch, boxOf, distance, normalize } from './matcher'

/**
 * Expedition's rune booklet lists what each combination of runes gives, one row each: the runes on
 * the left, and on the right "3x Gemcutter's Prism" in dark italics on parchment. Every row ends at
 * the same place, which tells the page from any other text with item names in it: its titles are in
 * a handwritten font that Windows OCR reads badly.
 */
const TITLES = ['runeshapecombinations', 'implicitinscription']
/** Of a title's letters, how many may be read wrong. */
const TITLE_SLIPS = 0.45

/** Words on the Currency Exchange, which lists item names too. */
const EXCHANGE = /^(i want|i have|currency exchange|market ratio|place order)$/

/** "3x", and what OCR makes of the narrow "1x" of the game's font: "lx", "IX", "'x", "Tx". */
const COUNT = /^([\dlIi|!'‘’TOo]{0,4})[x×X]$/

/** null: a count is there but cannot be read; undefined: the word is not a count. */
function countOf(word: string): number | null | undefined {
  const m = COUNT.exec(word.trim())
  if (!m) return undefined
  const digits = m[1].replace(/[lIi|!]/g, '1').replace(/[Oo]/g, '0')
  return /^\d+$/.test(digits) && Number(digits) > 0 ? Number(digits) : null
}

/** In "(Level 5)" only a digit can stand. */
const levelDigits = (text: string): string =>
  text.replace(/\blevel ([a-z\d]{1,2})\b/, (_, n: string) => `level ${n.replace(/[li]/g, '1').replace(/o/g, '0').replace(/s/g, '5').replace(/b/g, '8').replace(/z/g, '2')}`)

/**
 * The priced item a whole row names, or null. Part of a name is not enough ("Ancient Rune of
 * Splinters" is not "Rune of Splinters"), and neither is a name two items are equally close to.
 */
export function rowItem(text: string, catalog: Catalog): { entry: PriceEntry; score: number } | null {
  const name = levelDigits(normalize(text).replace(/^['\s]+|['\s]+$/g, ''))
  const exact = catalog.exact.get(name)
  if (exact) return { entry: exact, score: 1 }
  if (name.length < 6) return null
  const max = Math.min(3, Math.floor(name.length / 6))
  const digits = name.replace(/\D/g, '')
  let best: { entry: PriceEntry; slips: number } | null = null
  let tie = false
  for (const [norm, entry] of catalog.exact) {
    if (norm.replace(/\D/g, '') !== digits) continue
    const slips = distance(name, norm, best ? best.slips : max)
    if (slips > (best ? best.slips : max)) continue
    tie = best !== null && slips === best.slips
    best = { entry, slips }
  }
  return best && !tie ? { entry: best.entry, score: 1 - best.slips / name.length } : null
}

interface Row {
  /** undefined: no count was read at all. */
  count: number | null | undefined
  item: ReturnType<typeof rowItem>
  words: OcrWord[]
  right: number
  y: number
  h: number
  text: string
}

function rowOf(line: OcrLine, catalog: Catalog): Row | null {
  const words = line.words.filter((w) => w.text.trim())
  // Item descriptions beside the page are in capitals.
  const letters = line.text.replace(/[^A-Za-z]/g, '')
  if (letters.length < 4 || letters === letters.toUpperCase()) return null
  // What is read out of the runes may come before the count.
  let from = 0
  let count: Row['count']
  for (let i = 0; i < words.length - 1; i++) {
    // "3 x Name" is a count in two words.
    const split = i + 2 < words.length && /^\d{1,4}$/.test(words[i].text) && /^[x×]$/i.test(words[i + 1].text)
    const read = split ? Number(words[i].text) : countOf(words[i].text)
    if (read === undefined) continue
    // "Name: wts 1x ..." is chat.
    if (words.slice(0, i).some((w) => w.text.includes(':'))) return null
    count = read
    from = i + (split ? 2 : 1)
    words.splice(0, i)
    from -= i
    break
  }
  const name = words.slice(from)
  const item = rowItem(name.map((w) => w.text).join(' '), catalog)
  if (count === undefined && !item) return null
  const box = boxOf(name)
  return { count, item, words, right: box.x + box.w, y: box.y + box.h / 2, h: box.h, text: name.map((w) => w.text).join(' ') }
}

const isTitle = (line: OcrLine): boolean => {
  const text = normalize(line.text).replace(/[^a-z]/g, '')
  return text.length >= 12 && TITLES.some((t) => distance(text, t, Math.floor(t.length * TITLE_SLIPS)) <= t.length * TITLE_SLIPS)
}

/** The same row in two reads of one picture: what each could make out. */
function together(a: Row, b: Row): Row {
  const better = (b.item?.score ?? 0) > (a.item?.score ?? 0) ? b : a
  return { ...better, count: typeof b.count === 'number' ? b.count : (a.count ?? b.count), right: Math.max(a.right, b.right) }
}

/**
 * The rows of the rune booklet, from one or more reads of the same picture (OCR misses different
 * things at different sizes), or null when the page is not on screen.
 */
export function expeditionRows(reads: OcrLine[][], catalog: Catalog): PanelMatch[] | null {
  const lines = reads.flat()
  if (lines.some((l) => EXCHANGE.test(normalize(l.text)))) return null
  const rows: Row[] = []
  for (const line of lines) {
    const row = rowOf(line, catalog)
    if (!row) continue
    const same = rows.findIndex((r) => Math.abs(r.y - row.y) < Math.max(r.h, row.h) * 0.7 && Math.abs(r.right - row.right) < row.h * 3)
    if (same < 0) rows.push(row)
    else rows[same] = together(rows[same], row)
  }
  // The most rows that end at the same place.
  const column = rows
    .map((r) => rows.filter((o) => Math.abs(o.right - r.right) <= Math.max(o.h, r.h) * 1.2))
    .reduce<Row[]>((most, c) => (c.length > most.length ? c : most), [])
  const counted = column.filter((r) => r.count !== undefined).length
  if (!counted || (counted < 2 && !lines.some(isTitle))) return null
  const right = Math.max(...column.map((r) => r.right))
  return column
    .sort((a, b) => a.y - b.y)
    .map((r) => {
      const box = boxOf(r.words)
      return {
        entry: r.item?.entry ?? unpriced(r.text),
        quantity: r.count ?? 1,
        confidence: !r.item ? 'unknown' : r.item.score >= 0.85 && r.count !== undefined ? 'sure' : 'unsure',
        // All tags stand in one column behind the longest row.
        box: { ...box, w: right - box.x },
        text: r.text
      } satisfies PanelMatch
    })
}

/** A row whose item has no price ("Unique Ring" can be any of them): it gets a "?", so it does not look missed. */
const unpriced = (name: string): PriceEntry => ({
  id: `unpriced:${normalize(name)}`,
  name,
  category: '',
  image: null,
  divine: null,
  exalted: null,
  chaos: null,
  volume: null,
  change7d: null
})
