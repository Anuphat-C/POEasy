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
  /** 'sure' for an exact or near-exact read, 'unsure' when OCR needed generous correction. */
  confidence: 'sure' | 'unsure'
  /** Where the item name (and quantity) sits, in the same coordinates as the OCR words. */
  box: Box
  text: string
  /** 'cell': a picture in a grid (box is the cell); the label goes on the cell, not after a name. */
  place?: 'cell'
  /** Column, row and cell size in the grid, for grid pictures: keeps the tag in place between reads. */
  cell?: { col: number; row: number; size: number }
}

interface CatalogItem {
  norm: string
  entry: PriceEntry
}

export interface Catalog {
  exact: Map<string, PriceEntry>
  /** Items bucketed by the first letter of their normalised name, for fast fuzzy lookups. */
  byFirst: Map<string, CatalogItem[]>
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
  const byFirst = new Map<string, CatalogItem[]>()
  for (const entry of entries) {
    if (entry.divine === null) continue
    const norm = normalize(entry.name)
    if (norm.length < 4 || exact.has(norm)) continue
    exact.set(norm, entry)
    const list = byFirst.get(norm[0]) ?? []
    list.push({ norm, entry })
    byFirst.set(norm[0], list)
  }
  return { exact, byFirst, size: exact.size }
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

const QTY_PREFIX = /^(\d{1,5})\s*[x×]$/i
const QTY_SUFFIX = /^[x×](\d{1,5})$/i

interface Lookup {
  entry: PriceEntry
  score: number
}

function lookup(text: string, catalog: Catalog): Lookup | null {
  const hit = catalog.exact.get(text)
  if (hit) return { entry: hit, score: 1 }
  if (text.length < 6) return null
  // Allow roughly one OCR slip per six letters, never more than three.
  const max = Math.min(3, Math.floor(text.length / 6))
  let best: Lookup | null = null
  for (const item of catalog.byFirst.get(text[0]) ?? []) {
    const d = distance(text, item.norm, max)
    if (d > max) continue
    const score = 1 - d / Math.max(text.length, item.norm.length)
    if (!best || score > best.score) best = { entry: item.entry, score }
  }
  return best
}

function boxOf(words: OcrWord[]): Box {
  const x = Math.min(...words.map((w) => w.x))
  const y = Math.min(...words.map((w) => w.y))
  const r = Math.max(...words.map((w) => w.x + w.w))
  const b = Math.max(...words.map((w) => w.y + w.h))
  return { x, y, w: r - x, h: b - y }
}

/**
 * Finds priced items in OCR'd lines such as "3x Gemcutter's Prism". Each line yields at
 * most one item: the best-scoring run of words, preferring longer names on ties.
 */
export function matchLines(lines: OcrLine[], catalog: Catalog): PanelMatch[] {
  const out: PanelMatch[] = []
  for (const line of lines) {
    const words = line.words.filter((w) => w.text.trim())
    if (!words.length) continue
    // Panel titles are all capitals ("VERISIUM EXCHANGE"); item names are not.
    const letters = line.text.replace(/[^A-Za-z]/g, '')
    if (letters.length > 3 && letters === letters.toUpperCase()) continue

    let quantity = 1
    const qtyWords: OcrWord[] = []
    const first = words[0].text.trim()
    const prefix = QTY_PREFIX.exec(first)
    if (prefix && words.length > 1) {
      quantity = Number(prefix[1])
      qtyWords.push(words.shift()!)
    } else if (/^\d{1,5}$/.test(first) && /^[x×]$/i.test(words[1]?.text ?? '') && words.length > 2) {
      quantity = Number(first)
      qtyWords.push(words.shift()!, words.shift()!)
    } else {
      const last = QTY_SUFFIX.exec(words[words.length - 1].text.trim())
      if (last && words.length > 1) {
        quantity = Number(last[1])
        qtyWords.push(words.pop()!)
      }
    }

    let best: { lookup: Lookup; from: number; len: number } | null = null
    for (let i = 0; i < words.length; i++) {
      for (let len = 1; len <= Math.min(7, words.length - i); len++) {
        const text = normalize(words.slice(i, i + len).map((w) => w.text).join(' '))
        if (text.length < 4) continue
        const found = lookup(text, catalog)
        if (!found) continue
        if (!best || found.score > best.lookup.score || (found.score === best.lookup.score && len > best.len)) {
          best = { lookup: found, from: i, len }
        }
      }
    }
    if (!best || best.lookup.score < 0.8) continue
    // Chat ("Name: ...", "#Trade: ...") mentions items without offering them.
    if (words.slice(0, best.from).some((w) => w.text.includes(':'))) continue
    // A bare number before the name is a price or cost ("120 Verisium"), not something on offer.
    if (qtyWords.length === 0 && best.from > 0 && /^[\d.,]+$/.test(words[best.from - 1].text)) continue
    // Rows on a panel are short; long sentences around a name are chat or descriptions.
    if (words.length - best.len > 3) continue

    const nameWords = words.slice(best.from, best.from + best.len)
    // A quantity only belongs to the item when it sits right next to the name.
    const adjacent = best.from === 0 || qtyWords.length === 0
    out.push({
      entry: best.lookup.entry,
      quantity: adjacent ? quantity : 1,
      confidence: best.lookup.score >= 0.9 ? 'sure' : 'unsure',
      box: boxOf(adjacent ? [...qtyWords, ...nameWords] : nameWords),
      text: line.text
    })
  }
  return out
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

export type PanelKind = 'ritual' | 'expedition'

/** Words on the Currency Exchange; its category list also says "Ritual" and "Expedition". */
const EXCHANGE = /^(i want|i have|currency exchange|market ratio|popular|place order)$/
/** Short lines (titles, buttons, labels) that only the Ritual favours window shows. */
const RITUAL = /^(favou?rs|ritual favou?rs|tribute\b.*|reroll favou?rs|reroll|defer( item)?)$/
/** Short lines on the Expedition vendors' windows: their names and what they take. */
const EXPEDITION =
  /^(tujen\b.*|gwennen\b.*|rog\b.*|dannig\b.*|exotic coinage|(black scythe|order|broken circle|sun) artifacts?|haggle|verisium\b.*)$/

/**
 * Which panel the read shows, from its titles and buttons, or null for any other screen. Prices
 * are shown only on the Ritual favours window and the Expedition vendors, never on the Currency
 * Exchange, stash, inventory or chat.
 */
export function panelKind(lines: OcrLine[]): PanelKind | null {
  let ritual = false
  let expedition = false
  for (const line of lines) {
    const text = normalize(line.text)
    if (!text || text.split(' ').length > 4) continue
    if (EXCHANGE.test(text)) return null
    if (RITUAL.test(text)) ritual = true
    else if (EXPEDITION.test(text)) expedition = true
  }
  return ritual ? 'ritual' : expedition ? 'expedition' : null
}
