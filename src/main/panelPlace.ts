import type { Rect } from '@shared/types'

export const PRICE_CHECK_WIDTH = 460

/** Room between the mouse and the panel, so the panel opens next to the item, not on it. */
const GAP = 36
const MARGIN = 16

/**
 * Where the price check panel goes: right beside the mouse, on the side with more room, so it opens
 * next to the item the player checked instead of at the far edge of the screen.
 */
export function priceCheckBounds(area: Rect, cursor: { x: number; y: number }): Rect {
  const height = Math.round(Math.min(area.height - MARGIN * 4, 820))
  const right = area.x + area.width
  const toRight = cursor.x <= area.x + area.width / 2
  const wanted = toRight ? cursor.x + GAP : cursor.x - GAP - PRICE_CHECK_WIDTH
  const x = Math.max(area.x + MARGIN, Math.min(wanted, right - PRICE_CHECK_WIDTH - MARGIN))
  // Level with the item, as far as the panel fits on the screen.
  const top = area.y + MARGIN * 2
  const y = Math.max(top, Math.min(cursor.y - height / 3, area.y + area.height - MARGIN * 2 - height))
  return { x: Math.round(x), y: Math.round(y), width: PRICE_CHECK_WIDTH, height }
}
