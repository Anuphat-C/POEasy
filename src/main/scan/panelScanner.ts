import { EventEmitter } from 'node:events'
import type { PanelScanState, PriceEntry, Rect } from '@shared/types'
import { type Catalog, type PanelMatch, bestMatch, matchLines, panelKind } from './matcher'
import type { OcrClient } from './ocrClient'
import { gridMatches, ritualGridGuess } from './ritualGrid'

/** Ritual and Expedition panels open on the left of the game picture; the right half is the inventory. */
const REGION_WIDTH = 0.55
const INTERVAL_MS = 900
/** After this long without finding anything, read less often to save CPU. */
const IDLE_AFTER_MS = 20_000
const IDLE_INTERVAL_MS = 2000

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
    const region = { x: area.x, y: area.y, width: Math.round(area.width * REGION_WIDTH), height: area.height }
    // Game text is small; enlarge so OCR sees letters around 20-30 px tall.
    const scale = Math.min(2, Math.max(1, 1620 / area.height))
    try {
      const res = await this.ocr.read(region, scale, this.fingerprint)
      if (!this.running) return
      this.fingerprint = res.fingerprint
      if (res.changed) {
        // Only the Ritual favours window and the Expedition vendors get prices.
        const lines = res.lines ?? []
        const kind = panelKind(lines)
        const matches = kind ? matchLines(lines, catalog) : []
        // The Ritual favours window shows pictures, not names: match those too.
        const items = kind === 'ritual' ? this.ctx.gridItems() : null
        const guess = items?.size ? ritualGridGuess(lines, area.height) : null
        if (guess && items) {
          try {
            matches.push(...gridMatches(await this.ocr.grid(guess), items, lines))
          } catch (err) {
            console.warn('[scan] ritual grid:', err instanceof Error ? err.message : err)
          }
          if (!this.running) return
        }
        if (matches.length) this.lastFoundAt = Date.now()
        if (matches.length || this.shown) {
          this.shown = matches.length > 0
          this.emit('labels', { matches, best: bestMatch(matches) } satisfies PanelLabels)
        }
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
    const idle = Date.now() - this.lastFoundAt > IDLE_AFTER_MS
    this.schedule(idle ? IDLE_INTERVAL_MS : INTERVAL_MS)
  }

  private clearLabels(): void {
    if (!this.shown) return
    this.shown = false
    this.emit('labels', { matches: [], best: -1 } satisfies PanelLabels)
  }

  private setState(patch: Partial<PanelScanState>): void {
    const next = { ...this.current, ...patch }
    if (JSON.stringify(next) === JSON.stringify(this.current)) return
    this.current = next
    this.emit('state', next)
  }
}
