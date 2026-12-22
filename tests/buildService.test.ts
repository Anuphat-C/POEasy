import { EventEmitter } from 'node:events'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateSync } from 'node:zlib'
import { describe, expect, it } from 'vitest'
import { BuildService } from '../src/main/build/buildService'
import type { PobClient } from '../src/main/build/pobClient'
import type { BuildSource } from '../src/shared/build'

const XML = '<?xml version="1.0"?>\n<PathOfBuilding2>\n<Build level="90" className="Witch" ascendClassName="Infernalist"></Build>\n</PathOfBuilding2>'
const CODE = deflateSync(Buffer.from(XML)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_')

/** Stands in for poeasy-pob.exe and records what it was asked. */
class FakeEngine extends EventEmitter {
  calls: string[] = []
  running = false
  disposed = 0
  /** Life on the stat sheet the next 'details' answer reports. */
  life = 1000
  async request(cmd: string, payload?: Record<string, unknown>): Promise<Record<string, unknown>> {
    this.calls.push(cmd)
    this.running = true
    if (cmd === 'load') return { level: 90, className: 'Witch', ascendancy: 'Infernalist', stats: [], equipped: [], pobVersion: '0.27.0' }
    if (cmd === 'details')
      return {
        gear: [{ slot: 'Ring 1', label: 'Ring 1', item: { name: 'Gale Coil', rarity: 'RARE', properties: [], requires: [], mods: [] } }],
        jewels: [],
        skills: [{ enabled: true, gems: [{ name: 'Spark', level: 20, enabled: true }] }],
        passives: { used: 100, ascendancy: 6, keystones: [] },
        sheet: [
          { group: 'player', key: 'Life|Total Life', stat: 'Life', label: 'Total Life', value: this.life, text: String(this.life), fmt: 'd' },
          { group: 'player', sep: true },
          { group: 'player', key: 'Mana|Total Mana', label: 'Total Mana', value: 500, text: '500', fmt: 'd' }
        ],
        warnings: []
      }
    if (cmd === 'remove')
      return { slot: payload?.slot, label: 'Ring 1', item: { name: 'Gale Coil', rarity: 'RARE' }, rows: [] }
    if (cmd === 'compare') return { item: { name: 'Ring', rarity: 'RARE' }, slots: [{ slot: 'Ring 1', label: 'Ring 1', rows: [] }], ms: 5 }
    throw new Error('unknown')
  }
  dispose(): void {
    this.disposed++
    this.running = false
  }
}

function setup() {
  const engine = new FakeEngine()
  const remembered: (BuildSource | null)[] = []
  const service = new BuildService(
    engine as unknown as PobClient,
    mkdtempSync(join(tmpdir(), 'poeasy-build-')),
    mkdtempSync(join(tmpdir(), 'poeasy-docs-')),
    (s) => remembered.push(s)
  )
  return { engine, service, remembered }
}

describe('BuildService', () => {
  it('opens a pasted code, remembers it and compares items', async () => {
    const { engine, service, remembered } = setup()
    expect(await service.compare('item')).toBeNull()
    expect(await service.useCode(CODE)).toBeNull()
    expect(service.state.status).toBe('ready')
    expect(service.state.summary).toMatchObject({ name: 'Imported Infernalist (level 90)', stats: {} })
    expect(remembered.at(-1)).toEqual({ kind: 'code', name: 'Imported Infernalist (level 90)' })
    const result = await service.compare('item')
    expect(result?.slots[0].slot).toBe('Ring 1')
    expect(engine.calls).toEqual(['load', 'details', 'compare'])
  })

  it('reloads the build into a restarted engine before comparing', async () => {
    const { engine, service } = setup()
    await service.useCode(CODE)
    engine.emit('restart')
    await service.compare('item')
    expect(engine.calls).toEqual(['load', 'details', 'load', 'details', 'compare'])
  })

  it('reads gear, skills and the stat sheet after loading', async () => {
    const { service } = setup()
    expect(service.details()).toBeNull()
    await service.useCode(CODE)
    const d = service.details()!
    expect(d.gear[0].item.requires).toEqual({})
    expect(d.skills[0].gems[0].name).toBe('Spark')
    expect(d.sheet).toHaveLength(3)
    expect(d.lastChange).toBeNull()
    expect((await service.remove('Ring 1'))?.slot).toBe('Ring 1')
  })

  it('lists what moved when the same build is read again', async () => {
    const { engine, service } = setup()
    await service.useCode(CODE)
    engine.life = 1250
    await service.reload()
    const change = service.details()!.lastChange!
    expect(change.rows).toEqual([
      expect.objectContaining({ stat: 'Life', label: 'Total Life', before: 1000, after: 1250, diff: 250, better: true })
    ])
    // Reading it again with nothing new keeps the last real change on show.
    await service.reload()
    expect(service.details()!.lastChange).toEqual(change)
  })

  it('reports bad input without dropping the current build', async () => {
    const { service } = setup()
    await service.useCode(CODE)
    expect(await service.useCode('https://example.com/x')).toMatch(/pobb\.in/)
    expect(service.state.status).toBe('ready')
  })

  it('forgets the build and stops the engine on clear', async () => {
    const { engine, service, remembered } = setup()
    await service.useCode(CODE)
    service.clear()
    expect(service.state.status).toBe('none')
    expect(engine.disposed).toBe(1)
    expect(remembered.at(-1)).toBeNull()
    expect(await service.compare('item')).toBeNull()
  })
})
