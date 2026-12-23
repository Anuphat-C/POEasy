import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { RunLog } from '../src/main/runLog'

const at = (): Date => new Date('2026-12-23T10:00:00Z')
describe('RunLog', () => {
  it('says why POEasy stopped, once', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'poeasy-')), 'poeasy.log')
    const log = new RunLog(path, at)
    log.write('start 0.1.0')
    log.because('Quit in the tray menu')
    log.stop()
    log.stop()
    expect(readFileSync(path, 'utf8')).toBe('2026-12-23T10:00:00.000Z start 0.1.0\n2026-12-23T10:00:00.000Z stop: Quit in the tray menu\n')
  })
  it('starts a new file when it gets long, and never throws', () => {
    const path = join(mkdtempSync(join(tmpdir(), 'poeasy-')), 'poeasy.log')
    writeFileSync(path, 'x'.repeat(200_001))
    new RunLog(path, at).write('start')
    expect(existsSync(`${path}.old`)).toBe(true)
    expect(readFileSync(path, 'utf8')).toContain('start')
    expect(() => new RunLog(join(path, 'nowhere', 'a.log')).write('x')).not.toThrow()
  })
})
