// Runs the real build engine (poeasy-pob.exe + Path of Building). Skipped until
// `npm run build:pob` has fetched PoB and built the exe.
import { existsSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { PobClient } from '../src/main/build/pobClient'
import { type CraftData, craftableBases, essenceClass, makeBench, pickableBases, poe2dbPage } from '../src/shared/craft'
import { ALLOYS, EXTRA_ESSENCES, EXTRA_MODS } from '../src/shared/craftExpedition'
import type { BuildCompareResult, BuildDetails, BuildRemoveResult, BuildTree } from '../src/shared/build'
import type { Augment } from '../src/main/pricecheck/tryOn'
import type { BuildCalcs, CalcsCell } from '../src/shared/calcs'

const base = resolve('native/pob')
const paths = {
  exe: join(base, 'target', 'release', 'poeasy-pob.exe'),
  root: join(base, 'upstream'),
  userDir: mkdtempSync(join(tmpdir(), 'poeasy-pob-'))
}
const ready = existsSync(paths.exe) && existsSync(join(paths.root, 'src', 'Launch.lua'))

/** A level 60 character with no tree and nothing equipped. */
const BLANK = `<?xml version="1.0" encoding="UTF-8"?>
<PathOfBuilding2>
	<Build level="60" className="Warrior" ascendClassName="None" mainSocketGroup="1" viewMode="ITEMS"></Build>
</PathOfBuilding2>`

const RING = `Item Class: Rings
Rarity: Rare
Gale Coil
Sapphire Ring
--------
Requires: Level 33
--------
Item Level: 45
--------
+22% to Cold Resistance (implicit)
--------
+69 to maximum Life
9% increased Cast Speed
+13 to Intelligence
`

/** The blank character wearing the ring above. */
const WITH_RING = `<?xml version="1.0" encoding="UTF-8"?>
<PathOfBuilding2>
	<Build level="60" className="Warrior" ascendClassName="None" mainSocketGroup="1" viewMode="ITEMS" targetVersion="0_1"></Build>
	<Items activeItemSet="1">
		<Item id="1">
Rarity: RARE
Gale Coil
Sapphire Ring
Item Level: 45
Implicits: 1
+22% to Cold Resistance
+69 to maximum Life
+13 to Intelligence
		</Item>
		<ItemSet id="1"><Slot name="Ring 1" itemId="1"/></ItemSet>
	</Items>
</PathOfBuilding2>`

describe.skipIf(!ready)('build engine', () => {
  const pob = new PobClient(paths)
  afterAll(() => pob.dispose())

  it('starts and loads a build', async () => {
    const ping = await pob.request<{ pobVersion: string }>('ping', {}, 90_000)
    expect(ping.pobVersion).toMatch(/^\d+\.\d+/)
    const summary = await pob.request<{ className: string; level: number; stats: Record<string, number> }>(
      'load',
      { xml: BLANK, name: 'Blank' },
      90_000
    )
    // Class comes from the passive tree, which this blank build does not have.
    expect(summary.className).toBeTruthy()
    expect(summary.level).toBe(60)
    expect(summary.stats.Life).toBeGreaterThan(0)
  }, 120_000)

  it('compares a copied ring in both ring slots', async () => {
    const result = await pob.request<BuildCompareResult>('compare', { item: RING })
    expect(result.item.baseName).toBe('Sapphire Ring')
    expect(result.slots.map((s) => s.slot)).toEqual(['Ring 1', 'Ring 2'])
    const rows = result.slots[0].rows
    expect(rows.find((r) => r.stat === 'Life')).toMatchObject({ better: true })
    expect(rows.find((r) => r.stat === 'ColdResist')?.diff).toBe(22)
    expect(rows.find((r) => r.stat === 'Int')?.diff).toBe(13)
  }, 30_000)

  it('closes itself when nobody asks anything, and opens again for the next question', async () => {
    const idle = new PobClient(paths, 200)
    try {
      const closed = new Promise((done) => idle.once('restart', () => done(null)))
      // Longer than the idle time: an engine at work must not be closed.
      await idle.request('ping', {}, 90_000)
      expect(idle.running).toBe(true)
      await closed
      expect(idle.running).toBe(false)
      await idle.request('ping', {}, 90_000)
      expect(idle.running).toBe(true)
    } finally {
      idle.dispose()
    }
  }, 120_000)

  it('explains an item it cannot read', async () => {
    await expect(pob.request('compare', { item: 'Item Class: Rings\nRarity: Rare\nOdd\nMade Up Ring\n' })).rejects.toThrow(
      /base type|could not read/
    )
  })

  it('describes worn gear and what taking it off would change', async () => {
    await pob.request('load', { xml: WITH_RING, name: 'Ring' }, 90_000)
    const d = await pob.request<BuildDetails>('details', {})
    const ring = d.gear.find((g) => g.slot === 'Ring 1')!
    expect(ring.item.title ?? ring.item.name).toContain('Gale Coil')
    expect(ring.item.mods.map((m) => [m.kind, m.text])).toEqual([
      ['implicit', '+22% to Cold Resistance'],
      ['explicit', '+69 to maximum Life'],
      ['explicit', '+13 to Intelligence']
    ])
    expect(d.sheet.find((r) => r.stat === 'Life')?.value).toBeGreaterThan(0)
    const off = await pob.request<BuildRemoveResult>('remove', { slot: 'Ring 1' })
    expect(off.rows.find((r) => r.stat === 'Life')).toMatchObject({ better: false })
    expect(off.rows.find((r) => r.stat === 'ColdResist')?.diff).toBe(-22)
    await expect(pob.request('remove', { slot: 'Ring 2' })).rejects.toThrow(/nothing is equipped/)
  }, 120_000)

  it('wears gear for a look and puts the own gear back', async () => {
    type Dressed = { summary: { stats: Record<string, number> }; details: BuildDetails; slots: string[] }
    const life = (d: Dressed): number => d.summary.stats.Life
    const loaded = await pob.request<{ stats: Record<string, number> }>('load', { xml: WITH_RING, name: 'Ring' }, 90_000)
    const better = RING.replace('+69 to maximum Life', '+100 to maximum Life').replace('Gale Coil', 'Doom Loop')
    const own = await pob.request<BuildCompareResult>('compare', { item: better, gear: 'real' })
    const on = await pob.request<Dressed>('wear', { slot: 'Ring 1', item: better }, 30_000)
    expect(on.slots).toEqual(['Ring 1'])
    expect(on.details.gear.find((g) => g.slot === 'Ring 1')!.item.title).toContain('Doom Loop')
    expect(life(on)).toBeGreaterThan(loaded.stats.Life)
    // Price checks still compare with the ring the character owns, and the look survives them.
    const during = await pob.request<BuildCompareResult>('compare', { item: better, gear: 'real' })
    expect(during.slots).toEqual(own.slots)
    const shown = await pob.request<BuildCompareResult>('compare', { item: better, gear: 'trial' })
    expect(shown.slots.find((s) => s.slot === 'Ring 1')!.rows).toHaveLength(0)
    await expect(pob.request('wear', { slot: 'Helmet', item: better })).rejects.toThrow(/does not go in/)
    const both = await pob.request<Dressed>('wear', { slot: 'Ring 2', item: better }, 30_000)
    expect(both.slots).toEqual(['Ring 1', 'Ring 2'])
    const one = await pob.request<Dressed>('unwear', { slot: 'Ring 1' }, 30_000)
    expect(one.slots).toEqual(['Ring 2'])
    const none = await pob.request<Dressed>('unwear', {}, 30_000)
    expect(life(none)).toBe(loaded.stats.Life)
    expect(none.details.gear.map((g) => g.slot)).toEqual(['Ring 1'])
    expect(none.details.gear[0].item.title).toContain('Gale Coil')
  }, 120_000)

  it('gives the Calcs numbers and where they come from', async () => {
    const loaded = await pob.request<{ stats: Record<string, number> }>('load', { xml: WITH_RING, name: 'Ring' }, 90_000)
    const cell = (c: BuildCalcs, section: string, row: string): CalcsCell =>
      c.sections.find((s) => s.id === section)!.parts.flatMap((p) => p.rows).find((r) => r.label === row)!.cells[0]
    const table = (c: CalcsCell) => {
      const t = c.source!.find((b) => b.kind === 'table')!
      if (t.kind !== 'table') throw new Error('no table')
      return t.rows.map((r) => Object.fromEntries(t.cols.map((col, i) => [col.key, r.cells[i]])))
    }
    const own = await pob.request<BuildCalcs>('calcs', {}, 30_000)
    expect(own.chosen.mode).toBe('EFFECTIVE')
    expect(Number(cell(own, 'Life', 'Total').text.replace(/,/g, ''))).toBe(loaded.stats.Life)
    expect(cell(own, 'Life', 'Base from Gear').text).toBe('69')
    const cold = table(cell(own, 'Resist', 'Cold Resist')).find((r) => r.source === 'Item')!
    expect(cold.displayValue).toBe('+22 base')
    expect(cold.sourceName).toContain('Gale Coil')
    // Gear being tried counts, a price check in between changes nothing, and the build keeps its numbers.
    const better = RING.replace('+69 to maximum Life', '+100 to maximum Life').replace('Gale Coil', 'Doom Loop')
    await pob.request('wear', { slot: 'Ring 1', item: better }, 30_000)
    await pob.request('compare', { item: RING, gear: 'real' })
    const tried = await pob.request<BuildCalcs>('calcs', { mode: 'UNBUFFED', group: 99 }, 30_000)
    expect(tried.chosen.mode).toBe('UNBUFFED')
    expect(cell(tried, 'Life', 'Base from Gear').text).toBe('100')
    expect(table(cell(tried, 'Life', 'Base from Gear'))[0].sourceName).toContain('Doom Loop')
    await pob.request('unwear', {}, 30_000)
    const summary = await pob.request<{ stats: Record<string, number> }>('summary', {})
    expect(summary.stats).toEqual(loaded.stats)
  }, 120_000)

  it('gives bases and mods for crafting', async () => {
    const d = await pob.request<CraftData>('craftdata', {})
    const ring = d.bases.find((b) => b.name === 'Sapphire Ring')!
    expect(ring.type).toBe('Ring')
    const bench = makeBench(d, ring)
    expect(bench.pool.some((m) => m.group === 'IncreasedLife' && m.type === 'Prefix')).toBe(true)
    expect(bench.pool.every((m) => m.tier >= 1 && m.tier <= m.tiers)).toBe(true)
    // Genesis Tree only mods (spell damage on rings) do not roll from currency.
    expect(bench.pool.some((m) => m.group === 'SpellDamage')).toBe(false)
    expect(craftableBases(d).length).toBeGreaterThan(800)

    // Every base is of a class POEasy knows (Path of Building renames them at times).
    const bases = pickableBases(d)
    expect(bases.filter((b) => !b.name.startsWith('Golden ') && !poe2dbPage(b)).map((b) => b.name)).toEqual([])
    // Every Alloy and unlisted essence names a mod that exists, on a class that exists.
    const known = new Set([...EXTRA_MODS, ...d.mods].map((m) => m.id))
    const classes = new Set(bases.map(essenceClass))
    for (const source of [...ALLOYS, ...EXTRA_ESSENCES])
      for (const [cls, id] of Object.entries(source.mods)) expect([source.name, cls, id, known.has(id), classes.has(cls)]).toEqual([source.name, cls, id, true, true])
    // The special pools, as many as the game has of each.
    const count = (type: string, rune: string): number => makeBench(d, bases.find((b) => b.type === type)!).runeMods.filter((m) => m.rune === rune).length
    expect(count('Gloves', 'katlasGloom')).toBe(23)
    expect(count('Gloves', 'kolrsHunt')).toBe(28)
    expect(count('Boots', 'uhtredsSidereus')).toBe(17)
    expect(count('Helmet', 'voranasCarnage')).toBe(30)
    expect(count('Wand', 'thrudsMight')).toBe(7)
    expect(bench.otherworldly.length).toBe(16)
    expect([...bench.byId.values()].some((m) => m.pool === 'genesis' && m.group === 'SpellDamage')).toBe(true)
  }, 120_000)

  it('lists what goes in sockets, with what it does on each kind of item', async () => {
    const { augments } = await pob.request<{ augments: Augment[] }>('augments', {}, 90_000)
    expect(augments.length).toBeGreaterThan(100)
    const iron = augments.find((a) => a.name === 'Iron Rune')!
    expect(Object.keys(iron.slots)).toEqual(expect.arrayContaining(['weapon', 'armour']))
    for (const a of augments)
      for (const slot of Object.values(a.slots)) {
        // Empty for the few that only do something there with a passive skill.
        expect(Array.isArray(slot.lines), a.name).toBe(true)
        expect(slot.lines.every((l) => typeof l === 'string' && l.trim())).toBe(true)
      }
  }, 90_000)

  it('gives the passive tree with positions and links', async () => {
    await pob.request('load', { xml: WITH_RING, name: 'Ring' }, 90_000)
    const t = await pob.request<Omit<BuildTree, 'loadedAt'>>('tree', {})
    expect(t.nodes.length).toBeGreaterThan(3000)
    expect(t.links.length).toBeGreaterThan(3000)
    const ids = new Set(t.nodes.map((n) => n.id))
    expect(t.links.every(([a, b]) => ids.has(a) && ids.has(b))).toBe(true)
    expect(t.nodes.some((n) => n.k === 'K' && n.n && Number.isFinite(n.x))).toBe(true)
    expect(t.links.some((l) => typeof l[2] === 'number')).toBe(true)
  }, 120_000)
})
