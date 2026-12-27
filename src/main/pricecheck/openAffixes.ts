import type { ParsedItem } from '@shared/item'

/** Prefixes and suffixes an item can have, each. */
function limits(item: ParsedItem): { prefix: number; suffix: number } | null {
  const most = item.rarity === 'Magic' ? 1 : item.rarity === 'Rare' ? (/^jewels?$/i.test(item.itemClass) ? 2 : 3) : 0
  if (!most) return null
  // A few bases have another number: "+1 Suffix Modifier allowed", "-1 Prefix Modifier allowed".
  const extra = (affix: string): number =>
    item.mods.reduce((sum, m) => sum + Number(m.text.match(new RegExp(`^([+-]\\d+) ${affix} Modifiers? allowed$`, 'i'))?.[1] ?? 0), 0)
  return { prefix: Math.max(0, most + extra('Prefix')), suffix: Math.max(0, most + extra('Suffix')) }
}

/**
 * How many prefixes and suffixes still fit on the item, or null when that cannot be told: the copied
 * text names no affixes, or nothing can be added any more.
 */
export function openAffixes(item: ParsedItem): { prefix: number; suffix: number } | null {
  if (!item.identified || item.corrupted || item.mirrored || item.sanctified) return null
  const most = limits(item)
  const affixes = item.mods.filter((m) => m.affix && m.mod !== undefined)
  if (!most || !affixes.length) return null
  // One modifier can have several lines, so its headers are counted, not its lines.
  const used = (affix: 'prefix' | 'suffix'): number => new Set(affixes.filter((m) => m.affix === affix).map((m) => m.mod)).size
  return { prefix: Math.max(0, most.prefix - used('prefix')), suffix: Math.max(0, most.suffix - used('suffix')) }
}
