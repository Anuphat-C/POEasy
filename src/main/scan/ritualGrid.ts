import type { PriceEntry } from '@shared/types'
import type { OcrLine, PanelMatch } from './matcher'

/**
 * The Ritual favours window shows a 12 x 10 grid of item pictures with no names. Measured on a
 * 1080-line game picture: cells are 52.6 px, the grid is centred under the "FAVOURS" title and
 * starts 123 px below the title's top. Everything scales with the game picture's height.
 */
export const RITUAL_GRID = { cols: 12, rows: 10, cell: 52.6, belowTitle: 123 } as const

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

/** Where the grid should be, from the title the OCR found (screen pixels), or null without one. */
export function ritualGridGuess(lines: OcrLine[], gameHeight: number): GridGuess | null {
  for (const line of lines)
    for (const w of line.words) {
      if (w.text.replace(/[^a-z]/gi, '').toLowerCase() !== 'favours') continue
      const s = gameHeight / 1080
      const cell = RITUAL_GRID.cell * s
      return {
        x: w.x + w.w / 2 - (RITUAL_GRID.cols / 2) * cell,
        y: w.y + RITUAL_GRID.belowTitle * s,
        cell,
        cols: RITUAL_GRID.cols,
        rows: RITUAL_GRID.rows
      }
    }
  return null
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
