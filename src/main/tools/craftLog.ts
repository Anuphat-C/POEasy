import { appendFile, mkdir, stat } from 'node:fs/promises'
import { join } from 'node:path'
import type { ParsedItem } from '@shared/item'
import type { CraftLogState } from '@shared/tools'
import { parseItemText } from '../pricecheck/parser'

const COLUMNS = ['Time', 'Base', 'Item level', 'Rarity', 'Quality', 'Sockets', 'Mods', 'Added', 'Removed']

/** One entry per modifier, its lines together: "P3 +69 to maximum Life". */
export function modList(item: ParsedItem): string[] {
  const byMod = new Map<string, string[]>()
  item.mods.forEach((m, i) => {
    const key = m.mod === undefined ? `line${i}` : `mod${m.mod}`
    // A letter first also keeps a spreadsheet from reading "+69 ..." as a sum.
    const place = m.affix === 'prefix' ? `P${m.tier ?? ''}` : m.affix === 'suffix' ? `S${m.tier ?? ''}` : m.kind
    byMod.set(key, [...(byMod.get(key) ?? [`${place}:`]), m.text])
  })
  return [...byMod.values()].map(([place, ...lines]) => `${place} ${lines.join(' / ')}`)
}

/** What is in `a` and not in `b`, one for one: a mod rolled twice counts twice. */
function without(a: string[], b: string[]): string[] {
  const left = [...b]
  return a.filter((x) => {
    const i = left.indexOf(x)
    if (i >= 0) left.splice(i, 1)
    return i < 0
  })
}

const cell = (v: string | number | null): string => {
  const text = v === null ? '' : String(v)
  return /[",\r\n;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}
export const csvRow = (cells: (string | number | null)[]): string => `${cells.map(cell).join(',')}\r\n`

const two = (n: number): string => String(n).padStart(2, '0')
const day = (d: Date): string => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`
const clock = (d: Date): string => `${two(d.getHours())}:${two(d.getMinutes())}:${two(d.getSeconds())}`
/** A name Windows takes for a file. */
export const fileName = (name: string): string => {
  const plain = [...name].map((c) => (/[<>:"/\\|?*]/.test(c) || c < ' ' ? ' ' : c)).join('')
  const short = plain.replace(/\s+/g, ' ').replace(/[. ]+$/, '').trim().slice(0, 80)
  return /^(con|prn|aux|nul|com\d|lpt\d)$/i.test(short) ? `${short} craft` : short
}

/** Writes items into a CSV file, one row for each key press, with what changed since the last one. */
export class CraftLog {
  private current: CraftLogState = { session: null, rows: 0, last: null }
  private before: { base: string; mods: string[] } | null = null
  private writing: Promise<unknown> = Promise.resolve()

  constructor(
    readonly dir: string,
    private readonly now: () => Date = () => new Date()
  ) {}

  get state(): CraftLogState {
    return this.current
  }

  /** The next item goes in a file of its own. A name used before gets a number behind it. */
  async start(name = ''): Promise<void> {
    const d = this.now()
    const wanted = fileName(name) || `Craft ${day(d)} ${two(d.getHours())}.${two(d.getMinutes())}`
    let session = wanted
    for (let i = 2; await stat(join(this.dir, `${session}.csv`)).catch(() => null); i++) session = `${wanted} (${i})`
    this.current = { session, rows: 0, last: null }
    this.before = null
  }

  /** Adds the item; returns what to tell the player. Presses in a row are written in order. */
  add(text: string): Promise<string> {
    const job = this.writing.then(() => this.write(text))
    this.writing = job.catch(() => undefined)
    return job
  }

  private async write(text: string): Promise<string> {
    const item = parseItemText(text)
    if (!item || ['Currency', 'Gem', 'Other'].includes(item.rarity)) return this.say('That is not an item to craft on.')
    if (!this.current.session) await this.start()
    const base = item.name ? item.typeLine : `${item.itemClass}: ${item.typeLine}`
    const mods = modList(item)
    // Another item than last time: everything on it would count as new.
    const same = this.before?.base === `${item.itemClass}|${item.itemLevel}`
    const added = same ? without(mods, this.before!.mods) : []
    const removed = same ? without(this.before!.mods, mods) : []
    const d = this.now()
    const row = csvRow([`${day(d)} ${clock(d)}`, base, item.itemLevel, item.rarity, item.quality, item.runeSockets || null, mods.join('; '), added.join('; '), removed.join('; ')])
    try {
      await mkdir(this.dir, { recursive: true })
      // The mark at the start tells Excel the file is UTF-8.
      await appendFile(join(this.dir, `${this.current.session}.csv`), this.current.rows ? row : `\ufeff${csvRow(COLUMNS)}${row}`)
    } catch (err) {
      return this.say(`Could not write the craft log: ${err instanceof Error ? err.message : err}`)
    }
    this.before = { base: `${item.itemClass}|${item.itemLevel}`, mods }
    this.current = { ...this.current, rows: this.current.rows + 1 }
    const change = same ? `: ${added.length} added, ${removed.length} removed` : ''
    return this.say(`Craft log, item ${this.current.rows}${change}.`)
  }

  private say(last: string): string {
    this.current = { ...this.current, last }
    return last
  }
}
