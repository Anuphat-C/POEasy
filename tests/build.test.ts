import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import {
  BuildCodeError,
  decodeBuildCode,
  parseBuildInput,
  readBuildHeader
} from '../src/main/build/buildCode'
import { findBuildsFolder, listLocalBuilds } from '../src/main/build/localBuilds'
import { type BuildSheetRow, type BuildStatRow, diffSheets, dpsStatFor, formatRowDiff, formatStatValue, impactChips, invertRows } from '../src/shared/build'
import { mergeConfig } from '../src/shared/config'

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<PathOfBuilding2>
	<Build level="91" className="Huntress" ascendClassName="Amazon" targetVersion="0_1" mainSocketGroup="8">
	</Build>
</PathOfBuilding2>`

/** Encodes XML the way Path of Building's Export button does. */
const encode = (xml: string): string =>
  deflateSync(Buffer.from(xml, 'utf8')).toString('base64').replace(/\+/g, '-').replace(/\//g, '_')

describe('parseBuildInput', () => {
  it('reads a pasted code, ignoring line breaks', () => {
    const code = encode(XML)
    const input = parseBuildInput(`  ${code.slice(0, 20)}\n${code.slice(20)}  `)
    expect(input).toEqual({ kind: 'code', code })
  })

  it('turns pobb.in and pastebin links into their raw text address', () => {
    expect(parseBuildInput('https://pobb.in/bVP8zkO37UC4')).toMatchObject({
      kind: 'link',
      rawUrl: 'https://pobb.in/bVP8zkO37UC4/raw',
      id: 'bVP8zkO37UC4'
    })
    expect(parseBuildInput('https://pastebin.com/abc123')).toMatchObject({
      rawUrl: 'https://pastebin.com/raw/abc123'
    })
    expect(parseBuildInput('https://pastebin.com/raw/abc123')).toMatchObject({
      rawUrl: 'https://pastebin.com/raw/abc123'
    })
  })

  it('refuses other sites and text that is not a code', () => {
    expect(() => parseBuildInput('https://example.com/build')).toThrow(BuildCodeError)
    expect(() => parseBuildInput('my build is great!')).toThrow(/does not look like/)
    expect(() => parseBuildInput('   ')).toThrow(BuildCodeError)
  })

  it('accepts raw XML', () => {
    expect(parseBuildInput(XML)).toEqual({ kind: 'xml', xml: XML })
  })
})

describe('decodeBuildCode', () => {
  it('returns the build XML', () => {
    expect(decodeBuildCode(encode(XML))).toBe(XML)
  })

  it('explains a Path of Exile 1 build', () => {
    expect(() => decodeBuildCode(encode('<?xml version="1.0"?>\n<PathOfBuilding>\n</PathOfBuilding>'))).toThrow(
      /Path of Exile 1/
    )
  })

  it('explains a damaged code', () => {
    expect(() => decodeBuildCode('eNrtPdty3Dayz5mvYKlq')).toThrow(/incomplete or damaged/)
  })
})

describe('readBuildHeader', () => {
  it('reads class, ascendancy and level', () => {
    expect(readBuildHeader(XML)).toEqual({ level: 91, className: 'Huntress', ascendancy: 'Amazon' })
  })

  it('treats ascendancy None as no ascendancy', () => {
    const xml = XML.replace('Amazon', 'None')
    expect(readBuildHeader(xml).ascendancy).toBeNull()
  })
})

describe('local builds', () => {
  it('finds PoB builds, newest first, with sub folders and headers', async () => {
    const docs = mkdtempSync(join(tmpdir(), 'poeasy-docs-'))
    const builds = join(docs, 'Path of Building (PoE2)', 'Builds')
    mkdirSync(join(builds, 'League start'), { recursive: true })
    writeFileSync(join(builds, 'Old.xml'), XML)
    writeFileSync(join(builds, 'League start', 'Witch.xml'), XML.replace('Huntress', 'Witch').replace('Amazon', 'Infernalist'))
    writeFileSync(join(builds, 'notes.xml'), '<notes/>')
    writeFileSync(join(builds, 'readme.txt'), 'hi')
    const old = new Date(Date.now() - 86_400_000)
    const { utimesSync } = await import('node:fs')
    utimesSync(join(builds, 'Old.xml'), old, old)

    const folder = await findBuildsFolder(docs)
    expect(folder).toBe(builds)
    const list = await listLocalBuilds(folder)
    expect(list.builds.map((b) => b.name)).toEqual(['Witch', 'Old'])
    expect(list.builds[0]).toMatchObject({ folder: 'League start', className: 'Witch', ascendancy: 'Infernalist', level: 91 })
  })

  it('uses the build folder from PoB settings', async () => {
    const docs = mkdtempSync(join(tmpdir(), 'poeasy-docs-'))
    const custom = mkdtempSync(join(tmpdir(), 'poeasy-builds-'))
    mkdirSync(join(docs, 'Path of Building (PoE2)'), { recursive: true })
    writeFileSync(
      join(docs, 'Path of Building (PoE2)', 'Settings.xml'),
      `<PathOfBuilding2><Misc buildPath="${custom.replace(/\\/g, '/')}/" /></PathOfBuilding2>`
    )
    expect((await findBuildsFolder(docs))?.replace(/\\/g, '/')).toBe(custom.replace(/\\/g, '/'))
  })

  it('reports no folder when PoB (PoE2) was never run', async () => {
    const docs = mkdtempSync(join(tmpdir(), 'poeasy-docs-'))
    expect(await findBuildsFolder(docs)).toBeNull()
    expect(await listLocalBuilds(null)).toEqual({ folder: null, builds: [] })
  })
})

const row = (stat: string, diff: number, before: number, extra: Partial<BuildStatRow> = {}): BuildStatRow => ({
  group: 'player',
  stat,
  label: stat,
  diff,
  before,
  after: before + diff,
  fmt: '.1f',
  better: diff > 0,
  ...extra
})

describe('build impact', () => {
  it('judges damage by Full DPS only when the build has it', () => {
    expect(dpsStatFor({ FullDPS: 0, CombinedDPS: 5000 })).toBe('CombinedDPS')
    expect(dpsStatFor({ FullDPS: 9000, CombinedDPS: 5000 })).toBe('FullDPS')
    expect(dpsStatFor({ MinionFullDPS: 100 })).toBe('MinionFullDPS')
    expect(dpsStatFor(null)).toBe('CombinedDPS')
  })

  it('picks damage, effective HP, pools and resistances, in that order', () => {
    const rows = [
      row('AverageDamage', -724, 17072),
      row('Life', 71, 2407, { fmt: 'd' }),
      row('CombinedDPS', -2483.8, 56623, { percent: -4.386 }),
      row('FireResist', -12, 75, { fmt: 'd', better: false }),
      row('TotalEHP', -2517.7, 12155, { percent: -20.7, better: false }),
      row('Int', 13, 94, { fmt: 'd' })
    ]
    const chips = impactChips(rows, 'CombinedDPS')
    expect(chips.map((c) => [c.key, c.text])).toEqual([
      ['dps', '−4.4%'],
      ['ehp', '−20.7%'],
      ['Life', '+71'],
      ['FireResist', '−12%']
    ])
    expect(chips[0].better).toBe(false)
    expect(chips[2].better).toBe(true)
  })

  it('falls back to hit DPS and minion DPS', () => {
    expect(impactChips([row('TotalDPS', 500, 1000)], 'FullDPS')[0]).toMatchObject({ label: 'DPS', text: '+50.0%' })
    const minion = row('FullDPS', 200, 1000, { group: 'minion' })
    expect(impactChips([minion], 'MinionFullDPS')[0]).toMatchObject({ label: 'Minion DPS', text: '+20.0%' })
  })

  it('formats a row like PoB, with separators', () => {
    expect(formatRowDiff(row('TotalDPS', -2397.03, 56515))).toBe('−2,397.0')
    expect(formatRowDiff(row('Life', 71, 2407, { fmt: 'd' }))).toBe('+71')
  })
})

describe('config', () => {
  it('keeps a valid build source and drops a broken one', () => {
    expect(mergeConfig({ buildSource: { kind: 'file', name: 'Witch', path: 'C:/b/Witch.xml' } }).buildSource).toEqual({
      kind: 'file',
      name: 'Witch',
      path: 'C:/b/Witch.xml'
    })
    expect(mergeConfig({ buildSource: { kind: 'file', name: 'Witch' } }).buildSource).toBeNull()
    expect(mergeConfig({ buildSource: 'nope' }).buildSource).toBeNull()
    expect(mergeConfig({}).buildSource).toBeNull()
  })
})

describe('formatStatValue', () => {
  it('follows PoB formats', () => {
    expect(formatStatValue(22187.24, '.1f')).toBe('22,187.2')
    expect(formatStatValue(75, 'd%%')).toBe('75%')
    expect(formatStatValue(0.79, '.2fs')).toBe('0.79s')
    expect(formatStatValue(4, '.1fm')).toBe('4.0m')
    expect(formatStatValue(-12, 'd%%', true)).toBe('−12%')
    expect(formatStatValue(1500.5, '1.f', true)).toBe('+1,501')
  })
})

describe('invertRows', () => {
  it('reads a removal as what the item gives', () => {
    const removal: BuildStatRow = { group: 'player', stat: 'Life', label: 'Total Life', diff: -936, before: 4694, after: 3758, fmt: 'd', better: false, percent: -19.9 }
    const [g] = invertRows([removal])
    expect(g).toMatchObject({ before: 3758, after: 4694, diff: 936, better: true })
    expect(g.percent).toBeCloseTo(24.9, 1)
  })
  it('drops the percent when the stat was zero without the item', () => {
    const removal: BuildStatRow = { group: 'player', stat: 'EnergyShield', label: 'Energy Shield', diff: -519, before: 519, after: 0, fmt: 'd', better: false, percent: -100 }
    expect(invertRows([removal])[0].percent).toBeUndefined()
  })
})

describe('diffSheets', () => {
  const row = (key: string, value: number, extra: Partial<BuildSheetRow> = {}): BuildSheetRow => ({
    group: 'player',
    key,
    label: key,
    value,
    fmt: 'd',
    ...extra
  })
  it('lists only stats that print differently, judged like PoB', () => {
    const before = [row('Life', 1000), { group: 'player' as const, sep: true }, row('Mana', 500), row('Cost', 20, { lowerIsBetter: true }), row('Gone', 5)]
    const after = [row('Life', 1000.2), row('Mana', 450), row('Cost', 15, { lowerIsBetter: true }), row('New', 3)]
    const rows = diffSheets(before, after)
    expect(rows.map((r) => [r.label, r.diff, r.better])).toEqual([
      ['Mana', -50, false],
      ['Cost', -5, true],
      ['New', 3, true],
      ['Gone', -5, false]
    ])
    expect(rows[0].percent).toBeCloseTo(-10)
  })
  it('keeps minion and character stats apart', () => {
    const rows = diffSheets([row('Life', 100, { group: 'minion' })], [row('Life', 100), row('Life', 120, { group: 'minion' })])
    expect(rows.map((r) => [r.group, r.diff])).toEqual([
      ['player', 100],
      ['minion', 20]
    ])
  })
})
