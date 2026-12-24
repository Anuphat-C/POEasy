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
  /** Slots holding a tried item; each adds 100 life. */
  worn: string[] = []
  /** Gear the last 'compare' was against. */
  gear: unknown = null
  async request(cmd: string, payload?: Record<string, unknown>): Promise<Record<string, unknown>> {
    this.calls.push(cmd)
    this.running = true
    if (cmd === 'load') this.worn = []
    if (cmd === 'compare') this.gear = payload?.gear
    if (cmd === 'wear') {
      if (payload?.item === 'bad') throw new Error('This item does not go in Ring 1')
      this.worn = [...new Set([...this.worn, payload!.slot as string])]
      return this.dressed()
    }
    if (cmd === 'unwear') {
      this.worn = payload?.slot ? this.worn.filter((s) => s !== payload.slot) : []
      return this.dressed()
    }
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
  private async dressed(): Promise<Record<string, unknown>> {
    const own = this.life
    this.life = own + 100 * this.worn.length
    const details = await this.request('details')
    this.life = own
    this.calls.pop()
    return { summary: { level: 90, stats: [], equipped: [] }, details, slots: this.worn.length ? this.worn : {} }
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
    expect(engine.calls).toEqual(['load', 'details', 'load', 'compare'])
  })

  it('wakes a closed engine without the Build page noticing, tried gear included', async () => {
    const { engine, service } = setup()
    await service.useCode(CODE)
    await service.wear('Ring 1', 'Gale Coil', 'ring')
    const state = service.state
    const details = service.details()
    let changes = 0
    service.on('change', () => changes++)
    engine.emit('restart')
    engine.calls = []
    // Two at once must not open the build twice.
    await Promise.all([service.compare('item'), service.compare('item')])
    expect(engine.calls).toEqual(['load', 'wear', 'compare', 'compare'])
    expect(engine.worn).toEqual(['Ring 1'])
    expect(changes).toBe(0)
    expect(service.state).toBe(state)
    expect(service.details()).toBe(details)
  })

  it('reads the build from the start when tried gear does not go back on', async () => {
    const { engine, service } = setup()
    await service.useCode(CODE)
    await service.wear('Ring 1', 'Gale Coil', 'ring')
    engine.emit('restart')
    const request = engine.request.bind(engine)
    engine.request = (cmd, payload) => (cmd === 'wear' ? request('wear', { ...payload, item: 'bad' }) : request(cmd, payload))
    expect((await service.compare('item'))?.slots).toHaveLength(1)
    expect(service.state.status).toBe('ready')
    expect(service.details()?.trial).toBeNull()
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

  it('tries gear on, compares it with your own, and takes it off', async () => {
    const { engine, service } = setup()
    await expect(service.wear('Ring 1', 'A', 'a')).rejects.toThrow(/build first/)
    await service.useCode(CODE)
    const rev = service.state.gearRev
    await service.wear('Ring 1', 'A', 'a')
    await service.wear('Ring 2', 'B', 'b')
    expect(service.state.gearRev).toBe(rev + 2)
    expect(service.details()!.gearRev).toBe(service.state.gearRev)
    expect(service.details()!.trial).toMatchObject({ items: [{ slot: 'Ring 1' }, { slot: 'Ring 2' }], rows: [{ stat: 'Life', diff: 200 }] })
    await expect(service.wear('Ring 1', 'C', 'bad')).rejects.toThrow(/does not go/)
    expect(service.details()!.trial!.items).toHaveLength(2)
    await service.unwear('Ring 1')
    expect(service.details()!.trial!.items).toEqual([{ slot: 'Ring 2', name: 'B', text: 'b' }])
    await service.unwear()
    expect(service.details()!.trial).toBeNull()
    expect(engine.worn).toEqual([])
  })

  it('keeps the tried gear on when the build is read again, and price checks on your own gear', async () => {
    const { engine, service } = setup()
    await service.useCode(CODE)
    await service.wear('Ring 1', 'A', 'a')
    engine.life = 1250
    await service.reload()
    const d = service.details()!
    expect(d.trial).toMatchObject({ items: [{ slot: 'Ring 1' }], rows: [{ diff: 100 }] })
    // What changed in the build itself is not mixed with what is being tried.
    expect(d.lastChange!.rows).toEqual([expect.objectContaining({ stat: 'Life', diff: 250 })])
    await service.compare('item')
    expect(engine.gear).toBe('real')
    await service.compare('item', 'shown')
    expect(engine.gear).toBe('trial')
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
