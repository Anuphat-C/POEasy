import type { CheckFilters } from './pricecheck'
import type { PriceEntry } from './types'

export type Worth = Pick<PriceEntry, 'divine' | 'exalted' | 'chaos'>

/** An item that was price checked. */
export interface CheckedItem {
  id: string
  /** When it was checked last. */
  at: number
  title: string
  baseType: string
  /** As the game writes it ("Body Armours"); empty for gems copied without one. */
  itemClass: string
  rarity: string
  image: string | null
  /** What it was worth then; null when nothing told. */
  worth: Worth | null
  /** 'trade': the typical price of listings like it; 'ninja': poe.ninja's price. */
  from: 'trade' | 'ninja' | null
  /** How many were listed, for a trade price. */
  listed: number | null
  /** How many are in the stack the price is for. */
  stack: number
  league: string
  /** The price at the check before, when it was checked before in the same league. */
  before: { at: number; worth: Worth } | null
}

/** With what opening it again needs, which stays in the main process. */
export interface HistoryEntry extends Omit<CheckedItem, 'itemClass'> {
  /** The item as the game copied it. */
  text: string
  /** The unique the player said an unidentified item is. */
  chosen: string | null
  /** What was ticked, with the minimums. */
  filters: CheckFilters | null
}

/** How many items are kept. */
export const HISTORY_SIZE = 100
