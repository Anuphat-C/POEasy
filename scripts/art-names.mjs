// Writes src/main/build/artNames.json: which picture goes with a name, from RePoE (MIT), an export of
// the current game files. Names and paths only; the pictures are GGG's and are never in POEasy.
// Run before a release, so a new install starts with the current list: npm run art-names
import { writeFile } from 'node:fs/promises'
import { createServer } from 'vite'

const vite = await createServer({ configFile: false, server: { middlewareMode: true }, logLevel: 'error', resolve: { alias: { '@shared': new URL('../src/shared', import.meta.url).pathname.replace(/^\/([A-Z]:)/i, '$1') } } })
try {
  const { buildCatalog } = await vite.ssrLoadModule('/src/main/build/itemArt.ts')
  const get = async (file) => {
    const res = await fetch(`https://repoe-fork.github.io/poe2/${file}`, { headers: { 'User-Agent': 'POEasy (PoE2 desktop helper)' } })
    if (!res.ok) throw new Error(`RePoE answered HTTP ${res.status} for ${file}`)
    return res.json()
  }
  const catalog = buildCatalog(await get('base_items.min.json'), await get('uniques.min.json'))
  const count = Object.keys(catalog.names).length
  if (count < 3000) throw new Error(`only ${count} names: not written`)
  await writeFile(new URL('../src/main/build/artNames.json', import.meta.url), JSON.stringify(catalog) + '\n')
  console.log(`${count} names, ${catalog.gems.length} gems, ${catalog.uniques.length} uniques`)
} finally {
  await vite.close()
}
