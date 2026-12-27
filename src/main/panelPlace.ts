import type { Rect } from '@shared/types'

export const PRICE_CHECK_WIDTH = 460

/** Where the price check panel goes: the middle of the game picture, from its top to its bottom. */
export function priceCheckBounds(area: Rect): Rect {
  const width = Math.min(PRICE_CHECK_WIDTH, Math.round(area.width))
  return { x: Math.round(area.x + (area.width - width) / 2), y: Math.round(area.y), width, height: Math.round(area.height) }
}
