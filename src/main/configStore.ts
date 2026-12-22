import { EventEmitter } from 'node:events'
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { type AppConfig, mergeConfig } from '@shared/config'

export class ConfigStore extends EventEmitter {
  private value: AppConfig
  private readonly file: string
  /** True when no config file existed at startup. */
  readonly isFirstRun: boolean

  constructor(dir: string) {
    super()
    this.file = join(dir, 'config.json')
    let stored: unknown = null
    let firstRun = false
    try {
      stored = JSON.parse(readFileSync(this.file, 'utf8'))
    } catch (err) {
      // Missing file means first run; an unreadable one falls back to defaults.
      firstRun = (err as NodeJS.ErrnoException).code === 'ENOENT'
    }
    this.isFirstRun = firstRun
    this.value = mergeConfig(stored)
  }

  get config(): AppConfig {
    return this.value
  }

  update(patch: Partial<AppConfig>): AppConfig {
    const prev = this.value
    this.value = mergeConfig({
      ...prev,
      ...patch,
      hotkeys: { ...prev.hotkeys, ...(patch.hotkeys ?? {}) }
    })
    this.save()
    this.emit('change', this.value, prev)
    return this.value
  }

  private save(): void {
    try {
      mkdirSync(dirname(this.file), { recursive: true })
      const tmp = `${this.file}.tmp`
      writeFileSync(tmp, JSON.stringify(this.value, null, 2))
      renameSync(tmp, this.file)
    } catch (err) {
      console.error('[config] save failed', err)
    }
  }
}
