import type { PriceEntry } from '@shared/types'

export interface OcrWord {
  text: string
  x: number
  y: number
  w: number
  h: number
}

export interface OcrLine {
  text: string
  words: OcrWord[]
}

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

export interface PanelMatch {
  entry: PriceEntry
  quantity: number
  /** 'sure' for an exact or near-exact read, 'unsure' when it needed correction, 'unknown' without a price. */
  confidence: 'sure' | 'unsure' | 'unknown'
  /** Where the item name (and quantity) sits, in the same coordinates as the OCR words. */
  box: Box
  text: string
  /** 'cell': a picture in a grid (box is the cell); the label goes on the cell, not after a name. */
  place?: 'cell'
  /** Column, row and cell size in the grid, for grid pictures: keeps the tag in place between reads. */
  cell?: { col: number; row: number; size: number }
}

export interface Catalog {
  /** Priced items by normalised name. */
  exact: Map<string, PriceEntry>
  size: number
}

/** Lowercase letters, digits, apostrophes and single spaces; OCR's curly quotes become straight. */
export function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\u2018\u2019\u0060\u00b4]/g, "'")
    .replace(/[^a-z0-9' ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function buildCatalog(entries: PriceEntry[]): Catalog {
  const exact = new Map<string, PriceEntry>()
  for (const entry of entries) {
    if (entry.divine === null) continue
    const norm = normalize(entry.name)
    if (norm.length >= 4 && !exact.has(norm)) exact.set(norm, entry)
  }
  return { exact, size: exact.size }
}

/** Edit distance with an early exit once it exceeds `max`. */
export function distance(a: string, b: string, max: number): number {
  if (Math.abs(a.length - b.length) > max) return max + 1
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const cur = [i]
    let rowMin = i
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      const v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost)
      cur.push(v)
      if (v < rowMin) rowMin = v
    }
    if (rowMin > max) return max + 1
    prev = cur
  }
  return prev[b.length]
}

export function boxOf(words: OcrWord[]): Box {
  const x = Math.min(...words.map((w) => w.x))
  const y = Math.min(...words.map((w) => w.y))
  const r = Math.max(...words.map((w) => w.x + w.w))
  const b = Math.max(...words.map((w) => w.y + w.h))
  return { x, y, w: r - x, h: b - y }
}

/** Index of the match worth the most in total, when there is a real choice to make. */
export function bestMatch(matches: PanelMatch[]): number {
  if (matches.length < 2) return -1
  let best = -1
  let value = 0
  matches.forEach((m, i) => {
    const total = (m.entry.divine ?? 0) * m.quantity
    if (total > value) {
      value = total
      best = i
    }
  })
  return best
}
