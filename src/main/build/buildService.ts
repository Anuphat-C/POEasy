import { EventEmitter } from 'node:events'
import { type StatsListener, unwatchFile, watchFile } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type {
  BuildCompareResult,
  BuildSource,
  BuildState,
  BuildSummary,
  LocalBuildList
} from '@shared/build'
import { userAgent } from '../http'
import { BuildCodeError, checkBuildXml, decodeBuildCode, parseBuildInput, readBuildHeader } from './buildCode'
import { findBuildsFolder, listLocalBuilds } from './localBuilds'
import type { PobClient } from './pobClient'

const LOAD_TIMEOUT_MS = 120_000
const COMPARE_TIMEOUT_MS = 20_000
const WATCH_INTERVAL_MS = 2000

/** Turns Lua's empty-table-as-array quirk back into objects. */
function normalizeSummary(raw: Record<string, unknown>, name: string): BuildSummary {
  const stats = raw.stats && !Array.isArray(raw.stats) ? (raw.stats as Record<string, number>) : {}
  return {
    name,
    level: typeof raw.level === 'number' ? raw.level : null,
    className: (raw.className as string) ?? null,
    ascendancy: (raw.ascendancy as string) ?? null,
    mainSkill: (raw.mainSkill as string) ?? null,
    stats,
    equipped: Array.isArray(raw.equipped) ? (raw.equipped as BuildSummary['equipped']) : [],
    pobVersion: (raw.pobVersion as string) ?? null
  }
}

/**
 * Holds the player's build and asks Path of Building what an item would change.
 * A build comes from a PoB file on this PC (followed as it changes) or from a pasted code.
 */
export class BuildService extends EventEmitter {
  private current: BuildState = {
    status: 'none',
    source: null,
    summary: null,
    message: null,
    loadedAt: null,
    pobVersion: null
  }
  private xml: string | null = null
  private engineHasBuild = false
  /** The load in progress, so a compare waits for it instead of loading twice. */
  private loading: Promise<void> | null = null
  private run = 0
  private watched: { path: string; listener: StatsListener } | null = null

  constructor(
    private readonly engine: PobClient,
    private readonly dataDir: string,
    private readonly documentsDir: string,
    /** Remembers the chosen build in the app config. */
    private readonly remember: (source: BuildSource | null) => void
  ) {
    super()
    engine.on('restart', () => {
      this.engineHasBuild = false
    })
  }

  get state(): BuildState {
    return this.current
  }

  private get importedPath(): string {
    return join(this.dataDir, 'imported-build.xml')
  }

  /** Reopens the build chosen last time. */
  async restore(source: BuildSource | null): Promise<void> {
    if (!source) return
    try {
      const xml =
        source.kind === 'file' && source.path
          ? checkBuildXml(await readFile(source.path, 'utf8'))
          : checkBuildXml(await readFile(this.importedPath, 'utf8'))
      await this.open(source, xml)
    } catch (err) {
      this.set({ ...this.current, status: 'error', source, message: this.explain(err) })
    }
  }

  async listLocal(): Promise<LocalBuildList> {
    return listLocalBuilds(await findBuildsFolder(this.documentsDir))
  }

  /** Opens a PoB file. Returns an error message, or null when it worked. */
  async useFile(path: string): Promise<string | null> {
    try {
      const xml = checkBuildXml(await readFile(path, 'utf8'))
      const name = path.replace(/^.*[\\/]/, '').replace(/\.xml$/i, '')
      await this.open({ kind: 'file', name, path }, xml)
      return null
    } catch (err) {
      return this.explain(err)
    }
  }

  /** Opens a pasted code, pobb.in / pastebin link or XML. Returns an error message, or null when it worked. */
  async useCode(text: string): Promise<string | null> {
    try {
      const input = parseBuildInput(text)
      let xml: string
      let link: string | undefined
      let name: string
      if (input.kind === 'link') {
        const res = await fetch(input.rawUrl, {
          headers: { 'User-Agent': userAgent() },
          signal: AbortSignal.timeout(15_000)
        })
        if (!res.ok) throw new BuildCodeError(`${new URL(input.rawUrl).host} could not find that build (HTTP ${res.status}).`)
        xml = decodeBuildCode(await res.text())
        link = input.link
        name = `${new URL(input.link).host.replace(/^www\./, '')}/${input.id}`
      } else {
        xml = input.kind === 'xml' ? checkBuildXml(input.xml) : decodeBuildCode(input.code)
        const h = readBuildHeader(xml)
        name = `Imported ${h.ascendancy ?? h.className ?? 'build'}${h.level ? ` (level ${h.level})` : ''}`
      }
      await mkdir(this.dataDir, { recursive: true })
      await writeFile(this.importedPath, xml, 'utf8')
      await this.open({ kind: 'code', name, ...(link ? { link } : {}) }, xml)
      return null
    } catch (err) {
      return this.explain(err)
    }
  }

  /** Forgets the build and stops the engine to free its memory. */
  clear(): void {
    this.run++
    this.unwatch()
    this.xml = null
    this.engineHasBuild = false
    this.engine.dispose()
    this.remember(null)
    this.set({ status: 'none', source: null, summary: null, message: null, loadedAt: null, pobVersion: this.current.pobVersion })
  }

  async reload(): Promise<void> {
    const s = this.current.source
    if (s) await this.restore(s)
  }

  /** What equipping the item would change. Null when no build is loaded. */
  async compare(itemText: string): Promise<BuildCompareResult | null> {
    if (!this.xml || this.current.status === 'none') return null
    if (this.loading) await this.loading.catch(() => undefined)
    if (!this.engineHasBuild && this.xml && this.current.source) {
      await this.loadIntoEngine(this.current.source, this.xml, this.run)
    }
    if (!this.engineHasBuild) return null
    const raw = await this.engine.request<BuildCompareResult>('compare', { item: itemText }, COMPARE_TIMEOUT_MS)
    return {
      item: raw.item,
      mainSkill: raw.mainSkill ?? null,
      slots: Array.isArray(raw.slots)
        ? raw.slots.map((s) => ({ ...s, rows: Array.isArray(s.rows) ? s.rows : [] }))
        : [],
      ms: raw.ms
    }
  }

  dispose(): void {
    this.unwatch()
    this.engine.dispose()
  }

  private async open(source: BuildSource, xml: string): Promise<void> {
    const run = ++this.run
    this.xml = xml
    this.engineHasBuild = false
    this.remember(source)
    if (source.kind === 'file' && source.path) this.watch(source.path)
    else this.unwatch()
    await this.loadIntoEngine(source, xml, run)
  }

  private loadIntoEngine(source: BuildSource, xml: string, run: number): Promise<void> {
    const p = this.doLoad(source, xml, run).finally(() => {
      if (this.loading === p) this.loading = null
    })
    this.loading = p
    return p
  }

  private async doLoad(source: BuildSource, xml: string, run: number): Promise<void> {
    this.set({
      ...this.current,
      source,
      status: this.engine.running ? 'loading' : 'starting',
      message: null
    })
    try {
      const raw = await this.engine.request<Record<string, unknown>>('load', { xml, name: source.name }, LOAD_TIMEOUT_MS)
      if (run !== this.run) return
      this.engineHasBuild = true
      const summary = normalizeSummary(raw, source.name)
      this.set({
        status: 'ready',
        source,
        summary,
        message: null,
        loadedAt: Date.now(),
        pobVersion: summary.pobVersion
      })
    } catch (err) {
      if (run !== this.run) return
      this.set({ ...this.current, status: 'error', message: this.explain(err) })
      throw err
    }
  }

  /** Follows a PoB file: saving in Path of Building reloads it here. */
  private watch(path: string): void {
    if (this.watched?.path === path) return
    this.unwatch()
    const listener: StatsListener = (curr, prev) => {
      if (curr.mtimeMs === prev.mtimeMs || curr.mtimeMs === 0) return
      void readFile(path, 'utf8')
        .then((xml) => {
          const s = this.current.source
          if (s?.kind !== 'file' || s.path !== path) return
          return this.open(s, checkBuildXml(xml))
        })
        .catch((err) => this.set({ ...this.current, status: 'error', message: this.explain(err) }))
    }
    watchFile(path, { interval: WATCH_INTERVAL_MS }, listener)
    this.watched = { path, listener }
  }

  private unwatch(): void {
    if (this.watched) unwatchFile(this.watched.path, this.watched.listener)
    this.watched = null
  }

  private explain(err: unknown): string {
    if (err instanceof BuildCodeError) return err.message
    const e = err as NodeJS.ErrnoException
    if (e?.code === 'ENOENT') return 'The build file is gone. It may have been moved or deleted in Path of Building.'
    if (e?.name === 'TimeoutError') return 'The build site did not answer. Try again in a moment.'
    return e instanceof Error ? e.message : String(err)
  }

  private set(next: BuildState): void {
    this.current = next
    this.emit('change', next)
  }
}
