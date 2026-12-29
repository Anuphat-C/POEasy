import type { SellerItem, SellerMod } from '@shared/sellerItem'

/** How the game marks where a line comes from. Plain mods have no mark. */
const MARKED: Partial<Record<SellerMod['kind'], string>> = {
  enchant: 'enchant',
  rune: 'rune',
  implicit: 'implicit',
  fractured: 'fractured',
  desecrated: 'desecrated',
  crafted: 'crafted'
}

/**
 * A seller's item written the way the game copies one, so Path of Building can put it on. Null for
 * one nobody can judge: unidentified items do not say what they do.
 */
export function sellerText(item: SellerItem, itemClass: string): string | null {
  if (item.marks.includes('Unidentified')) return null
  const lines = (m: SellerMod): string[] => {
    const mark = MARKED[m.kind]
    const granted = /^Grants Skill/i.test(m.text)
    const text = m.text.split('\n').map((l) => l.trim() + (mark && !granted ? ` (${mark})` : ''))
    return Array.from({ length: m.copies ?? 1 }, () => text).flat()
  }
  const of = (...kinds: SellerMod['kind'][]): string[] => item.mods.filter((m) => kinds.includes(m.kind)).flatMap(lines)
  const sockets = item.numbers.find((n) => n.id === 'rune_sockets')?.value ?? 0
  const twoNames = item.title !== item.baseType && (item.rarity === 'Rare' || item.rarity === 'Unique')
  return [
    [`Item Class: ${itemClass}`, `Rarity: ${item.rarity}`, item.title, ...(twoNames ? [item.baseType] : [])],
    item.look.properties.filter((p) => p.mode === 0 && p.values.length).map((p) => `${p.name}: ${p.values.map((v) => v.text).join(', ')}`),
    sockets ? [`Sockets: ${Array(sockets).fill('S').join(' ')}`] : [],
    item.itemLevel ? [`Item Level: ${item.itemLevel}`] : [],
    of('enchant'),
    of('rune'),
    of('implicit'),
    of('explicit', 'fractured', 'desecrated', 'crafted'),
    item.marks.filter((m) => m === 'Corrupted' || m === 'Mirrored')
  ]
    .filter((section) => section.length)
    .map((section) => section.join('\n'))
    .join('\n--------\n')
}
