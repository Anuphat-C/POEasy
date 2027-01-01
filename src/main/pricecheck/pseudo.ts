import type { ParsedMod } from '@shared/item'

/** A total the trade site adds up over every mod line (implicits and runes too). */
export interface PseudoTotal {
  /** Trade stat id, e.g. pseudo.pseudo_total_elemental_resistance. */
  id: string
  text: string
  value: number
  /** Indexes of the item's mod lines that add to it. */
  sources: number[]
  /** Searched by default instead of its source lines. */
  preferred: boolean
}

type Element = 'fire' | 'cold' | 'lightning' | 'chaos'
type Attribute = 'strength' | 'dexterity' | 'intelligence'
const ELEMENTAL: Element[] = ['fire', 'cold', 'lightning']
const ATTRIBUTES: Attribute[] = ['strength', 'dexterity', 'intelligence']

const RES_ONE = /^([+-]?\d+)% to (fire|cold|lightning|chaos) resistance$/
const RES_TWO = /^([+-]?\d+)% to (fire|cold|lightning|chaos) and (fire|cold|lightning|chaos) resistances$/
const RES_ALL = /^([+-]?\d+)% to all elemental resistances$/
const ATTR_ONE = /^([+-]?\d+) to (strength|dexterity|intelligence)$/
const ATTR_TWO = /^([+-]?\d+) to (strength|dexterity|intelligence) and (strength|dexterity|intelligence)$/
const ATTR_ALL = /^([+-]?\d+) to all attributes$/
const LIFE = /^([+-]?\d+) to maximum life$/
const MANA = /^([+-]?\d+) to maximum mana$/

class Tally {
  value = 0
  readonly sources = new Set<number>()
  /** A single line counting for several elements is worth a total on its own. */
  multi = false
  add(v: number, i: number, multi = false): void {
    this.value += v
    this.sources.add(i)
    if (multi) this.multi = true
  }
}

const title = (s: string): string => s[0].toUpperCase() + s.slice(1)

/**
 * The trade site's pseudo totals that are worth searching for this item: total elemental resistance
 * (all elemental counts three times, as the site counts it), total resistance with chaos, and life,
 * mana or an attribute when more than one line adds to it (implicits and runes count, as on the site). A buyer looking for "80% elemental
 * resistance" does not care how it is split, so these are searched instead of their lines. With `every`
 * also the totals a single line makes, which the site counts all the same.
 */
export function pseudoTotals(mods: ParsedMod[], every = false): PseudoTotal[] {
  const res = new Map<Element, Tally>()
  const attr = new Map<Attribute, Tally>()
  const life = new Tally()
  const mana = new Tally()
  const tally = <K>(map: Map<K, Tally>, k: K): Tally => {
    let t = map.get(k)
    if (!t) map.set(k, (t = new Tally()))
    return t
  }

  mods.forEach((mod, i) => {
    const text = mod.text.trim().toLowerCase()
    let m: RegExpMatchArray | null
    if ((m = text.match(RES_ONE))) tally(res, m[2] as Element).add(Number(m[1]), i)
    else if ((m = text.match(RES_TWO))) for (const e of [m[2], m[3]]) tally(res, e as Element).add(Number(m[1]), i, true)
    else if ((m = text.match(RES_ALL))) for (const e of ELEMENTAL) tally(res, e).add(Number(m[1]), i, true)
    else if ((m = text.match(ATTR_ONE))) tally(attr, m[2] as Attribute).add(Number(m[1]), i)
    else if ((m = text.match(ATTR_TWO))) for (const a of [m[2], m[3]]) tally(attr, a as Attribute).add(Number(m[1]), i, true)
    else if ((m = text.match(ATTR_ALL))) for (const a of ATTRIBUTES) tally(attr, a).add(Number(m[1]), i, true)
    else if ((m = text.match(LIFE))) life.add(Number(m[1]), i)
    else if ((m = text.match(MANA))) mana.add(Number(m[1]), i)
  })

  const out: PseudoTotal[] = []
  const push = (id: string, text: string, tallies: Tally[], preferred: boolean): void => {
    const sources = [...new Set(tallies.flatMap((t) => [...t.sources]))].sort((a, b) => a - b)
    const value = tallies.reduce((s, t) => s + t.value, 0)
    out.push({ id: `pseudo.${id}`, text, value, sources, preferred })
  }

  const ele = ELEMENTAL.flatMap((e) => (res.get(e) ? [res.get(e)!] : []))
  const eleLines = new Set(ele.flatMap((t) => [...t.sources])).size
  if (eleLines >= (every ? 1 : 2) || ele.some((t) => t.multi)) {
    const v = ele.reduce((s, t) => s + t.value, 0)
    push('pseudo_total_elemental_resistance', `+${v}% total Elemental Resistance`, ele, true)
  }
  const chaos = res.get('chaos')
  if (every ? chaos || ele.length : chaos && ele.length) {
    const all = [...ele, ...(chaos ? [chaos] : [])]
    const v = all.reduce((s, t) => s + t.value, 0)
    // Chaos resistance is priced on its own, so the grand total is offered but not ticked.
    push('pseudo_total_resistance', `+${v}% total Resistance`, all, false)
  }
  const lines = every ? 1 : 2
  if (life.sources.size >= lines) push('pseudo_total_life', `+${life.value} total maximum Life`, [life], true)
  if (mana.sources.size >= lines) push('pseudo_total_mana', `+${mana.value} total maximum Mana`, [mana], true)
  for (const a of ATTRIBUTES) {
    const t = attr.get(a)
    if (t && t.sources.size >= lines) push(`pseudo_total_${a}`, `+${t.value} total to ${title(a)}`, [t], true)
  }
  return out
}
