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
  /** What the cells looked like, to tell a later `look` whether they changed. */
  print?: string
}

/** A quick check of a grid found before. */
export interface GridLook {
  /** Share of the grid's lines that can be seen. */
  lines: number
  /** The cells differ from the `print` given. */
  changed: boolean
  /** The title above the grid looks like the `head` given. */
  sameHead: boolean
  head: string
}

/** Measured: 0.75 and up for an open window, about 0.6 under an item's description, 0.32 at most without it. */
const LINES_OPEN = 0.42
/** The window is there and hardly covered. */
export const LINES_CLEAR = 0.7

/** Whether the window is still there. One look settles it; a huge description leaves the title. */
export const stillOpen = (look: GridLook): boolean => look.lines >= LINES_OPEN || look.sameHead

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

/** How long a cell keeps its tag after its picture stops matching, e.g. under an item's description. */
export const HOLD_MS = 1500

type Box = PanelMatch['box']
/** More than a sliver: neighbouring cells touch, and the grid may drift by a pixel between reads. */
const overlap = (a: Box, b: Box): boolean =>
  Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 8 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 8

/**
 * Keeps the Ritual tags steady, because one read is not proof: the description of the item under
 * the mouse covers other cells for a moment, a stack count is missed, or a match sits right at the
 * line between sure and unsure.
 */
export class GridMemory {
  private cells = new Map<string, { match: PanelMatch; seenAt: number }>()

  /** The tags to show after a read that found `found`. */
  steady(found: PanelMatch[], now = Date.now()): PanelMatch[] {
    const next = new Map<string, { match: PanelMatch; seenAt: number }>()
    for (const m of found) {
      const key = `${m.cell?.col},${m.cell?.row}`
      const before = this.cells.get(key)?.match
      const match = { ...m }
      if (before && before.entry.id === m.entry.id) {
        if (m.quantity === 1) match.quantity = before.quantity
        if (before.confidence === 'sure') match.confidence = 'sure'
      }
      next.set(key, { match, seenAt: now })
    }
    for (const [key, old] of this.cells) {
      if (next.has(key) || now - old.seenAt > HOLD_MS) continue
      // Another item lies there now.
      if (found.some((m) => overlap(m.box, old.match.box))) continue
      next.set(key, old)
    }
    this.cells = next
    // Always in the same order, so a tag that is kept does not count as a change.
    return [...next.values()]
      .map((c) => c.match)
      .sort((a, b) => (a.cell?.row ?? 0) - (b.cell?.row ?? 0) || (a.cell?.col ?? 0) - (b.cell?.col ?? 0))
  }

  clear(): void {
    this.cells.clear()
  }
}
