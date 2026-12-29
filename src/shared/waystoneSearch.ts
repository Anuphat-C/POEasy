import { type MapMark, type MarkedMod, MAX_SEARCH } from './tools'

/** The key and choices for searching a stash tab for waystones. */
export interface WaystoneSearchConfig {
  hotkey: string | null
  /** Leave out waystones with a mod marked careful too. */
  careful: boolean
  /** Only waystones with at least one mod marked good. */
  good: boolean
}

export interface WaystoneSearch {
  /** For the search box of the stash; null when no mark asks for anything. */
  text: string | null
  /** Marked mods the text could not take in, because it is full or their words fit other mods too. */
  leftOut: MarkedMod[]
}

/** What else is written on a waystone. */
const ALSO_ON_IT = [
  'Waystone Tier: #',
  'Revives Available: #',
  'Waystone Drop Chance: +#%',
  'Item Rarity: +#%',
  'Monster Rarity: +#%',
  'Monster Effectiveness: +#%',
  'Monster Pack Size: +#%',
  'Item Level: #',
  'Item Class: Waystones',
  'Corrupted',
  'Can be used in a Map Device, allowing you to enter a Map. Waystones can only be used once.'
]
const WAYSTONE_WORDS = /\b(monsters?|area|packs?|players?|chests?|maps?|waystones?|rarity of items|strongbox(es)?|shrines?|bosses)\b/i
const NOT_A_WAYSTONE = /\b(you|your|passive|allocates|minions?)\b/i

/** The mods of the trade site that a waystone may have. A few too many does no harm. */
export const waystoneMods = (texts: string[]): string[] => texts.filter((t) => WAYSTONE_WORDS.test(t) && !NOT_A_WAYSTONE.test(t))

const plain = (text: string): string => text.toLowerCase().replace(/\s+/g, ' ')
/** The parts of a mod without numbers or signs that mean something in a search. */
const partsOf = (text: string): string[] => text.toLowerCase().match(/[a-z][a-z ']*[a-z]/g) ?? []

const SHORTEST = 4
const LONGEST = 40
/** Only whole words at the edges would cost characters; a space inside keeps it from fitting names. */
const goodPiece = (p: string): boolean => p.trim() === p && (p.includes(' ') || p.length >= 8)

/**
 * The shortest pieces of text that are on every mod of `wanted` and on none of `others`. One piece
 * may stand for several mods. Takes as many as fit in `room`, with a "|" between them.
 */
function pieces(wanted: string[], others: string, room: number, anyway: boolean): { found: string[]; missed: string[] } {
  const covers = new Map<string, Set<string>>()
  const texts = wanted.map((w) => ({ w, text: plain(w) }))
  for (const { w } of texts)
    for (const part of partsOf(w))
      for (let from = 0; from < part.length; from++)
        for (let n = SHORTEST; n <= LONGEST && from + n <= part.length; n++) {
          const p = part.slice(from, from + n)
          if (covers.has(p) || !goodPiece(p) || others.includes(p)) continue
          covers.set(p, new Set(texts.filter((t) => t.text.includes(p)).map((t) => t.w)))
        }
  const left = new Set(wanted)
  const found: string[] = []
  const add = (p: string, fits: Iterable<string>): void => {
    found.push(p)
    room -= p.length + 1
    for (const w of fits) left.delete(w)
  }
  while (left.size) {
    let best: string | null = null
    let most = 0
    for (const [p, fits] of covers) {
      if (p.length + 1 > room) continue
      let n = 0
      for (const w of fits) if (left.has(w)) n++
      const worth = n / (p.length + 1)
      if (n && worth > most) [best, most] = [p, worth]
    }
    if (!best) break
    add(best, covers.get(best)!)
  }
  // Leaving out a waystone too many is better than showing a dangerous one.
  if (anyway)
    for (const w of [...left]) {
      if ([...covers.values()].some((fits) => fits.has(w))) continue
      const longest = partsOf(w).sort((a, b) => b.length - a.length)[0]
      if (longest && longest.length >= SHORTEST && longest.length + 1 <= room) add(longest, [w])
    }
  return { found, missed: [...left] }
}

/**
 * A text for the stash search box that lights up the waystones the player can run: none of the mods
 * marked dangerous, nor careful when asked, and with a good one when asked. `known` are the mods
 * waystones can have, so that a piece of one mod never stands for another.
 */
export function waystoneSearch(marks: MarkedMod[], choice: Pick<WaystoneSearchConfig, 'careful' | 'good'>, known: string[], most = MAX_SEARCH): WaystoneSearch {
  const of = (mark: MapMark): string[] => marks.filter((m) => m.mark === mark).map((m) => m.text)
  const danger = of('danger')
  const careful = choice.careful ? of('warn') : []
  const good = choice.good ? of('good') : []
  if (!danger.length && !careful.length && !good.length) return { text: null, leftOut: [] }
  const everything = [...new Set([...known, ...ALSO_ON_IT, ...marks.map((m) => m.text)].map(plain))]
  // A longer wording of a wanted mod cannot be told from it, and is most likely the same one.
  const except = (wanted: string[]): string => {
    const mine = wanted.map(plain)
    return everything.filter((t) => !mine.some((m) => t.includes(m))).join('\n')
  }

  const START = 'waystone'
  // Nobody can tell what an unidentified one does.
  const avoid = ['unidentified']
  let room = most - START.length - ' "!()"'.length - avoid[0].length
  const missed: MarkedMod[] = []
  const others = except([...danger, ...careful])
  for (const [mark, wanted] of [['danger', danger], ['warn', careful]] as const) {
    const still = wanted.filter((w) => !avoid.some((p) => plain(w).includes(p)))
    const { found, missed: out } = pieces(still, others, room, true)
    avoid.push(...found)
    room -= found.reduce((sum, p) => sum + p.length + 1, 0)
    missed.push(...out.map((text) => ({ text, mark })))
  }
  const wants = good.length ? pieces(good, except(good), room - ' "()"'.length + 1, false) : { found: [], missed: [] }
  missed.push(...wants.missed.map((text) => ({ text, mark: 'good' as const })))
  return { text: `${START} "!(${avoid.join('|')})"${wants.found.length ? ` "(${wants.found.join('|')})"` : ''}`, leftOut: missed }
}
