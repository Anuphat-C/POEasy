import { execFile } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { existsSync } from 'node:fs'
import { open, readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import type { GameLogState } from '@shared/tools'

const POLL_MS = 1000
const CHUNK = 1 << 20
/** How far back a first read looks for the last level-up: weeks of play. */
const LOOK_BACK = 64 << 20

export interface LogFacts {
  /** Latest first. */
  characters: { name: string; level: number }[]
  area: { level: number; code: string } | null
  /** Who whispered last, either way. */
  lastWhisper: string | null
}

const LEVEL_UP = /\] : (\S+) \([^()]+\) is now level (\d+)\s*$/
const AREA = /\] Generating level (\d+) area "([^"]+)"/
// "] @From <TAG> Name: hello"; the guild tag may be missing.
const WHISPER = /\] @(?:From|To) (?:<[^>]*> )?([^\s:]+):/

/**
 * Takes in lines of the game's log. Only level-ups, zones and the name of the last whisper are kept,
 * in memory; everything else, chat included, is passed over.
 */
export function readLines(facts: LogFacts, lines: string[]): LogFacts {
  let { characters, area, lastWhisper } = facts
  for (const line of lines) {
    let m: RegExpMatchArray | null
    if ((m = line.match(WHISPER))) lastWhisper = m[1]
    // Someone can write any of this in chat; the game itself writes it right after the "]".
    else if ((m = line.match(LEVEL_UP))) {
      const [, name, level] = m
      characters = [{ name, level: Number(level) }, ...characters.filter((c) => c.name !== name)].slice(0, 20)
    } else if ((m = line.match(AREA))) area = { level: Number(m[1]), code: m[2] }
  }
  return { characters, area, lastWhisper }
}

/** Towns and hideouts have a level but nothing to kill. */
export const isPeaceful = (code: string): boolean => /^hideout|_?town$/i.test(code)

const LOG = ['logs', 'Client.txt']
/** Where the game keeps its log: in any of Steam's libraries, or the standalone client's folder. */
export async function findGameLog(): Promise<string | null> {
  const folders = [
    'C:\\Program Files (x86)\\Grinding Gear Games\\Path of Exile 2',
    'C:\\Program Files\\Grinding Gear Games\\Path of Exile 2'
  ]
  const steam: string[] = ['C:\\Program Files (x86)\\Steam']
  try {
    const { stdout } = await promisify(execFile)('reg.exe', ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'], { windowsHide: true, timeout: 5000 })
    const found = stdout.match(/SteamPath\s+REG_SZ\s+(.+)/)?.[1].trim()
    if (found) steam.unshift(found)
  } catch {
    // No Steam on this computer.
  }
  for (const s of steam) {
    try {
      const vdf = await readFile(join(s, 'steamapps', 'libraryfolders.vdf'), 'utf8')
      const libraries = [...vdf.matchAll(/"path"\s+"([^"]+)"/g)].map((m) => m[1].replace(/\\\\/g, '\\'))
      folders.unshift(...[s, ...libraries].map((l) => join(l, 'steamapps', 'common', 'Path of Exile 2')))
    } catch {
      // Not Steam's folder after all.
    }
  }
  return folders.map((f) => join(f, ...LOG)).find((f) => existsSync(f)) ?? null
}

const NOTHING: LogFacts = { characters: [], area: null, lastWhisper: null }

/** Follows the game's log file as the game writes it, like reading its last lines over and over. */
export class GameLog extends EventEmitter {
  private facts: LogFacts = NOTHING
  private timer: NodeJS.Timeout | null = null
  private at = 0
  private busy = false
  /** Counts the times it was started, so a slow read for an earlier file is dropped. */
  private run = 0
  private current: GameLogState = { status: 'off', path: null, characters: [], area: null, message: null }

  get state(): GameLogState {
    return this.current
  }
  get lastWhisper(): string | null {
    return this.facts.lastWhisper
  }

  private chosen: string | null | undefined
  /** Starts, stops, or moves to another file. */
  async set(on: boolean, chosen: string | null): Promise<void> {
    if (!on) {
      if (this.current.status === 'off') return
      this.stop()
      this.patch({ status: 'off', path: null, characters: [], area: null, message: null })
      return
    }
    if (this.timer && chosen === this.chosen) return
    this.stop()
    this.chosen = chosen
    const run = this.run
    const path = chosen ?? (await findGameLog())
    if (run !== this.run) return
    if (!path || !existsSync(path)) {
      this.patch({ status: 'missing', path, characters: [], area: null, message: null })
      // The game may be installed, or started for the first time, later.
      this.timer = setTimeout(() => {
        this.timer = null
        void this.set(true, chosen)
      }, 60_000)
      return
    }
    this.patch({ status: 'reading', path, characters: [], area: null, message: null })
    await this.lookBack(path, run)
    if (run !== this.run) return
    this.publish()
    this.timer = setInterval(() => void this.poll(path, run), POLL_MS)
  }

  stop(): void {
    this.run++
    // Either kind of timer is cleared by this.
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    this.facts = NOTHING
    this.at = 0
    this.busy = false
  }

  /** From the end of the file back to where a level-up and a zone are found. */
  private async lookBack(path: string, run: number): Promise<void> {
    try {
      const size = (await stat(path)).size
      const file = await open(path, 'r')
      try {
        let found: LogFacts = NOTHING
        let head = Buffer.alloc(0)
        for (let end = size; end > 0 && size - end < LOOK_BACK && run === this.run; ) {
          const start = Math.max(0, end - CHUNK)
          const part = Buffer.alloc(end - start)
          await file.read(part, 0, part.length, start)
          const bytes = Buffer.concat([part, head])
          // The first line may begin in the part before this one.
          const cut = start === 0 ? 0 : bytes.indexOf(10) + 1
          head = bytes.subarray(0, cut)
          const older = readLines(NOTHING, bytes.subarray(cut).toString('utf8').split(/\r?\n/))
          found = {
            characters: [...found.characters, ...older.characters.filter((c) => !found.characters.some((f) => f.name === c.name))],
            area: found.area ?? older.area,
            lastWhisper: found.lastWhisper ?? older.lastWhisper
          }
          end = start
          if (found.characters.length && found.area) break
        }
        if (run !== this.run) return
        this.facts = found
        this.at = size
      } finally {
        await file.close()
      }
    } catch (err) {
      if (run === this.run) this.patch({ status: 'error', message: err instanceof Error ? err.message : String(err) })
    }
  }

  private async poll(path: string, run: number): Promise<void> {
    if (this.busy) return
    this.busy = true
    try {
      const size = (await stat(path)).size
      // Emptied or replaced: from the start again.
      if (size < this.at) {
        this.at = 0
      }
      if (size === this.at) return
      const file = await open(path, 'r')
      try {
        const part = Buffer.alloc(Math.min(size - this.at, CHUNK * 4))
        const { bytesRead } = await file.read(part, 0, part.length, this.at)
        if (run !== this.run) return
        this.at += bytesRead
        // Only whole lines, so a name is never cut in the middle of a letter.
        const last = part.lastIndexOf(10, bytesRead - 1)
        if (last < 0) {
          this.at -= bytesRead
          return
        }
        this.at -= bytesRead - last - 1
        const next = readLines(this.facts, part.subarray(0, last).toString('utf8').split(/\r?\n/))
        const changed = next.area !== this.facts.area || next.characters !== this.facts.characters
        this.facts = next
        if (changed || this.current.status !== 'reading') this.publish()
      } finally {
        await file.close()
      }
    } catch (err) {
      if (run === this.run) this.patch({ status: 'error', message: err instanceof Error ? err.message : String(err) })
    } finally {
      if (run === this.run) this.busy = false
    }
  }

  private publish(): void {
    this.patch({ status: 'reading', characters: this.facts.characters, area: this.facts.area, message: null })
  }
  private patch(p: Partial<GameLogState>): void {
    this.current = { ...this.current, ...p }
    this.emit('change')
  }
}
