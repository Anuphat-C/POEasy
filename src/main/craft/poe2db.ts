import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { MeasuredMod, MeasuredWeights } from '@shared/craft'

/**
 * Measured roll weights from poe2db.tw. GGG ships every mod with weight 1 in PoE2; poe2db lists
 * the weights players have worked out, per item class, on pages such as /us/Rings. Its content
 * is CC BY-NC-SA 3.0, so the app credits poe2db wherever the numbers are used and stays free.
 *
 * One page per item class is fetched when that class is first crafted and kept for a week, so
 * crafting costs poe2db a handful of requests per player.
 */

const SITE = 'https://poe2db.tw'
const KEEP_MS = 7 * 24 * 3600_000
const MAX_BYTES = 4_000_000

type Fetch = typeof fetch

/** Finds the JSON object passed to `new ModsView(...)` in the page. */
export function extractModsView(html: string): unknown {
  const at = html.indexOf('new ModsView(')
  if (at < 0) return null
  let i = at + 'new ModsView('.length
  const start = i
  let depth = 0
  let inString = false
  let escaped = false
  for (; i < html.length; i++) {
    const c = html[i]
    if (inString) {
      if (escaped) escaped = false
      else if (c === '\\') escaped = true
      else if (c === '"') inString = false
      continue
    }
    if (c === '"') inString = true
    else if (c === '{') depth++
    else if (c === '}') {
      depth--
      if (depth === 0) return JSON.parse(html.slice(start, i + 1))
    }
  }
  return null
}

const text = (html: string): string =>
  html
    .replace(/<[^>]+>/g, '')
    .replace(/&ndash;|—/g, '-')
    .replace(/&amp;/g, '&')
    .replace(/&#0?39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim()

/** The weights in a poe2db ModsView object: ordinary mods and desecrated ones. */
export function parseModsView(view: unknown): Pick<MeasuredWeights, 'normal' | 'desecrated'> {
  const v = (view ?? {}) as Record<string, unknown>
  const gen = (v.gen ?? { 1: 'Prefix', 2: 'Suffix' }) as Record<string, string>
  const read = (list: unknown): MeasuredMod[] =>
    (Array.isArray(list) ? list : []).flatMap((raw): MeasuredMod[] => {
      const m = raw as Record<string, unknown>
      const type = gen[String(m.ModGenerationTypeID)]
      if (type !== 'Prefix' && type !== 'Suffix') return []
      const weight = Number(m.DropChance)
      if (!Number.isFinite(weight)) return []
      return [
        {
          type,
          affix: text(String(m.Name ?? '')),
          level: Number(m.Level) || 1,
          family: Array.isArray(m.ModFamilyList) ? m.ModFamilyList.map(String).join(',') : '',
          text: text(String(m.str ?? '')),
          weight
        }
      ]
    })
  return { normal: read(v.normal), desecrated: read(v.desecrated) }
}

export class Poe2dbWeights {
  private running: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly dir: string,
    private readonly userAgent: () => string,
    private readonly fetcher: Fetch = fetch
  ) {}

  /** Weights for a poe2db page (e.g. "Rings"); cached copy when fresh, else fetched. */
  weights(page: string): Promise<MeasuredWeights> {
    if (!/^[A-Za-z_]{2,40}$/.test(page)) return Promise.reject(new Error('Unknown item class'))
    const job = this.running.then(() => this.load(page))
    this.running = job.catch(() => undefined)
    return job
  }

  private async load(page: string): Promise<MeasuredWeights> {
    const file = join(this.dir, `${page}.json`)
    let cached: MeasuredWeights | null = null
    try {
      cached = JSON.parse(await readFile(file, 'utf8')) as MeasuredWeights
    } catch {
      cached = null
    }
    if (cached && Date.now() - cached.fetchedAt < KEEP_MS) return cached
    try {
      const res = await this.fetcher(`${SITE}/us/${page}`, {
        headers: { 'User-Agent': this.userAgent(), Accept: 'text/html' },
        signal: AbortSignal.timeout(20000)
      })
      if (!res.ok) throw new Error(`poe2db answered HTTP ${res.status}`)
      const html = await res.text()
      if (html.length > MAX_BYTES) throw new Error('poe2db page too large')
      const view = extractModsView(html)
      if (!view) throw new Error('poe2db page has no mod list')
      const fresh: MeasuredWeights = { page, fetchedAt: Date.now(), source: `${SITE}/us/${page}`, ...parseModsView(view) }
      if (!fresh.normal.length) throw new Error('poe2db page lists no mods')
      await mkdir(this.dir, { recursive: true })
      await writeFile(file, JSON.stringify(fresh))
      return fresh
    } catch (err) {
      // Offline or poe2db changed: an old copy is better than none.
      if (cached) return cached
      throw err
    }
  }
}
