export type Rarity = 'Normal' | 'Magic' | 'Rare' | 'Unique' | 'Currency' | 'Gem' | 'Other'

export type ModKind =
  | 'explicit'
  | 'implicit'
  | 'rune'
  | 'enchant'
  | 'desecrated'
  | 'fractured'
  | 'crafted'

export interface ParsedMod {
  /** The line as shown in game, without the "(implicit)"-style tag. */
  text: string
  kind: ModKind
  /** Numbers in the line, in order. */
  values: number[]
  /** Prefix / suffix and tier, when the item was copied with advanced descriptions. */
  affix?: 'prefix' | 'suffix'
  tier?: number
  /** What each number in `values` could have rolled, when the copied text says; fixed numbers repeat. */
  ranges?: [number, number][]
  /** A word on this line was picked from a list ("Legacy of Topaz(Amethyst-Topaz)"). */
  choice?: boolean
  /** The game's detailed description names this line a mod. */
  headed?: boolean
}

export interface ParsedItem {
  itemClass: string
  rarity: Rarity
  /** Unique or rare name; empty for normal and magic items. */
  name: string
  /** Base type as written (magic items include their affix words here until resolved). */
  typeLine: string
  itemLevel: number | null
  quality: number | null
  stackSize: number | null
  gemLevel: number | null
  runeSockets: number
  /** Sockets of a skill gem, for support gems (or the skills of a meta gem). */
  gemSockets: number
  corrupted: boolean
  identified: boolean
  /** Key/value lines such as "Armour: 612". */
  properties: Record<string, string>
  mods: ParsedMod[]
  /** Lines that are neither properties nor mods (flavour text, usage hints). */
  other: string[]
}
