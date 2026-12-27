import type { ParsedItem, ParsedMod } from '@shared/item'
import type { TryChange } from '@shared/pricecheck'
import { className } from './categories'
import { modValues, parseAdvancedHeader, parseItemText } from './parser'
import { localMods, template } from './stats'

/** What one thing does in the socket of one kind of item, from Path of Building's data. */
export interface AugmentSlot {
  lines: string[]
  limit?: number
  level: number
  localMod: boolean
  /** Goes in corrupted items too. */
  corrupted: boolean
}
/** A rune, soul core, idol, ... by the kinds of item it works in ("weapon", "bow"). */
export interface Augment {
  name: string
  slots: Record<string, AugmentSlot>
}

/** Catalysts: the word the game writes for their quality, and the mod tags it works on. */
export const CATALYSTS: Record<string, { quality: string; tags: string[] }> = {
  Flesh: { quality: 'Life', tags: ['life'] },
  Neural: { quality: 'Mana', tags: ['mana'] },
  Carapace: { quality: 'Defence', tags: ['defences', 'armour', 'evasion', 'energy shield'] },
  "Uul-Netol's": { quality: 'Physical', tags: ['physical'] },
  "Xoph's": { quality: 'Fire', tags: ['fire'] },
  "Tul's": { quality: 'Cold', tags: ['cold'] },
  "Esh's": { quality: 'Lightning', tags: ['lightning'] },
  "Chayula's": { quality: 'Chaos', tags: ['chaos'] },
  Reaver: { quality: 'Attack', tags: ['attack'] },
  Sibilant: { quality: 'Caster', tags: ['caster'] },
  Skittering: { quality: 'Speed', tags: ['speed'] },
  Adaptive: { quality: 'Attribute', tags: ['attribute'] },
  Necrotic: { quality: 'Minion', tags: ['minion'] }
}
/** "Refined Flesh Catalyst" → "Flesh" */
const catalystKey = (name: string): string => name.replace(/^Refined /, '').replace(/ Catalyst$/, '')

/** What the player can try on this item: runes in its sockets, a catalyst's quality, or nothing. */
export function tryKind(item: ParsedItem): TryChange['kind'] | null {
  if (!item.identified) return null
  if (['Normal', 'Magic', 'Rare'].includes(item.rarity) && item.runeSockets > 0 && localMods(item.itemClass)) return 'rune'
  // Without the detailed description nothing says which mods a catalyst would work on.
  const fixed = item.corrupted || item.mirrored || item.sanctified
  return !fixed && /^(rings?|amulets?|jewels?)$/i.test(item.itemClass) && item.mods.some((m) => m.tags) ? 'catalyst' : null
}

/** The names of the catalysts made for this item; jewels have their own. */
export const catalystsFor = (item: ParsedItem): string[] =>
  Object.keys(CATALYSTS).map((k) => `${/^jewels?$/i.test(item.itemClass) ? 'Refined ' : ''}${k} Catalyst`)

/** Mods of the item a catalyst makes stronger. */
export function catalystLines(item: ParsedItem, name: string): string[] {
  const tags = CATALYSTS[catalystKey(name)]?.tags ?? []
  return item.mods.filter((m) => m.kind !== 'enchant' && m.values.length && m.tags?.some((t) => tags.includes(t.toLowerCase()))).map((m) => m.text)
}

/** The kinds of item Path of Building lists socketables under: "weapon" and "bow" for a bow. */
function slotNames(itemClass: string): string[] {
  const own = className(itemClass).replace(/^foci$/, 'focus')
  if (['wand', 'staff', 'sceptre'].includes(own)) return ['caster', own]
  const kind = localMods(itemClass)
  return kind ? [kind, own] : []
}

/** What the augment does in this item, or null when it does not go in. */
export function augmentIn(augment: Augment, item: ParsedItem): { lines: string[]; single: boolean; level: number; localMod: boolean } | null {
  const slots = slotNames(item.itemClass).flatMap((s) => augment.slots[s] ?? [])
  if (!slots.length || ((item.corrupted || item.sanctified) && !slots.every((s) => s.corrupted))) return null
  const lines = slots.flatMap((s) => [...s.lines])
  // Some slots only have the effect that needs a passive skill ("Bonded").
  if (!lines.length) return null
  return {
    lines,
    single: slots.some((s) => s.limit === 1),
    level: Math.max(...slots.map((s) => s.level)),
    localMod: slots.some((s) => s.localMod)
  }
}

/** Lines that say the same are one line on the item, with their numbers added up. */
function addUp(lines: string[]): string[] {
  const byText = new Map<string, string>()
  for (const line of lines) {
    const known = byText.get(template(line))
    if (!known) byText.set(template(line), line)
    else {
      const add = modValues(line)
      let i = 0
      byText.set(template(line), known.replace(/\d+(?:\.\d+)?/g, (n) => String(Math.round((Number(n) + Math.abs(add[i++])) * 100) / 100)))
    }
  }
  return [...byText.values()]
}

/** What mods add to one of the item's own numbers: a flat part (low and high end) and percent. */
interface Local {
  low: number
  high: number
  increased: number
}
type LocalName = 'physical' | 'fire' | 'cold' | 'lightning' | 'chaos' | 'speed' | 'crit' | 'armour' | 'evasion' | 'energy shield' | 'spirit' | 'block'

function localTotals(mods: Pick<ParsedMod, 'text'>[], weapon: boolean): Record<LocalName, Local> {
  const names: LocalName[] = ['physical', 'fire', 'cold', 'lightning', 'chaos', 'speed', 'crit', 'armour', 'evasion', 'energy shield', 'spirit', 'block']
  const out = Object.fromEntries(names.map((n) => [n, { low: 0, high: 0, increased: 0 }])) as Record<LocalName, Local>
  const flat = (name: LocalName, low: string, high = low): void => {
    out[name].low += Number(low)
    out[name].high += Number(high)
  }
  for (const { text } of mods) {
    let m: RegExpMatchArray | null
    if (weapon) {
      if ((m = text.match(/^Adds (\d+) to (\d+) (Physical|Fire|Cold|Lightning|Chaos) Damage$/i))) flat(m[3].toLowerCase() as LocalName, m[1], m[2])
      else if ((m = text.match(/^(\d+)% increased Physical Damage$/))) out.physical.increased += Number(m[1])
      else if ((m = text.match(/^(\d+)% increased Attack Speed$/))) out.speed.increased += Number(m[1])
      else if ((m = text.match(/^(\d+)% increased Critical Hit Chance$/))) out.crit.increased += Number(m[1])
      else if ((m = text.match(/^\+([\d.]+)% to Critical Hit Chance$/))) flat('crit', m[1])
      else if ((m = text.match(/^(\d+)% increased Spirit$/))) out.spirit.increased += Number(m[1])
    } else if ((m = text.match(/^\+(\d+) to (?:maximum )?(Armour|Evasion|Energy Shield)(?: Rating)?$/))) flat(m[2].toLowerCase() as LocalName, m[1])
    else if ((m = text.match(/^\+(\d+)% (?:Chance to Block|to Block chance)$/i))) flat('block', m[1])
    else if ((m = text.match(/^(\d+)% increased Block chance$/i))) out.block.increased += Number(m[1])
    else if ((m = text.match(/^(\d+)% increased ((?:Armour|Evasion(?: Rating)?|Energy Shield|, | and )+)$/)))
      for (const name of ['armour', 'evasion', 'energy shield'] as const) if (m[2].toLowerCase().includes(name)) out[name].increased += Number(m[1])
  }
  return out
}

const PROPERTIES: [string, LocalName][] = [
  ['Physical Damage', 'physical'],
  ['Attacks per Second', 'speed'],
  ['Critical Hit Chance', 'crit'],
  ['Armour', 'armour'],
  ['Evasion Rating', 'evasion'],
  ['Energy Shield', 'energy shield'],
  ['Spirit', 'spirit'],
  ['Block chance', 'block'],
  ['Chance to Block', 'block']
]

/**
 * The item's own numbers after its local mods changed, by property. The base's part is worked back
 * out of the number on the item, then built up again.
 */
function newProperties(item: ParsedItem, after: Pick<ParsedMod, 'text'>[]): Map<string, string> {
  const weapon = localMods(item.itemClass) === 'weapon'
  const was = localTotals(item.mods, weapon)
  const now = localTotals(after, weapon)
  const out = new Map<string, string>()
  const same = (a: Local, b: Local): boolean => a.low === b.low && a.high === b.high && a.increased === b.increased
  for (const [property, name] of PROPERTIES) {
    const text = item.properties[property]
    if (!text || same(was[name], now[name])) continue
    const decimals = name === 'speed' || name === 'crit' ? 100 : 1
    // Quality works on damage and defences; it stays as it is, so it cancels out except on flat parts.
    const quality = ['physical', 'armour', 'evasion', 'energy shield'].includes(name) ? 1 + (item.quality ?? 0) / 100 : 1
    const ends: ('low' | 'high')[] = ['low', 'high']
    let i = 0
    out.set(
      property,
      text.replace(/\d+(?:\.\d+)?/g, (n) => {
        const end = ends[Math.min(i++, 1)]
        const base = Number(n) / quality / (1 + was[name].increased / 100) - was[name][end]
        return String(Math.round((base + now[name][end]) * quality * (1 + now[name].increased / 100) * decimals) / decimals)
      })
    )
  }
  // Added damage of other kinds has no increase of its own on the weapon.
  if (weapon)
    for (const name of ['fire', 'cold', 'lightning', 'chaos'] as const) {
      const low = now[name].low - was[name].low
      const high = now[name].high - was[name].high
      if (!low && !high) continue
      const own = `${name[0].toUpperCase()}${name.slice(1)} Damage`
      const property = out.has(own) || item.properties[own] || name === 'chaos' || !item.properties['Elemental Damage'] ? own : 'Elemental Damage'
      const ranges = [...(out.get(property) ?? item.properties[property] ?? '').matchAll(/(\d+)-(\d+)/g)]
      const sum = (k: 1 | 2): number => ranges.reduce((s, r) => s + Number(r[k]), 0)
      out.set(property, `${Math.max(0, sum(1) + low)}-${Math.max(0, sum(2) + high)}`)
    }
  return out
}

const RUNE_LINE = (line: string): boolean => /\((rune|augment)\)$/.test(line.trim())

/** The item's text with these things in its sockets instead of what is in them now. */
function withRunes(text: string, item: ParsedItem, names: (string | null)[], augments: Augment[]): string {
  const added = addUp(names.slice(0, item.runeSockets).flatMap((n) => {
    const augment = n ? augments.find((a) => a.name === n) : undefined
    return (augment && augmentIn(augment, item)?.lines) ?? []
  }))
  const kept = item.mods.filter((m) => m.kind !== 'rune')
  const properties = newProperties(item, [...kept, ...added.map((line) => ({ text: line }))])

  const sections = text.replace(/\r/g, '').trimEnd().split(/^-{8}$\n?/m).map((s) => s.split('\n').filter((l) => l.trim()))
  let runeHeader = false
  const out = sections.map((lines) =>
    lines.filter((line) => {
      const header = parseAdvancedHeader(line.trim())
      if (header) runeHeader = header.kind === 'rune'
      const gone = RUNE_LINE(line) || runeHeader
      return !gone
    }).map((line) => {
      const name = line.match(/^([A-Z][A-Za-z ]+?): /)?.[1]
      const value = name ? properties.get(name) : undefined
      if (value === undefined) return line
      properties.delete(name!)
      return `${name}: ${value} (augmented)`
    })
  )
  // A kind of damage the weapon did not have gets a line above its attack speed.
  const speed = out.find((s) => s.some((l) => l.startsWith('Attacks per Second: ')))
  for (const [name, value] of properties) speed?.unshift(`${name}: ${value} (augmented)`)
  if (added.length) {
    const at = out.findIndex((s) => s.some((l) => l.startsWith('Item Level: ')))
    out.splice(at < 0 ? 1 : at + 1, 0, added.map((l) => `${l} (rune)`))
  }
  return `${out.filter((s) => s.length).map((s) => s.join('\n')).join('\n--------\n')}\n`
}

/** The item's text with a catalyst's quality instead of any it has now. */
function withCatalyst(text: string, item: ParsedItem, name: string, quality: number): string {
  const next = CATALYSTS[catalystKey(name)]
  if (!next) return text
  const before = Object.values(CATALYSTS).find((c) => c.quality === item.catalyst)
  const has = (tags: string[] | undefined, c?: { tags: string[] }): boolean => !!c && !!tags?.some((t) => c.tags.includes(t.toLowerCase()))
  const lines = text.replace(/\r/g, '').trimEnd().split('\n').map((line) => {
    const header = parseAdvancedHeader(line.trim())
    if (!header) return line
    const more = (header.increased ?? 0) - (has(header.tags, before) ? (item.quality ?? 0) : 0) + (has(header.tags, next) ? quality : 0)
    const plain = line.replace(/ — \d+% (Increased|Reduced)/i, '')
    return more ? plain.replace(/\s*\}\s*$/, ` — ${Math.abs(more)}% ${more > 0 ? 'Increased' : 'Reduced'} }`) : plain
  })
  const says = `Quality (${next.quality} Modifiers): +${quality}% (augmented)`
  const at = lines.findIndex((l) => /^Quality( \(|: )/.test(l))
  if (at >= 0) lines[at] = says
  else lines.splice(lines.findIndex((l) => /^-{8}$/.test(l.trim())) + 1, 0, says, '--------')
  return `${lines.join('\n')}\n`
}

/** The item's text as the game would write it after the change. */
export function applyTry(text: string, change: TryChange, augments: Augment[]): string {
  const item = parseItemText(text)
  if (!item || tryKind(item) !== change.kind) return text
  return change.kind === 'rune' ? withRunes(text, item, change.sockets, augments) : withCatalyst(text, item, change.name, Math.min(100, Math.max(1, Math.round(change.quality))))
}
