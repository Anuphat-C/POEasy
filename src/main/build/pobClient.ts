import { type ChildProcessWithoutNullStreams, spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { app } from 'electron'

/**
 * Path of Building's game data takes close to 300 MB, so the engine is closed when nothing has
 * asked it anything for this long. Opening it again takes a few seconds.
 */
export const ENGINE_IDLE_MS = 5 * 60_000

interface Pending {
  resolve: (v: Record<string, unknown>) => void
  reject: (e: Error) => void
  timer: NodeJS.Timeout
}

export interface EnginePaths {
  exe: string
  /** Folder holding PoB's src and runtime folders. */
  root: string
  /** Where PoB may keep its own settings. */
  userDir: string
}

/** Installed: resources/pob. Developing: the cargo build and the fetched PoB checkout. */
export function enginePaths(): EnginePaths {
  const userDir = join(app.getPath('userData'), 'pob')
  if (app.isPackaged) {
    const root = join(process.resourcesPath, 'pob')
    return { exe: join(root, 'poeasy-pob.exe'), root, userDir }
  }
  const base = join(app.getAppPath(), 'native', 'pob')
  return { exe: join(base, 'target', 'release', 'poeasy-pob.exe'), root: join(base, 'upstream'), userDir }
}

/**
 * Talks to poeasy-pob.exe, which runs Path of Building's calculations without a window.
 * Requests run one at a time inside the engine; a crash rejects what was waiting and the
 * next request starts a fresh engine ('restart' is emitted so the build can be reloaded).
 * The same goes for an engine closed because nobody was using it.
 */
export class PobClient extends EventEmitter {
  private child: ChildProcessWithoutNullStreams | null = null
  private pending = new Map<number, Pending>()
  private nextId = 1
  private stderrTail: string[] = []
  private idleTimer: NodeJS.Timeout | null = null
  /** Set when the engine cannot run at all (missing files). */
  unavailable: string | null = null

  constructor(
    private readonly paths: EnginePaths = enginePaths(),
    private readonly idleMs = ENGINE_IDLE_MS
  ) {
    super()
  }

  get running(): boolean {
    return this.child !== null
  }

  request<T = Record<string, unknown>>(cmd: string, payload: Record<string, unknown> = {}, timeoutMs = 20_000): Promise<T> {
    return new Promise((resolve, reject) => {
      let child: ChildProcessWithoutNullStreams
      try {
        child = this.ensure()
      } catch (err) {
        reject(err as Error)
        return
      }
      this.stopIdleTimer()
      const id = this.nextId++
      const timer = setTimeout(() => {
        this.pending.delete(id)
        this.startIdleTimer()
        reject(new Error('Path of Building took too long to answer'))
      }, timeoutMs)
      this.pending.set(id, { resolve: resolve as Pending['resolve'], reject, timer })
      child.stdin.write(`${JSON.stringify({ id, cmd, ...payload })}\n`)
    })
  }

  private stopIdleTimer(): void {
    if (this.idleTimer) clearTimeout(this.idleTimer)
    this.idleTimer = null
  }

  private startIdleTimer(): void {
    this.stopIdleTimer()
    if (!this.child || this.pending.size) return
    this.idleTimer = setTimeout(() => {
      this.dispose()
      this.emit('restart')
    }, this.idleMs)
  }

  dispose(): void {
    this.stopIdleTimer()
    const child = this.child
    this.child = null
    child?.kill()
    this.failAll(new Error('Path of Building stopped'))
  }

  private ensure(): ChildProcessWithoutNullStreams {
    if (this.child) return this.child
    if (this.unavailable) throw new Error(this.unavailable)
    const { exe, root, userDir } = this.paths
    if (!existsSync(exe) || !existsSync(join(root, 'src', 'Launch.lua'))) {
      this.unavailable = 'Path of Building files are missing. Reinstall POEasy.'
      throw new Error(this.unavailable)
    }
    const runtime = join(root, 'runtime')
    const child = spawn(exe, [root, userDir], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      // PoB's LuaJIT (lua51.dll) and the C runtime it needs live in runtime/.
      env: { ...process.env, PATH: `${runtime};${process.env.PATH ?? ''}` }
    })
    this.child = child
    this.stderrTail = []
    createInterface({ input: child.stdout }).on('line', (line) => this.onLine(line))
    createInterface({ input: child.stderr }).on('line', (line) => {
      this.stderrTail.push(line)
      if (this.stderrTail.length > 20) this.stderrTail.shift()
    })
    child.on('exit', (code) => {
      if (this.child !== child) return
      this.child = null
      this.stopIdleTimer()
      const tail = this.stderrTail.slice(-5).join(' | ')
      if (tail) console.error('[pob] exited', code, tail)
      this.failAll(new Error(`Path of Building stopped unexpectedly (${code ?? 'killed'})`))
      this.emit('restart')
    })
    child.on('error', (err) => {
      this.unavailable = `Could not start Path of Building: ${err.message}`
      if (this.child === child) this.child = null
      this.failAll(new Error(this.unavailable))
    })
    return child
  }

  private onLine(line: string): void {
    let msg: { id?: number | null; ok?: boolean; error?: string; fatal?: boolean } & Record<string, unknown>
    try {
      msg = JSON.parse(line)
    } catch {
      return
    }
    if (msg.fatal) {
      this.unavailable = `Path of Building could not start: ${msg.error ?? 'unknown error'}`
      this.failAll(new Error(this.unavailable))
      return
    }
    if (msg.id == null) return
    const p = this.pending.get(msg.id)
    if (!p) return
    this.pending.delete(msg.id)
    clearTimeout(p.timer)
    this.startIdleTimer()
    if (msg.ok) p.resolve(msg)
    else p.reject(new Error(msg.error ?? 'Path of Building error'))
  }

  private failAll(err: Error): void {
    for (const [id, p] of this.pending) {
      clearTimeout(p.timer)
      p.reject(err)
      this.pending.delete(id)
    }
  }
}
