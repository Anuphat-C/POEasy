// Opens an issue when Path of Building (PoE2) has a newer release than native/pob/POB_VERSION.
// GitHub runs it every day (.github/workflows/pob-release.yml). It only tells; moving to the new
// release stays a decision, because PoB sometimes renames data that POEasy reads.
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
export function issueFor(pinned, latest, titles) {
  if (!isNewer(latest, pinned)) return null
  const title = `Path of Building ${latest} is out`
  if (titles.includes(title)) return null
  const body = `POEasy runs Path of Building ${pinned}. A newer release is out: [${latest}](https://github.com/${POB}/releases/tag/${latest}).

Worth moving to soon if it covers a new game patch or league, or fixes calculations. If it only changes PoB's own windows, it can wait: close this issue, and the next release gets a new one.

To move:

1. Put \`${latest}\` in \`native/pob/POB_VERSION\` and run \`npm run build:pob\`.
2. Run \`npm test\`. The engine tests fail when PoB has renamed item types or mods that POEasy needs.
3. Look at the Build and Craft pages, then release a new POEasy version.
`
  return { title, body }
}

function main() {
  const dryRun = process.argv.includes('--dry-run')
  const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8' }).trim()
  const pinned = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'native', 'pob', 'POB_VERSION'), 'utf8').trim()
  // "Latest" leaves out drafts and pre-releases.
  const latest = gh('api', `repos/${POB}/releases/latest`, '--jq', '.tag_name')
  const titles = JSON.parse(gh('issue', 'list', '--state', 'all', '--limit', '1000', '--json', 'title')).map((i) => i.title)
  const issue = issueFor(pinned, latest, titles)
  console.log(`POEasy has Path of Building ${pinned}, the latest release is ${latest}.`)
  if (!issue) console.log('Nothing to tell.')
  else if (dryRun) console.log(`Would open: ${issue.title}\n\n${issue.body}`)
  else console.log(gh('issue', 'create', '--title', issue.title, '--body', issue.body))
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main()
