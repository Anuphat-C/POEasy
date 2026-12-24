/**
 * Reads an item copied in game (Ctrl+C, or Ctrl+Alt+C with mod names and tiers) into a crafting
 * item: base, item level, rarity and each prefix and suffix matched to Path of Building's mods.
 */
import {
  type Affix,
  type CraftBase,
  type CraftData,
  type CraftItem,
  type ModPool,
  type PoolMod,
  type Rarity,
  type RolledMod,
  craftableBases,
  makeBench,
  rangesOf
} from './craft'
import { RUNES, runeSockets } from './craftExpedition'

export interface PastedItem {
  base: CraftBase
  item: CraftItem
  /** Mod lines POEasy could not match; they are left off the item. */
  unmatched: string[]
}

const NUM = String.raw`(-?\d+(?:\.\d+)?)`
const RANGE = /\((-?\d+(?:\.\d+)?)-(-?\d+(?:\.\d+)?)\)/g
const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** "+47(40-49) to maximum Life" (Ctrl+Alt+C) becomes "+47 to maximum Life". */
const dropRanges = (line: string): string => line.replace(/(\d+(?:\.\d+)?)\((?:-?\d+(?:\.\d+)?)[-–](?:-?\d+(?:\.\d+)?)\)/g, '$1')

interface LineMatcher {
  mod: PoolMod
  res: RegExp[]
}

function matcherFor(mod: PoolMod): LineMatcher {
  const res = mod.lines.map((line) => {
    let pattern = ''
    let last = 0
    for (const m of line.matchAll(RANGE)) {
      pattern += escape(line.slice(last, m.index)) + NUM
      last = (m.index ?? 0) + m[0].length
    }
    pattern += escape(line.slice(last))
    return new RegExp(`^${pattern}$`, 'i')
  })
  return { mod, res }
}

/**
 * The numbers if the lines read as the mod, and how far outside its ranges they are (0 when in
 * range). Game data can be newer than Path of Building's, so a near miss still counts as a fallback.
 */
function valuesFor(m: LineMatcher, lines: string[]): { values: number[]; off: number } | null {
  const values: number[] = []
  for (let i = 0; i < m.res.length; i++) {
    const hit = m.res[i].exec(lines[i] ?? '')
    if (!hit) return null
    values.push(...hit.slice(1).map(Number))
  }
  const ranges = rangesOf(m.mod)
  if (ranges.length !== values.length) return null
  let off = 0
  for (let i = 0; i < values.length; i++) {
    const v = Math.abs(values[i])
    const lo = Math.min(Math.abs(ranges[i].min), Math.abs(ranges[i].max))
    const hi = Math.max(Math.abs(ranges[i].min), Math.abs(ranges[i].max))
    if (v < lo - 0.01) off += (lo - v) / Math.max(1, hi)
    else if (v > hi + 0.01) off += (v - hi) / Math.max(1, hi)
  }
  return { values, off }
}

/** How likely a line is from a pool (0 is likeliest), given what the game wrote after it. */
function poolRank(pool: ModPool | undefined, tags: string[]): number {
  if (tags.includes('desecrated')) return pool === 'desecrated' || pool === 'otherworldly' ? 0 : 1
  if (tags.includes('crafted') && (pool === 'alloy' || pool === 'essence')) return 0
  return pool === 'normal' ? 0 : pool === 'essence' || pool === 'alloy' || pool === 'rune' ? 1 : 2
}

const RARITY: Record<string, Rarity | 'unique'> = { normal: 'normal', magic: 'magic', rare: 'rare', unique: 'unique' }

export function parseGameItem(text: string, data: CraftData): PastedItem | { error: string } {
  const lines = text.replace(/\r/g, '').split('\n').map((l) => l.trim())
  const rarityLine = lines.find((l) => l.startsWith('Rarity:'))
  if (!rarityLine) return { error: 'This does not look like an item copied in game (Ctrl+C on an item).' }
  const rarity = RARITY[rarityLine.slice(7).trim().toLowerCase()]
  if (!rarity) return { error: 'Unknown rarity.' }
  if (rarity === 'unique') return { error: 'Unique items cannot be crafted.' }

  // Name lines: after "Rarity:" up to the first separator.
  const start = lines.indexOf(rarityLine) + 1
  const end = lines.indexOf('--------', start)
  const header = lines.slice(start, end < 0 ? start + 2 : end).filter(Boolean)
  const bases = craftableBases(data)
  const exact = bases.filter((b) => header.includes(b.name))
  const contained = bases.filter((b) => header.some((h) => h.includes(b.name))).sort((a, b) => b.name.length - a.name.length)
  const base = exact[0] ?? contained[0]
  if (!base) return { error: `POEasy cannot craft this base (${header[header.length - 1] ?? 'unknown'}).` }

  const ilvl = Number(/^Item Level:\s*(\d+)/m.exec(text)?.[1] ?? 1)
  const corrupted = lines.includes('Corrupted')
  const bench = makeBench(data, base)
  const candidates = [...bench.byId.values()].filter((m) => (m.type === 'Prefix' || m.type === 'Suffix') && m.pool !== 'corrupted').map(matcherFor)

  const sections: string[][] = []
  let cur: string[] = []
  for (const l of lines.slice(end < 0 ? start : end + 1)) {
    if (l === '--------') {
      sections.push(cur)
      cur = []
    } else if (l) cur.push(l)
  }
  sections.push(cur)

  const mods: RolledMod[] = []
  const unmatched: string[] = []
  const taken = new Set<string>()
  for (const section of sections) {
    const found: RolledMod[] = []
    const missed: string[] = []
    let header: { type: Affix; affix: string } | null = null
    for (let i = 0; i < section.length; i++) {
      const raw = section[i]
      const head = /^\{\s*(?:\w+\s+)*?(Prefix|Suffix) Modifier(?:\s+"([^"]*)")?/.exec(raw)
      if (raw.startsWith('{')) {
        header = head ? { type: head[1] as Affix, affix: head[2] ?? '' } : null
        continue
      }
      // Implicits, runes, enchantments and properties ("Item Level: 79") are not crafted mods.
      if (/\((implicit|rune|enchant|augment)\)/i.test(raw) || /^[A-Z][A-Za-z' ]+:(\s|$)/.test(raw)) {
        header = null
        continue
      }
      const tags = [...raw.matchAll(/\((fractured|desecrated|crafted)\)/gi)].map((m) => m[1].toLowerCase())
      const clean = (l: string): string => dropRanges(l.replace(/\s*\((fractured|desecrated|crafted)\)/gi, '').trim())
      type Found = { m: LineMatcher; values: number[]; n: number; off: number }
      let best: Found | null = null
      const rank = (x: LineMatcher): number =>
        poolRank(x.mod.pool, tags) * 10 - x.res.length
      // In range beats out of range; then more lines, the likelier pool, and the nearer roll.
      const better = (a: Found, b: Found): boolean =>
        (a.off === 0) !== (b.off === 0) ? a.off === 0 : a.n !== b.n ? a.n > b.n : rank(a.m) !== rank(b.m) ? rank(a.m) < rank(b.m) : a.off < b.off
      // With a Ctrl+Alt+C header, the named mod first; then any mod of that type; then any.
      const tries: ((m: LineMatcher) => boolean)[] = header
        ? [(m) => m.mod.type === header!.type && (!header!.affix || m.mod.affix === header!.affix), (m) => m.mod.type === header!.type, () => true]
        : [() => true]
      for (const allowed of tries) {
        for (const m of candidates) {
          if (!allowed(m) || taken.has(m.mod.group)) continue
          const n = m.res.length
          const read = valuesFor(m, section.slice(i, i + n).map(clean))
          if (!read) continue
          const found: Found = { m, values: read.values, n, off: read.off }
          if (!best || better(found, best)) best = found
        }
        if (best && best.off === 0) break
      }
      header = null
      if (!best) {
        missed.push(raw)
        continue
      }
      taken.add(best.m.mod.group)
      found.push({
        id: best.m.mod.id,
        values: best.values,
        fractured: tags.includes('fractured') || undefined,
        desecrated: tags.includes('desecrated') || best.m.mod.pool === 'desecrated' || best.m.mod.pool === 'otherworldly' || undefined,
        essence: best.m.mod.pool === 'essence' || undefined,
        alloy: best.m.mod.pool === 'alloy' || undefined,
        crafted: tags.includes('crafted') || undefined
      })
      i += best.n - 1
    }
    mods.push(...found)
    // Lines in a section of mods that did not match are worth telling the player about.
    if (found.length) unmatched.push(...missed)
  }

  // Runes that change what the item can have, and sockets past what an Artificer's Orb gives.
  const socketed = lines.map((l) => l.replace(/\s*\((rune|augment)\)$/i, '').toLowerCase())
  const runes = RUNES.filter((r) => socketed.some((l) => l.replace('modifiers', 'modifier') === r.line.toLowerCase().replace('modifiers', 'modifier')))
  const sockets = Math.max(0, (/^Sockets:\s*([S ]+)$/m.exec(text)?.[1].match(/S/g)?.length ?? 0) - runeSockets(base))
  return {
    base,
    item: {
      baseId: base.id,
      itemLevel: Math.max(1, Math.min(100, ilvl)),
      rarity,
      mods,
      corrupted: corrupted || undefined,
      sockets: sockets || undefined,
      runes: runes.length ? runes.map((r) => r.id) : undefined
    },
    unmatched
  }
}
