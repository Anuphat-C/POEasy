import { randomUUID } from 'node:crypto'
import { copyFile, mkdir, readFile, rm, stat } from 'node:fs/promises'
import { basename, extname, join } from 'node:path'
import type { CheatSheet } from '@shared/tools'

const TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' }
const MAX_BYTES = 30_000_000
const FILE = /^[\w-]+\.(png|jpe?g|webp|gif)$/i

/** The player's own pictures, copied into POEasy's folder so moving the original does no harm. */
export class Sheets {
  constructor(private readonly dir: string) {}

  async add(source: string): Promise<CheatSheet> {
    const ext = extname(source).toLowerCase()
    if (!TYPES[ext]) throw new Error('Pick a PNG, JPG, WebP or GIF picture.')
    if ((await stat(source)).size > MAX_BYTES) throw new Error('That picture is over 30 MB. Pick a smaller one.')
    const id = randomUUID()
    const file = `${id}${ext}`
    await mkdir(this.dir, { recursive: true })
    await copyFile(source, join(this.dir, file))
    return { id, name: basename(source, extname(source)).slice(0, 100), file }
  }

  async remove(sheet: CheatSheet): Promise<void> {
    if (FILE.test(sheet.file)) await rm(join(this.dir, sheet.file), { force: true })
  }

  async read(file: string): Promise<{ bytes: Buffer; type: string } | null> {
    if (!FILE.test(file)) return null
    const bytes = await readFile(join(this.dir, file)).catch(() => null)
    return bytes && { bytes, type: TYPES[extname(file).toLowerCase()] }
  }
}
