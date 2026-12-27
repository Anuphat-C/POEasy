import type { XpView } from './tools'

/** Levels a zone can be above the character without costing experience (poe2wiki, "Experience"). */
export const onLevelRange = (level: number): number => Math.min(7, 3 + Math.floor(level / 16))

/**
 * Part of a monster's experience left after the level difference, as players measured it
 * (poe2wiki): full at the character's own level and a little above, less for every level below.
 */
export function xpShare(level: number, area: number): number {
  const off = area > level ? Math.max(0, area - level - onLevelRange(level)) : level - area
  return Math.max(0.01, ((level + 5) / (level + 5 + off ** 2.5)) ** 1.3)
}

export const xpView = (level: number, area: number): XpView => ({ level, area, share: xpShare(level, area) })

/** "5%", "0.8%"; never "100%" for a zone that does cost something. */
export function sharePercent(share: number): string {
  if (share >= 1) return '100%'
  const p = share * 100
  return p >= 10 ? `${Math.min(99, Math.round(p))}%` : `${Number(p.toFixed(1))}%`
}
