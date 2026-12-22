import { EventEmitter } from 'node:events'
import { app, screen } from 'electron'
import type { GameState, Rect } from '@shared/types'
import { type WindowHandle, clientRect, findWindow, focusWindow, foregroundWindowId, handleId, isUsable } from './win32'

const POLL_MS = 250

/**
 * The game's window class. For testing without the game, set POEASY_TARGET_CLASS or
 * POEASY_TARGET_TITLE to another window (e.g. POEASY_TARGET_CLASS=Notepad).
 */
const TARGET_CLASS = process.env.POEASY_TARGET_CLASS ?? 'POEWindowClass'
const TARGET_TITLE = process.env.POEASY_TARGET_TITLE ?? 'Path of Exile 2'
/** Development only: treat the target window as active even when it is not (see tools/mock-game). */
const ASSUME_ACTIVE = process.env.POEASY_ASSUME_ACTIVE === '1' && !app.isPackaged

function sameRect(a: Rect | null, b: Rect | null): boolean {
  if (!a || !b) return a === b
  return a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height
}

/** Polls where the game window is and whether it is active. Emits 'change' with a GameState. */
export class GameWatcher extends EventEmitter {
  private timer: NodeJS.Timeout | null = null
  private current: GameState = { running: false, foreground: false, bounds: null }
  private hwnd: WindowHandle | null = null
  private phys: Rect | null = null

  get state(): GameState {
    return this.current
  }

  start(): void {
    if (this.timer) return
    this.tick()
    this.timer = setInterval(() => this.tick(), POLL_MS)
  }

  /** Client area in physical screen pixels, for reading the screen. */
  get physicalBounds(): Rect | null {
    return this.phys
  }

  /** Brings the game back to the front, if it is running. */
  focusGame(): void {
    if (this.hwnd) focusWindow(this.hwnd)
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  private tick(): void {
    let next: GameState = { running: false, foreground: false, bounds: null }
    try {
      const hwnd =
        findWindow(TARGET_CLASS, null) ?? (TARGET_TITLE ? findWindow(null, TARGET_TITLE) : null)
      this.hwnd = hwnd
      this.phys = null
      if (hwnd) {
        const id = handleId(hwnd)
        const fg = foregroundWindowId()
        const usable = isUsable(hwnd)
        const phys = usable ? clientRect(hwnd) : null
        this.phys = phys
        next = {
          running: true,
          foreground: usable && (fg === id || ASSUME_ACTIVE),
          bounds: phys ? screen.screenToDipRect(null, phys) : null
        }
      }
    } catch (err) {
      console.error('[game] window check failed', err)
    }

    const prev = this.current
    if (
      prev.running !== next.running ||
      prev.foreground !== next.foreground ||
      !sameRect(prev.bounds, next.bounds)
    ) {
      this.current = next
      this.emit('change', next)
    }
  }
}
