import type { ParsedItem } from '@shared/item'
import type { EquipmentFilter, EquipmentStatId } from '@shared/pricecheck'

/** Average of every "a-b" range in a property ("Elemental Damage: 5-10, 3-50" sums both). */
function rangeAverages(text: string | undefined): number {
  if (!text) return 0
  let sum = 0
  for (const m of text.matchAll(/(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)/g)) sum += (Number(m[1]) + Number(m[2])) / 2
  return sum
}
const num = (text: string | undefined): number | null => {
  const m = text?.match(/-?\d+(?:\.\d+)?/)
  return m ? Number(m[0]) : null
}
const round = (v: number, places = 1): number => Math.round(v * 10 ** places) / 10 ** places

/**
 * A lower bound `percent` under the item's number, as a player would search. Attack speed and crit
 * move in small steps, so they go down by half as much; rune sockets are searched exactly.
 */
function lower(id: EquipmentStatId, value: number, percent: number): number {
  if (id === 'aps' || id === 'crit') return round(value * (1 - percent / 200), 2)
  if (id === 'rune_sockets' || id === 'map_tier' || percent <= 0) return value
  return Math.floor(value * (1 - percent / 100))
}

const ELEMENTS = ['Fire Damage', 'Cold Damage', 'Lightning Damage']

/**
 * The numbers the trade site can filter gear by, as Exiled Exchange shows them: total, physical and
 * elemental DPS, attack speed and crit for weapons; armour, evasion, energy shield, block and spirit
 * for armour; level, quality and sockets for skill gems. Values are the item's own, at its current quality.
 */
export function equipmentStats(item: ParsedItem, fillPercent = 10): EquipmentFilter[] {
  const p = item.properties
  const out: EquipmentFilter[] = []
  const add = (id: EquipmentStatId, label: string, value: number | null, enabled = false): void => {
    if (value === null || !(value > 0)) return
    out.push({ id, label, value, enabled, min: lower(id, value, fillPercent), max: null })
  }

  if (isWaystone(item)) {
    // Waystones sell on their numbers, not their mods. All start unticked: the player picks.
    const tier = num(p['Waystone Tier']) ?? num(item.typeLine.match(/Tier (\d+)/)?.[0])
    if (tier) out.push({ id: 'map_tier', label: 'Waystone Tier', value: tier, enabled: false, min: tier, max: tier })
    add('map_bonus', 'Waystone Drop Chance (%)', num(p['Waystone Drop Chance']))
    add('map_iir', 'Item Rarity (%)', num(p['Item Rarity']))
    add('map_rare_monsters', 'Monster Rarity (%)', num(p['Monster Rarity'] ?? p['Rare Monsters']))
    add('map_magic_monsters', 'Monster Effectiveness (%)', num(p['Monster Effectiveness'] ?? p['Magic Monsters']))
    add('map_packsize', 'Monster Pack Size (%)', num(p['Monster Pack Size'] ?? p['Pack Size']))
    add('map_revives', 'Revives', num(p['Revives Available']))
    return out
  }

  if (item.rarity === 'Gem') {
    // Searched exactly, not a little under. What starts ticked is what Exiled Exchange ticks: a high
    // level, a high quality, or more sockets than most. Support gems have none of these numbers.
    const gem = (id: EquipmentStatId, label: string, value: number, enabled: boolean): void => {
      out.push({ id, label, value, enabled, min: value || null, max: null })
    }
    if (item.gemLevel !== null) {
      gem('gem_level', 'Gem level', item.gemLevel, item.gemLevel >= 19)
      gem('gem_quality', 'Quality (%)', item.quality ?? 0, (item.quality ?? 0) >= 16)
    }
    if (item.gemSockets) gem('gem_sockets', 'Gem sockets', item.gemSockets, item.gemSockets >= 3)
    return out
  }

  const aps = num(p['Attacks per Second'])
  const phys = rangeAverages(p['Physical Damage'])
  const ele = rangeAverages(p['Elemental Damage']) + ELEMENTS.reduce((s, k) => s + rangeAverages(p[k]), 0)
  const chaos = rangeAverages(p['Chaos Damage'])
  if (aps && phys + ele + chaos > 0) {
    // Total DPS decides most weapon prices, so it is on by default.
    add('dps', 'Total DPS', round((phys + ele + chaos) * aps), true)
    add('pdps', 'Physical DPS', round(phys * aps))
    add('edps', 'Elemental DPS', round(ele * aps))
    add('aps', 'Attacks per second', aps)
    add('crit', 'Critical hit chance (%)', num(p['Critical Hit Chance']))
  }
  add('ar', 'Armour', num(p['Armour']))
  add('ev', 'Evasion rating', num(p['Evasion Rating']))
  add('es', 'Energy shield', num(p['Energy Shield']))
  add('block', 'Block chance (%)', num(p['Block chance'] ?? p['Chance to Block']))
  add('spirit', 'Spirit', num(p['Spirit']))
  // A socket more than the Artificer's Orb can give is worth paying for, so it is searched right away.
  add('rune_sockets', 'Sockets', item.runeSockets || null, item.runeSockets > usualSockets(item.itemClass))
  return out
}

const TWO_SOCKETS = /^(body armours?|two hand \w+|quarterstav(es|f)|staves|staff|bows?|crossbows?|talismans?|traps?)$/i
/** Sockets an Artificer's Orb can take an item to; exceptional bases and Vaal Orbs go past it. */
const usualSockets = (itemClass: string): number => (TWO_SOCKETS.test(itemClass.trim()) ? 2 : 1)

export function isWaystone(item: Pick<ParsedItem, 'itemClass'>): boolean {
  return /^waystones?$/i.test(item.itemClass)
}

/**
 * Weapon mods that only change the weapon's own damage. With Total DPS searched they would only
 * narrow the search twice over, so they start unticked.
 */
export function isLocalDamageMod(text: string): boolean {
  if (/to Attacks|with Attacks|Spell|Minion|Projectile/.test(text)) return false
  return (
    /^Adds \d+ to \d+ (Physical|Fire|Cold|Lightning|Chaos) Damage$/.test(text) ||
    /^\d+(\.\d+)?% increased (Physical Damage|Attack Speed|Critical Hit Chance)$/.test(text) ||
    /^\+\d+(\.\d+)?% to Critical Hit Chance$/.test(text)
  )
}
