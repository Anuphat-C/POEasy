// Writes src/main/pricecheck/tradeLists.json: the trade site's public lists of mods, items, classes and
// bulk groups, so that players' copies hardly ever have to ask the site for them. Run before a
// release: npm run trade-lists. With a folder (a trade-cache of POEasy) it takes them from there.
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const folder = process.argv[2]
const lists = {}
let at = Date.now()
for (const name of ['stats', 'items', 'filters', 'static']) {
  let data
  if (folder) {
    const saved = JSON.parse(await readFile(join(folder, `trade-${name}.json`), 'utf8'))
    at = Math.min(at, saved.at)
    data = saved.data
  } else {
    // One at a time and far apart: all at once gets the address shut out.
    if (Object.keys(lists).length) await new Promise((r) => setTimeout(r, 30_000))
    const res = await fetch(`https://www.pathofexile.com/api/trade2/data/${name}`, { headers: { 'User-Agent': 'POEasy (PoE2 desktop helper)' } })
    if (!res.ok) throw new Error(`The trade site answered HTTP ${res.status} for ${name}: nothing written`)
    data = await res.json()
  }
  if (!data?.result?.length) throw new Error(`no ${name}: nothing written`)
  // Picture addresses are not used.
  lists[name] = JSON.parse(JSON.stringify(data, (key, value) => (key === 'image' ? undefined : value)))
}
await writeFile(new URL('../src/main/pricecheck/tradeLists.json', import.meta.url), JSON.stringify({ at, lists }) + '\n')
console.log(Object.entries(lists).map(([n, l]) => `${n} ${l.result.length} groups`).join(', '), 'from', new Date(at).toISOString())
