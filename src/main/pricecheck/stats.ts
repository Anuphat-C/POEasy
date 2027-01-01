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
  /** Other stats that say the same (the site has a few twice); a search takes any of them. */
  others: string[]
  /** Which of the line's numbers the value is made of, when some are part of the stat's own words. */
  at?: number[]
}

export type LocalMods = 'weapon' | 'armour' | null

/** Local on a weapon only: attack speed or accuracy on gloves is the player's own. */
const WEAPON_ONLY = /attack speed|accuracy/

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

/** The item's own modifiers, however it got them; not what comes with the base, runes or enchants. */
export const isRolled = (kind: string): boolean => ['explicit', 'fractured', 'desecrated', 'crafted'].includes(kind)

/** "+69 to maximum Life" and "# to maximum Life" both become "# to maximum life". */
export function template(text: string): string {
  return text
    .replace(/[+-]?\d+(?:\.\d+)?/g, '#')
    .replace(/\+#/g, '#')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

/**
 * The same line without the small differences between the game and the site: every word in the
 * singular ("2 Charm Slots", "# Charm Slot"; "Spells ... are", "Spell ... is") and "an additional
 * Arrow" as "# additional Arrow".
 */
const loose = (key: string): string =>
  key
    .replace(/\ban additional\b/g, '# additional')
    .replace(/boxes\b/g, 'box')
    .replace(/\bare\b/g, 'is')
    .replace(/([a-z]{3,})s\b/g, '$1')

/** Lines the site words in its own way, by the number of the stat they are. */
const ALIASES: Record<string, string> = {
  '#% chance to daze on hit': '3146310524',
  'small passive skills in radius also grant #% chance to daze on hit': '4258000627',
  '#% chance for attack hits to apply incision': '300723956',
  'small passive skills in radius also grant #% chance for attack hits to apply incision': '318092306',
  'always poison on hit with attacks': '3954735777',
  'always poison on hit with this weapon': '3885634897',
  'ambushing hits inflict corrupted blood equal to #% of damage': '2530234429',
  '#% increased spirit reservation efficiency': '53386210',
  '#% to amount of damage prevented by deflection': '3552135623',
  '#% of damage blocked is recouped as mana': '2875218423',
  'intimidate enemies in your presence on kill': '3645995347',
  'curse enemies with enfeeble on block': '3830953767'
}

/**
 * The same, for lines that say it in another way than the site, so that their numbers are not the
 * site's: these are searched as "has this mod", without a minimum.
 */
const WORDED_APART: Record<string, string> = {
  'empowered spells inflict corrupted blood on hit equal to #% of damage dealt': '1027907703',
  'critical hits with this weapon inflicts corrupted blood on hit equal to #% of damage dealt': '3731939127',
  'ambushing hits with this weapon inflict corrupted blood on hit equal to #% of damage dealt': '435806025',
  'ambushing hits with this weapon inflict bleeding': '1811733220',
  'hits with this weapon impale # times': '3386654651',
  'hits with this weapon impale frozen enemies # times': '2380815789',
  'no physical damage': '1509134228',
  'projectile attacks chain an additional time': '1028592286',
  'physical damage of enemies hitting you is unlucky': '2424163939',
  'lightning damage of enemies hitting you is unlucky': '4224965099',
  'lightning damage of enemies hitting you is unlucky during effect': '3246948616',
  'wind skills which can be boosted by elemental ground surfaces count as being boosted by shocked ground': '2626360934',
  'wind skills which can be boosted by elemental ground surfaces count as being boosted by ignited ground': '2626360934',
  'wind skills which can be boosted by elemental ground surfaces have: #% chance to count as being boosted by ignited ground, #% chance to count as being boosted by shocked ground, #% chance to count as being boosted by chilled ground':
    '1555892157',
  'magnitudes of curses you inflict are zero': '2939415499',
  'you can apply one fewer curse': '30642521',
  'aggravate bleeding on targets you critically hit with attacks': '2438634449',
  'gain an additional charge when you gain a charge': '1555237944',
  'inflict elemental exposure on hit, lowering total elemental resistances by #%': '533542952',
  'skill mana costs converted to life costs': '2480498143',
  'you can socket # additional copies of each lineage support gem, in different skills': '664024640',
  'you can only socket # emerald jewel in this item': '853326030',
  'trigger skills refund half of energy spent': '599320227',
  'current energy shield also grants elemental damage reduction': '2342939473',
  '#% of your current energy shield is added to your armour for determining your physical damage reduction from armour': '3322550838',
  '# seconds to base energy shield recharge delay': '4231559485',
  '# seconds to minion revival timer when you cast bunkerbuster': '153446468',
  'alternating every # seconds: take #% less damage from hits take #% less damage over time': '258955603',
  '#% chance to grant volatility on critical hit': '2931872063',
  'eat a soul when you hit a unique enemy, no more than once every # seconds': '2103621252',
  "has # to # fire damage, # to # per boss's face broken": '1955786041',
  '#% to maximum fire resistance per # red support gems socketed': '3810671395',
  '#% to maximum cold resistance per # blue support gems socketed': '3481131474',
  '#% to maximum lightning resistance per # green support gems socketed': '4155166839',
  'cursed enemies killed by you, or by allies in your presence, have a #% chance to explode, dealing a quarter of their maximum life as chaos damage': '939568070',
  'every # seconds, gain a verisium infusion': '3326854490'
}

/**
 * Which numbers of a line its stat is searched by. The 8 in "+1 to maximum Life per 8 Armour" belongs to
 * the stat's name, "# to maximum Life per 8 Armour", so only the 1 counts. Null when the stat has other
 * fixed numbers ("per 10 Armour"), undefined when it is worded too differently to tell.
 */
function searchedNumbers(statText: string, values: number[]): number[] | null | undefined {
  const own = statText.match(/#|\d+(?:\.\d+)?/g) ?? []
  if (own.length !== values.length || !own.some((n) => n !== '#')) return undefined
  if (own.some((n, i) => n !== '#' && Number(n) !== Math.abs(values[i]))) return null
  return own.flatMap((n, i) => (n === '#' ? [i] : []))
}
const average = (values: number[]): number | null => (values.length ? Math.round((values.reduce((a, b) => a + b, 0) / values.length) * 100) / 100 : null)

/** The variant of relics, whose mods are a list of their own. */
const RELIC = 'relic'

/** The most lines one trade stat has. */
const MAX_LINES = 5

export class StatIndex {
  /** category → template → stats */
  private readonly byCategory = new Map<string, Map<string, TradeStat[]>>()
  /** category → loose template → its templates, for lines worded a little differently */
  private readonly looseKeys = new Map<string, Map<string, string[]>>()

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
      const byLoose = new Map<string, string[]>()
      for (const key of map.keys()) byLoose.set(loose(key), [...(byLoose.get(loose(key)) ?? []), key])
      this.looseKeys.set(g.id, byLoose)
    }
  }

  /** Whether the trade site knows this stat id (pseudo totals are checked before they are offered). */
  has(id: string): boolean {
    const group = id.slice(0, id.indexOf('.'))
    for (const list of this.byCategory.get(group)?.values() ?? []) if (list.some((s) => s.id === id)) return true
    return false
  }

  /** Every choice of a stat that is picked from a list: "explicit.stat_1|14" gives |1, |2, ... */
  optionsOf(id: string): string[] {
    const prefix = id.slice(0, id.indexOf('|') + 1)
    const group = this.byCategory.get(id.slice(0, id.indexOf('.')))
    return [...(group?.values() ?? [])].flat().flatMap((s) => (prefix && s.id.startsWith(prefix) ? [s.id] : []))
  }

  /** Every stat of one kind as the trade site writes it. */
  textsOf(type: string): string[] {
    return [...(this.byCategory.get(type)?.values() ?? [])].flat().map((s) => s.text)
  }

  get size(): number {
    let n = 0
    for (const m of this.byCategory.values()) n += m.size
    return n
  }

  /**
   * Finds the trade stat of every mod line. Some mods take several lines in the game's text and are
   * one stat on the trade site, so the longest run of lines that is a stat wins.
   */
  matchAll(mods: ParsedMod[], local: LocalMods, variant = ''): { mod: ParsedMod; line: number; match: StatMatch | null }[] {
    const out: { mod: ParsedMod; line: number; match: StatMatch | null }[] = []
    for (let i = 0; i < mods.length; i++) {
      let mod = mods[i]
      let match: StatMatch | null = null
      let taken = 1
      for (let n = Math.min(MAX_LINES, mods.length - i); n > 1 && !match; n--) {
        const run = mods.slice(i, i + n)
        if (run.some((m) => m.kind !== mod.kind)) continue
        const joined: ParsedMod = { ...mod, text: run.map((m) => m.text).join(' '), values: run.flatMap((m) => m.values) }
        if (run.some((m) => m.ranges)) joined.ranges = run.flatMap((m) => m.ranges ?? m.values.map((v): [number, number] => [v, v]))
        if (run.some((m) => m.choice)) joined.choice = true
        match = this.match(joined, local, variant)
        if (match) {
          mod = joined
          taken = n
        }
      }
      out.push({ mod, line: i, match: match ?? this.match(mod, local, variant) })
      i += taken - 1
    }
    return out
  }

  /**
   * Finds the trade stat for a mod line. `local` prefers the "(Local)" variants that weapons and
   * armour use for their own defences and damage, `variant` the ones for a kind of item, such as
   * "(Jewel)". Granted skills have a list of their own.
   *
   * Fractured, desecrated and crafted mods are searched as plain explicit ones: the site then finds
   * the mod whichever way an item got it, while its own "fractured" and "desecrated" stats find only
   * items that got it that same way, often none.
   *
   * Every mod of a relic is in the "sanctum" list, also those that read like a mod of other gear:
   * the plain "increased Movement Speed" finds no relic at all.
   */
  match(mod: Pick<ParsedMod, 'text' | 'kind' | 'values'>, local: LocalMods, variant = ''): StatMatch | null {
    if (variant === RELIC) return this.matchIn('sanctum', mod, null, '')
    if (isRolled(mod.kind)) {
      const plain = this.matchIn(CATEGORY.explicit, mod, local, variant)
      if (plain) return plain
    }
    const own = this.matchIn(CATEGORY[mod.kind], mod, local, variant)
    if (own) {
      // A few are worded differently among the explicit ones, under the same number.
      const id = own.stat.id.replace(/^[a-z]+\./, 'explicit.')
      return isRolled(mod.kind) && this.has(id) ? { ...own, stat: { ...own.stat, id, type: 'explicit' } } : own
    }
    return /^grants skill:/i.test(mod.text) ? this.matchIn('skill', mod, null, '') : null
  }

  private matchIn(category: string, mod: Pick<ParsedMod, 'text' | 'values'>, local: LocalMods, variant: string): StatMatch | null {
    const map = this.byCategory.get(category)
    if (!map) return null
    const key = template(mod.text)
    const vals = mod.values
    const value = average(vals)

    const endings = (k: string): string[] => [...(local === 'weapon' || (local && !WEAPON_ONLY.test(k)) ? [' (local)'] : []), ...(variant ? [` (${variant})`] : []), '', ' (global)']
    const pick = (k: string): TradeStat[] | null => {
      for (const n of endings(k)) {
        const list = map.get(k + n)
        if (list?.length) return list
      }
      return null
    }
    const found = (all: TradeStat[], v: number | null): StatMatch => {
      const right = all.filter((s) => searchedNumbers(s.text, vals) !== null)
      const list = right.length ? right : all
      const at = v === null ? undefined : searchedNumbers(list[0].text, vals)
      const own = at && average(at.map((i) => vals[i]))
      // "reduced" searched as "increased" has the sign turned around.
      const turned = !!value && v === -value
      return {
        stat: list[0],
        value: own === undefined ? v : own !== null && turned ? -own : own,
        others: [...new Set(list.map((s) => s.id))].filter((id) => id !== list[0].id),
        ...(at ? { at } : {})
      }
    }
    // Tablets have two stats for "Map contains 2 additional Azmeri Spirits" (and for Strongboxes): a
    // plain one, and one that only Overseer Tablets carry. The words do not tell which, so take both.
    const near = this.looseKeys.get(category)?.get(loose(key)) ?? []
    const same = near.length > 1 ? near.flatMap((k) => map.get(k) ?? []) : []
    // "an additional Arrow" is one.
    const one = /\ban additional\b/.test(key) ? 1 : null

    const direct = pick(key)
    if (direct) return found([...direct, ...(same.includes(direct[0]) ? same : [])], value ?? (same.length ? one : null))

    // The trade site lists most "reduced"/"less"/"slower" stats under their "increased"/"more"/
    // "faster" form with a negative value.
    const flips: [RegExp, string][] = [
      [/\breduced\b/, 'increased'],
      [/\bincreased\b/, 'reduced'],
      [/\bless\b/, 'more'],
      [/\bmore\b/, 'less'],
      [/\bslower\b/, 'faster'],
      [/\bfaster\b/, 'slower'],
      [/\bfewer\b/, 'additional'],
      [/^lose\b/, 'gain'],
      [/^lose\b/, 'recover']
    ]
    for (const [from, to] of flips) {
      if (!from.test(key)) continue
      const flipped = pick(key.replace(from, to))
      if (flipped) return found(flipped, value === null ? null : -value)
    }

    // "+2 Charm Slots" is "# Charm Slot (Global)": another number and an ending as well.
    const close = near[0] ?? endings(key).flatMap((n) => this.looseKeys.get(category)?.get(loose(key) + n) ?? [])[0]
    const list = close ? pick(close) : null
    if (list) return found([...list, ...same], value ?? one)

    const number = ALIASES[key] ?? WORDED_APART[key]
    const id = number && `${category}.stat_${number}`
    if (id) for (const l of map.values()) for (const stat of l) if (stat.id === id) return found([stat], ALIASES[key] ? value : null)
    return null
  }
}

/** The kind of item in the names of trade stats that differ by it, e.g. "... on Kill (Jewel)". */
export function statVariant(itemClass: string): string {
  if (/jewel/i.test(itemClass) && !/jewellery/i.test(itemClass)) return 'jewel'
  if (/charm/i.test(itemClass)) return 'charm'
  if (/flask/i.test(itemClass)) return 'flask'
  if (/tablet/i.test(itemClass)) return 'tablets'
  if (/^relics?$/i.test(itemClass.trim())) return RELIC
  return ''
}

/** Whether an item class has mods that work on the item's own numbers: a weapon's, or an armour piece's. */
export function localMods(itemClass: string, category: string | null = null): LocalMods {
  if (/armour|helmet|glove|boot|shield|targe|bucklers?|foci|focus/i.test(itemClass)) return 'armour'
  if (/sword|axe|mace|dagger|claw|spear|flail|quarterstav|staff|staves|bow|crossbow|wand|sceptre|talisman|traps?$/i.test(itemClass)) return 'weapon'
  // A class newer than this list, by where the trade site puts it. A quiver's mods are the player's own.
  if (category === 'armour.quiver') return null
  return category?.startsWith('armour.') ? 'armour' : category?.startsWith('weapon.') ? 'weapon' : null
}
