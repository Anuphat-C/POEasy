import { SITE } from './tradeApi'

/** What sellers are paid in: the two everyone holds, or others when the item is one of them. */
const payWith = (id: string): string[] => ['exalted', 'divine', 'chaos'].filter((c) => c !== id).slice(0, 2)

/**
 * The bulk exchange page for an item, opened in the player's browser. POEasy does not ask for the
 * offers itself: since the end of December 2026 the site answers that with "Unauthorized" without a login.
 */
export function exchangeLink(league: string, id: string): string {
  const q = encodeURIComponent(JSON.stringify({ exchange: { status: { option: 'online' }, have: payWith(id), want: [id] } }))
  return `${SITE}/trade2/exchange/poe2/${encodeURIComponent(league)}?q=${q}`
}
