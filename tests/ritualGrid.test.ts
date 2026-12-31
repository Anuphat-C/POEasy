import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { isPackaged: false, getAppPath: () => '' } }))
import type { PriceEntry } from '../src/shared/types'
import type { OcrLine } from '../src/main/scan/matcher'
import { type GridResult, gridMatches, ritualGridGuess } from '../src/main/scan/ritualGrid'
import { OcrClient } from '../src/main/scan/ocrClient'
import { type PanelLabels, PanelReader } from '../src/main/scan/panelReader'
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
const line = (...parts: [text: string, x: number, w: number][]): OcrLine => ({
  text: parts.map((p) => p[0]).join(' '),
  words: parts.map(([text, x, w]) => ({ text, x, y: 0, w, h: 19 }))
})
const word = (text: string, x: number, y: number, w = 10, h = 12): OcrLine => ({ text, words: [{ text, x, y, w, h }] })

describe('ritualGridGuess', () => {
  it('places the grid under the FAVOURS title, scaled to the game height', () => {
    const g = ritualGridGuess([word('FAVOURS', 576, 143, 94, 19)], 1080)!
    expect(g.cols).toBe(12)
    expect(g.rows).toBe(10)
    expect(g.x).toBeCloseTo(307.4, 0)
    expect(g.y).toBe(266)
    const small = ritualGridGuess([word('FAVOURS', 500, 100, 70, 14)], 720)!
    expect(small.cell).toBeCloseTo(35.07, 1)
  })
  it('finds the same place without the title, from the tribute counter or the button', () => {
    const down = (l: OcrLine, y: number): OcrLine => ({ ...l, words: l.words.map((w) => ({ ...w, y })) })
    const counter = down(line(['4,943', 578, 55], ['TRIBUTE', 642, 87]), 218)
    const button = down(line(['OFFER', 526, 42], ['TRIBUTE', 573, 59], ['TO', 636, 20], ['THE', 660, 27], ['KING', 691, 35]), 879)
    for (const l of [counter, button]) {
      const g = ritualGridGuess([l], 1080)!
      expect(Math.abs(g.x - 307.4)).toBeLessThan(2)
      expect(Math.abs(g.y - 266)).toBeLessThan(2)
    }
  })
  it('needs one of them, not the objective "Ritual Favours"', () => {
    expect(ritualGridGuess([line(['Ritual', 623, 30], ['Favours', 656, 41]), word('Tribute: 40', 600, 220)], 1080)).toBeNull()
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

describe('PanelReader', () => {
  const title = [word('FAVOURS', 576, 143, 94, 19), word('4,943 TRIBUTE', 578, 220)]
  const rows = (...texts: string[]): OcrLine[] =>
    texts.map((text, i) => ({ text, words: text.split(' ').map((t, j, all) => ({ text: t, x: 485 - (all.length - j) * 60, y: 100 + i * 42, w: 60, h: 14 })) }))
  const items = new Map([
    ['Art/G', [entry('Omen of Greater Exaltation', 0.2)]],
    ['Art/L', [entry('Omen of Light', 2)]]
  ])
  const cells = [
    { col: 0, row: 9, key: 'Art/G', score: 0.93, second: 0.8 },
    { col: 1, row: 0, key: 'Art/L', score: 0.93, second: 0.8 }
  ]
  const setup = (first: OcrLine[], second: OcrLine[] = first, pictures: typeof items | null = items) => {
    const read = vi.fn(async () => ({ lines: first, ms: 5 }))
    const again = vi.fn(async () => ({ lines: second, ms: 5 }))
    const grid = vi.fn(async () => ({ x: 307, y: 266, cell: 52.6, cells }))
    const reader = new PanelReader({ unavailable: null, read, again, grid } as unknown as OcrClient, {
      area: () => ({ x: 0, y: 0, width: 1920, height: 1080 }),
      catalog: () => buildCatalog([entry('Divine Orb', 1), entry('Exalted Orb', 0.01)]),
      gridItems: () => pictures
    })
    const shown: string[][] = []
    reader.on('labels', (l: PanelLabels) => shown.push(l.matches.map((m) => `${m.quantity}x ${m.entry.name}`)))
    return { reader, read, again, grid, shown }
  }

  it('copies the screen once for each press and never by itself', async () => {
    const s = setup(title)
    await new Promise((r) => setTimeout(r, 30))
    expect(s.read).not.toHaveBeenCalled()
    expect(await s.reader.press()).toBe('shown')
    expect(s.read).toHaveBeenCalledTimes(1)
    expect(s.again).not.toHaveBeenCalled()
    expect(s.grid).toHaveBeenCalledWith(expect.objectContaining({ cols: 12, rows: 10, y: 266 }))
    expect(s.shown).toEqual([['1x Omen of Greater Exaltation', '1x Omen of Light']])
    await new Promise((r) => setTimeout(r, 30))
    expect(s.read).toHaveBeenCalledTimes(1)
  })
  it('says the pictures are on their way, and compares nothing until they are there', async () => {
    const s = setup(title, title, null)
    expect(await s.reader.press()).toBe('no-pictures')
    expect(s.grid).not.toHaveBeenCalled()
    expect(s.shown).toEqual([])
  })
  it('reads the same picture once more when the title was missed', async () => {
    const s = setup([], title)
    expect(await s.reader.press()).toBe('shown')
    expect(s.read).toHaveBeenCalledTimes(1)
    expect(s.again).toHaveBeenCalledTimes(1)
  })
  it('shows Expedition rows at once and completes them', async () => {
    const s = setup(rows('Divine Orb', '2x Exalted Orb', '1x Divine Orb'), rows('3x Divine Orb', '2x Exalted Orb', '1x Divine Orb'))
    expect(await s.reader.press()).toBe('shown')
    expect(s.shown).toEqual([
      ['1x Divine Orb', '2x Exalted Orb', '1x Divine Orb'],
      ['3x Divine Orb', '2x Exalted Orb', '1x Divine Orb']
    ])
    expect(s.grid).not.toHaveBeenCalled()
  })
  it('takes the old prices away when the panel is gone, and says so', async () => {
    const s = setup(title)
    await s.reader.press()
    s.read.mockResolvedValue({ lines: [], ms: 5 })
    s.again.mockResolvedValue({ lines: [], ms: 5 })
    expect(await s.reader.press()).toBe('no-panel')
    expect(s.shown.at(-1)).toEqual([])
  })
  it('drops the tag of a favour that is clicked, and all of them on any other click', async () => {
    const s = setup(title)
    await s.reader.press()
    s.reader.clicked(307 + 60, 266 + 10)
    expect(s.shown.at(-1)).toEqual(['1x Omen of Greater Exaltation'])
    s.reader.clicked(600, 200)
    expect(s.shown.at(-1)).toEqual([])
  })
  it('does not bring back tags the player closed while the read was under way', async () => {
    const s = setup(title)
    const press = s.reader.press()
    s.reader.clear()
    await press
    expect(s.shown).toEqual([])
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
