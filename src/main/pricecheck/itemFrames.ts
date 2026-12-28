import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

/**
 * What the game draws an item's window with: the title bar and dividers of each rarity, and the
 * lettering. They are GGG's, so like the item pictures POEasy does not ship them: each copy of the
 * app saves them for itself, once, from poe2db (pictures) and the trade site's own font files.
 */
const POE2DB = 'https://cdn.poe2db.tw/image'
const FONTS = 'https://web.poecdn.com/font'
const BARS = { normal: 'normal', magic: 'magic', rare: 'double-rare', unique: 'double-unique', gem: 'gem' }
const LINES = { normal: 'White', magic: 'Magic', rare: 'Rare', unique: 'Unique', gem: 'Gem' }

/** The only files ever served or fetched, with where each comes from. */
export const FRAME_FILES: Readonly<Record<string, string>> = {
  ...Object.fromEntries(
    Object.entries(BARS).flatMap(([r, bar]) => ['left', 'middle', 'right'].map((side) => [`${r}-${side}.webp`, `${POE2DB}/item/popup2/header-${bar}-${side}.webp`]))
  ),
  ...Object.fromEntries(Object.entries(LINES).map(([r, name]) => [`${r}-line.webp`, `${POE2DB}/Art/2DArt/UIImages/InGame/ItemsSeparator${name}.webp`])),
  'smallcaps.woff': `${FONTS}/fontin-smallcaps-webfont.woff`,
  'italic.woff': `${FONTS}/fontin-italic-webfont.woff`
}

const MAX_BYTES = 200_000
/** After a failed fetch the same file is not asked for again for this long. */
const RETRY_MS = 10 * 60_000
const GAP_MS = 250

/** A picture or a font by its first bytes: a site's error page must not be saved as one. */
const isKnown = (name: string, b: Buffer): boolean =>
  name.endsWith('.woff') ? b.toString('latin1', 0, 4) === 'wOFF' : b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP'

export class ItemFrames {
  private readonly jobs = new Map<string, Promise<Buffer | null>>()
  private readonly failedAt = new Map<string, number>()

  constructor(
    private readonly dir: string,
    private readonly userAgent: () => string,
    private readonly fetcher: typeof fetch = fetch,
    private readonly gapMs = GAP_MS
  ) {}

  /** A file from disk, fetched and saved first when it is not there yet; null when that fails. */
  file(name: string): Promise<Buffer | null> {
    if (!Object.hasOwn(FRAME_FILES, name)) return Promise.resolve(null)
    let job = this.jobs.get(name)
    if (!job) {
      job = this.load(name).finally(() => this.jobs.delete(name))
      this.jobs.set(name, job)
    }
    return job
  }

  /** Saves what is missing, one after the other, so the first item shown looks right at once. */
  async save(): Promise<void> {
    for (const name of Object.keys(FRAME_FILES)) {
      if (await this.saved(name)) continue
      if (!(await this.file(name))) return
      await new Promise((r) => setTimeout(r, this.gapMs))
    }
  }

  private saved(name: string): Promise<Buffer | null> {
    return readFile(join(this.dir, name)).catch(() => null)
  }

  private async load(name: string): Promise<Buffer | null> {
    const saved = await this.saved(name)
    if (saved || Date.now() - (this.failedAt.get(name) ?? -Infinity) < RETRY_MS) return saved
    try {
      const res = await this.fetcher(FRAME_FILES[name], { headers: { 'User-Agent': this.userAgent() }, signal: AbortSignal.timeout(15_000) })
      const bytes = res.ok ? Buffer.from(await res.arrayBuffer()) : null
      if (!bytes || bytes.length > MAX_BYTES || !isKnown(name, bytes)) throw new Error(`HTTP ${res.status}`)
      await mkdir(this.dir, { recursive: true })
      await writeFile(join(this.dir, name), bytes)
      return bytes
    } catch (err) {
      this.failedAt.set(name, Date.now())
      console.warn(`[item-frames] ${name}:`, err instanceof Error ? err.message : err)
      return null
    }
  }
}
