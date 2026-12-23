import { describe, expect, it } from 'vitest'
import type { ModKind, ParsedMod } from '../src/shared/item'
import { pseudoTotals } from '../src/main/pricecheck/pseudo'

const mods = (...lines: (string | [string, ModKind])[]): ParsedMod[] =>
  lines.map((l) => {
    const [text, kind] = typeof l === 'string' ? [l, 'explicit' as ModKind] : l
    return { text, kind, values: [] }
  })

describe('pseudoTotals', () => {
  it('adds elemental resistances up like the trade site, all elemental three times', () => {
    const got = pseudoTotals(
      mods('+30% to Fire Resistance', '+12% to Cold and Lightning Resistances', ['+10% to all Elemental Resistances', 'implicit'], '+90 to maximum Life')
    )
    expect(got).toEqual([
      { id: 'pseudo.pseudo_total_elemental_resistance', text: '+84% total Elemental Resistance', value: 84, sources: [0, 1, 2], preferred: true }
    ])
  })
  it('offers total resistance with chaos, unticked', () => {
    const got = pseudoTotals(mods('+30% to Fire Resistance', '+20% to Cold Resistance', '+13% to Chaos Resistance'))
    expect(got.map((p) => [p.id, p.value, p.preferred])).toEqual([
      ['pseudo.pseudo_total_elemental_resistance', 50, true],
      ['pseudo.pseudo_total_resistance', 63, false]
    ])
  })
  it('skips a single resistance line, but not one that covers several elements', () => {
    expect(pseudoTotals(mods('+40% to Lightning Resistance'))).toEqual([])
    expect(pseudoTotals(mods('+15% to all Elemental Resistances'))[0].value).toBe(45)
  })
  it('totals life, mana and attributes only from two or more lines', () => {
    const got = pseudoTotals(
      mods(['+20 to maximum Life', 'implicit'], '+80 to maximum Life', '+30 to maximum Mana', '+12 to Strength', '+8 to Strength and Dexterity', '+5 to all Attributes')
    )
    expect(got.map((p) => p.text)).toEqual(['+100 total maximum Life', '+25 total to Strength', '+13 total to Dexterity'])
  })
  it('leaves maximum resistance and increased life alone', () => {
    expect(pseudoTotals(mods('+2% to Maximum Fire Resistance', '+30% to Fire Resistance', '8% increased maximum Life'))).toEqual([])
  })
})
