// Opens an issue when Path of Building (PoE2) has a newer version than native/pob/POB_VERSION.
// It reads the manifest PoB's own updater reads: small fixes (0.28.1) go out there without a GitHub
// release or tag, so the releases page alone would miss them.
// GitHub runs it every day (.github/workflows/pob-release.yml). It only tells; moving to the new
// version stays a decision, because PoB sometimes renames data that POEasy reads.
// `node scripts/check-pob.mjs --dry-run` says what it would do and opens nothing.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const POB = 'PathOfBuildingCommunity/PathOfBuilding-PoE2'

function parts(tag) {
  if (!/^v\d+(\.\d+)+$/.test(tag)) throw new Error(`Not a Path of Building version: ${JSON.stringify(tag)}`)
  return tag.slice(1).split('.').map(Number)
}

export function isNewer(tag, than) {
  const a = parts(tag)
  const b = parts(than)
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0)
    if (d) return d > 0
  }
  return false
}

/** The issue to open, or null when POEasy is up to date or was told already (also if since closed). */
export function issueFor(pinned, latest, commit, titles) {
  if (!isNewer(latest, pinned)) return null
  const title = `Path of Building ${latest} is out`
  if (titles.includes(title)) return null
  const body = `POEasy runs Path of Building ${pinned}. ${latest} is out: [what changed](https://github.com/${POB}/blob/${commit}/CHANGELOG.md).

Worth moving to soon if it covers a new game patch or league, or fixes calculations. If it only changes PoB's own windows, it can wait: close this issue, and the next version gets a new one.

To move:

1. Put \`${latest} ${commit}\` in \`native/pob/POB_VERSION\` and run \`npm run build:pob\`.
2. Run \`npm test\`. The engine tests fail when PoB has renamed item types or mods that POEasy needs.
3. Look at the Build and Craft pages, then release a new POEasy version.
`
  return { title, body }
}

/** The version a PoB manifest.xml names, as "v0.28.1". */
export function manifestVersion(xml) {
  const number = xml.match(/<Version\b[^>]*\bnumber="([^"]*)"/)?.[1]
  if (!number) throw new Error('No version in the Path of Building manifest')
  return `v${number}`
}

function main() {
  const dryRun = process.argv.includes('--dry-run')
  const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8' }).trim()
  const pinned = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'native', 'pob', 'POB_VERSION'), 'utf8').trim().split(/\s+/)[0]
  // The last commit that changed the manifest is the one that put the version out.
  const commit = gh('api', `repos/${POB}/commits?sha=master&path=manifest.xml&per_page=1`, '--jq', '.[0].sha')
  const latest = manifestVersion(gh('api', `repos/${POB}/contents/manifest.xml?ref=${commit}`, '-H', 'Accept: application/vnd.github.raw'))
  const titles = JSON.parse(gh('issue', 'list', '--state', 'all', '--limit', '1000', '--json', 'title')).map((i) => i.title)
  const issue = issueFor(pinned, latest, commit, titles)
  console.log(`POEasy has Path of Building ${pinned}, the latest is ${latest}.`)
  if (!issue) console.log('Nothing to tell.')
  else if (dryRun) console.log(`Would open: ${issue.title}\n\n${issue.body}`)
  else console.log(gh('issue', 'create', '--title', issue.title, '--body', issue.body))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
