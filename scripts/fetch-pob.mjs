// Downloads the pinned Path of Building (PoE2) release that POEasy runs for build compare.
// PoB is MIT licensed: https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2
// The checkout lands in native/pob/upstream (not committed). Change native/pob/POB_VERSION
// to move to a newer PoB release, then run `npm run build:pob`.
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = 'https://github.com/PathOfBuildingCommunity/PathOfBuilding-PoE2.git'
const base = join(dirname(fileURLToPath(import.meta.url)), '..', 'native', 'pob')
const tag = readFileSync(join(base, 'POB_VERSION'), 'utf8').trim()
const dest = join(base, 'upstream')

function currentTag() {
  try {
    return execFileSync('git', ['-C', dest, 'describe', '--tags', '--exact-match'], { encoding: 'utf8' }).trim()
  } catch {
    return null
  }
}

if (existsSync(dest) && currentTag() === tag) {
  console.log(`Path of Building ${tag} is already in native/pob/upstream`)
} else {
  if (existsSync(dest)) rmSync(dest, { recursive: true, force: true })
  console.log(`Downloading Path of Building ${tag}…`)
  execFileSync('git', ['clone', '--quiet', '--depth', '1', '--branch', tag, REPO, dest], { stdio: 'inherit' })
  console.log(`Path of Building ${tag} is in native/pob/upstream`)
}
