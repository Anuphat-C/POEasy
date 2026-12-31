import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises'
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
 * itself, once, when it is first started (see download), and shows them straight from disk through
 * the poeasy-art:// scheme. Pages asking for a picture go ahead of that download. The list of names
 * and art paths does come with the app (artNames.json), so the first picture needs nothing else.
 *
 * The pictures are small (8 KB on average): fetched one by one, nearly all the time goes to waiting
 * for answers. RePoE is on GitHub Pages and takes many asks at once; poe2db is a community site and
 * gets one at a time, with a pause after each.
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
/** Pictures asked of RePoE at the same time. Measured: 8 take four times as long, 64 are no faster. */
const AT_ONCE = 32
/** Halved each time RePoE asks to slow down, but not below this. */
const LEAST_AT_ONCE = 4
/** Names the background download looks up per step; what is saved is written down after each. */
const BATCH = 200
/** Pause after each picture asked of poe2db, a community site. */
const POE2DB_GAP_MS = 400
/** Progress is told at most this often. */
const REPORT_MS = 250
/** This many pictures of one ask failing means the connection is gone. */
const MAX_FAILED_PICTURES = 5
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
  /** The background download: holds off while a page is fetching. */
  background?: boolean
  /** False once a newer ask replaced this one. */
  stillWanted?: () => boolean
  /** After each name looked up. */
  onStep?: () => void
}

/** When a site asked to wait, and how often in a row. */
interface Busy {
  until: number
  strikes: number
}

type Fetch = typeof fetch

export class HostBusyError extends Error {
  constructor(
    readonly retryInSeconds: number,
    readonly host: string
  ) {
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
  /** Sites that asked to wait. One of them does not hold up the other. */
  private readonly busy: Record<string, Busy> = {}
  private atOnce = AT_ONCE
  /** Asks of RePoE under way, and those waiting for one to finish: the limit is for the whole app. */
  private asking = 0
  private readonly inLine: (() => void)[] = []
  /** Pictures being fetched right now, by art path, so a page and the background share one. */
  private readonly fetching = new Map<string, Promise<string | null>>()
  /** Asks of poe2db waiting for their turn; a page's go before the background's. */
  private readonly forPages: (() => Promise<void>)[] = []
  private readonly forBackground: (() => Promise<void>)[] = []
  private askingPoe2db = false
  /** Art paths RePoE answered it does not have, so only poe2db is left to ask. */
  private readonly notOnRepoe = new Set<string>()
  private saving: Promise<void> = Promise.resolve()
  private nextSave: Promise<void> | null = null
  private downloading = false
  private current: ArtDownloadState = { status: 'idle', done: 0, total: 0, found: 0, bytes: 0, resumeAt: null, message: null, passives: false }

  constructor(
    private readonly dir: string,
    private readonly userAgent: () => string,
    private readonly fetcher: Fetch = fetch,
    /** Names and art paths that come with the app, for before RePoE's own list is saved. */
    private readonly bundled: () => Promise<ArtCatalog | null> = async () => null,
    private readonly gentleMs = POE2DB_GAP_MS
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
      this.lookUp(names.slice(0, MAX_WANT), index, { stillWanted: () => seq === this.wantSeq })
    )
  }

  /** Fetches all of these ahead of the background download; other page asks do not replace it. */
  async first(names: string[]): Promise<void> {
    const index = await this.loadIndex()
    await this.asPage(() => this.lookUp(names, index))
  }

  /** How many different pictures these names have, and how many of those are still to be fetched. */
  async coverage(names: string[]): Promise<{ total: number; missing: number }> {
    const catalog = await this.loadCatalog()
    const index = await this.loadIndex()
    const paths = new Set(names.map((n) => this.pathOf(n, catalog)).filter((p): p is string => !!p))
    return { total: paths.size, missing: [...paths].filter((p) => this.needsLookUp(index[p])).length }
  }

  /**
   * Saves the picture for every name not saved yet, in the order given, a batch at a time: first
   * `names`, then the passives', which come slowly from poe2db. Safe to call again: a running
   * download carries on, and saved pictures cost nothing.
   */
  async download(names: string[], passives: string[] = []): Promise<void> {
    if (this.downloading) return
    this.downloading = true
    try {
      if (!(await this.saveAll(names, false))) return
      if (passives.length && !(await this.saveAll([...names, ...passives], true))) return
    } finally {
      this.downloading = false
    }
  }

  /** One part of the download; false when it gave up. */
  private async saveAll(names: string[], passives: boolean): Promise<boolean> {
    const first = await this.loadCatalog()
    const index = await this.loadIndex()
    const all = [...new Set(names.map(cleanArtName).filter((n): n is string => !!n))]
    const todoOf = (): string[] =>
      all.filter((n) => {
        const p = this.pathOf(n, this.catalog ?? first)
        return p && this.needsLookUp(index[p])
      })
    const onlyPoe2db = (n: string): boolean => this.notOnRepoe.has(this.pathOf(n, this.catalog ?? first) ?? '')
    const tell = (status: ArtDownloadState['status'], resumeAt: number | null = null, message: string | null = null): void =>
      this.report(all, status, passives, resumeAt, message)
    let told = 0
    const onStep = (): void => {
      if (Date.now() - told < REPORT_MS) return
      told = Date.now()
      tell('running')
    }
    tell('running')
    let failedSteps = 0
    let poe2dbLater = false
    for (let todo = todoOf(); todo.length; ) {
      let failure: unknown = null
      try {
        const step = poe2dbLater ? todo.filter((n) => !onlyPoe2db(n)) : todo
        await this.lookUp(step.slice(0, BATCH), index, { background: true, onStep })
      } catch (err) {
        failure = err
      }
      await this.saveIndex().catch(() => undefined)
      const left = todoOf()
      const stuck = left.length === todo.length
      todo = left
      poe2dbLater = false
      if (failure instanceof HostBusyError && failure.host === POE2DB && todo.some((n) => !onlyPoe2db(n))) {
        // RePoE has more to give meanwhile.
        poe2dbLater = true
      } else if (failure instanceof HostBusyError) {
        const until = this.busy[failure.host]?.until ?? 0
        tell('waiting', until)
        await sleep(Math.max(0, until - Date.now()))
      } else if (failure && stuck) {
        // A dropped connection or a timeout: keep what is saved, wait, and try that step again.
        console.warn('[item-art]', failure instanceof Error ? failure.message : failure)
        if (++failedSteps >= MAX_FAILED_STEPS) {
          tell('failed', null, 'Could not reach the picture site. Pictures already saved still show; try again later.')
          return false
        }
        await sleep(this.gentleMs ? RETRY_AFTER_MS : 0)
      } else {
        failedSteps = 0
      }
      tell('running')
    }
    tell('done')
    return true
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
    return readFile(join(this.dir, name)).catch(async () => {
      // Deleted by something else: forget it, so it is fetched again.
      const index = await this.loadIndex()
      for (const [path, e] of Object.entries(index)) if (e.file === name) delete index[path]
      return null
    })
  }

  /** An item's picture, fetched first when it is not saved yet; null when there is none. */
  async byName(name: string): Promise<Buffer | null> {
    const path = this.pathOf(name, await this.loadCatalog())
    if (!path) return null
    const index = await this.loadIndex()
    for (let tries = 0; tries < 2; tries++) {
      if (this.needsLookUp(index[path])) await this.first([name])
      const file = index[path]?.file
      const bytes = file ? await this.file(file) : null
      if (bytes || !file) return bytes
    }
    return null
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
    passives: boolean,
    resumeAt: number | null,
    message: string | null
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
    this.current = { status, total: all.length, done, found, bytes: this.current.bytes, resumeAt, message, passives }
    this.emit('state', this.current)
    if (status !== 'running') {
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

  /**
   * Fetches what is missing of these names, many at a time, and announces every picture. What RePoE
   * lacks is asked of poe2db meanwhile, one by one. A picture that fails does not stop the others;
   * the first failure is thrown at the end.
   */
  private async lookUp(names: string[], index: Record<string, IndexEntry>, opts: LookUpOptions = {}): Promise<void> {
    const catalog = await this.loadCatalog()
    const wanted = opts.stillWanted ?? (() => true)
    // Names sharing a picture are fetched once; in the order asked, so a grid fills from the top.
    const byPath = new Map<string, string[]>()
    for (const n of names) {
      const p = this.pathOf(n, catalog)
      if (p) byPath.set(p, [...(byPath.get(p) ?? []), n])
    }
    const queue = [...byPath.keys()]
    let failures = 0
    let failure: unknown = null
    let repoeBusy = false
    const fail = (err: unknown): void => {
      // A site asking to wait says more than a dropped connection.
      if (err instanceof HostBusyError) {
        failure = err
        if (err.host === REPOE) repoeBusy = true
      } else {
        failure ??= err
        failures++
      }
    }
    const settled = (path: string, file: string | null): void => {
      index[path] = { file, checked: Date.now() }
      if (file) for (const n of byPath.get(path)!) this.emit('picture', n, artUrl(file))
      opts.onStep?.()
    }
    const stop = (): boolean => !wanted() || failures >= MAX_FAILED_PICTURES
    const others: Promise<void>[] = []
    const worker = async (): Promise<void> => {
      for (;;) {
        while (opts.background && this.pageJobs > 0) await sleep(50)
        const path = stop() || repoeBusy ? undefined : queue.shift()
        if (path === undefined) return
        const known = index[path]
        if (!this.needsLookUp(known)) {
          settled(path, known.file)
          continue
        }
        try {
          const file = this.notOnRepoe.has(path) ? null : await this.fetchOnce(path, REPOE)
          if (!file) this.notOnRepoe.add(path)
          if (file) settled(path, file)
          else
            others.push(
              this.askPoe2db(!!opts.background, async () => {
                if (stop()) return
                // Another ask may have got it while this one waited.
                const now = index[path]
                settled(path, this.needsLookUp(now) ? await this.fetchOnce(path, POE2DB) : now.file)
              }).catch(fail)
            )
        } catch (err) {
          fail(err)
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(this.atOnce, queue.length) }, worker))
    await Promise.all(others)
    if (failure && wanted()) throw failure
  }

  /** Runs the ask when it is its turn at poe2db. */
  private askPoe2db(background: boolean, ask: () => Promise<void>): Promise<void> {
    return new Promise((resolve, reject) => {
      const list = background ? this.forBackground : this.forPages
      list.push(() => ask().then(resolve, reject))
      void this.takeTurns()
    })
  }

  private async takeTurns(): Promise<void> {
    if (this.askingPoe2db) return
    this.askingPoe2db = true
    try {
      for (let next; (next = this.forPages.shift() ?? this.forBackground.shift()); ) {
        await next()
        await sleep(this.gentleMs)
      }
    } finally {
      this.askingPoe2db = false
    }
  }

  private fetchOnce(path: string, host: string): Promise<string | null> {
    const key = `${host}/${path}`
    const running = this.fetching.get(key)
    if (running) return running
    const save = (): Promise<string | null> => this.save(path, host)
    const job = (host === REPOE ? this.inTurn(save) : save()).finally(() => this.fetching.delete(key))
    this.fetching.set(key, job)
    return job
  }

  private async inTurn<T>(job: () => Promise<T>): Promise<T> {
    while (this.asking >= this.atOnce) await new Promise<void>((r) => this.inLine.push(r))
    this.asking++
    try {
      return await job()
    } finally {
      this.asking--
      this.inLine.shift()?.()
    }
  }

  /** Saves the picture; null when the site does not have it. */
  private async save(path: string, host: string): Promise<string | null> {
    const file = `${createHash('sha1').update(path).digest('hex').slice(0, 16)}.webp`
    if (await stat(join(this.dir, file)).then(() => true).catch(() => false)) return file
    const res = await this.get(host, `${urlPath(path)}.webp`, 20_000)
    if (!res.ok || !(res.headers.get('content-type') ?? '').startsWith('image/')) {
      await res.body?.cancel().catch(() => undefined)
      // Only "the site does not have it" is remembered. A site in trouble, or a network that answers
      // with a page of its own, is asked again later.
      if (res.status !== 404 && res.status !== 410) throw new Error(`HTTP ${res.status} for a picture`)
      return null
    }
    const bytes = Buffer.from(await res.arrayBuffer())
    if (!bytes.length || bytes.length > MAX_BYTES) return null
    await mkdir(this.dir, { recursive: true })
    // To a second file first: closing the app half way never leaves half a picture.
    const half = join(this.dir, `${file}.${host === REPOE ? 'r' : 'p'}.tmp`)
    await writeFile(half, bytes)
    await rename(half, join(this.dir, file))
    return file
  }

  private async get(host: string, path: string, timeoutMs: number): Promise<Response> {
    const busy = (this.busy[host] ??= { until: 0, strikes: 0 })
    const wait = busy.until - Date.now()
    if (wait > 0) throw new HostBusyError(Math.ceil(wait / 1000), host)
    const res = await this.fetcher(`${host}/${path}`, {
      headers: { 'User-Agent': this.userAgent(), Accept: 'image/webp, application/json' },
      signal: AbortSignal.timeout(timeoutMs)
    })
    if (res.status === 429 || res.status === 503) {
      // Others asked at the same moment get the same answer; that is one "slow down", not many.
      if (busy.until <= Date.now()) {
        const retry = Number(res.headers.get('retry-after'))
        const seconds = Number.isFinite(retry) && retry > 0 ? Math.min(retry, 3600) : Math.min(BUSY_FIRST_S * 2 ** busy.strikes, BUSY_MAX_S)
        busy.strikes++
        busy.until = Date.now() + seconds * 1000
        if (host === REPOE) this.atOnce = Math.max(LEAST_AT_ONCE, Math.floor(this.atOnce / 2))
      }
      throw new HostBusyError(Math.max(1, Math.ceil((busy.until - Date.now()) / 1000)), host)
    }
    // Answers to asks from before the wait do not mean it is over.
    if (busy.until <= Date.now()) busy.strikes = 0
    return res
  }

  /**
   * The name → art path catalog: from disk, fetched again from RePoE once it is a week old (in
   * the background when there is one already: a saved one, or the one that came with the app). With
   * none at all and RePoE out of reach, names have no picture until a later try.
   */
  private loadCatalog(): Promise<ArtCatalog> {
    if (this.catalog && Date.now() - this.catalog.fetchedAt < CATALOG_MAX_AGE_MS) return Promise.resolve(this.catalog)
    if (this.catalogJob) return this.catalog ? Promise.resolve(this.catalog) : this.catalogJob
    this.catalogJob = (async () => {
      this.catalog ??= await readFile(join(this.dir, CATALOG), 'utf8')
        .then((t) => JSON.parse(t) as ArtCatalog)
        .catch(() => null)
      this.catalog ??= await this.bundled().catch(() => null)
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
        const res = await this.get(REPOE, file, 60_000)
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

  /** One write after the other: a page and the background download may finish together. */
  private saveIndex(): Promise<void> {
    // One already in line writes this too.
    if (this.nextSave) return this.nextSave
    const job = this.saving.then(async () => {
      this.nextSave = null
      await mkdir(this.dir, { recursive: true })
      const file = join(this.dir, INDEX)
      await writeFile(`${file}.tmp`, JSON.stringify(this.index ?? {}), 'utf8')
      await rename(`${file}.tmp`, file)
    })
    this.nextSave = job
    this.saving = job.catch(() => undefined)
    return job
  }
}
