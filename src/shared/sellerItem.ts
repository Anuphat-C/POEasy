import type { Rarity } from './item'
import type { CheckFilters, EquipmentStatId, StatFilter } from './pricecheck'

/** One line on an item someone is selling. */
export interface SellerMod {
  text: string
  /** 'pseudo' is a total over several lines, such as elemental resistance. */
  kind: StatFilter['kind']
  /** Its trade stat without the group: "stat_1509134228", or "stat_264262054|9" for a pick from a list. */
  stat: string | null
  /** The affixes behind the line, "P1" being the best prefix tier; two affixes can share one line. */
  tiers?: string[]
  /** How often the item has this line. */
  copies?: number
}

/** A property or a requirement, with the trade site's word on how to write it down. */
export interface GameLine {
  name: string
  /** 0 "Name: value", 1 "value Name", 3 a name with places for the values. */
  mode: number
  /** The type is a colour: 1 a changed number, 2 not met, 4 to 7 fire, cold, lightning and chaos. */
  values: { text: string; type: number }[]
}

/** What the game's own item window shows besides the mods. */
export interface GameLook {
  properties: GameLine[]
  requires: GameLine[]
  /** What a charm does by itself. */
  effects: string[]
  /** What a gem does, in words. */
  description: string | null
  /** A gem's numbers, a part for each form of the skill. */
  pages: { name: string; properties: GameLine[]; stats: string[] }[]
  flavour: string[]
  skillIcon: string | null
}

/** The words of a line in order, each value with its colour. */
export function wordsOf(line: GameLine): { text: string; type: number | null }[] {
  const { name, mode, values } = line
  if (!values.length) return [{ text: name, type: null }]
  if (mode === 3)
    return name
      .split(/\{(\d+)\}/)
      .map((text, i) => (i % 2 ? { text: values[Number(text)]?.text ?? '', type: values[Number(text)]?.type ?? null } : { text, type: null }))
      .filter((w) => w.text)
  const listed = values.flatMap((v, i) => [...(i ? [{ text: ', ', type: null }] : []), v])
  return mode === 1 ? [...listed, { text: ` ${name}`, type: null }] : [...(name ? [{ text: `${name}: `, type: null }] : []), ...listed]
}

/** The item behind a listing, as the trade site sends it along with the price. */
export interface SellerItem {
  title: string
  baseType: string
  rarity: Rarity
  itemLevel: number | null
  quality: number | null
  /** Corrupted, Mirrored, ... */
  marks: string[]
  /** Weapon damage, armour, a gem's level: the same numbers the search offers. */
  numbers: { id: EquipmentStatId; label: string; value: number }[]
  mods: SellerMod[]
  look: GameLook
}

/** Who has the higher roll, from the player's side. */
export type Verdict = 'better' | 'worse' | 'same'

export interface SellerLine {
  text: string
  kind: SellerMod['kind'] | 'number'
  tiers?: string[]
  copies?: number
  /** What the player's own item has here: "69", "12–21", "28%"; null when it has nothing like it. */
  yours: string | null
  /** Null when a higher number is not clearly a good thing. */
  verdict: Verdict | null
}

export interface SellerComparison {
  lines: SellerLine[]
  /** Lines on the player's item that this one does not have. */
  missing: { text: string; kind: StatFilter['kind']; copies?: number }[]
}

const NUMBER = /[+-]?\d+(?:\.\d+)?/g
const numbersIn = (text: string): number[] => (text.match(NUMBER) ?? []).map(Number)
const round = (v: number): number => Math.round(v * 100) / 100
const show = (v: number): string => round(v).toLocaleString('en-US')
const total = (v: number[]): number => v.reduce((a, b) => a + b, 0)

/** However a mod got on the item, it is the same mod; an implicit or a rune is not. */
function groupOf(kind: StatFilter['kind'], text: string): string {
  if (/^grants skill/i.test(text)) return 'skill'
  return kind === 'fractured' || kind === 'desecrated' || kind === 'crafted' ? 'explicit' : kind
}
const wordsKey = (kind: StatFilter['kind'], text: string): string =>
  `${groupOf(kind, text)}:${text.toLowerCase().replace(NUMBER, '#').replace(/\s+/g, ' ')}`
const statKey = (kind: StatFilter['kind'], text: string, stat: string): string => `${groupOf(kind, text)}.${stat}`

/** Lines where more can be bad for the player, so neither side is called better. */
const UNCLEAR = /\b(less|taken|used|costs?|requirements?)\b|\breduced\b.*\b(speed|damage(?! bonus)|life|mana|resistance|rarity|defences|armour|evasion|shield|range)\b/i
const direction = (text: string): boolean => /\b(reduced|less|slower)\b/i.test(text)

function judge(theirs: number, yours: number): Verdict {
  return Math.abs(theirs - yours) < 0.005 ? 'same' : yours > theirs ? 'better' : 'worse'
}

interface Own {
  text: string
  kind: StatFilter['kind']
  values: number[]
  copies: number
  used: boolean
}

/** Puts a seller's item next to the player's, line by line. */
export function compareWithSeller(theirs: SellerItem, filters: Pick<CheckFilters, 'stats' | 'equipment'>, judged = true): SellerComparison {
  const own: Own[] = []
  const find = new Map<string, Own>()
  for (const s of filters.stats) {
    // The count of repeated Legacies is POEasy's own line, not one on the item.
    if (s.repeats) continue
    const keys = [...(s.statId ? [s.statId, ...(s.others ?? [])] : []).map((id) => statKey(s.kind, s.text, id.slice(id.indexOf('.') + 1))), wordsKey(s.kind, s.text)]
    const values = numbersIn(s.text)
    const known = keys.map((k) => find.get(k)).find((o) => o && o.values.length === values.length)
    if (known) {
      // One stat on two lines (a plain and a desecrated one) is one line at the seller's.
      if (values.length) known.values = known.values.map((v, i) => v + values[i])
      else known.copies += s.copies ?? 1
      continue
    }
    const line: Own = { text: s.text, kind: s.kind, values, copies: s.copies ?? 1, used: false }
    own.push(line)
    for (const k of keys) if (!find.has(k)) find.set(k, line)
  }
  const ownOf = (m: SellerMod): Own | undefined => (m.stat ? find.get(statKey(m.kind, m.text, m.stat)) : undefined) ?? find.get(wordsKey(m.kind, m.text))

  const sums = new Map<Own, number>()
  for (const m of theirs.mods) {
    const o = ownOf(m)
    if (o) sums.set(o, (sums.get(o) ?? 0) + (o.values.length ? total(numbersIn(m.text)) : 1) * (m.copies ?? 1))
  }

  const lines: SellerLine[] = theirs.numbers.map((n) => {
    const mine = filters.equipment.find((e) => e.id === n.id)
    // "Critical hit chance (%)" reads "Critical hit chance 5%" with its number.
    const label = n.label.replace(/ \(%\)$/, '')
    const unit = label === n.label ? '' : '%'
    return { text: `${label} ${show(n.value)}${unit}`, kind: 'number', yours: mine ? show(mine.value) + unit : null, verdict: mine ? judge(n.value, mine.value) : null }
  })
  for (const m of theirs.mods) {
    const o = ownOf(m)
    // A total only says something next to the player's own.
    if (m.kind === 'pseudo' && !o) continue
    const first = o && !o.used
    if (o) o.used = true
    const percent = o && /\d%/.test(o.text) ? '%' : ''
    const yours = !o ? null : o.values.length ? o.values.map((v) => show(v) + percent).join('–') : o.copies > 1 ? `×${o.copies}` : 'yes'
    const clear = judged && o && direction(o.text) === direction(m.text) && !UNCLEAR.test(m.text)
    lines.push({
      text: m.text,
      kind: m.kind,
      ...(m.tiers ? { tiers: m.tiers } : {}),
      ...(m.copies ? { copies: m.copies } : {}),
      yours: first ? yours : null,
      verdict: first && clear ? judge(sums.get(o)!, o.values.length ? total(o.values) : o.copies) : null
    })
  }
  return { lines, missing: own.filter((o) => !o.used && o.kind !== 'pseudo').map((o) => ({ text: o.text, kind: o.kind, ...(o.copies > 1 ? { copies: o.copies } : {}) })) }
}
