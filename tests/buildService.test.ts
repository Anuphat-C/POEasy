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
  async request(cmd: string): Promise<Record<string, unknown>> {
    this.calls.push(cmd)
    this.running = true
    if (cmd === 'load') return { level: 90, className: 'Witch', ascendancy: 'Infernalist', stats: [], equipped: [], pobVersion: '0.27.0' }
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
    expect(engine.calls).toEqual(['load', 'compare'])
  })

  it('reloads the build into a restarted engine before comparing', async () => {
    const { engine, service } = setup()
    await service.useCode(CODE)
    engine.emit('restart')
    await service.compare('item')
    expect(engine.calls).toEqual(['load', 'load', 'compare'])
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
