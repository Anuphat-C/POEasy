// Downloads the pinned Path of Building (PoE2) version that POEasy runs for build compare.
// PoB is MIT licensed: https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2
// The checkout lands in native/pob/upstream (not committed). Change native/pob/POB_VERSION
// to move to a newer PoB, then run `npm run build:pob`. It holds a version and, after a space, its
// commit: PoB puts small fixes out without a tag. Without a commit the version's tag is used.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = 'https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2.git'
const base = join(dirname(fileURLToPath(import.meta.url)), '..', 'native', 'pob')
const [tag, commit] = readFileSync(join(base, 'POB_VERSION'), 'utf8').trim().split(/\s+/)
const dest = join(base, 'upstream')

function isPinned() {
  const git = (...args) => execFileSync('git', ['-C', dest, ...args], { encoding: 'utf8' }).trim()
  try {
    return commit ? git('rev-parse', 'HEAD') === commit : git('describe', '--tags', '--exact-match') === tag
  } catch {
    return false
  }
}

if (existsSync(dest) && isPinned()) {
  console.log(`Path of Building ${tag} is already in native/pob/upstream`)
} else {
  if (existsSync(dest)) rmSync(dest, { recursive: true, force: true })
  console.log(`Downloading Path of Building ${tag}…`)
  const git = (...args) => execFileSync('git', args, { stdio: 'inherit' })
  if (commit) {
    git('init', '--quiet', dest)
    git('-C', dest, 'fetch', '--quiet', '--depth', '1', REPO, commit)
    git('-C', dest, '-c', 'advice.detachedHead=false', 'checkout', '--quiet', 'FETCH_HEAD')
  } else git('clone', '--quiet', '--depth', '1', '--branch', tag, REPO, dest)
  console.log(`Path of Building ${tag} is in native/pob/upstream`)
}
