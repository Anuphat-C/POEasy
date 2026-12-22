import { existsSync } from 'node:fs'
import { open, readFile, readdir, stat } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import type { LocalBuild, LocalBuildList } from '@shared/build'
import { readBuildHeader } from './buildCode'

const MAX_DEPTH = 3
const MAX_BUILDS = 500

/** PoB keeps builds in Documents/Path of Building (PoE2)/Builds unless its settings say otherwise. */
export async function findBuildsFolder(documents: string): Promise<string | null> {
  const home = join(documents, 'Path of Building (PoE2)')
  try {
    const settings = await readFile(join(home, 'Settings.xml'), 'utf8')
    const custom = /\bbuildPath="([^"]+)"/.exec(settings)?.[1]
    if (custom && existsSync(custom)) return custom.replace(/[\\/]+$/, '')
  } catch {
    // No settings file: PoB uses the default folder.
  }
  const builds = join(home, 'Builds')
  return existsSync(builds) ? builds : null
}

async function head(path: string, bytes = 4096): Promise<string> {
  const fh = await open(path, 'r')
  try {
    const buf = Buffer.alloc(bytes)
    const { bytesRead } = await fh.read(buf, 0, bytes, 0)
    return buf.subarray(0, bytesRead).toString('utf8')
  } finally {
    await fh.close()
  }
}

export async function listLocalBuilds(folder: string | null): Promise<LocalBuildList> {
  if (!folder) return { folder: null, builds: [] }
  const builds: LocalBuild[] = []

  async function walk(dir: string, depth: number): Promise<void> {
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const e of entries) {
      if (builds.length >= MAX_BUILDS) return
      const path = join(dir, e.name)
      if (e.isDirectory() && depth < MAX_DEPTH) await walk(path, depth + 1)
      else if (e.isFile() && e.name.toLowerCase().endsWith('.xml')) {
        try {
          const [info, text] = await Promise.all([stat(path), head(path)])
          if (!/<PathOfBuilding2[\s>]/.test(text)) continue
          const rel = relative(folder!, dir)
          builds.push({
            path,
            name: e.name.replace(/\.xml$/i, ''),
            folder: rel === '' ? '' : rel.split(sep).join(' / '),
            modified: info.mtimeMs,
            ...readBuildHeader(text)
          })
        } catch {
          // Unreadable file: skip it.
        }
      }
    }
  }

  await walk(folder, 0)
  builds.sort((a, b) => b.modified - a.modified)
  return { folder, builds }
}
