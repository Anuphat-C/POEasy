import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { app } from 'electron'
import type { OcrLine } from './matcher'
import type { GridGuess, GridIcon, GridLook, GridResult } from './ritualGrid'

export interface ReadResult {
  changed: boolean
  fingerprint?: string
  lines?: OcrLine[]
  ms: number
}

interface Pending {
  resolve: (v: Record<string, unknown>) => void
  reject: (e: Error) => void
  timer: NodeJS.Timeout
}

const TIMEOUT_MS = 4000

/** Where the screen reader lives: next to the app when installed, the cargo build when developing. */
export function ocrExecutable(): string {
  return app.isPackaged
    ? join(process.resourcesPath, 'poeasy-ocr.exe')
    : join(app.getAppPath(), 'native', 'ocr', 'target', 'release', 'poeasy-ocr.exe')
}

/**
 * Talks to poeasy-ocr.exe, which copies part of the screen and reads it with Windows OCR.
 * Restarts it if it crashes, with a growing pause so a broken setup does not spin.
 */
export class OcrClient {
  private child: ChildProcessWithoutNullStreams | null = null
  private pending = new Map<number, Pending>()
  private nextId = 1
  private failures = 0
  private retryAt = 0
  /** Set when the reader cannot run at all on this PC (missing file, no OCR language). */
  unavailable: string | null = null
  /** Item pictures for grid matching; sent again whenever the reader restarts. */
  private icons: GridIcon[] = []
  private iconsSent = false

  constructor(private readonly exe = ocrExecutable()) {}

  read(rect: { x: number; y: number; width: number; height: number }, scale: number, since?: string): Promise<ReadResult> {
    return this.send({
      cmd: 'read',
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      w: Math.round(rect.width),
      h: Math.round(rect.height),
      scale,
      ...(since ? { since } : {})
    })
  }

  readFile(path: string, scale = 1): Promise<ReadResult> {
    return this.send({ cmd: 'read-file', path, scale })
  }

  /** The pictures the grid is compared with. */
  setIcons(icons: GridIcon[]): void {
    this.icons = icons
    this.iconsSent = false
  }

  /** Loads the icons into the reader now, so the first Ritual window does not wait for them. */
  async warmIcons(): Promise<void> {
    if (this.iconsSent || !this.icons.length) return
    await this.request({ cmd: 'icons', items: this.icons }, 30_000)
    this.iconsSent = true
  }

  get iconCount(): number {
    return this.icons.length
  }

  /**
   * Matches the pictures in a grid on screen (or in a saved screenshot, `path`) against the icons.
   * `guess` may be a few pixels off; the reader lines it up with the grid's own lines.
   */
  async grid(guess: GridGuess, path?: string, reach = Math.max(4, Math.round(guess.cell * 0.2))): Promise<GridResult> {
    if (!this.iconsSent) {
      await this.request({ cmd: 'icons', items: this.icons }, 30_000)
      this.iconsSent = true
    }
    const res = await this.request({
      cmd: 'grid',
      ...guess,
      reach,
      min: 0.6,
      ...(path ? { path } : {})
    })
    return {
      x: Number(res.x),
      y: Number(res.y),
      cell: Number(res.cell),
      cells: (res.cells as GridResult['cells']) ?? [],
      print: res.print as string | undefined
    }
  }

  /** Whether a grid found before is still on screen and unchanged; takes some milliseconds. */
  async look(guess: GridGuess, since?: string, head?: string, path?: string): Promise<GridLook> {
    const res = await this.request({
      cmd: 'look',
      ...guess,
      ...(since ? { since } : {}),
      ...(head ? { head } : {}),
      ...(path ? { path } : {})
    })
    return { lines: Number(res.lines), changed: res.changed === true, sameHead: res.sameHead === true, head: String(res.head) }
  }

  dispose(): void {
    this.child?.kill()
    this.child = null
    this.failAll(new Error('Screen reader stopped'))
  }

  private ensure(): ChildProcessWithoutNullStreams {
    if (this.child) return this.child
    if (this.unavailable) throw new Error(this.unavailable)
    if (!existsSync(this.exe)) {
      this.unavailable = 'The screen reader (poeasy-ocr.exe) is missing. Reinstall POEasy.'
      throw new Error(this.unavailable)
    }
    if (Date.now() < this.retryAt) throw new Error('Screen reader is restarting')

    const child = spawn(this.exe, [], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] })
    this.child = child
    this.iconsSent = false
    createInterface({ input: child.stdout }).on('line', (line) => this.onLine(line))
    child.stderr.on('data', (d) => console.error('[ocr]', String(d).trim()))
    child.on('exit', (code) => {
      if (this.child === child) this.child = null
      if (code === 2 && !this.unavailable) this.unavailable ??= 'Windows OCR is not available on this PC.'
      this.failures++
      this.retryAt = Date.now() + Math.min(60_000, 1000 * 2 ** this.failures)
      this.failAll(new Error(`Screen reader exited (${code ?? 'killed'})`))
    })
    child.on('error', (err) => {
      this.unavailable = `Could not start the screen reader: ${err.message}`
    })
    return child
  }

  private async send(req: Record<string, unknown>): Promise<ReadResult> {
    const msg = await this.request(req)
    return {
      changed: msg.changed as boolean,
      fingerprint: msg.fingerprint as string | undefined,
      lines: msg.lines as OcrLine[] | undefined,
      ms: msg.ms as number
    }
  }

  private request(req: Record<string, unknown>, timeoutMs = TIMEOUT_MS): Promise<Record<string, unknown>> {
    return new Promise((resolve, reject) => {
      let child: ChildProcessWithoutNullStreams
      try {
        child = this.ensure()
      } catch (err) {
        reject(err as Error)
        return
      }
      const id = this.nextId++
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error('Screen reader timed out'))
      }, timeoutMs)
      this.pending.set(id, { resolve, reject, timer })
      child.stdin.write(`${JSON.stringify({ id, ...req })}\n`)
    })
  }

  private onLine(line: string): void {
    let msg: { id: number | null; ok: boolean; error?: string; fatal?: boolean } & Record<string, unknown>
    try {
      msg = JSON.parse(line)
    } catch {
      return
    }
    if (msg.fatal) this.unavailable = msg.error ?? 'Windows OCR is not available on this PC.'
    if (msg.id == null) return
    const p = this.pending.get(msg.id)
    if (!p) return
    this.pending.delete(msg.id)
    clearTimeout(p.timer)
    if (msg.ok) {
      this.failures = 0
      p.resolve(msg)
    } else {
      p.reject(new Error(msg.error ?? 'Screen reader error'))
    }
  }

  private failAll(err: Error): void {
    for (const [id, p] of this.pending) {
      clearTimeout(p.timer)
      p.reject(err)
      this.pending.delete(id)
    }
  }
}
