import { describe, expect, it } from 'vitest'
import { EXCHANGE_CATEGORIES, exchangeCategories, parseExchange, parseUniques, pictureInfo } from '../src/main/prices/ninja'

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

describe('parseUniques', () => {
  const icon = (info: unknown): string =>
    `https://web.poecdn.com/gen/image/${Buffer.from(JSON.stringify([25, 14, info])).toString('base64url')}/69db/x.png`
  const belt = icon({ f: '2DItems/Belts/Uniques/CowardsLegacy', w: 2, h: 1, scale: 1 })
  it('reads the art path and size from the picture address', () => {
    expect(pictureInfo(belt)).toEqual({ art: 'Art/2DItems/Belts/Uniques/CowardsLegacy', w: 2, h: 1 })
    expect(pictureInfo(icon({ f: 'x', w: 0, h: 1 }))).toBeNull()
    expect(pictureInfo('https://web.poecdn.com/gen/image/@@/x.png')).toBeNull()
    expect(pictureInfo(undefined)).toBeNull()
  })
  it('converts prices and drops lines without a price or picture', () => {
    const got = parseUniques(
      {
        core: { primary: 'divine', rates: { exalted: 300, chaos: 25 } },
        lines: [
          { name: "Coward's Legacy", detailsId: 'cowards-legacy-mail-belt', icon: belt, primaryValue: 0.1, listingCount: 40 },
          { name: 'No price', icon: belt, primaryValue: null },
          { name: 'No picture', icon: null, primaryValue: 1 }
        ]
      },
      'UniqueAccessories'
    )
    expect(got).toHaveLength(1)
    expect(got[0]).toMatchObject({ id: 'unique:cowards-legacy-mail-belt', divine: 0.1, volume: 40, w: 2, h: 1 })
    expect(got[0].exalted).toBeCloseTo(30)
    expect(got[0].chaos).toBeCloseTo(2.5)
  })
})

describe('categories', () => {
  it('add what the trade site trades in bulk since, but not its own odd groups', () => {
    expect(exchangeCategories([])).toEqual([...EXCHANGE_CATEGORIES])
    expect(exchangeCategories(['Currency', 'Forgemarks', 'Vaal', 'Waystones', 'Misc', 'Scythes', '../x'])).toEqual([...EXCHANGE_CATEGORIES, 'Scythes'])
  })
})
