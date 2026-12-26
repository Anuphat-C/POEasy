import type { StatFilter } from '@shared/pricecheck'

/** Mageblood's "Legacy of Topaz", which one belt can have up to four times. */
const LEGACY = /^Legacy of /
/** Not a trade stat: buildQuery turns this line into one. */
export const DUPLICATES = 'duplicates'
const MOST_COPIES = 4

/**
 * The trade site counts how often a belt has the same Legacy, so equal lines become one with their
 * number. A line of its own offers how many of the Legacies are duplicates, whichever they are:
 * four of a kind is three, two pairs is two. `optionsOf` gives every Legacy the site knows.
 */
export function joinLegacies(stats: StatFilter[], optionsOf: (statId: string) => string[]): StatFilter[] {
  const lines = stats.filter((s) => s.statId?.includes('|') && LEGACY.test(s.text))
  if (lines.length < 2) return stats
  const byId = new Map<string, StatFilter>()
  for (const s of lines) byId.set(s.statId!, { ...s, value: (byId.get(s.statId!)?.value ?? 0) + 1 })
  const joined = [...byId.values()]
    .sort((a, b) => b.value! - a.value!)
    .map((s) => (s.value! > 1 ? { ...s, text: `${s.value}x ${s.text}`, min: s.value } : { ...s, value: null }))
  const duplicates = lines.length - joined.length
  return [
    {
      key: DUPLICATES,
      statId: DUPLICATES,
      repeats: optionsOf(lines[0].statId!),
      text: `Duplicates: ${duplicates}`,
      kind: 'explicit',
      value: duplicates,
      // What a Mageblood is bought for; a belt without duplicates is compared with all of them.
      enabled: duplicates > 0,
      min: duplicates,
      max: null,
      bounds: { min: 0, max: lines.length - 1 }
    },
    ...stats.filter((s) => !lines.includes(s)),
    ...joined
  ]
}

/**
 * The search for "at least this many duplicates". A Legacy a belt has n times passes "2 or more" up
 * to "n or more", so the number of filters passed is the number of duplicates. All three steps at
 * once are more filters than the site takes from someone not logged in; four of a kind needs one.
 */
export function duplicatesQuery(line: StatFilter, ticked: StatFilter[]): unknown | null {
  const wanted = Math.min(line.min ?? 0, MOST_COPIES - 1)
  // "3x Legacy of Topaz" already is two duplicates.
  const known = ticked.reduce((n, s) => n + (LEGACY.test(s.text.replace(/^\dx /, '')) ? Math.max(0, (s.min ?? 1) - 1) : 0), 0)
  if (wanted <= known) return null
  const steps = wanted === 1 ? [2] : wanted === 2 ? [2, 3] : [MOST_COPIES]
  return {
    type: 'count',
    value: { min: wanted === MOST_COPIES - 1 ? 1 : wanted },
    filters: steps.flatMap((min) => line.repeats!.map((id) => ({ id, value: { min } })))
  }
}
