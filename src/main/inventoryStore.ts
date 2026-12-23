import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * The player's saved crafts in inventory.json, next to the settings, so updates and restarts keep
 * them. Written to a second file first: a crash half way never leaves a broken inventory.
 */
export class InventoryStore {
  private readonly file: string

  constructor(private readonly dir: string) {
    this.file = join(dir, 'inventory.json')
  }

  /** The saved inventory, or null when there is none. An unreadable file is set aside, not lost. */
  load(): unknown {
    try {
      return JSON.parse(readFileSync(this.file, 'utf8'))
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
      if (!(err instanceof SyntaxError)) throw err
      renameSync(this.file, join(this.dir, `inventory-unreadable-${Date.now()}.json`))
      return null
    }
  }

  save(inventory: unknown): void {
    mkdirSync(this.dir, { recursive: true })
    writeFileSync(`${this.file}.tmp`, JSON.stringify(inventory), 'utf8')
    renameSync(`${this.file}.tmp`, this.file)
  }
}
