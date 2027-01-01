import type { ModKind, ParsedItem, ParsedMod, Rarity } from '@shared/item'

const SEPARATOR = /^-{8}$/
const TAGS: Record<string, ModKind> = {
  implicit: 'implicit',
  rune: 'rune',
  augment: 'rune',
  enchant: 'enchant',
  // The game's own word for one in detailed descriptions.
  enhancement: 'enchant',
  desecrated: 'desecrated',
  fractured: 'fractured',
  crafted: 'crafted'
}
const FLAG_LINES = new Set([
  'Corrupted',
  'Mirrored',
  'Sanctified',
  'Split',
  'Unmodifiable',
  'Fractured Item',
  'Twice Corrupted'
])
/** "Unidentified", or "Unidentified (Tier 3)" on drops that are likely to be better. */
const UNIDENTIFIED = /^Unidentified(\s*\(Tier \d+\))?$/
/** Lines that start a property section ("Armour: 612", "Requires: Level 33"). */
const PROPERTY = /^([A-Z][A-Za-z' ]{1,40}?(?: \([A-Z][A-Za-z' ]+\))?): (.+)$/
/** What a flask or charm does and its charges, written between its properties: "Lasts 3.40 (augmented) Seconds". */
const CHARGES = /^(Consumes [\d.]+ .*Charges on use|Currently has [\d.]+ .*Charges?)$/
/** The quality a catalyst gives: "Quality (Life Modifiers): +20%". */
const CATALYST_QUALITY = /^Quality \((.+?) Modifiers\)$/
const NUMBER = /[+-]?\d+(?:\.\d+)?/g

function parseRarity(value: string): Rarity {
  const known: Rarity[] = ['Normal', 'Magic', 'Rare', 'Unique', 'Currency', 'Gem']
  return known.find((r) => r === value) ?? 'Other'
}

function firstNumber(text: string | undefined): number | null {
  const m = text?.match(/-?\d+(?:\.\d+)?/)
  return m ? Number(m[0]) : null
}

/**
 * Removes the roll ranges advanced descriptions add after each number, e.g.
 * "+69(60-79) to maximum Life" becomes "+69 to maximum Life". Rolls that are a word have their
 * choices there instead: "Legacy of Topaz(...)" becomes "Legacy of Topaz". A mod that corrupting pushed
 * off its only roll has that one there: "Gain 9(12)% of Damage".
 */
function stripRanges(line: string): string {
  return line.replace(/(\d)\(-?\d+(?:\.\d+)?(?:--?\d+(?:\.\d+)?)?\)/g, '$1').replace(/([a-z])\([^()]*\)/gi, '$1')
}

/** The lowest and highest roll of every number on a line, or undefined when it says none. */
function rollRanges(line: string): [number, number][] | undefined {
  let any = false
  const out = [...line.matchAll(/([+-]?\d+(?:\.\d+)?)(?:\((-?\d+(?:\.\d+)?)(?:-(-?\d+(?:\.\d+)?))?\))?/g)].map((m): [number, number] => {
    if (m[2] === undefined) return [Number(m[1]), Number(m[1])]
    any = true
    const [a, b] = [Number(m[2]), Number(m[3] ?? m[2])]
    return [Math.min(a, b), Math.max(a, b)]
  })
  return any ? out : undefined
}

export function modValues(text: string): number[] {
  return (text.match(NUMBER) ?? []).map(Number)
}

/** What an advanced description says about the lines under it. */
type ModHeader = Pick<ParsedMod, 'affix' | 'tier' | 'kind' | 'headed' | 'mod' | 'tags' | 'increased'>

/**
 * A number with `percent` more, cut off the way the game does: whole numbers stay whole, others keep
 * their two decimals.
 */
function scaled(value: number, percent: number, whole = Number.isInteger(value)): number {
  const unit = whole ? 1 : 100
  // The tiny extra keeps 1.1 * 100 from being cut to 109.
  return Math.trunc(value * unit * (1 + percent / 100) + Math.sign(value) * 1e-6) / unit
}
const scaledText = (line: string, percent: number): string =>
  line.replace(/([+-]?)(\d+(?:\.\d+)?)/g, (_m, sign: string, n: string) => sign + scaled(Number(n), percent))

/** Parses one mod line; returns null for lines that are clearly not mods. */
function parseModLine(raw: string, header: ModHeader | null): ParsedMod | null {
  let line = stripRanges(raw.trim()).replace(/ — Unscalable Value\b/, '')
  let kind: ModKind = header?.kind ?? 'explicit'
  const tag = line.match(/\s\((implicit|rune|augment|enchant|desecrated|fractured|crafted)\)$/)
  if (tag) {
    kind = TAGS[tag[1]]
    line = line.slice(0, tag.index).trim()
  }
  // Reminder text ("(Maximum Resistances cannot be raised above 90%)") explains the mod above it.
  if (!line || /^\(.*\)$/.test(line)) return null
  // A skill the base grants stands on its own, without a tag.
  if (!tag && !header && line.startsWith('Grants Skill:')) kind = 'implicit'
  let ranges = rollRanges(raw)
  const rolled = modValues(line)
  // The game writes a mod's own roll here, and what a catalyst adds only in the header above it.
  if (header?.increased && !/ — Unscalable Value\b/.test(raw)) {
    line = scaledText(line, header.increased)
    // "2.7(2.1-3)" can roll 2.9 too, so its ends are no whole numbers either.
    ranges = ranges?.map(([a, b], i) => {
      const whole = [a, b, rolled[i]].every(Number.isInteger)
      return [scaled(a, header.increased!, whole), scaled(b, header.increased!, whole)]
    })
  }
  return {
    text: line,
    values: modValues(line),
    ...(ranges ? { ranges } : {}),
    ...(/[a-z]\([^()]+\)/i.test(raw) ? { choice: true } : {}),
    ...(header ?? {}),
    kind
  }
}

/**
 * Header lines of advanced descriptions: { Prefix Modifier "Stout" (Tier: 4) — Life } or
 * { Implicit Modifier — Charm }. The lines under them carry no "(implicit)" tag of their own, so
 * the header is the only place that says what they are.
 */
export function parseAdvancedHeader(line: string): ModHeader | null {
  if (!line.startsWith('{')) return null
  // Only the words before the name: a mod called "Crafted" must not count.
  const words = line.slice(1).split(/["(—}]/)[0]
  const word = words.match(/\b(Implicit|Rune|Augment|Enchant|Enhancement|Desecrated|Fractured|Crafted)/i)
  const affix = /Prefix/.test(line) ? 'prefix' : /Suffix/.test(line) ? 'suffix' : undefined
  const tier = line.match(/Tier: (\d+)/)
  // After the name: "— Elemental, Fire, Resistance — 20% Increased".
  const notes = line.replace(/\}\s*$/, '').split(' — ').slice(1)
  const more = notes.flatMap((n) => n.match(/^(\d+)% (Increased|Reduced)/i) ?? [])
  const tags = notes.filter((n) => !/\d/.test(n)).flatMap((n) => n.split(',').map((t) => t.trim()).filter(Boolean))
  return {
    affix,
    tier: tier ? Number(tier[1]) : undefined,
    kind: word ? TAGS[word[1].toLowerCase()] : 'explicit',
    headed: true,
    ...(tags.length ? { tags } : {}),
    ...(more.length ? { increased: Number(more[1]) * (/reduced/i.test(more[2]) ? -1 : 1) } : {})
  }
}

function readProperties(section: string[], into: Record<string, string>): void {
  for (const l of section) {
    const m = l.match(PROPERTY)
    if (m) into[m[1]] = m[2].replace(/\s*\((augmented|unmet)\)$/, '')
  }
}

export function parseItemText(text: string): ParsedItem | null {
  // Gem text can hold invisible zero-width spaces where the game draws icons.
  const lines = text.replace(/[\r\u200b]/g, '').split('\n')
  const sections: string[][] = [[]]
  for (const line of lines) {
    if (SEPARATOR.test(line.trim())) sections.push([])
    else if (line.trim()) sections[sections.length - 1].push(line.trim())
  }
  const header = sections.shift() ?? []
  // On an item the character cannot wear, the game puts this and a line of its own before the name.
  const warning = header.findIndex((l) => /^You cannot use this item\b/.test(l))
  if (warning >= 0) header.splice(warning, 1, ...(sections.shift() ?? []))
  const classLine = header.find((l) => l.startsWith('Item Class: '))
  const rarityLine = header.find((l) => l.startsWith('Rarity: '))
  if (!rarityLine) return null

  const rarity = parseRarity(rarityLine.slice('Rarity: '.length))
  // The game leaves the class out for meta gems (Cast on Critical).
  if (!classLine && rarity !== 'Gem') return null
  const names = header.filter((l) => l !== classLine && l !== rarityLine)
  const item: ParsedItem = {
    itemClass: classLine ? classLine.slice('Item Class: '.length) : 'Skill Gems',
    rarity,
    name: names.length > 1 ? names[0] : '',
    typeLine: names.length > 1 ? names[names.length - 1] : (names[0] ?? ''),
    itemLevel: null,
    quality: null,
    stackSize: null,
    gemLevel: null,
    runeSockets: 0,
    gemSockets: 0,
    corrupted: false,
    identified: true,
    properties: {},
    mods: [],
    other: []
  }

  const isPropertySection = (s: string[]): boolean =>
    !s.some((l) => l.startsWith('Grants Skill:')) &&
    s.every((l) => PROPERTY.test(l) || /^(Requires|Requirements)/.test(l) || l.endsWith('(augmented)')) &&
    s.some((l) => PROPERTY.test(l))

  let modCount = 0
  /** The game marks every mod here, so what it does not mark is lore ("- Serle, c. 399 BIC"). */
  const marked = rarity === 'Unique' && sections.some((s) => s.some((l) => /^\{ .*Modifier/.test(l)))
  /** Sections under the item level that did not look like mods: a unique's lore, or mods without numbers. */
  const wordy: { section: string[]; parsed: ParsedMod[] }[] = []
  for (const [index, section] of sections.entries()) {
    if (section.every((l) => FLAG_LINES.has(l) || UNIDENTIFIED.test(l))) {
      for (const l of section) {
        if (l === 'Corrupted' || l === 'Twice Corrupted') item.corrupted = true
        if (l === 'Mirrored') item.mirrored = true
        if (l === 'Sanctified') item.sanctified = true
        if (UNIDENTIFIED.test(l)) item.identified = false
      }
      continue
    }

    // A gem has no mods: its numbers sit under its tags, and the rest says what the skill does.
    if (rarity === 'Gem') {
      if (index === 0 || section[0]?.startsWith('Sockets: ')) readProperties(section, item.properties)
      else item.other.push(...section)
      continue
    }

    // "Your speed is unaffected by Slows" here is what the charm does anyway, not a mod to search.
    if (section.some((l) => CHARGES.test(l))) {
      readProperties(section, item.properties)
      item.other.push(...section.filter((l) => !PROPERTY.test(l)))
      continue
    }

    if (isPropertySection(section)) {
      readProperties(section, item.properties)
      continue
    }

    // Unique flavour text and usage hints have no numbers and are not tagged; keep them aside.
    let header: ModHeader | null = null
    const parsed: ParsedMod[] = []
    for (const l of section) {
      const head = parseAdvancedHeader(l)
      if (head) {
        header = { ...head, mod: modCount++ }
        continue
      }
      // One mod can have several lines: the header counts until the next one.
      const mod = parseModLine(l, header)
      if (mod) parsed.push(mod)
    }
    const hasNumbersOrTags = parsed.some((m) => (m.values.length > 0 && (!marked || m.headed)) || m.kind !== 'explicit')
    // A unique's lore section has no numbers; its real mods sit in a section that has some, or the
    // detailed description says they are mods ("Grants Lesser Vitae Affinity").
    const looksLikeMods = hasNumbersOrTags || parsed.some((m) => m.headed) || (rarity !== 'Unique' && isModSection(section))
    if (looksLikeMods) item.mods.push(...parsed)
    else {
      item.other.push(...section)
      if (rarity === 'Unique' && item.properties['Item Level']) wordy.push({ section, parsed })
    }
  }
  // No unique is without mods. Copied without details, the ones of Split Personality and a few others
  // have neither numbers nor marks; they stand above the lore.
  if (wordy.length && item.identified && !item.mods.some((m) => m.kind === 'explicit')) {
    item.mods.push(...wordy[0].parsed)
    item.other = item.other.filter((l) => !wordy[0].section.includes(l))
  }

  const p = item.properties
  item.itemLevel = firstNumber(p['Item Level'])
  item.quality = firstNumber(p['Quality'])
  for (const [name, value] of Object.entries(p)) {
    const catalyst = name.match(CATALYST_QUALITY)
    if (!catalyst) continue
    item.quality = firstNumber(value)
    item.catalyst = catalyst[1]
  }
  item.stackSize = firstNumber(p['Stack Size'])
  item.gemLevel = rarity === 'Gem' ? firstNumber(p['Level']) : null
  item.runeSockets = p['Sockets'] ? (p['Sockets'].match(/S/g) ?? []).length : 0
  item.gemSockets = rarity === 'Gem' ? (p['Sockets']?.match(/[A-Z]/g) ?? []).length : 0
  return item
}

/** Mod sections without numbers still exist ("Dazes on Hit"); usage hints start with a verb phrase. */
function isModSection(section: string[]): boolean {
  return !section.some((l) => /^(Right click|Place into|Travel to|Can be used|Shift click|Used automatically)/i.test(l))
}
