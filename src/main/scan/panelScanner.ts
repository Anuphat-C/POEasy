import { EventEmitter } from 'node:events'
import type { PanelScanState, PriceEntry, Rect } from '@shared/types'
import { type Catalog, type OcrLine, type PanelMatch, bestMatch, matchLines, panelKind } from './matcher'
import type { OcrClient } from './ocrClient'
import { type GridGuess, GridMemory, LINES_CLEAR, gridMatches, ritualGridGuess, stillOpen } from './ritualGrid'

/** Ritual and Expedition panels open on the left of the game picture; the right half is the inventory. */
const REGION_WIDTH = 0.55
const INTERVAL_MS = 500
/** After this long without finding anything, read less often to save CPU. */
const IDLE_AFTER_MS = 20_000
const IDLE_INTERVAL_MS = 900
/** With the Ritual window found, a quick look (some milliseconds) checks this often that it is open... */
const LOOK_MS = 80
/** ...its pictures are matched again (about 0.2 s) when they changed, at most this often... */
const GRID_MS = 250
/** ...and the whole panel is read this often, for stack counts and in case it moved. */
const FULL_EVERY_MS = 3000
/** After the window closed: a moment for it to fade, or its last glimpse would bring the tags back. */
const AFTER_CLOSE_MS = 400

interface RitualWindow {
  guess: GridGuess
  /** Text of the last full read; stack counts come from it. */
  lines: OcrLine[]
  cells: PanelMatch[]
  /** Most cells matched since the last full read. */
  hits: number
  fullAt: number
  gridAt: number
  /** What the cells looked like when they were matched. */
  print?: string
  /** What the window's title looks like. */
  head?: string
}

export interface PanelLabels {
  matches: PanelMatch[]
  best: number
}

export interface ScanContext {
  /** Game client area in physical screen pixels, or null when it cannot be read now. */
  area: () => Rect | null
  catalog: () => Catalog | null
  /** Priced items by the art path of their picture, for the Ritual grid; null until pictures are ready. */
  gridItems: () => ReadonlyMap<string, PriceEntry[]> | null
}

/**
 * Reads the left part of the game picture about once a second while the game is in front,
 * and emits 'labels' with the priced items it finds on the Ritual favours window or an
 * Expedition vendor (nowhere else). Reading the screen is passive: it is
 * the same as taking a screenshot, and it never touches the game.
 */
export class PanelScanner extends EventEmitter {
  private running = false
  private timer: NodeJS.Timeout | null = null
  private fingerprint: string | undefined
  private lastFoundAt = 0
  private shown = false
  private current: PanelScanState = { status: 'off', message: null, lastReadMs: null, found: 0 }
  /** The Ritual grid found by the last full read, read on its own until the next full read. */
  private ritual: RitualWindow | null = null
  private readonly memory = new GridMemory()
  /** What the overlay shows now, so an identical read does not redraw it. */
  private signature = ''

  constructor(
    private readonly ocr: OcrClient,
    private readonly ctx: ScanContext
  ) {
    super()
  }

  get state(): PanelScanState {
    return this.current
  }

  /** Runs while `active` is true: game in front and the feature switched on. */
  setActive(active: boolean, enabled: boolean): void {
    if (!enabled) this.setState({ status: 'off', message: null, found: 0 })
    else if (this.ocr.unavailable) this.setState({ status: 'unavailable', message: this.ocr.unavailable })
    else if (!active && this.current.status !== 'error') this.setState({ status: 'waiting', message: null })

    const run = active && enabled && !this.ocr.unavailable
    if (run === this.running) return
    this.running = run
    if (run) {
      this.fingerprint = undefined
      this.lastFoundAt = Date.now()
      this.schedule(0)
    } else {
      if (this.timer) clearTimeout(this.timer)
      this.timer = null
      this.ritual = null
      this.memory.clear()
      this.clearLabels()
    }
  }

  dispose(): void {
    this.running = false
    if (this.timer) clearTimeout(this.timer)
  }

  private schedule(ms: number): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.tick(), ms)
  }

  private async tick(): Promise<void> {
    this.timer = null
    if (!this.running) return
    const area = this.ctx.area()
    const catalog = this.ctx.catalog()
    if (!area || !catalog || catalog.size === 0) {
      this.schedule(IDLE_INTERVAL_MS)
      return
    }
    if (this.ritual && Date.now() - this.ritual.fullAt < FULL_EVERY_MS) {
      const next = await this.gridTick()
      if (next !== null) {
        this.schedule(next)
        return
      }
    }
    const region = { x: area.x, y: area.y, width: Math.round(area.width * REGION_WIDTH), height: area.height }
    // Game text is small; enlarge so OCR sees letters around 20-30 px tall.
    const scale = Math.min(2, Math.max(1, 1620 / area.height))
    try {
      const res = await this.ocr.read(region, scale, this.fingerprint)
      if (!this.running) return
      this.fingerprint = res.fingerprint
      if (!res.changed && this.ritual) this.ritual.fullAt = Date.now()
      if (res.changed) {
        // Only the Ritual favours window and the Expedition vendors get prices.
        const lines = res.lines ?? []
        const kind = panelKind(lines)
        let matches = kind ? matchLines(lines, catalog) : []
        let kept: PanelMatch[] = []
        // The Ritual favours window shows pictures, not names: match those too. A read that misses
        // the title while the grid was just there tries the grid where it was.
        const items = kind === 'ritual' || this.ritual ? this.ctx.gridItems() : null
        const guess = items?.size ? (ritualGridGuess(lines, area.height) ?? this.ritual?.guess ?? null) : null
        const before = this.ritual
        this.ritual = null
        if (guess && items) {
          try {
            let grid = await this.ocr.grid(guess)
            let cells = gridMatches(grid, items, lines)
            // An item's description over the grid hides the lines it is placed by. Fewer matches than
            // last time: try the place that worked, or the tags would be off until the next full read.
            if (before && cells.length < before.hits) {
              const again = await this.ocr.grid(before.guess, undefined, 3)
              const there = gridMatches(again, items, lines)
              if (there.length >= cells.length) {
                grid = { ...again, ...before.guess, cells: again.cells }
                cells = there
              }
            }
            // With the window still there, a covered cell keeps its tag for a moment.
            if (kind === 'ritual' || cells.length) kept = this.memory.steady(cells)
            if (kept.length)
              this.ritual = {
                guess: { ...guess, x: grid.x, y: grid.y, cell: grid.cell },
                lines,
                cells,
                hits: cells.length,
                fullAt: Date.now(),
                gridAt: 0,
                head: before?.head
              }
          } catch (err) {
            console.warn('[scan] ritual grid:', err instanceof Error ? err.message : err)
            // Not a reason to take the tags away; read again even if the picture stays the same.
            if (kind === 'ritual') kept = this.memory.steady([])
            this.fingerprint = undefined
          }
          if (!this.running) return
        }
        // The grid says it all: a name read in an item's description would only add a second tag
        // that comes and goes with the mouse.
        if (kept.length) matches = kept
        else this.memory.clear()
        if (matches.length) this.lastFoundAt = Date.now()
        this.show(matches)
        this.setState({ status: 'reading', message: null, lastReadMs: res.ms, found: matches.length })
      }
    } catch (err) {
      if (!this.running) return
      const message = err instanceof Error ? err.message : String(err)
      if (this.ocr.unavailable) {
        this.running = false
        this.clearLabels()
        this.setState({ status: 'unavailable', message: this.ocr.unavailable })
        return
      }
      this.setState({ status: 'error', message })
    }
    if (this.ritual) return this.schedule(0)
    const idle = Date.now() - this.lastFoundAt > IDLE_AFTER_MS
    this.schedule(idle ? IDLE_INTERVAL_MS : INTERVAL_MS)
  }

  /**
   * Checks on the Ritual grid where the last full read found it, and matches its pictures again when
   * they changed. Returns when to check next, or null to do a full read now.
   */
  private async gridTick(): Promise<number | null> {
    const r = this.ritual!
    const items = this.ctx.gridItems()
    if (!items?.size) return null
    try {
      const look = await this.ocr.look(r.guess, r.print, r.head)
      if (!this.running || this.ritual !== r) return LOOK_MS
      if (!stillOpen(look)) {
        this.ritual = null
        this.memory.clear()
        this.fingerprint = undefined
        this.clearLabels()
        this.setState({ found: 0 })
        return AFTER_CLOSE_MS
      }
      if (look.lines >= LINES_CLEAR) r.head = look.head
      if (look.changed && Date.now() - r.gridAt >= GRID_MS) {
        const grid = await this.ocr.grid(r.guess, undefined, 3)
        if (!this.running || this.ritual !== r) return LOOK_MS
        r.gridAt = Date.now()
        r.print = grid.print
        r.cells = gridMatches(grid, items, r.lines)
        r.hits = Math.max(r.hits, r.cells.length)
        // The window may have closed meanwhile: look again before showing anything new.
        return 0
      }
      if (r.cells.length) this.lastFoundAt = Date.now()
      this.show(this.memory.steady(r.cells))
      return LOOK_MS
    } catch (err) {
      console.warn('[scan] ritual grid:', err instanceof Error ? err.message : err)
    }
    this.ritual = null
    this.fingerprint = undefined
    return null
  }

  /** Sends the labels to the overlay when they differ from what it shows. */
  private show(matches: PanelMatch[]): void {
    const signature = matches
      .map((m) => `${m.entry.id}:${m.cell ? `${m.cell.col},${m.cell.row}` : Math.round(m.box.y)}:${m.quantity}:${m.confidence}`)
      .join('|')
    if (signature === this.signature) return
    if (!matches.length && !this.shown) {
      this.signature = signature
      return
    }
    this.signature = signature
    this.shown = matches.length > 0
    this.emit('labels', { matches, best: bestMatch(matches) } satisfies PanelLabels)
  }

  private clearLabels(): void {
    if (!this.shown) return
    this.shown = false
    this.signature = ''
    this.emit('labels', { matches: [], best: -1 } satisfies PanelLabels)
  }

  private setState(patch: Partial<PanelScanState>): void {
    const next = { ...this.current, ...patch }
    if (JSON.stringify(next) === JSON.stringify(this.current)) return
    this.current = next
    this.emit('state', next)
  }
}
