import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/**
 * Item pictures from the community Path of Exile 2 wiki (poe2wiki.net), which keeps each item's
 * inventory art as "File:<item name> inventory icon.png". One API call looks up a whole build;
 * each picture is downloaded once and kept on disk, so a build costs the wiki a few requests ever.
 */

const WIKI = 'https://www.poe2wiki.net'
const API = `${WIKI}/api.php`
/** Names the wiki has no picture for are asked again after this long. */
const RETRY_MISSING_MS = 7 * 24 * 3600_000
const BATCH = 40
const MAX_BYTES = 1_000_000

interface IndexEntry {
  /** File in the cache folder, or null when the wiki has no picture. */
  file: string | null
  checked: number
}

type Fetch = typeof fetch

/** Keeps item names to what a wiki page title can hold. */
export function cleanArtName(name: string): string | null {
  const n = name.replace(/[[\]{}|#<>]/g, '').replace(/\s+/g, ' ').trim()
  return n && n.length <= 100 ? n : null
}

const fileTitle = (name: string): string => `File:${name} inventory icon.png`

export class ItemArt {
  private index: Record<string, IndexEntry> | null = null
  private running: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly dir: string,
    private readonly userAgent: () => string,
    private readonly fetcher: Fetch = fetch
  ) {}

  /** Pictures for the given item names as data: URLs. Names without a picture are left out. */
  async pictures(names: string[]): Promise<Record<string, string>> {
    const wanted = [...new Set(names.map(cleanArtName).filter((n): n is string => !!n))].slice(0, 80)
    // One lookup at a time, so two pages asking at once do not fetch the same pictures twice.
    const job = this.running.then(() => this.resolve(wanted))
    this.running = job.catch(() => undefined)
    return job
  }

  private async resolve(names: string[]): Promise<Record<string, string>> {
    const index = await this.loadIndex()
    const now = Date.now()
    const unknown = names.filter((n) => {
      const e = index[n]
      return !e || (e.file === null && now - e.checked > RETRY_MISSING_MS)
    })
    if (unknown.length) {
      try {
        await this.lookUp(unknown, index)
        await this.saveIndex()
      } catch (err) {
        // Offline or the wiki is down: show what is cached and try again next time.
        console.warn('[item-art]', err instanceof Error ? err.message : err)
      }
    }
    const out: Record<string, string> = {}
    for (const n of names) {
      const file = index[n]?.file
      if (!file) continue
      try {
        const bytes = await readFile(join(this.dir, file))
        out[n] = `data:image/png;base64,${bytes.toString('base64')}`
      } catch {
        delete index[n]
      }
    }
    return out
  }

  private async api(params: Record<string, string>): Promise<unknown> {
    const url = new URL(API)
    url.search = new URLSearchParams({ format: 'json', ...params }).toString()
    const res = await this.fetcher(url, {
      headers: { 'User-Agent': this.userAgent(), Accept: 'application/json' },
      signal: AbortSignal.timeout(15_000)
    })
    if (!res.ok) throw new Error(`poe2wiki.net answered HTTP ${res.status}`)
    return res.json()
  }

  /**
   * The picture file the wiki's item table names for each item. Many bases share art, e.g.
   * Imperial Greathelm uses the Commander Greathelm picture.
   */
  private async iconFiles(names: string[]): Promise<Map<string, string>> {
    const list = names.map((n) => `"${n.replace(/"/g, '')}"`).join(',')
    const data = (await this.api({
      action: 'cargoquery',
      tables: 'items',
      fields: 'items.name,items.inventory_icon',
      where: `items.name IN (${list})`,
      limit: '500'
    })) as { cargoquery?: { title: Record<string, string> }[] }
    const files = new Map<string, string>()
    for (const row of data.cargoquery ?? []) {
      const name = row.title?.name
      const icon = row.title?.['inventory icon']
      if (name && icon && !files.has(name)) files.set(name, icon)
    }
    return files
  }

  private async lookUp(names: string[], index: Record<string, IndexEntry>): Promise<void> {
    for (let i = 0; i < names.length; i += BATCH) {
      const chunk = names.slice(i, i + BATCH)
      const files = await this.iconFiles(chunk).catch(() => new Map<string, string>())
      // Which of our names each picture title stands for (several bases can share one).
      const byTitle = new Map<string, string[]>()
      for (const n of chunk) {
        const t = files.get(n) ?? fileTitle(n)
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
      // The wiki tidies titles (first letter capitalised); map its answer back to our names.
      for (const { from, to } of data.query?.normalized ?? []) {
        const n = byTitle.get(from)
        if (n) byTitle.set(to, n)
      }
      const now = Date.now()
      for (const page of data.query?.pages ?? []) {
        const owners = byTitle.get(page.title)
        if (!owners) continue
        const info = page.imageinfo?.[0]
        const file = info && !page.missing ? await this.download(page.title, info.url, info.size) : null
        for (const n of owners) index[n] = { file, checked: now }
      }
      for (const n of chunk) if (!index[n]) index[n] = { file: null, checked: now }
    }
  }

  private async download(title: string, url: string, size: number): Promise<string | null> {
    // Only pictures stored on the wiki itself, and only small ones.
    if (new URL(url).origin !== WIKI || size > MAX_BYTES) return null
    const res = await this.fetcher(url, { headers: { 'User-Agent': this.userAgent() }, signal: AbortSignal.timeout(20_000) })
    if (!res.ok || !(res.headers.get('content-type') ?? '').startsWith('image/png')) return null
    const bytes = Buffer.from(await res.arrayBuffer())
    if (bytes.length > MAX_BYTES) return null
    const file = `${createHash('sha1').update(title).digest('hex').slice(0, 16)}.png`
    await mkdir(this.dir, { recursive: true })
    await writeFile(join(this.dir, file), bytes)
    return file
  }

  private async loadIndex(): Promise<Record<string, IndexEntry>> {
    if (this.index) return this.index
    try {
      this.index = JSON.parse(await readFile(join(this.dir, 'index.json'), 'utf8')) as Record<string, IndexEntry>
    } catch {
      this.index = {}
    }
    return this.index
  }

  private async saveIndex(): Promise<void> {
    await mkdir(this.dir, { recursive: true })
    await writeFile(join(this.dir, 'index.json'), JSON.stringify(this.index), 'utf8')
  }
}
