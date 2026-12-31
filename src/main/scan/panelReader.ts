import { EventEmitter } from 'node:events'
import type { PanelScanState, PriceEntry, Rect } from '@shared/types'
import { expeditionRows } from './expedition'
import { type Catalog, type PanelMatch, bestMatch } from './matcher'
import type { OcrClient } from './ocrClient'
import { gridMatches, ritualGridGuess } from './ritualGrid'

/** Ritual and Expedition panels open on the left of the game picture; the right half is the inventory. */
export const REGION_WIDTH = 0.55
/** Game text is small, so it is read enlarged: as if the game were this many lines high. */
const FIRST_SIZE = 1620
/** A second size makes out what the first one misses, such as the "1x" of an Expedition row. */
const SECOND_SIZE = 2160

export type PanelKind = 'ritual' | 'expedition'

export interface PanelLabels {
  kind: PanelKind | null
  matches: PanelMatch[]
  best: number
}

export interface ReadContext {
  /** Game client area in physical screen pixels, or null when it cannot be read now. */
  area: () => Rect | null
  catalog: () => Catalog | null
  /** Priced items by the art path of their picture, for the Ritual grid; null while the pictures are on their way. */
  gridItems: () => ReadonlyMap<string, PriceEntry[]> | null
}

/** What a press came to, for the message over the game. */
export type PressResult = 'shown' | 'no-prices' | 'no-panel' | 'not-ready' | 'no-pictures' | 'failed' | 'busy'

/**
 * Prices the Ritual favours window or Expedition's rune page (nothing else) when the player presses
 * the key. One press copies the left part of the game picture once, like a screenshot, and
 * everything shown comes from that one copy: the game's rules allow reading the screen once per
 * key press, not on a timer. Emits 'labels' with the prices and 'state'.
 */
export class PanelReader extends EventEmitter {
  private current: PanelScanState = { status: 'ready', message: null, lastReadMs: null, found: 0 }
  private busy = false
  private shown: PanelLabels = { kind: null, matches: [], best: -1 }
  /** Counts what cleared the tags, so a read that was under way then shows nothing. */
  private cleared = 0

  constructor(
    private readonly ocr: OcrClient,
    private readonly ctx: ReadContext
  ) {
    super()
  }

  get state(): PanelScanState {
    return this.current
  }

  get labels(): PanelLabels {
    return this.shown
  }

  /** The key was pressed. `path` reads a saved screenshot of the left part instead of the screen. */
  async press(path?: string): Promise<PressResult> {
    if (this.busy) return 'busy'
    const area = this.ctx.area()
    const catalog = this.ctx.catalog()
    if (!area || !catalog?.size) return 'not-ready'
    this.busy = true
    const cleared = this.cleared
    const since = performance.now()
    const show = (kind: PanelKind | null, matches: PanelMatch[]): void => {
      if (cleared !== this.cleared) return
      this.show(kind, matches)
      this.setState({ status: 'ready', message: null, lastReadMs: Math.round(performance.now() - since), found: matches.length })
    }
    try {
      const region = { x: area.x, y: area.y, width: Math.round(area.width * REGION_WIDTH), height: area.height }
      const size = (lines: number): number => Math.min(3, Math.max(0.75, lines / area.height))
      const first = (await this.ocr.read(region, size(FIRST_SIZE), path)).lines
      let guess = ritualGridGuess(first, area.height)
      let rows = guess ? null : expeditionRows([first], catalog)
      // Rows are shown at once and completed by the second read, some 0.2 s later.
      if (rows) show('expedition', rows)
      let lines = first
      if (!guess) {
        const second = (await this.ocr.again(size(SECOND_SIZE))).lines
        lines = [...first, ...second]
        if (!rows) guess = ritualGridGuess(second, area.height)
        if (!guess) rows = expeditionRows([first, second], catalog) ?? rows
      }
      if (guess) {
        const items = this.ctx.gridItems()
        if (!items?.size) {
          show(null, [])
          return 'no-pictures'
        }
        const matches = gridMatches(await this.ocr.grid(guess), items, lines)
        show('ritual', matches)
        return matches.length ? 'shown' : 'no-prices'
      }
      show(rows ? 'expedition' : null, rows ?? [])
      return !rows ? 'no-panel' : rows.some((r) => r.confidence !== 'unknown') ? 'shown' : 'no-prices'
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      this.clear()
      this.setState({ status: this.ocr.unavailable ? 'unavailable' : 'error', message: this.ocr.unavailable ?? message, found: 0 })
      return 'failed'
    } finally {
      this.busy = false
    }
  }

  /** Takes the tags off the screen. */
  clear(): void {
    this.cleared++
    if (this.shown.matches.length) this.show(null, [])
  }

  /** The player clicked at this place on the screen: a favour taken loses its tag, anything else changes the panel. */
  clicked(x: number, y: number): void {
    const { kind, matches } = this.shown
    const on = matches.find(({ box: b }) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h)
    if (kind !== 'ritual' || !on) return this.clear()
    this.show(kind, matches.filter((m) => m !== on))
  }

  private show(kind: PanelKind | null, matches: PanelMatch[]): void {
    if (!matches.length && !this.shown.matches.length) return
    this.shown = { kind: matches.length ? kind : null, matches, best: bestMatch(matches) }
    this.emit('labels', this.shown)
  }

  private setState(next: PanelScanState | Omit<PanelScanState, 'lastReadMs'>): void {
    this.current = { ...this.current, ...next }
    this.emit('state', this.current)
  }
}
