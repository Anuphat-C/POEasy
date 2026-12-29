import type { WaystoneSearch } from './waystoneSearch'

/** How the player feels about a waystone mod. */
export type MapMark = 'danger' | 'warn' | 'good'
/** From worst to best, the order they are listed in. */
export const MAP_MARKS: MapMark[] = ['danger', 'warn', 'good']
export const MARK_NAMES: Record<MapMark, string> = { danger: 'Dangerous', warn: 'Careful', good: 'Good' }

export interface MarkedMod {
  /** The mod with "#" for its numbers, so every roll of it is the same mod. */
  text: string
  mark: MapMark
}

export const markKey = (text: string): string =>
  text
    .replace(/[+-]?\d+(?:\.\d+)?/g, '#')
    .replace(/[^\S\n]+/g, ' ')
    .trim()

export const markOf = (marks: MarkedMod[], text: string): MapMark | null => {
  const key = markKey(text).toLowerCase()
  return marks.find((m) => m.text.toLowerCase() === key)?.mark ?? null
}

/** The marks with this mod's one changed; null takes it away. */
export function setMark(marks: MarkedMod[], text: string, mark: MapMark | null): MarkedMod[] {
  const key = markKey(text)
  const others = marks.filter((m) => m.text.toLowerCase() !== key.toLowerCase())
  return mark ? [...others, { text: key, mark }] : others
}

/** Pressing a mod goes through the marks, worst first, and then back to none. */
export const nextMark = (mark: MapMark | null): MapMark | null =>
  mark === null ? 'danger' : (MAP_MARKS[MAP_MARKS.indexOf(mark) + 1] ?? null)

/** A text for the stash or vendor search box. */
export interface SavedSearch {
  id: string
  name: string
  text: string
  /** Electron accelerator, or null for none. */
  hotkey: string | null
}
/** Stands for the search made from the marked waystone mods, among the ids of the player's own. */
export const WAYSTONE_SEARCH_ID = 'waystones'
/** The most characters the game's search box takes. */
export const MAX_SEARCH = 250

/** One line for the game's chat. */
export interface SavedCommand {
  id: string
  text: string
  hotkey: string | null
}

/**
 * Why a chat line cannot be saved, or null when it can. Only commands and answers to the last
 * whisper: one key must never post in public chat, and one press sends one line.
 */
export function commandProblem(text: string): string | null {
  const t = text.trim()
  if (!t) return 'Write a command first.'
  if (/[\r\n]/.test(t)) return 'One line only: the game allows one action for each key press.'
  if (!/^\/[a-z_]/i.test(t) && !/^@last\s+\S/i.test(t)) return 'Start with / for a command, or with @last to answer the last whisper.'
  return null
}

/** The line to send, with "@last" as the name of whoever whispered last; null when nobody has. */
export function fillCommand(text: string, lastWhisper: string | null): string | null {
  const t = text.trim()
  if (!/@last\b/i.test(t)) return t
  if (!lastWhisper) return null
  // "@last thanks" is a whisper, "/invite @last" wants the bare name.
  return t.replace(/^@last\b/i, `@${lastWhisper}`).replace(/@last\b/gi, lastWhisper)
}

/** A picture shown over the game. */
export interface CheatSheet {
  id: string
  name: string
  /** File name in POEasy's own folder. */
  file: string
}
export const sheetUrl = (s: Pick<CheatSheet, 'file'>): string => `poeasy-art://sheet/${encodeURIComponent(s.file)}`

export const HUD_PLACES = ['bottom', 'top', 'left', 'right'] as const
export type HudPlace = (typeof HUD_PLACES)[number]

/** "4:05", "1:02:09". */
export function stopwatchText(ms: number): string {
  const s = Math.floor(ms / 1000)
  const two = (n: number): string => String(n).padStart(2, '0')
  const h = Math.floor(s / 3600)
  const m = Math.floor(s / 60) % 60
  return h ? `${h}:${two(m)}:${two(s % 60)}` : `${m}:${two(s % 60)}`
}

/** What the overlay shows besides prices. */
export interface OverlayHud {
  /** Where the experience and the stopwatch stand. */
  place: HudPlace
  xp: XpView | null
  /** Running since `startedAt` with `elapsed` ms before that, or standing still at `elapsed`. */
  timer: { startedAt: number | null; elapsed: number } | null
  /** The notes or one picture, shown until the key is pressed again. */
  reference: { kind: 'notes'; text: string } | { kind: 'picture'; url: string; name: string } | null
}

export interface XpView {
  level: number
  area: number
  /** Part of a monster's experience that is left, 0 to 1, because of the level difference. */
  share: number
}

/** What POEasy reads from the game's log file, when the player lets it. */
export interface GameLogState {
  status: 'off' | 'missing' | 'reading' | 'error'
  path: string | null
  /** Characters that levelled up, the latest first. */
  characters: { name: string; level: number }[]
  area: { level: number; code: string } | null
  message: string | null
}

export interface CraftLogState {
  /** Name of the file being written, without ".csv"; null before the first item. */
  session: string | null
  rows: number
  /** What the last press wrote, or why it could not. */
  last: string | null
}

export interface ToolsState {
  gameLog: GameLogState
  timer: OverlayHud['timer']
  craftLog: CraftLogState
  /** The stash search made from the marked waystone mods. */
  waystones: WaystoneSearch
}
