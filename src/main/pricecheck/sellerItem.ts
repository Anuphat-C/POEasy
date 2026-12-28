import type { ModKind, ParsedItem, ParsedMod, Rarity } from '@shared/item'
import type { GameLine, GameLook, SellerItem, SellerMod } from '@shared/sellerItem'
import { equipmentStats } from './itemStats'
import { pseudoTotals } from './pseudo'

interface RawProperty {
  name?: string
  values?: [string, number][]
  displayMode?: number
}
interface RawMod {
  description?: string
  domain?: string
  /** "stat.explicit.stat_1509134228" */
  hash?: string
  flags?: Record<string, boolean>
  mods?: { tier?: string }[]
}
/** An item as the trade site sends it with a listing. */
export interface RawItem {
  name?: string
  typeLine?: string
  baseType?: string
  rarity?: string
  frameTypeId?: string
  ilvl?: number
  stackSize?: number
  identified?: boolean
  corrupted?: boolean
  mirrored?: boolean
  duplicated?: boolean
  sanctified?: boolean
  sockets?: unknown[]
  gemSockets?: unknown[]
  properties?: RawProperty[]
  grantedSkills?: RawProperty[]
  enchantMods?: (RawMod | string)[]
  runeMods?: (RawMod | string)[]
  implicitMods?: (RawMod | string)[]
  explicitMods?: (RawMod | string)[]
  requirements?: RawProperty[]
  utilityMods?: (RawMod | string)[]
  flavourText?: string[]
  secDescrText?: string
  gemSkill?: string
  gemTabs?: { pages?: { skillName?: string; properties?: RawProperty[]; stats?: string[] }[] }[]
}

/** The site marks words it explains: "[Critical|Critical Hit] Chance" reads "Critical Hit Chance". */
export const plainWords = (text: string): string => text.replace(/\[(?:[^\]|]*\|)?([^\]]*)\]/g, '$1').replace(/\r/g, '').trim()

const NUMBER = /[+-]?\d+(?:\.\d+)?/g
const list = <T>(v: T[] | undefined): T[] => (Array.isArray(v) ? v : [])
const joined = (p: RawProperty): string => list(p.values).map((v) => plainWords(String(v?.[0] ?? ''))).join(', ')

function kindOf(mod: RawMod, section: ModKind): ModKind {
  if (section !== 'explicit') return section
  for (const k of ['fractured', 'desecrated', 'crafted'] as const) if (mod.flags?.[k] || mod.domain === k) return k
  return 'explicit'
}

function readMods(raw: RawItem): SellerMod[] {
  const out: SellerMod[] = []
  const add = (mods: (RawMod | string)[] | undefined, section: ModKind): void => {
    const seen = new Map<string, SellerMod>()
    for (const m of list(mods)) {
      const mod: RawMod = typeof m === 'string' ? { description: m } : m
      if (!mod?.description) continue
      const text = plainWords(mod.description)
      const kind = kindOf(mod, section)
      // A Mageblood lists a repeated Legacy once for each time it has it.
      const same = seen.get(`${kind}:${text}`)
      if (same) {
        same.copies = (same.copies ?? 1) + 1
        continue
      }
      const tiers = list(mod.mods).flatMap((t) => (/^[PS]\d+$/.test(t.tier ?? '') ? [t.tier!] : []))
      const read: SellerMod = { text, kind, stat: mod.hash?.split('.').at(-1) ?? null, ...(tiers.length ? { tiers } : {}) }
      seen.set(`${kind}:${text}`, read)
      out.push(read)
    }
  }
  add(raw.enchantMods, 'enchant')
  add(raw.runeMods, 'rune')
  for (const s of list(raw.grantedSkills)) out.push({ text: `${plainWords(s.name ?? 'Grants Skill')}: ${joined(s)}`, kind: 'implicit', stat: null })
  add(raw.implicitMods, 'implicit')
  add(raw.explicitMods, 'explicit')
  return out
}

const lineOf = (p: RawProperty): GameLine => ({
  name: plainWords(p.name ?? ''),
  mode: p.displayMode ?? 0,
  values: list(p.values).map((v) => ({ text: plainWords(String(v?.[0] ?? '')), type: Number(v?.[1]) || 0 }))
})

function lookOf(raw: RawItem): GameLook {
  const pages = list(raw.gemTabs).flatMap((t) => list(t.pages))
  return {
    properties: list(raw.properties).map(lineOf),
    requires: list(raw.requirements).map(lineOf),
    effects: list(raw.utilityMods).map((m) => plainWords(typeof m === 'string' ? m : (m?.description ?? ''))).filter(Boolean),
    description: raw.secDescrText ? plainWords(raw.secDescrText) : null,
    pages: pages.map((p) => ({
      // With one form there is nothing to tell apart.
      name: pages.length > 1 ? plainWords(p.skillName ?? '') : '',
      properties: list(p.properties).map(lineOf),
      stats: list(p.stats).map(plainWords)
    })),
    flavour: list(raw.flavourText).map(plainWords),
    skillIcon: raw.gemSkill?.startsWith('https://web.poecdn.com/') ? raw.gemSkill : null
  }
}

const RARITIES: Rarity[] = ['Normal', 'Magic', 'Rare', 'Unique', 'Currency', 'Gem']

/** What the player sees of a seller's item, or null for things that are all alike, such as currency. */
export function readSellerItem(raw: RawItem | undefined): SellerItem | null {
  try {
    return read(raw)
  } catch {
    // The price matters more than the item: a form POEasy does not know only costs the card.
    return null
  }
}

function read(raw: RawItem | undefined): SellerItem | null {
  if (!raw?.typeLine) return null
  const written = raw.rarity ?? raw.frameTypeId
  const rarity = RARITIES.find((r) => r === written) ?? 'Other'
  if (rarity === 'Currency' || rarity === 'Other') return null

  const typeLine = plainWords(raw.typeLine)
  const baseType = plainWords(raw.baseType ?? raw.typeLine)
  const properties = Object.fromEntries(list(raw.properties).map((p) => [plainWords(p.name ?? ''), joined(p)]))
  const digits = (text: string | undefined): number | null => (text?.match(/\d+/) ? Number(text.match(/\d+/)![0]) : null)
  const mods = readMods(raw)
  const parsed: ParsedItem = {
    itemClass: /^waystone\b/i.test(baseType) ? 'Waystones' : '',
    rarity,
    name: plainWords(raw.name ?? ''),
    typeLine: baseType,
    itemLevel: raw.ilvl || null,
    quality: digits(properties.Quality),
    stackSize: raw.stackSize ?? null,
    gemLevel: rarity === 'Gem' ? digits(properties.Level) : null,
    runeSockets: rarity === 'Gem' ? 0 : list(raw.sockets).length,
    gemSockets: list(raw.gemSockets).length,
    corrupted: !!raw.corrupted,
    identified: raw.identified !== false,
    properties,
    mods: mods.map((m): ParsedMod => ({ text: m.text, kind: m.kind as ModKind, values: (m.text.match(NUMBER) ?? []).map(Number) })),
    other: []
  }
  const totals = rarity === 'Unique' ? [] : pseudoTotals(parsed.mods).map((p): SellerMod => ({ text: p.text, kind: 'pseudo', stat: p.id.split('.').at(-1)! }))

  return {
    title: parsed.name || typeLine,
    baseType,
    rarity,
    itemLevel: parsed.itemLevel,
    // A gem's quality is one of its numbers.
    quality: rarity === 'Gem' ? null : parsed.quality,
    marks: [
      ...(parsed.identified ? [] : ['Unidentified']),
      ...(raw.corrupted ? ['Corrupted'] : []),
      ...(raw.mirrored || raw.duplicated ? ['Mirrored'] : []),
      ...(raw.sanctified ? ['Sanctified'] : [])
    ],
    numbers: equipmentStats(parsed).map(({ id, label, value }) => ({ id, label, value })),
    mods: [...totals, ...mods],
    look: lookOf(raw)
  }
}
