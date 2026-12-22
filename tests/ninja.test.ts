import { describe, expect, it } from 'vitest'
import { parseExchange } from '../src/main/prices/ninja'

const sample = {
  core: { primary: 'divine', rates: { exalted: 300, chaos: 25 } },
  items: [
    { id: 'divine', name: 'Divine Orb', image: 'd.webp', category: 'Currency' },
    { id: 'alch', name: 'Orb of Alchemy', image: 'a.webp', category: 'Currency' },
    { id: 'dead', name: 'No Trades', image: null, category: 'Currency' }
  ],
  lines: [
    { id: 'divine', primaryValue: 1, volumePrimaryValue: 900, sparkline: { totalChange: 2.5 } },
    { id: 'alch', primaryValue: 0.004, volumePrimaryValue: 30 },
    { id: 'dead', primaryValue: null },
    { id: 'missing-meta', primaryValue: 5 }
  ]
}

describe('parseExchange', () => {
  it('converts the primary currency into divine, exalted and chaos', () => {
    const { entries, exaltedPerDivine } = parseExchange(sample, 'Currency')
    expect(exaltedPerDivine).toBe(300)
    const alch = entries.find((e) => e.id === 'alch')!
    expect(alch.divine).toBeCloseTo(0.004)
    expect(alch.exalted).toBeCloseTo(1.2)
    expect(alch.chaos).toBeCloseTo(0.1)
  })

  it('handles leagues where exalted is the primary currency', () => {
    const early = { ...sample, core: { primary: 'exalted', rates: { divine: 0.01, chaos: 0.5 } } }
    const { entries, exaltedPerDivine } = parseExchange(early, 'Currency')
    expect(exaltedPerDivine).toBeCloseTo(100)
    expect(entries.find((e) => e.id === 'divine')!.exalted).toBe(1)
  })

  it('keeps items without trades as unknown and drops lines without a name', () => {
    const { entries } = parseExchange(sample, 'Currency')
    expect(entries.find((e) => e.id === 'dead')!.divine).toBeNull()
    expect(entries.some((e) => e.id === 'missing-meta')).toBe(false)
  })

  it('survives garbage', () => {
    expect(parseExchange(null, 'X').entries).toEqual([])
    expect(parseExchange({ lines: 'nope' }, 'X').entries).toEqual([])
  })
})
