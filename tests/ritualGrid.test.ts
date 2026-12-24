import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { isPackaged: false, getAppPath: () => '' } }))
import type { PriceEntry } from '../src/shared/types'
import type { OcrLine } from '../src/main/scan/matcher'
import { type GridLook, type GridResult, GridMemory, HOLD_MS, gridMatches, ritualGridGuess } from '../src/main/scan/ritualGrid'
import { OcrClient } from '../src/main/scan/ocrClient'
import { PanelScanner, type PanelLabels } from '../src/main/scan/panelScanner'
import { buildCatalog } from '../src/main/scan/matcher'

const entry = (name: string, divine: number): PriceEntry => ({
  id: name.toLowerCase().replace(/\W+/g, '-'),
  name,
  category: 'Ritual',
  image: null,
  divine,
  exalted: divine * 300,
  chaos: null,
  volume: null,
  change7d: null
})
const word = (text: string, x: number, y: number, w = 10, h = 12): OcrLine => ({ text, words: [{ text, x, y, w, h }] })

describe('ritualGridGuess', () => {
  it('places the grid under the FAVOURS title, scaled to the game height', () => {
    const g = ritualGridGuess([word('FAVOURS', 576, 143, 94, 19)], 1080)!
    expect(g.cols).toBe(12)
    expect(g.rows).toBe(10)
    expect(g.x).toBeCloseTo(307.4, 0)
    expect(g.y).toBe(266)
    const small = ritualGridGuess([word('Favours', 500, 100, 70, 14)], 720)!
    expect(small.cell).toBeCloseTo(35.07, 1)
  })
  it('needs the title', () => {
    expect(ritualGridGuess([word('TRIBUTE', 600, 220)], 1080)).toBeNull()
  })
})

describe('gridMatches', () => {
  const items = new Map([
    ['Art/A', [entry('Omen of Amelioration', 0.5)]],
    ['Art/B', [entry('Omen of Light', 2), entry('Omen of Dark', 1)]]
  ])
  const res = (cells: GridResult['cells']): GridResult => ({ x: 300, y: 200, cell: 50, cells })
  it('labels clear matches on their cell and reads the stack count', () => {
    const got = gridMatches(res([{ col: 1, row: 2, key: 'Art/A', score: 0.93, second: 0.8 }]), items, [word('3', 352, 302)])
    expect(got).toHaveLength(1)
    expect(got[0]).toMatchObject({ quantity: 3, confidence: 'sure', place: 'cell', box: { x: 350, y: 300, w: 50, h: 50 } })
  })
  it('drops weak or close calls', () => {
    expect(gridMatches(res([{ col: 0, row: 0, key: 'Art/A', score: 0.7, second: 0.4 }]), items, [])).toEqual([])
    expect(gridMatches(res([{ col: 0, row: 0, key: 'Art/A', score: 0.9, second: 0.89 }]), items, [])).toEqual([])
  })
  it('shows the cheaper of two items sharing a picture, as unsure', () => {
    const [m] = gridMatches(res([{ col: 0, row: 0, key: 'Art/B', score: 0.95, second: 0.6 }]), items, [])
    expect(m.entry.name).toBe('Omen of Dark')
    expect(m.confidence).toBe('unsure')
  })
})

describe('gridMatches with uniques', () => {
  it('covers all the cells of the item, takes the plain base and stays approximate', () => {
    const unique = (name: string, base: string, divine: number): PriceEntry => ({ ...entry(name, divine), id: `unique:${base}` })
    const items = new Map([['Art/V', [unique('Bristleboar', 'runemastered-leather-vest', 0.03), unique('Bristleboar', 'leather-vest', 0.002)]]])
    const cells = [{ col: 0, row: 5, w: 2, h: 3, key: 'Art/V', score: 0.94, second: 0.6 }]
    const [m] = gridMatches({ x: 300, y: 200, cell: 50, cells }, items, [word('7', 302, 452)])
    expect(m).toMatchObject({ quantity: 1, confidence: 'unsure', box: { x: 300, y: 450, w: 100, h: 150 }, cell: { size: 50 } })
    expect(m.entry.id).toBe('unique:leather-vest')
  })
})

// Runs only where a real screenshot and omen pictures sit in tests/local (not committed: the
// pictures are GGG's art) and the screen reader has been built.
const exe = join(__dirname, '../native/ocr/target/release/poeasy-ocr.exe')
const shot = join(__dirname, 'local/ritual-1.webp')
const art = join(__dirname, 'local/art')
const local = existsSync(exe) && existsSync(shot) && existsSync(join(art, 'index.json'))
describe.skipIf(!local)('Ritual grid on a real screenshot', () => {
  it('goes through the client the app uses', async () => {
    const index = JSON.parse(readFileSync(join(art, 'index.json'), 'utf8')) as Record<string, string>
    const client = new OcrClient(exe)
    client.setIcons(Object.entries(index).map(([key, file]) => ({ key, path: join(art, file) })))
    try {
      const res = await client.grid(ritualGridGuess([word('FAVOURS', 576, 143, 94, 19)], 1079)!, shot)
      expect(res.cells.filter((c) => c.score >= 0.84).sort((a, b) => a.row - b.row).map((c) => [c.col, c.row, c.key])).toEqual([
        [0, 0, 'Omen of Amelioration'],
        [0, 2, 'Omen of Dextral Crystallisation'],
        [0, 3, 'Omen of Amelioration'],
        [0, 9, 'Omen of Greater Exaltation']
      ])
    } finally {
      client.dispose()
    }
  })
  it('finds the omens and nothing on the gear', () => {
    const index = JSON.parse(readFileSync(join(art, 'index.json'), 'utf8')) as Record<string, string>
    const items = new Map(Object.entries(index).map(([name, file]) => [name, [entry(name, 1)]]))
    const guess = ritualGridGuess([word('FAVOURS', 576, 143, 94, 19)], 1079)!
    const reqs = [
      { id: 1, cmd: 'icons', items: Object.entries(index).map(([key, file]) => ({ key, path: join(art, file) })) },
      { id: 2, cmd: 'grid', ...guess, reach: 10, min: 0.6, path: shot }
    ]
    const out = spawnSync(exe, [], { input: reqs.map((r) => JSON.stringify(r)).join('\n') + '\n', encoding: 'utf8' })
    const reply = out.stdout.split('\n').filter(Boolean).map((l) => JSON.parse(l)).find((r) => r.id === 2)
    const got = gridMatches(reply as GridResult, items, []).sort((a, b) => a.box.y - b.box.y)
    expect(got.map((m) => [Math.round((m.box.x - reply.x) / reply.cell), Math.round((m.box.y - reply.y) / reply.cell), m.entry.name])).toEqual([
      [0, 0, 'Omen of Amelioration'],
      [0, 2, 'Omen of Dextral Crystallisation'],
      [0, 3, 'Omen of Amelioration'],
      [0, 9, 'Omen of Greater Exaltation']
    ])
  })
})

describe('PanelScanner on the Ritual window', () => {
  it('asks for the grid under the title and labels what it matches', async () => {
    const lines = [word('FAVOURS', 576, 143, 94, 19), word('4,943 TRIBUTE', 578, 220)]
    const grid = vi.fn(async () => ({ x: 307, y: 266, cell: 52.6, cells: [{ col: 0, row: 9, key: 'Art/G', score: 0.93, second: 0.8 }] }))
    const ocr = { unavailable: null, read: async () => ({ changed: true, fingerprint: 'a', lines, ms: 5 }), grid } as unknown as OcrClient
    const scanner = new PanelScanner(ocr, {
      area: () => ({ x: 0, y: 0, width: 1920, height: 1080 }),
      catalog: () => buildCatalog([entry('Divine Orb', 1)]),
      gridItems: () => new Map([['Art/G', [entry('Omen of Greater Exaltation', 0.2)]]])
    })
    const labels = new Promise<PanelLabels>((resolve) => scanner.once('labels', resolve))
    scanner.setActive(true, true)
    const got = await labels
    scanner.dispose()
    expect(grid).toHaveBeenCalledWith(expect.objectContaining({ cols: 12, rows: 10, y: 266 }))
    expect(got.matches.map((m) => [m.entry.name, m.place, m.box.y])).toEqual([['Omen of Greater Exaltation', 'cell', 266 + 9 * 52.6]])
  })
})

describe('PanelScanner fast Ritual reads', () => {
  const lines = [word('FAVOURS', 576, 143, 94, 19), word('4,943 TRIBUTE', 578, 220)]
  const hit = { x: 307, y: 266, cell: 52.6, print: 'p', cells: [{ col: 0, row: 9, key: 'Art/G', score: 0.93, second: 0.8 }] }
  const open: GridLook = { lines: 0.85, changed: false, sameHead: true, head: 'h' }
  const gone: GridLook = { lines: 0.18, changed: true, sameHead: false, head: 'x' }
  const scan = (looks: GridLook[]) => {
    const read = vi.fn(async () => ({ changed: true, fingerprint: 'a', lines: read.mock.calls.length > 1 ? [] : lines, ms: 5 }))
    const grid = vi.fn(async () => hit)
    const look = vi.fn(async () => looks.shift() ?? gone)
    const scanner = new PanelScanner({ unavailable: null, read, grid, look } as unknown as OcrClient, {
      area: () => ({ x: 0, y: 0, width: 1920, height: 1080 }),
      catalog: () => buildCatalog([entry('Divine Orb', 1)]),
      gridItems: () => new Map([['Art/G', [entry('Omen of Greater Exaltation', 0.2)]]])
    })
    const shown: number[] = []
    const cleared = new Promise<void>((resolve) =>
      scanner.on('labels', (l: PanelLabels) => {
        shown.push(l.matches.length)
        if (!l.matches.length) resolve()
      })
    )
    scanner.setActive(true, true)
    return { read, grid, look, shown, scanner, cleared }
  }

  it('matches pictures again only when they changed, and drops the tags at the first look without a window', async () => {
    const s = scan([{ ...open, changed: true }, open, open, open])
    await s.cleared
    s.scanner.dispose()
    // One full read with its grid, one grid for the change, then looks alone: no wait for another read.
    expect(s.read).toHaveBeenCalledTimes(1)
    expect(s.grid).toHaveBeenCalledTimes(2)
    expect(s.look).toHaveBeenCalledTimes(5)
    expect(s.shown).toEqual([1, 0])
  })

  it('keeps the tags while the title still shows under a huge description', async () => {
    const s = scan([open, { ...open, lines: 0.28 }, { ...open, lines: 0.28 }, open])
    await s.cleared
    s.scanner.dispose()
    expect(s.look).toHaveBeenCalledTimes(5)
    expect(s.shown).toEqual([1, 0])
  })
})

describe('steady Ritual tags', () => {
  const items = new Map([
    ['Art/A', [entry('Omen of Amelioration', 0.1)]],
    ['Art/B', [entry('Omen of Light', 2)]]
  ])
  type Cell = GridResult['cells'][number]
  const cell = (col: number, row: number, key: string, more: Partial<Cell> = {}): Cell => ({ col, row, key, score: 0.95, second: 0.6, ...more })
  const found = (cells: Cell[], lines: OcrLine[] = []) => gridMatches({ x: 300, y: 200, cell: 50, cells }, items, lines)
  const names = (ms: ReturnType<typeof found>): string[] => ms.map((m) => `${m.cell!.col},${m.cell!.row} ${m.quantity}x ${m.entry.name} ${m.confidence}`)

  it('keeps a covered cell for a moment, then lets it go', () => {
    const mem = new GridMemory()
    const both = names(mem.steady(found([cell(0, 0, 'Art/A'), cell(1, 2, 'Art/B')]), 0))
    expect(both).toHaveLength(2)
    expect(names(mem.steady(found([cell(1, 2, 'Art/B')]), 300))).toEqual(both)
    expect(names(mem.steady(found([cell(1, 2, 'Art/B')]), HOLD_MS))).toEqual(both)
    expect(names(mem.steady(found([cell(1, 2, 'Art/B')]), HOLD_MS + 1))).toEqual([both[1]])
  })

  it('does not let one read change a count or its certainty', () => {
    const mem = new GridMemory()
    const first = names(mem.steady(found([cell(0, 0, 'Art/A')], [word('3', 302, 203)]), 0))
    expect(first).toEqual(['0,0 3x Omen of Amelioration sure'])
    expect(names(mem.steady(found([cell(0, 0, 'Art/A', { second: 0.9 })]), 250))).toEqual(first)
  })

  it('shows a new item at once, also when it covers the old one', () => {
    const mem = new GridMemory()
    mem.steady(found([cell(0, 0, 'Art/A')]), 0)
    expect(names(mem.steady(found([cell(0, 0, 'Art/B')]), 250))).toEqual(['0,0 1x Omen of Light sure'])
    mem.steady(found([cell(1, 1, 'Art/A')]), 500)
    expect(names(mem.steady(found([cell(0, 0, 'Art/B', { w: 2, h: 3 })]), 750))).toEqual(['0,0 1x Omen of Light sure'])
  })

  it('sends the tags once while the mouse passes over the items', async () => {
    const a = cell(0, 0, 'Art/A')
    const b = cell(1, 2, 'Art/B')
    const reads = [[a, b], [b], [a, b], [a], [a, b], [b], [a, b]]
    const lines = [word('FAVOURS', 576, 143, 94, 19), word('Omen of Light', 700, 400, 90, 14)]
    let done = (): void => undefined
    const all = new Promise<void>((resolve) => (done = resolve))
    const grid = vi.fn(async () => {
      const cells = reads.shift()
      if (!cells) done()
      return { x: 307, y: 266, cell: 52.6, cells: cells ?? [a, b] }
    })
    const look = async (): Promise<GridLook> => ({ lines: 0.6, changed: true, sameHead: true, head: 'h' })
    const ocr = { unavailable: null, read: async () => ({ changed: true, fingerprint: 'a', lines, ms: 5 }), grid, look } as unknown as OcrClient
    const scanner = new PanelScanner(ocr, {
      area: () => ({ x: 0, y: 0, width: 1920, height: 1080 }),
      catalog: () => buildCatalog([entry('Omen of Light', 2)]),
      gridItems: () => items
    })
    const sent: number[] = []
    scanner.on('labels', (l: PanelLabels) => sent.push(l.matches.length))
    scanner.setActive(true, true)
    await all
    scanner.dispose()
    expect(sent).toEqual([2])
  })
})

// Every priced picture against three real windows, greyed-out items included. The items in the
// second one were named by the user; its omen is partly covered by another tool's price tag.
const grid = join(__dirname, 'local/grid')
const shots = [1, 2, 3].map((n) => join(__dirname, `local/ritual-${n}.webp`))
const localGrid = existsSync(exe) && existsSync(join(grid, 'index.json')) && shots.every((s) => existsSync(s))
describe.skipIf(!localGrid)('Uniques and greyed-out items on real screenshots', () => {
  it('names every item and nothing else', async () => {
    const index = JSON.parse(readFileSync(join(grid, 'index.json'), 'utf8')) as { key: string; file: string; w?: number; h?: number }[]
    const client = new OcrClient(exe)
    client.setIcons(index.map(({ file, ...i }) => ({ ...i, path: join(grid, file) })))
    const items = new Map(index.map((i) => [i.key, [entry(i.key, 1)]]))
    const named = async (path: string, x: number, y: number): Promise<string[]> => {
      const res = await client.grid({ x, y, cell: 52.6, cols: 12, rows: 10 }, path)
      return gridMatches(res, items, []).map((m) => `${String.fromCharCode(65 + m.cell!.col)}${m.cell!.row + 1} ${m.entry.name}`).sort()
    }
    try {
      expect(await named(shots[0], 307, 266)).toEqual(
        [
          'A1 Omen of Amelioration', 'A2 Yoke of Suffering', 'A3 Omen of Dextral Crystallisation', 'A4 Omen of Amelioration',
          'A5 Blood Price', 'A7 Nascent Hope', 'A8 Aurseize', 'A10 Omen of Greater Exaltation', 'B1 Wanderlust', 'B3 Birth of Fury',
          "C5 Obern's Bastion", 'C7 Bramblejack', "D1 Edyrn's Tusks", 'E4 Bushwhack'
        ].sort()
      )
      expect(await named(shots[1], 78, 182)).toEqual(
        ["A1 Coward's Legacy", "A2 Painter's Servant", "A4 Atsak's Sight", 'A6 Bristleboar', 'C1 Wandering Reliquary', 'C4 Deathrattle'].sort()
      )
      expect(await named(shots[2], 307, 266)).toEqual(
        [
          'A1 Omen of Amelioration', 'A2 Yoke of Suffering', 'A3 Omen of Dextral Crystallisation', 'A4 Omen of Dextral Crystallisation',
          'A5 Nascent Hope', 'A6 Omen of Amelioration', 'A7 Blood Price', 'A9 Omen of Sinistral Annulment', 'A10 Gifts from Above',
          'B1 Vis Mortis', 'B4 Cursecarver', 'B9 Beacon of Azis', 'B10 Omen of Sinistral Exaltation', 'C4 Hoghunt',
          'C8 Lochtonial Caress', 'C10 Omen of Resurgence', "D1 Doedre's Tenure"
        ].sort()
      )
    } finally {
      client.dispose()
    }
  })
})
