import type { PriceEntry } from '@shared/types'
import { describe, expect, it } from 'vitest'
import { GridArt } from '../src/main/scan/gridArt'

const NAMES = Array.from({ length: 100 }, (_, i) => `Item ${i}`)
const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

/** 100 priced items, of which `have` pictures are saved; `first` ends when `land` is called. */
function setUp(have: number, priced = NAMES) {
  const saved = new Set(NAMES.slice(0, have))
  const sent: number[] = []
  const asked: string[][] = []
  let end = (): void => undefined
  let now = priced
  const prices = { state: { fetchedAt: 1 }, all: () => now.map((name) => ({ id: name, name, divine: 1 }) as unknown as PriceEntry), uniques: () => [] }
  const art = {
    savedFiles: async (names: string[]) => new Map(names.filter((n) => saved.has(n)).map((n) => [n, { names: [n], path: `${n}.webp` }])),
    savedArt: async () => new Map<string, string>(),
    coverage: async (names: string[]) => ({ total: names.length, missing: names.filter((n) => !saved.has(n)).length }),
    first: (names: string[]) => (asked.push(names), new Promise<void>((r) => (end = r)))
  }
  const grid = new GridArt(prices, art, { setIcons: (i) => void sent.push(i.length), warmIcons: async () => undefined })
  const land = (upTo: number): void => NAMES.slice(0, upTo).forEach((n) => saved.add(n))
  const change = (names: string[]): void => {
    now = names
    prices.state.fetchedAt++
    void grid.load()
  }
  return { grid, sent, asked, land, change, end: () => end() }
}

describe('GridArt', () => {
  it('has no prices for the grid until nearly all pictures are there, and then does not wait for the last', async () => {
    const { grid, sent, asked, land, end } = setUp(0)
    void grid.load()
    await wait(20)
    expect(asked).toEqual([NAMES])
    land(60)
    await wait(600)
    expect(grid.current()).toBeNull()
    land(96)
    await wait(600)
    expect(grid.current()?.size).toBe(96)
    land(100)
    end()
    await wait(20)
    expect(grid.current()?.size).toBe(100)
    expect(sent).toEqual([96, 100])
    // One ask, however often the key is pressed meanwhile.
    expect(asked).toHaveLength(1)
  })

  it('works at once with saved pictures, and fetches nothing', async () => {
    const { grid, asked } = setUp(100)
    await grid.load()
    expect(grid.current()?.size).toBe(100)
    expect(asked).toEqual([])
  })

  it('keeps working while the few pictures of a new patch are fetched', async () => {
    const { grid } = setUp(97)
    void grid.load()
    await wait(20)
    expect(grid.current()?.size).toBe(97)
  })

  it('tries again on the next press when the site could not be reached', async () => {
    const { grid, asked, land, end } = setUp(0)
    const all = grid.load()
    await wait(20)
    end()
    await all
    expect(grid.current()).toBeNull()
    await wait(20)
    expect(asked).toHaveLength(2)
    land(100)
    end()
    await wait(20)
    expect(grid.current()?.size).toBe(100)
  })

  it('goes on with the prices of the new league when it changes on the way', async () => {
    const { grid, asked, land, change, end } = setUp(0, NAMES.slice(0, 10))
    void grid.load()
    await wait(20)
    change(NAMES)
    land(10)
    await wait(600)
    // Ten pictures are enough for the first list, not for this one.
    expect(grid.current()).toBeNull()
    end()
    await wait(20)
    expect(asked).toEqual([NAMES.slice(0, 10), NAMES])
    land(100)
    end()
    await wait(20)
    expect(grid.current()?.size).toBe(100)
  })

  it('stops using the pictures of the last prices when most of the new ones are missing', async () => {
    const { grid, change } = setUp(10, NAMES.slice(0, 10))
    await grid.load()
    expect(grid.current()?.size).toBe(10)
    await wait(20)
    change(NAMES)
    await wait(20)
    expect(grid.current()).toBeNull()
  })

  it('does nothing before prices are loaded', async () => {
    const { grid, asked } = setUp(0, [])
    await grid.load()
    expect(grid.current()).toBeNull()
    expect(asked).toEqual([])
  })
})
