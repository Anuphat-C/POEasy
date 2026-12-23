import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { PASSIVE_PREFIX, cleanArtName, plainBaseName } from '@shared/itemArtNames'
import type { ArtDownloadState } from '@shared/types'

export { cleanArtName }

/**
 * Pictures for items, gems and passives, from the current game files.
 *
 * Which picture goes with a name comes from the game data itself: RePoE (MIT), an export of the
 * current Path of Exile 2 files made for tool developers, gives every base, gem, currency and
 * unique with its art path and whether it is in the game now; Path of Building gives the
 * passives' art paths. The pictures are RePoE's copies of those art files, or poe2db's
 * (cdn.poe2db.tw) for the few RePoE leaves out, such as most passive icons.
 *
 * The art is GGG's, so POEasy does not ship it: each copy of the app saves the pictures for
 * itself, once, shortly after it is first started (see download), and shows them straight from
 * disk through the poeasy-art:// scheme. Pages asking for a picture go ahead of that download.
 */

const REPOE = 'https://repoe-fork.github.io/poe2'
const POE2DB = 'https://cdn.poe2db.tw/image'
/** The name → art path list is fetched again after this long (a new patch changes it). */
const CATALOG_MAX_AGE_MS = 7 * 24 * 3600_000
/** After a failed catalog fetch with nothing saved, try again after this long. */
const CATALOG_RETRY_MS = 10 * 60_000
/** Pictures neither host has are asked again after this long. */
const RETRY_MISSING_MS = 7 * 24 * 3600_000
const MAX_BYTES = 1_000_000
/** Names the background download looks up per step. */
const BATCH = 40
/** Pause between steps of the background download. */
const PAUSE_MS = 1000
/** Between pictures the background download fetches from RePoE (GitHub Pages). */
const PICTURE_GAP_MS = 120
/** Extra pause before asking poe2db, a community site, for a picture RePoE does not have. */
const POE2DB_GAP_MS = 400
/** Between pictures a page asks for: they appear one by one. */
const PAGE_GAP_MS = 40
/** Most names one page ask looks up. */
const MAX_WANT = 600
/** Waits after a "too many requests" with no Retry-After: 1, 2, 4… minutes, at most 30. */
const BUSY_FIRST_S = 60
const BUSY_MAX_S = 1800
/** After a network error the background download waits this long, then this many times more. */
const RETRY_AFTER_MS = 30_000
const MAX_FAILED_STEPS = 5

const CATALOG = 'catalog-v1.json'
const INDEX = 'index-v1.json'

export const ART_SCHEME = 'poeasy-art'
export const artUrl = (file: string): string => `${ART_SCHEME}://img/${file}`
/** Cache file names: a hash and .webp, nothing else is ever served. */
export const ART_FILE = /^[0-9a-f]{16}\.webp$/

/** Item and gem names with their art path (no extension), plus the groups to save up front. */
export interface ArtCatalog {
  fetchedAt: number
  names: Record<string, string>
  gems: string[]
  uniques: string[]
}

interface IndexEntry {
  /** File in the cache folder, or null when no host has the picture. */
  file: string | null
  checked: number
}

interface LookUpOptions {
  gapMs?: number
  /** The background download: holds off while a page is fetching. */
  background?: boolean
  /** False once a newer ask replaced this one. */
  stillWanted?: () => boolean
}

type Fetch = typeof fetch

export class HostBusyError extends Error {
  constructor(readonly retryInSeconds: number) {
    super(`the picture site asked to wait ${retryInSeconds} s`)
  }
}

interface RepoeBase {
  name?: string
  item_class?: string
  release_state?: string
  visual_identity?: { dds_file?: string }
}
interface RepoeUnique {
  name?: string
  is_alternate_art?: boolean
  visual_identity?: { dds_file?: string }
}

/**
 * The catalog from RePoE's base_items and uniques: one art path per name, preferring what is in
 * the game now ("released") over unique-only, legacy or unreleased entries.
 */
export function buildCatalog(
  bases: Record<string, RepoeBase>,
  uniques: RepoeUnique[] | Record<string, RepoeUnique>,
  now = Date.now()
): ArtCatalog {
  const names: Record<string, string> = {}
  const rank: Record<string, number> = {}
  const gems = new Set<string>()
  const order = (state?: string): number => (state === 'released' ? 0 : state === 'unique_only' ? 1 : 2)
  for (const b of Object.values(bases)) {
    const path = b.visual_identity?.dds_file?.replace(/\.dds$/i, '')
    if (!b.name || !path || b.name.startsWith('[')) continue
    const r = order(b.release_state)
    if (!(b.name in names) || r < rank[b.name]) {
      names[b.name] = path
      rank[b.name] = r
    }
    if (/Skill Gem/.test(b.item_class ?? '') && b.release_state === 'released') gems.add(b.name)
  }
  const uniqueNames = new Set<string>()
  for (const u of Object.values(uniques)) {
    const path = u.visual_identity?.dds_file?.replace(/\.dds$/i, '')
    if (!u.name || !path) continue
    if (!uniqueNames.has(u.name) || !u.is_alternate_art) names[u.name] = path
    uniqueNames.add(u.name)
  }
  return { fetchedAt: now, names, gems: [...gems], uniques: [...uniqueNames] }
}

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))
const urlPath = (path: string): string => path.split('/').map(encodeURIComponent).join('/')

export class ItemArt extends EventEmitter {
  private index: Record<string, IndexEntry> | null = null
  private loading: Promise<Record<string, IndexEntry>> | null = null
  private catalog: ArtCatalog | null = null
  private catalogJob: Promise<ArtCatalog> | null = null
  private catalogFailedAt = 0
  private catalogFetching = false
  /** Page asks fetching right now; the background download waits for them. */
  private pageJobs = 0
  /** Counts `want` calls, so a newer one replaces the older. */
  private wantSeq = 0
  /** No request before this time (a site asked to wait). */
  private busyUntil = 0
  private strikes = 0
  private downloading = false
  private current: ArtDownloadState = { status: 'idle', done: 0, total: 0, found: 0, bytes: 0, resumeAt: null, message: null }

  constructor(
    private readonly dir: string,
    private readonly userAgent: () => string,
    private readonly fetcher: Fetch = fetch,
    private readonly pauseMs = PAUSE_MS
  ) {
    super()
  }

  get state(): ArtDownloadState {
    return this.current
  }

  /** Gem and unique names the current game has, for the up-front download. */
  async groups(): Promise<{ gems: string[]; uniques: string[] }> {
    const c = await this.loadCatalog()
    return { gems: c.gems, uniques: c.uniques }
  }

  /**
   * poeasy-art:// URLs for the given names (items, gems, or passiveArtKey keys); names without a
   * picture are left out. Saved pictures come back at once; with `cachedOnly` nothing is fetched.
   */
  async pictures(names: string[], opts: { cachedOnly?: boolean } = {}): Promise<Record<string, string>> {
    const catalog = await this.loadCatalog()
    const index = await this.loadIndex()
    const missing = names.filter((n) => {
      const p = this.pathOf(n, catalog)
      return p && this.needsLookUp(index[p])
    })
    if (missing.length && !opts.cachedOnly) await this.asPage(() => this.lookUp(missing.slice(0, MAX_WANT), index))
    const out: Record<string, string> = {}
    for (const n of names) {
      const p = this.pathOf(n, catalog)
      const file = p && index[p]?.file
      if (file) out[n] = artUrl(file)
    }
    return out
  }

  /**
   * Fetches pictures for the names in the order given and announces each with a 'picture' event
   * (name as asked, URL) the moment it is on disk. A newer call replaces an older one still
   * running; the background download holds off meanwhile.
   */
  async want(names: string[]): Promise<void> {
    const seq = ++this.wantSeq
    const index = await this.loadIndex()
    if (!names.length) return
    await this.asPage(() =>
      this.lookUp(names.slice(0, MAX_WANT), index, { gapMs: PAGE_GAP_MS, stillWanted: () => seq === this.wantSeq })
    )
  }

  /**
   * Saves the picture for every name not saved yet, in the order given, a batch at a time. Safe to
   * call again: a running download carries on, and saved pictures cost nothing.
   */
  async download(names: string[]): Promise<void> {
    if (this.downloading) return
    this.downloading = true
    try {
      const catalog = await this.loadCatalog()
      const index = await this.loadIndex()
      const all = [...new Set(names.map(cleanArtName).filter((n): n is string => !!n))]
      const todoOf = (): string[] =>
        all.filter((n) => {
          const p = this.pathOf(n, catalog)
          return p && this.needsLookUp(index[p])
        })
      this.report(all, 'running')
      let failedSteps = 0
      for (;;) {
        const todo = todoOf()
        if (!todo.length) break
        const wait = this.busyUntil - Date.now()
        if (wait > 0) {
          this.report(all, 'waiting', this.busyUntil)
          await sleep(wait)
          this.report(all, 'running')
          continue
        }
        try {
          await this.lookUp(todo.slice(0, BATCH), index, { gapMs: this.pauseMs ? PICTURE_GAP_MS : 0, background: true })
          await this.saveIndex()
          failedSteps = 0
        } catch (err) {
          if (err instanceof HostBusyError) continue
          // A dropped connection or a timeout: keep what is saved, wait, and try that step again.
          console.warn('[item-art]', err instanceof Error ? err.message : err)
          await this.saveIndex().catch(() => undefined)
          if (++failedSteps >= MAX_FAILED_STEPS) {
            this.report(all, 'failed', null, 'Could not reach the picture site. Pictures already saved still show; try again later.')
            return
          }
          await sleep(this.pauseMs ? RETRY_AFTER_MS : 0)
          continue
        }
        this.report(all, 'running')
        await sleep(this.pauseMs)
      }
      this.report(all, 'done')
    } finally {
      this.downloading = false
    }
  }

  /**
   * Saved pictures for these names, grouped by picture: art path → the names drawn with it and
   * the file on disk. Nothing is fetched.
   */
  async savedFiles(names: string[]): Promise<Map<string, { names: string[]; path: string }>> {
    const catalog = await this.loadCatalog()
    const index = await this.loadIndex()
    const out = new Map<string, { names: string[]; path: string }>()
    for (const n of names) {
      const p = this.pathOf(n, catalog)
      const file = p && index[p]?.file
      if (!p || !file) continue
      const group = out.get(p) ?? { names: [], path: join(this.dir, file) }
      group.names.push(n)
      out.set(p, group)
    }
    return out
  }

  /** The saved file for each of these art paths that has one. Nothing is fetched. */
  async savedArt(paths: string[]): Promise<Map<string, string>> {
    const index = await this.loadIndex()
    const out = new Map<string, string>()
    for (const p of paths) {
      const file = index[p]?.file
      if (file) out.set(p, join(this.dir, file))
    }
    return out
  }

  /** Total size of the saved pictures. */
  async bytesOnDisk(): Promise<number> {
    const index = await this.loadIndex()
    let total = 0
    for (const file of new Set(Object.values(index).map((e) => e.file))) {
      if (!file) continue
      total += await stat(join(this.dir, file)).then((s) => s.size).catch(() => 0)
    }
    return total
  }

  /** The bytes of a saved picture, for the poeasy-art:// scheme. */
  async file(name: string): Promise<Buffer | null> {
    if (!ART_FILE.test(name)) return null
    return readFile(join(this.dir, name)).catch(() => null)
  }

  /** The art path for a name: passives carry theirs; items and gems are looked up in the catalog. */
  private pathOf(name: string, catalog: ArtCatalog): string | null {
    const clean = cleanArtName(name)
    if (!clean) return null
    if (clean.startsWith(PASSIVE_PREFIX)) {
      const icon = clean.slice(PASSIVE_PREFIX.length)
      return /^[\w/ -]+$/.test(icon) && !icon.includes('..') ? `Art/2DArt/SkillIcons/${icon}` : null
    }
    return catalog.names[clean] ?? catalog.names[plainBaseName(clean)] ?? null
  }

  private needsLookUp(e: IndexEntry | undefined): boolean {
    return !e || (e.file === null && Date.now() - e.checked > RETRY_MISSING_MS)
  }

  private report(
    all: string[],
    status: ArtDownloadState['status'],
    resumeAt: number | null = null,
    message: string | null = null
  ): void {
    const index = this.index ?? {}
    const catalog = this.catalog
    let done = 0
    let found = 0
    for (const n of all) {
      const p = catalog ? this.pathOf(n, catalog) : null
      if (p && this.needsLookUp(index[p])) continue
      done++
      if (p && index[p]?.file) found++
    }
    this.current = { status, total: all.length, done, found, bytes: this.current.bytes, resumeAt, message }
    this.emit('state', this.current)
    if (status !== 'running' || done % (BATCH * 5) < BATCH) {
      void this.bytesOnDisk().then((bytes) => {
        this.current = { ...this.current, bytes }
        this.emit('state', this.current)
      })
    }
  }

  /** A page's ask: goes ahead of the background download, and never fails the page. */
  private async asPage(job: () => Promise<void>): Promise<void> {
    this.pageJobs++
    try {
      await job()
      await this.saveIndex()
    } catch (err) {
      // Offline, or a site asked to wait: show what is saved and try again next time.
      console.warn('[item-art]', err instanceof Error ? err.message : err)
    } finally {
      this.pageJobs--
    }
  }

  private async lookUp(names: string[], index: Record<string, IndexEntry>, opts: LookUpOptions = {}): Promise<void> {
    const catalog = await this.loadCatalog()
    const wanted = opts.stillWanted ?? (() => true)
    // Names sharing a picture are fetched once; in the order asked, so a grid fills from the top.
    const byPath = new Map<string, string[]>()
    for (const n of names) {
      const p = this.pathOf(n, catalog)
      if (p) byPath.set(p, [...(byPath.get(p) ?? []), n])
    }
    for (const [path, owners] of byPath) {
      if (!wanted()) return
      while (opts.background && this.pageJobs > 0) await sleep(200)
      if (this.needsLookUp(index[path])) index[path] = { file: await this.save(path, opts.gapMs ?? 0), checked: Date.now() }
      const file = index[path]?.file
      if (file) for (const n of owners) this.emit('picture', n, artUrl(file))
    }
  }

  private async save(path: string, gapMs: number): Promise<string | null> {
    const file = `${createHash('sha1').update(path).digest('hex').slice(0, 16)}.webp`
    if (await stat(join(this.dir, file)).then(() => true).catch(() => false)) return file
    let failure: unknown = null
    for (const host of [REPOE, POE2DB]) {
      if (gapMs) await sleep(host === POE2DB ? gapMs + POE2DB_GAP_MS : gapMs)
      try {
        const res = await this.get(`${host}/${urlPath(path)}.webp`, 20_000)
        if (!res.ok || !(res.headers.get('content-type') ?? '').startsWith('image/')) continue
        const bytes = Buffer.from(await res.arrayBuffer())
        if (!bytes.length || bytes.length > MAX_BYTES) continue
        await mkdir(this.dir, { recursive: true })
        await writeFile(join(this.dir, file), bytes)
        return file
      } catch (err) {
        if (err instanceof HostBusyError) throw err
        failure = err
      }
    }
    // Only "neither site has it" is remembered; a network error is tried again later.
    if (failure) throw failure
    return null
  }

  private async get(url: string, timeoutMs: number): Promise<Response> {
    const wait = this.busyUntil - Date.now()
    if (wait > 0) throw new HostBusyError(Math.ceil(wait / 1000))
    const res = await this.fetcher(url, {
      headers: { 'User-Agent': this.userAgent(), Accept: 'image/webp, application/json' },
      signal: AbortSignal.timeout(timeoutMs)
    })
    if (res.status === 429 || res.status === 503) {
      const retry = Number(res.headers.get('retry-after'))
      const seconds =
        Number.isFinite(retry) && retry > 0 ? Math.min(retry, 3600) : Math.min(BUSY_FIRST_S * 2 ** this.strikes, BUSY_MAX_S)
      this.strikes++
      this.busyUntil = Date.now() + seconds * 1000
      throw new HostBusyError(seconds)
    }
    this.strikes = 0
    return res
  }

  /**
   * The name → art path catalog: from disk, fetched again from RePoE once it is a week old (in
   * the background when one is saved). With none at all and RePoE out of reach, names have no
   * picture until a later try.
   */
  private loadCatalog(): Promise<ArtCatalog> {
    if (this.catalog && Date.now() - this.catalog.fetchedAt < CATALOG_MAX_AGE_MS) return Promise.resolve(this.catalog)
    if (this.catalogJob) return this.catalog ? Promise.resolve(this.catalog) : this.catalogJob
    this.catalogJob = (async () => {
      this.catalog ??= await readFile(join(this.dir, CATALOG), 'utf8')
        .then((t) => JSON.parse(t) as ArtCatalog)
        .catch(() => null)
      const fresh = this.catalog && Date.now() - this.catalog.fetchedAt < CATALOG_MAX_AGE_MS
      if (!fresh && !this.catalogFetching && Date.now() - this.catalogFailedAt > CATALOG_RETRY_MS) {
        const refresh = this.fetchCatalog()
        // With an older catalog saved, use it now and swap in the new one when it lands.
        if (!this.catalog) await refresh
      }
      return this.catalog ?? { fetchedAt: 0, names: {}, gems: [], uniques: [] }
    })().finally(() => {
      this.catalogJob = null
    })
    return this.catalogJob
  }

  private async fetchCatalog(): Promise<void> {
    this.catalogFetching = true
    try {
      const json = async (file: string): Promise<unknown> => {
        const res = await this.get(`${REPOE}/${file}`, 60_000)
        if (!res.ok) throw new Error(`RePoE answered HTTP ${res.status} for ${file}`)
        return res.json()
      }
      const [bases, uniques] = await Promise.all([json('base_items.min.json'), json('uniques.min.json')])
      const catalog = buildCatalog(bases as Record<string, RepoeBase>, uniques as RepoeUnique[])
      if (!Object.keys(catalog.names).length) throw new Error('RePoE sent an empty item list')
      this.catalog = catalog
      await mkdir(this.dir, { recursive: true })
      await writeFile(join(this.dir, CATALOG), JSON.stringify(catalog), 'utf8')
    } catch (err) {
      this.catalogFailedAt = Date.now()
      console.warn('[item-art] catalog:', err instanceof Error ? err.message : err)
    } finally {
      this.catalogFetching = false
    }
  }

  /** Read once; callers arriving together share the same index object. */
  private loadIndex(): Promise<Record<string, IndexEntry>> {
    this.loading ??= readFile(join(this.dir, INDEX), 'utf8')
      .then((t) => JSON.parse(t) as Record<string, IndexEntry>)
      .catch(() => ({}))
      .then((i) => (this.index = i))
    return this.loading
  }

  private async saveIndex(): Promise<void> {
    await mkdir(this.dir, { recursive: true })
    await writeFile(join(this.dir, INDEX), JSON.stringify(this.index ?? {}), 'utf8')
  }
}
