/**
 * Changing an item by hand: put a mod from the pool on it, take one off, set its numbers, or mark
 * it fractured, crafted or Desecrated. Chance and currency play no part; the only rules kept are
 * what an item can hold: three prefixes and three suffixes, one mod of a kind, the item level.
 */
import { type Bench, type Check, type CraftItem, type PoolMod, type RolledMod, type Rng, limitsOf, modOf, rangesOf, rollValues, slotType } from './craft'

export type ModFlag = 'fractured' | 'crafted' | 'desecrated'

const familyAt = (bench: Bench, item: CraftItem, mod: PoolMod): number => item.mods.findIndex((r) => modOf(bench, r)?.family === mod.family)

const fromBones = (mod: PoolMod): boolean => mod.pool === 'desecrated' || mod.pool === 'otherworldly'

/** Whether the mod can be put on the item. Another tier of a mod already there takes its place. */
export function canAddByHand(bench: Bench, item: CraftItem, mod: PoolMod): Check {
  const no = (reason: string): Check => ({ ok: false, reason })
  if (mod.level > item.itemLevel) return no(`Needs item level ${mod.level}; this item is ${item.itemLevel}.`)
  if (mod.type === 'Corrupted') return { ok: true }
  const swap = familyAt(bench, item, mod)
  const others = item.mods.filter((_, i) => i !== swap)
  if (others.some((r) => modOf(bench, r)?.group === mod.group)) return no('The item already has a mod of this kind.')
  const limit = limitsOf(item, 'rare')[mod.type]
  if (others.filter((r) => slotType(bench, r) === mod.type).length >= limit)
    return no(`All ${limit === 4 ? 'four' : 'three'} ${mod.type.toLowerCase()}es are taken. Remove one first.`)
  if (fromBones(mod) && others.some((r) => r.desecrated || r.unrevealed)) return no('The item already has a Desecrated mod.')
  return { ok: true }
}

/** Puts the mod on the item, making it magic or rare as needed. Unchanged when it does not fit. */
export function addByHand(bench: Bench, item: CraftItem, mod: PoolMod, rng: Rng): CraftItem {
  if (!canAddByHand(bench, item, mod).ok) return item
  const values = rollValues(mod, rng)
  if (mod.type === 'Corrupted') return { ...item, corrupted: true, enchant: { id: mod.id, values } }
  const swap = familyAt(bench, item, mod)
  const old = swap >= 0 ? item.mods[swap] : undefined
  const added: RolledMod = { id: mod.id, values }
  if (old?.fractured) added.fractured = true
  if (old?.crafted) added.crafted = true
  if (fromBones(mod) || old?.desecrated) added.desecrated = true
  if (mod.pool === 'essence') added.essence = true
  if (mod.pool === 'alloy') added.alloy = true
  // The Reforging Bench makes these, always fractured.
  if (mod.pool === 'bloodmark') added.fractured = added.reforged = true
  const mods = old ? item.mods.map((r, i) => (i === swap ? added : r)) : [...item.mods, added]
  const side = (type: string): number => mods.filter((r) => slotType(bench, r) === type).length
  const needsRare = side('Prefix') > 1 || side('Suffix') > 1 || fromBones(mod) || ['essence', 'alloy', 'bloodmark'].includes(mod.pool ?? '')
  return { ...item, mods, rarity: item.rarity === 'rare' || needsRare ? 'rare' : 'magic' }
}

export const removeByHand = (item: CraftItem, index: number): CraftItem => ({ ...item, mods: item.mods.filter((_, i) => i !== index) })

/** Takes off a corruption enchantment, and the corruption that came with it. */
export const removeEnchant = (item: CraftItem): CraftItem => ({ ...item, enchant: undefined, corrupted: undefined })

/** Sets the mod's numbers, kept inside its tier's ranges and to the decimals the game shows. */
export function setValues(bench: Bench, item: CraftItem, index: number, values: number[]): CraftItem {
  const mod = item.mods[index] && modOf(bench, item.mods[index])
  if (!mod) return item
  const kept = rangesOf(mod).map(({ min, max, decimals }, i) => {
    const v = Number.isFinite(values[i]) ? values[i] : min
    return Number(Math.max(min, Math.min(max, v)).toFixed(decimals))
  })
  return { ...item, mods: item.mods.map((r, i) => (i === index ? { ...r, values: kept } : r)) }
}

export function toggleFlag(item: CraftItem, index: number, flag: ModFlag): CraftItem {
  return { ...item, mods: item.mods.map((r, i) => (i === index ? { ...r, [flag]: r[flag] ? undefined : true } : r)) }
}
