import { EventEmitter } from 'node:events'
import { type StatsListener, unwatchFile, watchFile } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  type BuildCompareResult,
  type BuildDetails,
  type BuildItemDetail,
  type BuildRemoveResult,
  type BuildTree,
  type TreeLink,
  type TreeNode,
  type BuildSource,
  type BuildState,
  type BuildSummary,
  type TriedItem,
  type LocalBuildList,
  diffSheets
} from '@shared/build'
import type { BuildCalcs, CalcsPart, CalcsQuery, CalcsSection } from '@shared/calcs'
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

/** The engine's answer after putting gear on or taking it off. */
interface Dressed {
  summary: Record<string, unknown>
  details: Record<string, unknown>
  /** Slots still holding a tried item. */
  slots: string[]
}

const asArray = <T>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : [])

/** Lua sends empty tables as [], so objects and lists are checked here. */
export function normalizeItemDetail(raw: unknown): BuildItemDetail {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const requires = r.requires && !Array.isArray(r.requires) ? (r.requires as BuildItemDetail['requires']) : {}
  return {
    ...(r as unknown as BuildItemDetail),
    name: String(r.name ?? ''),
    rarity: String(r.rarity ?? 'NORMAL'),
    properties: asArray(r.properties),
    requires,
    mods: asArray(r.mods)
  }
}

function normalizeDetails(raw: Record<string, unknown>, loadedAt: number): BuildDetails {
  const p = raw.passives && !Array.isArray(raw.passives) ? (raw.passives as Record<string, unknown>) : null
  return {
    loadedAt,
    gear: asArray<BuildDetails['gear'][number]>(raw.gear).map((g) => ({ ...g, item: normalizeItemDetail(g.item) })),
    jewels: asArray<BuildDetails['jewels'][number]>(raw.jewels).map((g) => ({ ...g, item: normalizeItemDetail(g.item) })),
    skills: asArray<BuildDetails['skills'][number]>(raw.skills).map((g) => ({ ...g, gems: asArray(g.gems) })),
    passives: p
      ? { used: Number(p.used ?? 0), ascendancy: Number(p.ascendancy ?? 0), keystones: asArray<string>(p.keystones) }
      : null,
    sheet: asArray(raw.sheet),
    warnings: asArray(raw.warnings),
    gearRev: 0,
    trial: null,
    lastChange: null
  }
}

const sameBuild = (a: BuildSource | null | undefined, b: BuildSource): boolean =>
  !!a && a.kind === b.kind && (a.path ?? a.link ?? a.name) === (b.path ?? b.link ?? b.name)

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
    gearRev: 0,
    pobVersion: null
  }
  private xml: string | null = null
  private engineHasBuild = false
  /** The load in progress, so a compare waits for it instead of loading twice. */
  private loading: Promise<void> | null = null
  private run = 0
  private watched: { path: string; listener: StatsListener } | null = null
  private detailCache: BuildDetails | null = null
  /** The build in the player's own gear, to compare with while something is being tried. */
  private ownDetails: BuildDetails | null = null
  private tried: TriedItem[] = []
  private treeCache: BuildTree | null = null
  private lastDetailSource: BuildSource | null = null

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

  private get trialPath(): string {
    return join(this.dataDir, 'tried-gear.json')
  }

  private get importedPath(): string {
    return join(this.dataDir, 'imported-build.xml')
  }

  /** Reopens the build chosen last time. */
  async restore(source: BuildSource | null): Promise<void> {
    if (!source) return
    if (!this.current.source) this.tried = await this.readTried(source)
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
    this.detailCache = null
    this.ownDetails = null
    this.treeCache = null
    this.lastDetailSource = null
    this.tried = []
    void this.saveTried(null)
    this.engine.dispose()
    this.remember(null)
    this.set({ status: 'none', source: null, summary: null, message: null, loadedAt: null, gearRev: 0, pobVersion: this.current.pobVersion })
  }

  async reload(): Promise<void> {
    const s = this.current.source
    if (s) await this.restore(s)
  }

  /** Gear, jewels, skills and PoB's stat list for the loaded build. */
  details(): BuildDetails | null {
    return this.current.status === 'none' ? null : this.detailCache
  }

  /** Makes sure the engine holds the build. False when there is no build to give it. */
  private async ensureEngine(): Promise<boolean> {
    if (!this.xml || this.current.status === 'none') return false
    if (this.loading) await this.loading.catch(() => undefined)
    if (!this.engineHasBuild && this.xml && this.current.source) {
      // A build already on show only has to go back into the engine; nothing about it changed.
      if (this.current.status === 'ready' && this.detailCache) {
        await this.track(this.wake(this.current.source, this.xml, this.run))
      } else {
        await this.loadIntoEngine(this.current.source, this.xml, this.run)
      }
    }
    return this.engineHasBuild
  }

  /** Gives the build, and the gear being tried on it, to an engine that was closed and opened again. */
  private async wake(source: BuildSource, xml: string, run: number): Promise<void> {
    try {
      await this.engine.request('load', { xml, name: source.name }, LOAD_TIMEOUT_MS)
      for (const t of this.tried) {
        if (run !== this.run) return
        await this.engine.request('wear', { slot: t.slot, item: t.text }, COMPARE_TIMEOUT_MS)
      }
    } catch {
      // Read it from the start, so the Build page shows what the engine really holds.
      if (run === this.run) await this.doLoad(source, xml, run)
      return
    }
    if (run === this.run) this.engineHasBuild = true
  }

  /** Tries an item on in a slot. Every number counts it until it is taken off again. */
  async wear(slot: string, name: string, text: string): Promise<void> {
    if (!(await this.ensureEngine())) throw new Error('Choose a build first.')
    const answer = await this.engine.request<Dressed>('wear', { slot, item: text }, COMPARE_TIMEOUT_MS)
    this.tried = [...this.tried.filter((t) => t.slot !== slot), { slot, name, text }]
    await this.dressed(answer)
  }

  /** Puts the player's own item back in a slot, or in every slot. */
  async unwear(slot?: string): Promise<void> {
    if (!(await this.ensureEngine())) return
    const answer = await this.engine.request<Dressed>('unwear', slot ? { slot } : {}, COMPARE_TIMEOUT_MS)
    this.tried = slot ? this.tried.filter((t) => t.slot !== slot) : []
    await this.dressed(answer)
  }

  private async dressed(answer: Dressed): Promise<void> {
    this.takeDressed(answer)
    await this.saveTried(this.current.source)
    this.set({ ...this.current, summary: normalizeSummary(answer.summary, this.current.source?.name ?? ''), gearRev: this.current.gearRev + 1 })
  }

  /** Takes over the details of the build as dressed, with what that changes against the player's own gear. */
  private takeDressed(answer: Dressed): void {
    const slots = asArray<string>(answer.slots)
    this.tried = this.tried.filter((t) => slots.includes(t.slot))
    const own = this.ownDetails
    const next = normalizeDetails(answer.details, own?.loadedAt ?? Date.now())
    next.gearRev = this.current.gearRev + 1
    next.lastChange = own?.lastChange ?? null
    if (this.tried.length) next.trial = { items: this.tried, rows: own ? diffSheets(own.sheet, next.sheet) : [] }
    this.detailCache = next
  }

  /** Gear tried on this build before POEasy was last closed. */
  private async readTried(source: BuildSource): Promise<TriedItem[]> {
    try {
      const saved = JSON.parse(await readFile(this.trialPath, 'utf8')) as { source: BuildSource; items: TriedItem[] }
      return sameBuild(saved.source, source) ? asArray<TriedItem>(saved.items) : []
    } catch {
      return []
    }
  }

  private async saveTried(source: BuildSource | null): Promise<void> {
    try {
      await mkdir(this.dataDir, { recursive: true })
      await writeFile(this.trialPath, JSON.stringify({ source, items: this.tried }), 'utf8')
    } catch (err) {
      console.error('[build] could not save the gear being tried:', err instanceof Error ? err.message : err)
    }
  }

  /** The passive tree with the build's passives marked; read once per loaded build. */
  async tree(): Promise<BuildTree | null> {
    const loadedAt = this.current.loadedAt
    if (loadedAt === null) return null
    if (this.treeCache?.loadedAt === loadedAt) return this.treeCache
    if (!(await this.ensureEngine())) return null
    const raw = await this.engine.request<Omit<BuildTree, 'loadedAt'>>('tree', {}, COMPARE_TIMEOUT_MS)
    const tree: BuildTree = {
      loadedAt,
      className: raw.className ?? null,
      ascendancy: raw.ascendancy ?? null,
      used: raw.used ?? 0,
      ascendancyUsed: raw.ascendancyUsed ?? 0,
      nodes: asArray<TreeNode>(raw.nodes).map((n) => ({ ...n, s: asArray<string>(n.s) })),
      links: asArray<TreeLink>(raw.links)
    }
    this.treeCache = tree
    return tree
  }

  /** Path of Building's Calcs tab for the gear on show, with where every number comes from. */
  async calcs(query: CalcsQuery): Promise<BuildCalcs | null> {
    if (!(await this.ensureEngine())) return null
    const raw = await this.engine.request<BuildCalcs>('calcs', { ...query }, COMPARE_TIMEOUT_MS)
    return {
      chosen: raw.chosen,
      choices: {
        groups: asArray(raw.choices.groups),
        skills: asArray(raw.choices.skills),
        statSets: asArray(raw.choices.statSets),
        parts: asArray(raw.choices.parts),
        hasMinion: raw.choices.hasMinion === true
      },
      sections: asArray<CalcsSection>(raw.sections).map((s) => ({ ...s, parts: asArray<CalcsPart>(s.parts) }))
    }
  }

  /** What taking the item out of a slot would change. Null when no build is loaded. */
  async remove(slot: string): Promise<BuildRemoveResult | null> {
    if (!(await this.ensureEngine())) return null
    const raw = await this.engine.request<BuildRemoveResult>('remove', { slot }, COMPARE_TIMEOUT_MS)
    return { slot: raw.slot, label: raw.label, item: raw.item, rows: asArray(raw.rows) }
  }

  /**
   * What equipping the item would change. Null when no build is loaded. Price checks compare with
   * the player's own gear ('own'); the Build page with the gear it shows ('shown').
   */
  async compare(itemText: string, against: 'own' | 'shown' = 'own'): Promise<BuildCompareResult | null> {
    if (!(await this.ensureEngine())) return null
    const raw = await this.engine.request<BuildCompareResult>('compare', { item: itemText, gear: against === 'own' ? 'real' : 'trial' }, COMPARE_TIMEOUT_MS)
    return {
      item: raw.item,
      detail: raw.detail ? normalizeItemDetail(raw.detail) : null,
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
    if (this.current.source && !sameBuild(this.current.source, source)) this.tried = []
    this.xml = xml
    this.engineHasBuild = false
    this.remember(source)
    if (source.kind === 'file' && source.path) this.watch(source.path)
    else this.unwatch()
    await this.loadIntoEngine(source, xml, run)
  }

  private loadIntoEngine(source: BuildSource, xml: string, run: number): Promise<void> {
    return this.track(this.doLoad(source, xml, run))
  }

  private track(job: Promise<void>): Promise<void> {
    const p = job.finally(() => {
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
      let summary = normalizeSummary(raw, source.name)
      const loadedAt = Date.now()
      await this.readDetails(source, loadedAt)
      const dressed = await this.dressAgain()
      if (run !== this.run) return
      if (dressed) summary = normalizeSummary(dressed.summary, source.name)
      this.set({
        status: 'ready',
        source,
        summary,
        message: null,
        loadedAt,
        gearRev: this.current.gearRev + 1,
        pobVersion: summary.pobVersion
      })
    } catch (err) {
      if (run !== this.run) return
      this.set({ ...this.current, status: 'error', message: this.explain(err) })
      throw err
    }
  }

  /** Puts the gear being tried back on after the build was read again. */
  private async dressAgain(): Promise<Dressed | null> {
    let last: Dressed | null = null
    for (const t of [...this.tried]) {
      try {
        last = await this.engine.request<Dressed>('wear', { slot: t.slot, item: t.text }, COMPARE_TIMEOUT_MS)
      } catch {
        // It no longer fits this build, e.g. after a change of weapon in Path of Building.
        this.tried = this.tried.filter((x) => x !== t)
      }
    }
    if (last) this.takeDressed(last)
    return last
  }

  /** Reads gear, skills and the stat list, and notes what moved since the build was last read. */
  private async readDetails(source: BuildSource, loadedAt: number): Promise<void> {
    const previous = this.ownDetails
    const wasSame = sameBuild(this.lastDetailSource, source)
    try {
      const raw = await this.engine.request<Record<string, unknown>>('details', {}, COMPARE_TIMEOUT_MS)
      const next = normalizeDetails(raw, loadedAt)
      if (previous && wasSame) {
        const rows = diffSheets(previous.sheet, next.sheet)
        // Nothing moved (e.g. the file was saved unchanged): keep the last real change on show.
        next.lastChange = rows.length ? { at: loadedAt, rows } : previous.lastChange
      }
      next.gearRev = this.current.gearRev + 1
      this.detailCache = next
      this.ownDetails = next
      this.lastDetailSource = source
    } catch (err) {
      // The summary still works without the details; the Build page shows less.
      console.error('[build] could not read build details:', err instanceof Error ? err.message : err)
      this.detailCache = null
      this.ownDetails = null
      this.lastDetailSource = null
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
