import type { UniqueEntry } from '../prices/ninja'

/** A name the way poe.ninja writes it in its ids: "Pale Sovereign's Demand" → "pale-sovereigns-demand". */
const slug = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9 -]/g, '')
    .trim()
    .replace(/[ -]+/g, '-')

/** poe.ninja's entry for a unique on exactly this base: Grand Spectrum is three jewels, each with its own price. */
export function uniquePrice(all: readonly UniqueEntry[], name: string, baseType: string): UniqueEntry | null {
  const id = `unique:${slug(`${name} ${baseType}`)}`
  return all.find((u) => u.id === id) ?? null
}
