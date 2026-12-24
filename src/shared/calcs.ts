import { pobPlain } from './pobText'

/** How much of the fight Path of Building counts in: standing in town up to a cursed, debuffed enemy. */
export type CalcsMode = 'UNBUFFED' | 'BUFFED' | 'COMBAT' | 'EFFECTIVE'

/** What the Calcs page shows. Anything left out follows the build's main skill. Numbers count from 1. */
export interface CalcsQuery {
  group?: number
  skill?: number
  statSet?: number
  part?: number
  mode?: CalcsMode
  /** The minion's numbers instead of the character's. */
  minion?: boolean
}

/** Lines of a calculation, or a table of what adds to a number. Texts carry PoB's colour codes. */
export type CalcsSource =
  | { kind: 'text'; lines: string[] }
  | {
      kind: 'table'
      label?: string
      footer?: string
      cols: { label: string; key: string; right?: boolean }[]
      /** `total`: everything from the same kind of source added up. */
      rows: { cells: string[]; total?: string }[]
    }

export interface CalcsCell {
  text: string
  /** How PoB got to the number, and what it comes from. Left out when PoB has nothing to add. */
  source?: CalcsSource[]
}
/** Without a label: the column names of the rows below. */
export interface CalcsRow {
  label?: string
  color?: string
  cells: CalcsCell[]
}
export interface CalcsPart {
  id: string
  label: string
  /** The short result beside the heading. */
  extra?: string
  /** Folded away until opened, as in PoB. */
  folded?: boolean
  rows: CalcsRow[]
}
export interface CalcsSection {
  id: string
  /** A table over the full width. */
  wide?: boolean
  color?: string
  area: 'offence' | 'resources' | 'defence'
  parts: CalcsPart[]
}
export interface BuildCalcs {
  chosen: { group: number; skill: number; statSet?: number; part?: number; mode: CalcsMode; minion: boolean }
  choices: { groups: string[]; skills: string[]; statSets: string[]; parts: string[]; hasMinion: boolean }
  sections: CalcsSection[]
}

export type CalcsFound = { by: 'all' | 'name' | 'source'; sections: CalcsSection[] }

const sourceHas = (source: CalcsSource[] | undefined, q: string): boolean =>
  !!source?.some((b) => b.kind === 'table' && b.rows.some((r) => r.cells.some((c) => pobPlain(c).toLowerCase().includes(q))))

/**
 * The rows whose name has the words. When none do, the rows something of that name adds to, so an
 * item's or a passive's name finds every number it is part of.
 */
export function findCalcs(sections: CalcsSection[], words: string): CalcsFound {
  const q = words.trim().toLowerCase()
  if (!q) return { by: 'all', sections }
  const keep = (test: (row: CalcsRow, part: CalcsPart) => boolean): CalcsSection[] =>
    sections
      .map((s) => ({
        ...s,
        parts: s.parts
          .map((p) => {
            const hit = p.rows.map((r) => !!r.label && test(r, p))
            // Column names stay above the rows they belong to.
            return { ...p, folded: false, rows: hit.includes(true) ? p.rows.filter((r, i) => hit[i] || !r.label) : [] }
          })
          .filter((p) => p.rows.length)
      }))
      .filter((s) => s.parts.length)
  const named = keep((r, p) => r.label!.toLowerCase().includes(q) || p.label.toLowerCase().includes(q))
  return named.length ? { by: 'name', sections: named } : { by: 'source', sections: keep((r) => r.cells.some((c) => sourceHas(c.source, q))) }
}
