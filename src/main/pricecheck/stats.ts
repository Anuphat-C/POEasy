import type { ModKind, ParsedMod } from '@shared/item'

export interface TradeStat {
  id: string
  text: string
  /** Trade category: explicit, implicit, rune, enchant, ... */
  type: string
}

export interface StatMatch {
  stat: TradeStat
  /** Value to search with: the single number, or the average of a range like "Adds 5 to 10". */
  value: number | null
}

/** Trade stat categories as named in /data/stats, keyed by the item text tag. */
const CATEGORY: Record<ModKind, string> = {
  explicit: 'explicit',
  implicit: 'implicit',
  rune: 'rune',
  enchant: 'enchant',
  desecrated: 'desecrated',
  fractured: 'fractured',
  crafted: 'crafted'
}

/** "+69 to maximum Life" and "# to maximum Life" both become "# to maximum life". */
export function template(text: string): string {
  return text
    .replace(/[+-]?\d+(?:\.\d+)?/g, '#')
    .replace(/\+#/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

/** The same line with every word in the singular: the game writes "2 Charm Slots", the site "# Charm Slot". */
const singular = (key: string): string => key.replace(/([a-z]{3,})s\b/g, '$1')

export class StatIndex {
  /** category → template → stats */
  private readonly byCategory = new Map<string, Map<string, TradeStat[]>>()
  /** category → singular template → its first template, for lines that differ only in a plural */
  private readonly singulars = new Map<string, Map<string, string>>()

  constructor(statsJson: unknown) {
    const groups = ((statsJson as { result?: unknown[] })?.result ?? []) as {
      id: string
      entries: { id: string; text: string; type: string }[]
    }[]
    for (const g of groups) {
      const map = new Map<string, TradeStat[]>()
      for (const e of g.entries ?? []) {
        const key = template(e.text)
        const list = map.get(key) ?? []
        list.push({ id: e.id, text: e.text, type: g.id })
        map.set(key, list)
      }
      this.byCategory.set(g.id, map)
      const bySingular = new Map<string, string>()
      for (const key of map.keys()) if (!bySingular.has(singular(key))) bySingular.set(singular(key), key)
      this.singulars.set(g.id, bySingular)
    }
  }

  /** Whether the trade site knows this stat id (pseudo totals are checked before they are offered). */
  has(id: string): boolean {
    const group = id.slice(0, id.indexOf('.'))
    for (const list of this.byCategory.get(group)?.values() ?? []) if (list.some((s) => s.id === id)) return true
    return false
  }

  get size(): number {
    let n = 0
    for (const m of this.byCategory.values()) n += m.size
    return n
  }

  /**
   * Finds the trade stat for a mod line. `local` prefers the "(Local)" variants that
   * weapons and armour use for their own defences and damage.
   */
  match(mod: Pick<ParsedMod, 'text' | 'kind' | 'values'>, local: boolean): StatMatch | null {
    const map = this.byCategory.get(CATEGORY[mod.kind])
    if (!map) return null
    const key = template(mod.text)
    const average = (vals: number[]): number | null =>
      vals.length ? Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 100) / 100 : null

    const pick = (k: string): TradeStat | null => {
      if (local) {
        const l = map.get(`${k} (local)`)
        if (l?.length) return l[0]
      }
      const list = map.get(k)
      return list?.length ? list[0] : null
    }

    const direct = pick(key)
    if (direct) return { stat: direct, value: average(mod.values) }

    // The trade site lists most "reduced"/"less" stats under their "increased"/"more" form
    // with a negative value.
    const flips: [RegExp, string][] = [
      [/\breduced\b/, 'increased'],
      [/\bincreased\b/, 'reduced'],
      [/\bless\b/, 'more'],
      [/\bmore\b/, 'less']
    ]
    for (const [from, to] of flips) {
      if (!from.test(key)) continue
      const flipped = pick(key.replace(from, to))
      if (flipped) {
        const v = average(mod.values)
        return { stat: flipped, value: v === null ? null : -v }
      }
    }

    const other = this.singulars.get(CATEGORY[mod.kind])?.get(singular(key))
    const plural = other ? pick(other) : null
    if (plural) return { stat: plural, value: average(mod.values) }
    return null
  }
}

/** Whether an item class has local defence/damage mods. */
export function hasLocalMods(itemClass: string): boolean {
  return /armour|helmet|glove|boot|shield|bucklers?|foci|focus|sword|axe|mace|dagger|claw|spear|flail|quarterstav|staff|staves|bow|crossbow|wand|sceptre|talisman/i.test(
    itemClass
  )
}
