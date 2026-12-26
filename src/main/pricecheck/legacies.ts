import type { StatFilter } from '@shared/pricecheck'

/** Mageblood's "Legacy of Topaz", which one belt can have up to four times. */
const LEGACY = /^Legacy of /
/** Not a trade stat: buildQuery turns this line into one. */
export const DUPLICATES = 'duplicates'
const MOST_COPIES = 4

/**
 * Lists every Legacy of a belt once and ticked: they are what a Mageblood is bought for. How many
 * are duplicates, whichever they are, is a line of its own: four of a kind is three, two pairs is
 * two. Together they find belts of the same Legacies. `optionsOf` gives every Legacy the site knows.
 */
export function joinLegacies(stats: StatFilter[], optionsOf: (statId: string) => string[]): StatFilter[] {
  const lines = stats.filter((s) => s.statId?.includes('|') && LEGACY.test(s.text))
  if (!lines.length) return stats
  const byId = new Map<string, StatFilter>()
  for (const s of lines) {
    const copies = (byId.get(s.statId!)?.copies ?? 0) + 1
    byId.set(s.statId!, { ...s, enabled: true, value: null, min: null, copies })
  }
  const once = [...byId.values()].sort((a, b) => b.copies! - a.copies!)
  const duplicates = lines.length - once.length
  const line: StatFilter = {
    key: DUPLICATES,
    statId: DUPLICATES,
    repeats: optionsOf(lines[0].statId!),
    text: `Duplicates: ${duplicates}`,
    kind: 'explicit',
    value: duplicates,
    enabled: true,
    min: duplicates,
    max: null,
    bounds: { min: 0, max: lines.length - 1 }
  }
  return [...(duplicates ? [line] : []), ...once, ...stats.filter((s) => !lines.includes(s))]
}

/**
 * The search for "at least this many duplicates". A Legacy a belt has n times passes "2 or more" up
 * to "n or more", so the number of filters passed is the number of duplicates. All three steps at
 * once are more filters than the site takes from someone not logged in; four of a kind needs one.
 */
export function duplicatesQuery(line: StatFilter, ticked: StatFilter[]): unknown | null {
  const wanted = Math.min(line.min ?? 0, MOST_COPIES - 1)
  // Three or more of one Legacy already is two duplicates.
  const known = ticked.reduce((n, s) => n + (LEGACY.test(s.text) ? Math.max(0, (s.min ?? 1) - 1) : 0), 0)
  if (wanted <= known) return null
  const steps = wanted === 1 ? [2] : wanted === 2 ? [2, 3] : [MOST_COPIES]
  return {
    type: 'count',
    value: { min: wanted === MOST_COPIES - 1 ? 1 : wanted },
    filters: steps.flatMap((min) => line.repeats!.map((id) => ({ id, value: { min } })))
  }
}
