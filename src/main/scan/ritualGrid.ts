import type { PriceEntry } from '@shared/types'
import type { OcrLine, PanelMatch } from './matcher'

/**
 * The Ritual favours window shows a 12 x 10 grid of item pictures with no names. Measured on a
 * 1080-line game picture: cells are 52.6 px, the grid is centred under the "FAVOURS" title and
 * starts 123 px below the title's top, 48 px below the tribute counter's and 613 px above the button's. Everything scales with the game picture's height.
 */
export const RITUAL_GRID = { cols: 12, rows: 10, cell: 52.6, belowTitle: 123, belowTribute: 48, aboveOffer: 613 } as const

export interface GridGuess {
  x: number
  y: number
  cell: number
  cols: number
  rows: number
}

/** A picture the grid is compared with. */
export interface GridIcon {
  /** Art path. */
  key: string
  /** The saved picture file. */
  path: string
  /** Cells the item covers; one when left out. */
  w?: number
  h?: number
}

export interface GridCell {
  col: number
  row: number
  /** Cells the item covers; one when left out. */
  w?: number
  h?: number
  /** Art path of the picture that matched. */
  key: string
  score: number
  second: number
}

export interface GridResult {
  x: number
  y: number
  cell: number
  cells: GridCell[]
}

/**
 * Where the grid should be (screen pixels), or null when the window is not there. Three texts give it
 * away, so one that OCR misses does not matter: the title, the tribute counter and the button below.
 */
export function ritualGridGuess(lines: OcrLine[], gameHeight: number): GridGuess | null {
  const s = gameHeight / 1080
  const at = (centre: number, y: number): GridGuess => {
    const cell = RITUAL_GRID.cell * s
    return { x: centre - (RITUAL_GRID.cols / 2) * cell, y, cell, cols: RITUAL_GRID.cols, rows: RITUAL_GRID.rows }
  }
  const letters = (t: string): string => t.replace(/[^a-z]/gi, '')
  let below: GridGuess | null = null
  let above: GridGuess | null = null
  for (const line of lines) {
    const text = letters(line.text)
    const first = line.words[0]
    const last = line.words[line.words.length - 1]
    // In capitals and alone on its line: the list of objectives says "Ritual Favours".
    if (text === 'FAVOURS') return at((first.x + last.x + last.w) / 2, first.y + RITUAL_GRID.belowTitle * s)
    if (text === 'TRIBUTE') {
      // The number and the word are centred together: every digit moves the end by half its width.
      const digits = line.text.replace(/\D/g, '').length || 4
      above ??= at(last.x + last.w - (106 + (digits - 4) * 7) * s, last.y + RITUAL_GRID.belowTribute * s)
    } else if (text === 'OFFERTRIBUTETOTHEKING') below ??= at((first.x + last.x + last.w) / 2 - 3 * s, first.y - RITUAL_GRID.aboveOffer * s)
  }
  return above ?? below
}

/**
 * A picture match is shown when it is clearly the best: high score, and ahead of the next picture.
 * On real windows the right pictures score 0.90 and up, greyed-out ones too; parts of an item whose
 * picture is not known reach 0.76.
 */
const SHOW_SCORE = 0.84
const SHOW_GAP = 0.03
const SURE_SCORE = 0.88
const SURE_GAP = 0.06

/**
 * Price labels for matched cells. `items` maps an art path to the priced items drawn with it; a
 * stack count read by the OCR in the cell's top-left corner multiplies the price.
 */
export function gridMatches(res: GridResult, items: ReadonlyMap<string, PriceEntry[]>, lines: OcrLine[]): PanelMatch[] {
  const out: PanelMatch[] = []
  const words = lines.flatMap((l) => l.words)
  for (const c of res.cells) {
    const gap = c.score - c.second
    if (c.score < SHOW_SCORE || gap < SHOW_GAP) continue
    const entries = (items.get(c.key) ?? []).filter((e) => e.divine !== null)
    if (!entries.length) continue
    // Items sharing one picture cannot be told apart: show the cheapest one, as unsure. Among
    // uniques that is the plain base next to its rarer Runemastered version.
    const entry = entries.reduce((a, b) => ((b.divine ?? 0) < (a.divine ?? 0) ? b : a))
    const box = { x: res.x + c.col * res.cell, y: res.y + c.row * res.cell, w: (c.w ?? 1) * res.cell, h: (c.h ?? 1) * res.cell }
    const count = words.find(
      (w) =>
        /^\d{1,3}$/.test(w.text) &&
        w.x >= box.x - 2 &&
        w.x + w.w <= box.x + res.cell * 0.5 &&
        w.y >= box.y - 2 &&
        w.y + w.h <= box.y + res.cell * 0.5
    )
    // A unique's price depends on its rolls, which the picture does not show: always approximate.
    const unique = entry.id.startsWith('unique:')
    const sure = !unique && c.score >= SURE_SCORE && gap >= SURE_GAP && entries.length === 1
    out.push({
      entry,
      // Only stackable things carry a count; on a unique a stray digit is not one.
      quantity: count && !unique ? Math.max(1, Number(count.text)) : 1,
      confidence: sure ? 'sure' : 'unsure',
      box,
      text: entry.name,
      place: 'cell',
      cell: { col: c.col, row: c.row, size: res.cell }
    })
  }
  return out
}
