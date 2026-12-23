/** The mod tags players know, for filtering the mod pool. Tags the game keeps to itself are left out. */
import type { CraftMod } from './craft'

export interface TagInfo {
  id: string
  label: string
  color?: string
}

export const TAGS: TagInfo[] = [
  { id: 'life', label: 'Life', color: '#e27a6c' },
  { id: 'mana', label: 'Mana', color: '#7f9cf0' },
  { id: 'armour', label: 'Armour' },
  { id: 'evasion', label: 'Evasion', color: '#8fce8a' },
  { id: 'energy_shield', label: 'Energy shield', color: '#9fc3e6' },
  { id: 'attribute', label: 'Attribute', color: '#cfe06a' },
  { id: 'resistance', label: 'Resistance' },
  { id: 'elemental', label: 'Elemental' },
  { id: 'fire', label: 'Fire', color: '#e8885a' },
  { id: 'cold', label: 'Cold', color: '#8ec9e8' },
  { id: 'lightning', label: 'Lightning', color: '#e8d77a' },
  { id: 'chaos', label: 'Chaos', color: '#c18ad8' },
  { id: 'physical', label: 'Physical', color: '#d0a45a' },
  { id: 'damage', label: 'Damage' },
  { id: 'attack', label: 'Attack', color: '#d99a7a' },
  { id: 'caster', label: 'Caster', color: '#8fb4f0' },
  { id: 'critical', label: 'Critical' },
  { id: 'speed', label: 'Speed', color: '#6fd6b8' },
  { id: 'minion', label: 'Minion', color: '#e6b6cf' },
  { id: 'gem', label: 'Gem', color: '#4fb3a9' },
  { id: 'ailment', label: 'Ailment', color: '#7bc08a' },
  { id: 'curse', label: 'Curse' },
  { id: 'aura', label: 'Aura' },
  { id: 'block', label: 'Block' },
  { id: 'charm', label: 'Charm' },
  { id: 'flask', label: 'Flask' },
  { id: 'drop', label: 'Drop' },
  { id: 'amanamu_mod', label: 'Amanamu', color: '#6fd790' },
  { id: 'kurgal_mod', label: 'Kurgal', color: '#6fd790' },
  { id: 'ulaman_mod', label: 'Ulaman', color: '#6fd790' }
]
const KNOWN = new Map(TAGS.map((t) => [t.id, t]))

/** 'only': the mod must have the tag. 'not': it must not. */
export type TagFilter = Map<string, 'only' | 'not'>

/** Tags found on these mods, in the order above. */
export function tagsIn(mods: CraftMod[]): TagInfo[] {
  const found = new Set(mods.flatMap((m) => m.tags))
  return TAGS.filter((t) => found.has(t.id))
}
export const tagsOf = (mod: CraftMod): TagInfo[] => tagsIn([mod])

/** Every chosen tag has to agree, as on Craft of Exile: Fire and Resistance finds fire resistance. */
export function passesTags(mod: CraftMod, filter: TagFilter): boolean {
  for (const [id, want] of filter) if (KNOWN.has(id) && mod.tags.includes(id) !== (want === 'only')) return false
  return true
}

/** One press: only this tag; the next: not this tag; the next: off. */
export function cycleTag(filter: TagFilter, id: string): TagFilter {
  const next = new Map(filter)
  const now = next.get(id)
  if (!now) next.set(id, 'only')
  else if (now === 'only') next.set(id, 'not')
  else next.delete(id)
  return next
}
