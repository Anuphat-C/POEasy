import { describe, expect, it } from 'vitest'
import { type CalcsSection, findCalcs } from '../src/shared/calcs'
import { pobPlain, pobSpans } from '../src/shared/pobText'

describe('pobSpans', () => {
  it('splits colour codes, also right before a digit', () => {
    expect(pobSpans('^xB9712375+47^7/ok')).toEqual([{ text: '75+47', color: '#e8885a' }, { text: '/ok' }])
    expect(pobSpans('270 ^8(total)')).toEqual([{ text: '270 ' }, { text: '(total)', color: '#94a29f' }])
    expect(pobSpans('^x123456a')).toEqual([{ text: 'a', color: '#123456' }])
    expect(pobPlain('^xFFFF77Blood Nails^7, x')).toBe('Blood Nails, x')
  })
})

describe('findCalcs', () => {
  const from = (name: string) => [{ kind: 'table' as const, cols: [{ label: 'Source Name', key: 'sourceName' }], rows: [{ cells: [`^xFFFF77${name}`] }] }]
  const sections: CalcsSection[] = [
    { id: 'Hit', area: 'offence', parts: [{ id: 'Hit', label: 'Hit', rows: [{ cells: [{ text: 'All' }] }, { label: 'Added Min', cells: [{ text: '7', source: from('Blood Nails') }] }, { label: 'Added Max', cells: [{ text: '14' }] }] }] },
    { id: 'Armour', area: 'defence', parts: [{ id: 'Armour', label: 'Armour', folded: true, rows: [{ label: 'Total', cells: [{ text: '1', source: from('Blood Nails') }] }] }] }
  ]
  const rows = (s: CalcsSection[]) => s.flatMap((x) => x.parts.flatMap((p) => p.rows.map((r) => r.label ?? '-')))
  it('finds by name and keeps the column names above', () => {
    const f = findCalcs(sections, 'max')
    expect(f.by).toBe('name')
    expect(rows(f.sections)).toEqual(['-', 'Added Max'])
  })
  it('finds every number an item adds to, opening folded parts', () => {
    const f = findCalcs(sections, 'blood nails')
    expect(f.by).toBe('source')
    expect(rows(f.sections)).toEqual(['-', 'Added Min', 'Total'])
    expect(f.sections[1].parts[0].folded).toBe(false)
  })
  it('shows everything without words, and nothing for unknown ones', () => {
    expect(findCalcs(sections, ' ').sections).toBe(sections)
    expect(findCalcs(sections, 'zzz').sections).toEqual([])
  })
})
