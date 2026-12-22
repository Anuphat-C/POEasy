import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { cleanArtName, passiveFileTitle, passiveName, wikiName } from '@shared/itemArtNames'
import type { ArtDownloadState } from '@shared/types'

export { cleanArtName, wikiName }

/**
 * Item pictures from the community Path of Exile 2 wiki (poe2wiki.net), which keeps each item's
 * inventory art as "File:<item name> inventory icon.png".
 *
 * Pictures are fetched by each player's own copy of POEasy (the art is GGG's, so the app does not
 * ship it), kept on disk as small thumbnails, and shown straight from disk through the
 * poeasy-art:// scheme. A background download fills the cache with every craftable base once;
 * pages asking for pictures go ahead of it. When the wiki says it is busy (429 / 503), every
 * request waits for as long as it asks.
 */

const WIKI = 'https://www.poe2wiki.net'
const API = `${WIKI}/api.php`
/** Names the wiki has no picture for are asked again after this long. */
const RETRY_MISSING_MS = 7 * 24 * 3600_000
const BATCH = 40
const MAX_BYTES = 1_000_000
/** Pause between batches of the background download, to be gentle on a community wiki. */
const PAUSE_MS = 3000
/**
 * And between the pictures it downloads (pages asking for pictures do not wait). A full download
 * takes about ten minutes; poe2wiki.net turned POEasy away after a faster one.
 */
const PICTURE_GAP_MS = 500
/** Between pictures a page asks for: they appear one by one, without a burst the wiki minds. */
const PAGE_GAP_MS = 100
/** Most names one `want` call looks up (a whole item class fits). */
const MAX_WANT = 400
/** Waits after a "too many requests" with no Retry-After: 1, 2, 4… minutes, at most 30. */
const BUSY_FIRST_S = 60
const BUSY_MAX_S = 1800
/** Most names one page request may look up on the wiki (the rest wait for the next ask). */
const MAX_LOOKUP = 120
/** Pictures larger than this are shrunk when the cache is checked. */
const SHRINK_OVER_BYTES = 40_000

const INDEX = 'index-v2.json'

export const ART_SCHEME = 'poeasy-art'
export const artUrl = (file: string): string => `${ART_SCHEME}://img/${file}`
/** Cache file names: a hash and .png, nothing else is ever served. */
export const ART_FILE = /^[0-9a-f]{16}\.png$/

interface LookUpOptions {
  /** Pause before each picture download. */
  gapMs?: number
  /** The background download: holds off while a page is fetching. */
  background?: boolean
  /** False once a newer ask replaced this one; the rest is left for later. */
  stillWanted?: () => boolean
}

interface IndexEntry {
  /** File in the cache folder, or null when the wiki has no picture. */
  file: string | null
  checked: number
}

type Fetch = typeof fetch
/** Makes a picture smaller for the cache; null keeps it as it is. */
export type Shrink = (png: Buffer) => Buffer | null

export class WikiBusyError extends Error {
  constructor(readonly retryInSeconds: number) {
    super(`poe2wiki.net asked to wait ${retryInSeconds} s`)
  }
}

/** The wiki's cargo answers escape some characters ("Kalandra&#039;s Touch"). */
export function decodeEntities(text: string): string {
  return text
    .replace(/&#0*39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
}

const fileTitle = (name: string): string => `File:${name} inventory icon.png`
const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

export class ItemArt extends EventEmitter {
  private index: Record<string, IndexEntry> | null = null
  /** Page asks fetching right now; the background download waits for them. */
  private pageJobs = 0
  /** Counts `want` calls, so a newer one (another item class) replaces the older. */
  private wantSeq = 0
  /** No wiki request before this time (the wiki asked to wait). */
  private busyUntil = 0
  /** "Too many requests" answers in a row, for the growing wait. */
  private strikes = 0
  private downloading = false
  private current: ArtDownloadState = { status: 'idle', done: 0, total: 0, found: 0, bytes: 0, resumeAt: null, message: null }

  constructor(
    private readonly dir: string,
    private readonly userAgent: () => string,
    private readonly fetcher: Fetch = fetch,
    private readonly shrink: Shrink | null = null,
    private readonly pauseMs = PAUSE_MS
  ) {
    super()
  }

  get state(): ArtDownloadState {
    return this.current
  }

  /**
   * poeasy-art:// URLs for the given item names; names without a picture are left out. Pictures
   * already on disk come back at once; with `cachedOnly` nothing is asked of the wiki.
   */
  async pictures(names: string[], opts: { cachedOnly?: boolean } = {}): Promise<Record<string, string>> {
    const wanted = new Map<string, string>()
    for (const n of names) {
      const clean = cleanArtName(n)
      if (clean) wanted.set(n, wikiName(clean))
    }
    const index = await this.loadIndex()
    const unknown = [...new Set(wanted.values())].filter((n) => this.needsLookUp(index[n])).slice(0, MAX_LOOKUP)
    if (unknown.length && !opts.cachedOnly) await this.asPage(() => this.lookUp(unknown, index))
    const out: Record<string, string> = {}
    for (const [asked, name] of wanted) {
      const file = index[name]?.file
      if (file) out[asked] = artUrl(file)
    }
    return out
  }

  /**
   * Looks the names up in the order given and announces each picture with a 'picture' event (wiki
   * name, URL) the moment it is on disk, so a grid fills in one tile at a time from the top. A newer
   * call replaces an older one still running (the player moved to another item class); the
   * background download holds off meanwhile.
   */
  async want(names: string[]): Promise<void> {
    const seq = ++this.wantSeq
    const index = await this.loadIndex()
    const todo = [...new Set(names.map(cleanArtName).filter((n): n is string => !!n).map(wikiName))]
      .filter((n) => this.needsLookUp(index[n]))
      .slice(0, MAX_WANT)
    if (!todo.length) return
    await this.asPage(() => this.lookUp(todo, index, { gapMs: PAGE_GAP_MS, stillWanted: () => seq === this.wantSeq }))
  }

  /**
   * Fetches pictures for every name not cached yet, a batch at a time, in the order given. Safe to
   * call again: a running download carries on, and names already cached cost nothing.
   */
  async download(names: string[]): Promise<void> {
    if (this.downloading) return
    this.downloading = true
    try {
      const all = [...new Set(names.map((n) => cleanArtName(n)).filter((n): n is string => !!n).map(wikiName))]
      const index = await this.loadIndex()
      this.report(all, 'running')
      for (;;) {
        const todo = all.filter((n) => this.needsLookUp(index[n]))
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
        } catch (err) {
          if (err instanceof WikiBusyError) continue
          this.report(all, 'failed', null, 'Could not reach poe2wiki.net. Pictures already saved still show; try again later.')
          return
        }
        this.report(all, 'running')
        await sleep(this.pauseMs)
      }
      await this.shrinkCached()
      this.report(all, 'done')
    } finally {
      this.downloading = false
    }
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

  /** The bytes of a cached picture, for the poeasy-art:// scheme. */
  async file(name: string): Promise<Buffer | null> {
    if (!ART_FILE.test(name)) return null
    return readFile(join(this.dir, name)).catch(() => null)
  }

  private needsLookUp(e: IndexEntry | undefined): boolean {
    return !e || (e.file === null && Date.now() - e.checked > RETRY_MISSING_MS)
  }

  private report(all: string[], status: ArtDownloadState['status'], resumeAt: number | null = null, message: string | null = null): void {
    const index = this.index ?? {}
    const known = all.filter((n) => !this.needsLookUp(index[n]))
    this.current = {
      status,
      total: all.length,
      done: known.length,
      found: known.filter((n) => index[n]?.file).length,
      bytes: this.current.bytes,
      resumeAt,
      message
    }
    this.emit('state', this.current)
    // The size is read from disk now and then, not on every batch.
    if (status !== 'running' || known.length % (BATCH * 5) < BATCH) {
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
      // Offline, or the wiki asked to wait: show what is cached and try again next time.
      console.warn('[item-art]', err instanceof Error ? err.message : err)
    } finally {
      this.pageJobs--
    }
  }

  private async get(url: string | URL, timeoutMs: number): Promise<Response> {
    const wait = this.busyUntil - Date.now()
    if (wait > 0) throw new WikiBusyError(Math.ceil(wait / 1000))
    const res = await this.fetcher(url, {
      headers: { 'User-Agent': this.userAgent(), Accept: 'application/json, image/png' },
      signal: AbortSignal.timeout(timeoutMs)
    })
    if (res.status === 429 || res.status === 503) {
      const retry = Number(res.headers.get('retry-after'))
      const seconds =
        Number.isFinite(retry) && retry > 0 ? Math.min(retry, 3600) : Math.min(BUSY_FIRST_S * 2 ** this.strikes, BUSY_MAX_S)
      this.strikes++
      this.busyUntil = Date.now() + seconds * 1000
      throw new WikiBusyError(seconds)
    }
    this.strikes = 0
    return res
  }

  private async api(params: Record<string, string>): Promise<unknown> {
    const url = new URL(API)
    url.search = new URLSearchParams({ format: 'json', ...params }).toString()
    const res = await this.get(url, 15_000)
    if (!res.ok) throw new Error(`poe2wiki.net answered HTTP ${res.status}`)
    return res.json()
  }

  /**
   * The picture file the wiki's item table names for each item. Many bases share art, e.g.
   * Imperial Greathelm uses the Commander Greathelm picture.
   */
  private async iconFiles(names: string[], table = 'items', field = 'inventory_icon'): Promise<Map<string, string>> {
    const list = [...new Set(names)].map((n) => `"${n.replace(/"/g, '')}"`).join(',')
    const data = (await this.api({
      action: 'cargoquery',
      tables: table,
      fields: `${table}.name,${table}.${field}`,
      where: `${table}.name IN (${list})`,
      limit: '500'
    })) as { cargoquery?: { title: Record<string, string> }[] }
    const files = new Map<string, string>()
    for (const row of data.cargoquery ?? []) {
      const name = row.title?.name && decodeEntities(row.title.name)
      const raw = row.title?.[field.replace(/_/g, ' ')]
      const icon = raw && decodeEntities(raw)
      if (name && icon && !files.has(name)) files.set(name, icon)
    }
    return files
  }

  private async lookUp(all: string[], index: Record<string, IndexEntry>, opts: LookUpOptions = {}): Promise<void> {
    const wanted = opts.stillWanted ?? (() => true)
    // A page or the download may have fetched some while this one waited.
    const names = all.filter((n) => this.needsLookUp(index[n]))
    for (let i = 0; i < names.length; i += BATCH) {
      if (!wanted()) return
      const chunk = names.slice(i, i + BATCH)
      // Items are looked up in the wiki's item table, passives in its passive table, by name.
      const passives = chunk.filter((n) => passiveName(n))
      const items = chunk.filter((n) => !passiveName(n))
      const keep = (err: unknown): Map<string, string> => {
        if (err instanceof WikiBusyError) throw err
        return new Map<string, string>()
      }
      const files = items.length ? await this.iconFiles(items).catch(keep) : new Map<string, string>()
      const passiveFiles = passives.length
        ? await this.iconFiles(passives.map((n) => passiveName(n)!), 'passive_skills', 'icon').catch(keep)
        : new Map<string, string>()
      // Which of our names each picture title stands for (several bases can share one).
      const byTitle = new Map<string, string[]>()
      for (const n of chunk) {
        const passive = passiveName(n)
        const t = passive ? (passiveFiles.get(passive) ?? passiveFileTitle(n)!) : (files.get(n) ?? fileTitle(n))
        byTitle.set(t, [...(byTitle.get(t) ?? []), n])
      }
      const data = (await this.api({
        action: 'query',
        formatversion: '2',
        prop: 'imageinfo',
        iiprop: 'url|size',
        titles: [...byTitle.keys()].join('|')
      })) as {
        query?: {
          normalized?: { from: string; to: string }[]
          pages?: { title: string; missing?: boolean; imageinfo?: { url: string; size: number }[] }[]
        }
      }
      // The wiki tidies titles (first letter capitalised); map its answer back to our titles.
      const tidied = new Map((data.query?.normalized ?? []).map(({ from, to }) => [from, to]))
      const pages = new Map((data.query?.pages ?? []).map((p) => [p.title, p]))
      // In the order asked (the wiki answers in its own order), so a grid fills from the top.
      for (const [title, owners] of byTitle) {
        if (!wanted()) return
        const page = pages.get(tidied.get(title) ?? title)
        if (!page) continue
        const info = page.imageinfo?.[0]
        const file = info && !page.missing ? await this.save(page.title, info.url, info.size, opts) : null
        for (const n of owners) {
          index[n] = { file, checked: Date.now() }
          if (file) this.emit('picture', n, artUrl(file))
        }
      }
      const now = Date.now()
      for (const n of chunk) if (!index[n]) index[n] = { file: null, checked: now }
    }
  }

  private async save(title: string, url: string, size: number, opts: LookUpOptions): Promise<string | null> {
    // Only pictures stored on the wiki itself, and only small ones.
    if (new URL(url).origin !== WIKI || size > MAX_BYTES) return null
    // The background download steps aside while a page is fetching what the player is looking at.
    while (opts.background && this.pageJobs > 0) await sleep(200)
    const file = `${createHash('sha1').update(title).digest('hex').slice(0, 16)}.png`
    // Bases sharing a picture, or one a page just fetched: it is on disk already.
    if (await stat(join(this.dir, file)).then(() => true).catch(() => false)) return file
    if (opts.gapMs) await sleep(opts.gapMs)
    const res = await this.get(url, 20_000)
    if (!res.ok || !(res.headers.get('content-type') ?? '').startsWith('image/png')) return null
    let bytes: Buffer = Buffer.from(await res.arrayBuffer())
    if (bytes.length > MAX_BYTES) return null
    bytes = this.smaller(bytes)
    await mkdir(this.dir, { recursive: true })
    await writeFile(join(this.dir, file), bytes)
    return file
  }

  private smaller(bytes: Buffer): Buffer {
    if (!this.shrink) return bytes
    try {
      const out = this.shrink(bytes)
      return out && out.length && out.length < bytes.length ? out : bytes
    } catch {
      return bytes
    }
  }

  /** Pictures saved full size by earlier versions are made thumbnails too. */
  private async shrinkCached(): Promise<void> {
    if (!this.shrink) return
    const index = await this.loadIndex()
    for (const file of new Set(Object.values(index).map((e) => e.file))) {
      if (!file) continue
      const path = join(this.dir, file)
      const bytes = await readFile(path).catch(() => null)
      if (!bytes || bytes.length <= SHRINK_OVER_BYTES) continue
      const small = this.smaller(bytes)
      if (small !== bytes) await writeFile(path, small)
    }
  }

  private loading: Promise<Record<string, IndexEntry>> | null = null

  /** Read once; callers arriving together share the same index object. */
  private loadIndex(): Promise<Record<string, IndexEntry>> {
    this.loading ??= this.readIndex()
    return this.loading
  }

  private async readIndex(): Promise<Record<string, IndexEntry>> {
    const read = async (file: string): Promise<Record<string, IndexEntry> | null> =>
      readFile(join(this.dir, file), 'utf8')
        .then((t) => JSON.parse(t) as Record<string, IndexEntry>)
        .catch(() => null)
    // The first index kept "no picture" answers that wiki names and decoding now find: keep only
    // its pictures and ask again for the rest.
    const old = (await read(INDEX)) ? null : await read('index.json')
    this.index = (await read(INDEX)) ?? Object.fromEntries(Object.entries(old ?? {}).filter(([, e]) => e.file))
    return this.index
  }

  private async saveIndex(): Promise<void> {
    await mkdir(this.dir, { recursive: true })
    await writeFile(join(this.dir, INDEX), JSON.stringify(this.index), 'utf8')
  }
}
