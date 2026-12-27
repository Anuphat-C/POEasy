import { appendFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ app: { getVersion: () => '0.0.0' } }))

import { searchKeys } from '../src/main/chatCommand'
import { VK } from '../src/main/input'
import { exchangeLink, offersToShow, readOffers } from '../src/main/pricecheck/exchange'
import { parseItemText } from '../src/main/pricecheck/parser'
import { CraftLog, csvRow, fileName } from '../src/main/tools/craftLog'
import { GameLog, isPeaceful, readLines } from '../src/main/tools/gameLog'
import { Sheets } from '../src/main/tools/sheets'
import { Stopwatch } from '../src/main/tools/stopwatch'
import { DEFAULT_CONFIG, mergeConfig } from '../src/shared/config'
import { referenceLinks } from '../src/shared/links'
import { commandProblem, fillCommand, markKey, markOf, nextMark, setMark, stopwatchText } from '../src/shared/tools'
import { onLevelRange, sharePercent, xpShare } from '../src/shared/xp'

let dir = ''
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'poeasy-tools-'))
})
afterAll(() => rm(dir, { recursive: true, force: true }))

const ring = (mods: string, more = ''): string => `Item Class: Rings
Rarity: Rare
Gale Coil
Sapphire Ring
--------
Item Level: 81
--------
${mods}${more}`
const LIFE = '{ Prefix Modifier "Hale" (Tier: 5) — Life }\n+70(60-79) to maximum Life\n'
const COLD = '{ Suffix Modifier "of the Ice" (Tier: 4) — Elemental, Cold, Resistance }\n+20(20-25)% to Cold Resistance\n'

describe('waystone marks', () => {
  it('know a mod by its words, whatever it rolled', () => {
    const marks = setMark([], 'Monsters deal 35% of Damage as Extra Fire', 'danger')
    expect(markOf(marks, 'Monsters deal 28% of Damage as Extra Fire')).toBe('danger')
    expect(markOf(marks, 'Monsters deal 28% of Damage as Extra Cold')).toBeNull()
    expect(markKey('+(10-20)% to X')).toBe(markKey('+(10-20)% to X'))
  })
  it('go round and end with no mark', () => {
    expect([nextMark(null), nextMark('danger'), nextMark('warn'), nextMark('good')]).toEqual(['danger', 'warn', 'good', null])
    expect(setMark([{ text: 'A #%', mark: 'warn' }], 'a 5%', null)).toEqual([])
  })
})

describe('chat commands', () => {
  it('are commands or answers, never public chat or two lines', () => {
    expect([commandProblem('/hideout'), commandProblem('@last thanks')]).toEqual([null, null])
    for (const bad of ['', 'hello', '#hi', '$sell', '@Someone hi', '@last', '/a\n/b', '/ x']) expect(commandProblem(bad), bad).not.toBeNull()
  })
  it('put in the name of the last whisper', () => {
    expect(fillCommand('@last thanks', 'Bob')).toBe('@Bob thanks')
    expect(fillCommand('/invite @last', 'Bob')).toBe('/invite Bob')
    expect(fillCommand('/invite @last', null)).toBeNull()
    expect(fillCommand('/hideout', null)).toBe('/hideout')
  })
  it('search with Ctrl+F, the text and Enter, after letting held keys go', () => {
    expect(searchKeys('a', [VK.ALT])).toEqual([
      { vk: VK.ALT, up: true },
      { vk: VK.CONTROL, up: false }, { vk: VK.F, up: false }, { vk: VK.F, up: true }, { vk: VK.CONTROL, up: true },
      { char: 'a', up: false }, { char: 'a', up: true },
      { vk: VK.ENTER, up: false }, { vk: VK.ENTER, up: true }
    ])
  })
})

describe('experience', () => {
  it('is whole near the own level and falls outside it', () => {
    expect([1, 15, 16, 47, 48, 64, 94].map(onLevelRange)).toEqual([3, 3, 4, 5, 6, 7, 7])
    expect([xpShare(94, 94), xpShare(70, 77)]).toEqual([1, 1])
    // (99 / (99 + 15^2.5))^1.3
    expect(xpShare(94, 79)).toBeCloseTo((99 / (99 + 15 ** 2.5)) ** 1.3, 6)
    expect(xpShare(70, 80)).toBeLessThan(1)
    expect(xpShare(94, 1)).toBe(0.01)
  })
  it('never calls a penalty 100%', () => {
    expect([1, 0.999, 0.634, 0.0512].map(sharePercent)).toEqual(['100%', '99%', '63%', '5.1%'])
  })
})

describe('the game log', () => {
  const at = '2026/12/20 16:24:21 196884171 3ef23181 [INFO Client 5228]'
  const zone = '2026/12/20 16:24:21 196884171 3ef23181 [DEBUG Client 35020] Generating level 79 area "MapBazaar" with seed 1'
  const nothing = { characters: [], area: null, lastWhisper: null }
  it('gives levels, zones and the last whisper', () => {
    const got = readLines(nothing, [
      `${at} : One (Witch) is now level 93`, `${at} : Two (Gemling Legionnaire) is now level 12`, `${at} : One (Lich) is now level 94`,
      zone, `${at} @From <TAG> Ann: hi`, `${at} @To Ben: hello`
    ])
    expect(got).toEqual({ characters: [{ name: 'One', level: 94 }, { name: 'Two', level: 12 }], area: { level: 79, code: 'MapBazaar' }, lastWhisper: 'Ben' })
  })
  it('is not fooled by what people write', () => {
    expect(readLines(nothing, [`${at} #Eve: : Eve (Witch) is now level 99`, `${at} $Eve: ] Generating level 1 area "X"`.replace('] Gen', 'Gen')])).toEqual(nothing)
    expect(readLines(nothing, [`${at} @From Eve: ] : Eve (Witch) is now level 99`])).toMatchObject({ characters: [], lastWhisper: 'Eve' })
  })
  it('knows places without monsters', () => {
    expect(['HideoutFelled', 'G1_town', 'MapBazaar'].map(isPeaceful)).toEqual([true, true, false])
  })
  it('reads what is there and follows what is added', async () => {
    const file = join(dir, 'Client.txt')
    await writeFile(file, `${at} : One (Witch) is now level 93\r\n${zone}\r\n`)
    const log = new GameLog()
    await log.set(true, file)
    expect(log.state).toMatchObject({ status: 'reading', characters: [{ name: 'One', level: 93 }], area: { level: 79 } })
    const changed = new Promise((r) => log.once('change', r))
    await appendFile(file, `${at} : One (Witch) is now level 94\r\n${at} half a li`)
    await changed
    expect(log.state.characters[0].level).toBe(94)
    await log.set(false, null)
    expect(log.state).toMatchObject({ status: 'off', characters: [] })
  })
  it('says when there is no file', async () => {
    const log = new GameLog()
    await log.set(true, join(dir, 'nowhere.txt'))
    expect(log.state.status).toBe('missing')
    log.stop()
  })
})

describe('the craft log', () => {
  it('writes a row for each item, with what came and went', async () => {
    const log = new CraftLog(join(dir, 'crafts'), () => new Date(2026, 11, 28, 9, 5, 7))
    expect(await log.add(ring(LIFE))).toBe('Craft log, item 1.')
    expect(await log.add(ring(LIFE + COLD))).toBe('Craft log, item 2: 1 added, 0 removed.')
    expect(await log.add(ring(COLD))).toBe('Craft log, item 3: 0 added, 1 removed.')
    const rows = (await readFile(join(dir, 'crafts', 'Craft 2026-12-28 09.05.csv'), 'utf8')).split('\r\n')
    expect(rows[0]).toBe('\ufeffTime,Base,Item level,Rarity,Quality,Sockets,Mods,Added,Removed')
    expect(rows[2]).toBe('2026-12-28 09:05:07,Sapphire Ring,81,Rare,,,"P5: +70 to maximum Life; S4: +20% to Cold Resistance",S4: +20% to Cold Resistance,')
    expect(rows[3].endsWith(',,P5: +70 to maximum Life')).toBe(true)
    expect(await log.add('nothing')).toMatch(/not an item/)
    expect(log.state).toMatchObject({ rows: 3, session: 'Craft 2026-12-28 09.05' })
  })
  it('never writes over an older file, and takes any name', async () => {
    const log = new CraftLog(join(dir, 'crafts'), () => new Date(2026, 11, 28, 9, 5, 7))
    await log.start()
    expect(log.state.session).toBe('Craft 2026-12-28 09.05 (2)')
    expect([fileName('my: ring/1?'), fileName('..\\..\\x'), fileName('con'), fileName(' . ')]).toEqual(['my ring 1', '.. .. x', 'con craft', ''])
    expect(csvRow(['a"b', 'c;d', null, 1])).toBe('"a""b","c;d",,1\r\n')
  })
})

describe('stopwatch and pictures', () => {
  it('counts on after a stop, and goes away on reset', () => {
    let t = 1000
    const w = new Stopwatch(() => t)
    w.toggle(); t += 5000; w.toggle(); t += 9000; w.toggle(); t += 1000; w.toggle()
    expect(w.state).toEqual({ startedAt: null, elapsed: 6000 })
    w.reset()
    expect([w.state, stopwatchText(65_900), stopwatchText(3_729_000)]).toEqual([null, '1:05', '1:02:09'])
  })
  it('keeps copies and serves nothing else', async () => {
    const source = join(dir, 'Boss map.PNG')
    await writeFile(source, 'png')
    const sheets = new Sheets(join(dir, 'sheets'))
    const sheet = await sheets.add(source)
    expect(sheet.name).toBe('Boss map')
    expect((await sheets.read(sheet.file))?.type).toBe('image/png')
    expect(await sheets.read('../Boss map.PNG')).toBeNull()
    await expect(sheets.add(join(dir, 'Client.txt'))).rejects.toThrow(/PNG/)
    await sheets.remove(sheet)
    expect(await sheets.read(sheet.file)).toBeNull()
  })
})

describe('looking an item up', () => {
  const sites = (text: string, base: string) => Object.fromEntries(referenceLinks(parseItemText(text)!, base, text).map((l) => [l.site, l.url]))
  it('opens its mods for gear and its own page for the rest', () => {
    const got = sites(ring(LIFE), 'Sapphire Ring')
    expect(got.wiki).toBe('https://www.poe2wiki.net/wiki/Sapphire_Ring')
    expect(got.poe2db).toBe('https://poe2db.tw/us/Rings#ModifiersCalc')
    expect(new URL(got.craftofexile).searchParams.get('eimport')).toBe(ring(LIFE))
    const orb = sites("Item Class: Stackable Currency\nRarity: Currency\nTul's Catalyst\n--------\nStack Size: 3/10\n", "Tul's Catalyst")
    expect([orb.poe2db, orb.craftofexile]).toEqual(['https://poe2db.tw/us/Tuls_Catalyst', undefined])
  })
})

describe('the exchange', () => {
  it('lists offers by the price of one', () => {
    const listing = (offers: unknown[]) => ({ listing: { indexed: '2026-12-20T00:00:00Z', account: { name: 'A#1' }, offers } })
    const got = readOffers(
      { result: {
        a: { id: 'a', ...listing([{ exchange: { currency: 'divine', amount: 1 }, item: { amount: 2, stock: 58 } }]) },
        b: { id: 'b', ...listing([{ exchange: { currency: 'exalted', amount: 30 }, item: { amount: 1, stock: 3 } }, { exchange: { currency: 'divine', amount: 0 }, item: { amount: 1 } }]) },
        c: null
      } },
      (n, c) => (c === 'divine' ? n : c === 'exalted' ? n / 300 : null)
    )
    expect(got.map((o) => [o.id, o.divine, o.stock])).toEqual([['b:0', 0.1, 3], ['a:0', 0.5, 58]])
    expect(readOffers(null, () => null)).toEqual([])
    const many = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [i, { id: `${i}`, ...listing([{ exchange: { currency: 'divine', amount: i + 1 }, item: { amount: 1, stock: 1 } }]) }]))
    const shown = offersToShow(readOffers({ result: many }, (n) => n, 20))
    // Under 10 is bait: only the last three of those nine, then the real ones.
    expect([shown.length, shown.slice(0, 5).map((o) => [o.divine, o.bait])]).toEqual([20, [[7, true], [8, true], [9, true], [10, false], [11, false]]])
    expect(JSON.parse(new URL(exchangeLink('Some League', 'divine')).searchParams.get('q')!).exchange).toMatchObject({ have: ['exalted', 'chaos'], want: ['divine'] })
  })
})

describe('settings of the tools', () => {
  it('drop what does not belong', () => {
    const got = mergeConfig({
      mapMods: [{ text: 'A', mark: 'danger' }, { text: 'B', mark: 'awful' }, null],
      searches: [{ id: '1', name: 'n', text: 't', hotkey: '' }, { name: 'no id' }],
      sheets: [{ id: '1', name: 'x', file: '../../secret.png' }, { id: '2', name: 'y', file: 'ab-1.png' }],
      hudPlace: 'middle', commands: 'x'
    })
    expect(got.mapMods).toEqual([{ text: 'A', mark: 'danger' }])
    expect(got.searches).toEqual([{ id: '1', name: 'n', text: 't', hotkey: null }])
    expect(got.sheets.map((s) => s.id)).toEqual(['2'])
    expect([got.hudPlace, got.commands, got.hotkeys.timer]).toEqual(['bottom', [], DEFAULT_CONFIG.hotkeys.timer])
  })
})
