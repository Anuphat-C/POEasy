import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ItemArt, artUrl, buildCatalog, cleanArtName } from '../src/main/build/itemArt'
import { passiveArtKey, plainBaseName } from '../src/shared/itemArtNames'

const WEBP = Buffer.from('RIFF....WEBPVP8 ')

const BASES = {
  'Metadata/Items/Rings/FourRing4': {
    name: 'Sapphire Ring',
    item_class: 'Ring',
    release_state: 'released',
    visual_identity: { dds_file: 'Art/2DItems/Rings/Basetypes/SapphireRing.dds' }
  },
  'Metadata/Items/Rings/Opal': {
    name: 'Opal Ring',
    item_class: 'Ring',
    release_state: 'released',
    visual_identity: { dds_file: 'Art/2DItems/Rings/Basetypes/SapphireRing.dds' }
  },
  'Metadata/Items/Rings/OldGold': {
    name: 'Gold Ring',
    item_class: 'Ring',
    release_state: 'legacy',
    visual_identity: { dds_file: 'Art/2DItems/Rings/Old/GoldRing.dds' }
  },
  'Metadata/Items/Rings/Gold': {
    name: 'Gold Ring',
    item_class: 'Ring',
    release_state: 'released',
    visual_identity: { dds_file: 'Art/2DItems/Rings/Basetypes/GoldRing.dds' }
  },
  'Metadata/Items/Gems/RapidShot': {
    name: 'Rapid Shot',
    item_class: 'Active Skill Gem',
    release_state: 'released',
    visual_identity: { dds_file: 'Art/2DItems/Gems/New/RapidShotSkillGem.dds' }
  },
  'Metadata/Items/Hidden': { name: '[DNT] Hidden', visual_identity: { dds_file: 'Art/x.dds' } }
}
const UNIQUES = [
  { name: "Kalandra's Touch", is_alternate_art: false, visual_identity: { dds_file: 'Art/2DItems/Rings/MirrorRing.dds' } }
]

/** RePoE (data and most pictures) and poe2db (the passive picture RePoE lacks). */
function fakeSites(opts: { repoeDown?: boolean } = {}) {
  const calls: string[] = []
  const repoeHas = new Set([
    'Art/2DItems/Rings/Basetypes/SapphireRing',
    'Art/2DItems/Rings/MirrorRing',
    'Art/2DItems/Gems/New/RapidShotSkillGem'
  ])
  const poe2dbHas = new Set(['Art/2DArt/SkillIcons/passives/KeystoneBloodMagic'])
  const fetcher = (async (input: string | URL) => {
    const url = String(input)
    calls.push(url.replace('https://repoe-fork.github.io/poe2/', 'repoe:').replace('https://cdn.poe2db.tw/image/', 'poe2db:'))
    if (opts.repoeDown && url.includes('repoe-fork')) throw new Error('offline')
    if (url.endsWith('base_items.min.json')) return new Response(JSON.stringify(BASES))
    if (url.endsWith('uniques.min.json')) return new Response(JSON.stringify(UNIQUES))
    const m = /^https:\/\/(repoe-fork\.github\.io\/poe2|cdn\.poe2db\.tw\/image)\/(.+)\.webp$/.exec(url)
    const has = m && (m[1].startsWith('repoe') ? repoeHas : poe2dbHas).has(decodeURIComponent(m[2]))
    return has ? new Response(WEBP, { headers: { 'content-type': 'image/webp' } }) : new Response('nope', { status: 404 })
  }) as unknown as typeof fetch
  return { calls, fetcher }
}
const newArt = (fetcher: typeof fetch, dir = mkdtempSync(join(tmpdir(), 'poeasy-art-'))): ItemArt =>
  new ItemArt(dir, () => 'test', fetcher, async () => null, 0)

describe('picture catalog', () => {
  it('takes the art path of what is in the game now, and lists gems and uniques', () => {
    const c = buildCatalog(BASES, UNIQUES, 5)
    expect(c.names['Gold Ring']).toBe('Art/2DItems/Rings/Basetypes/GoldRing')
    expect(c.names["Kalandra's Touch"]).toBe('Art/2DItems/Rings/MirrorRing')
    expect(c.names['[DNT] Hidden']).toBeUndefined()
    expect(c.gems).toEqual(['Rapid Shot'])
    expect(c.uniques).toEqual(["Kalandra's Touch"])
  })

  it('cleans names and finds reworked bases under the plain one', () => {
    expect(cleanArtName("  Kalandra's   Touch ")).toBe("Kalandra's Touch")
    expect(cleanArtName('x'.repeat(201))).toBeNull()
    expect(plainBaseName('Runeforged Sapphire Ring')).toBe('Sapphire Ring')
  })
})

describe('ItemArt', () => {
  it('fetches the catalog once, each shared picture once, and serves from disk after', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'poeasy-art-'))
    const { calls, fetcher } = fakeSites()
    const art = newArt(fetcher, dir)
    const got = await art.pictures(['Sapphire Ring', 'Opal Ring', 'Runeforged Sapphire Ring', 'Grand Regalia'])
    expect(Object.keys(got)).toEqual(['Sapphire Ring', 'Opal Ring', 'Runeforged Sapphire Ring'])
    expect(got['Sapphire Ring']).toMatch(/^poeasy-art:\/\/img\/[0-9a-f]{16}\.webp$/)
    expect(new Set(Object.values(got)).size).toBe(1)
    expect(calls).toEqual(['repoe:base_items.min.json', 'repoe:uniques.min.json', 'repoe:Art/2DItems/Rings/Basetypes/SapphireRing.webp'])
    expect(await art.file(got['Sapphire Ring'].split('/').pop()!)).toEqual(WEBP)
    expect(await art.file('../index-v1.json')).toBeNull()

    const before = calls.length
    const again = newArt(fetcher, dir)
    expect(Object.keys(await again.pictures(['Sapphire Ring', 'Grand Regalia']))).toEqual(['Sapphire Ring'])
    expect(calls).toHaveLength(before)
  })

  it('gets a passive picture from poe2db when RePoE lacks it', async () => {
    const { calls, fetcher } = fakeSites()
    const art = newArt(fetcher)
    const key = passiveArtKey('passives/KeystoneBloodMagic')
    expect(Object.keys(await art.pictures([key, passiveArtKey('passives/../x')]))).toEqual([key])
    expect(calls.slice(-2)).toEqual([
      'repoe:Art/2DArt/SkillIcons/passives/KeystoneBloodMagic.webp',
      'poe2db:Art/2DArt/SkillIcons/passives/KeystoneBloodMagic.webp'
    ])
  })

  it('announces each picture the moment it is saved', async () => {
    const { fetcher } = fakeSites()
    const art = newArt(fetcher)
    const seen: string[] = []
    art.on('picture', (key: string, url: string) => seen.push(`${key} ${url.startsWith('poeasy-art://img/')}`))
    await art.want(['Rapid Shot', 'Grand Regalia', "Kalandra's Touch", 'Sapphire Ring'])
    expect(seen.sort()).toEqual(["Kalandra's Touch true", 'Rapid Shot true', 'Sapphire Ring true'])
  })

  it('drops an older ask when a newer one comes', async () => {
    const { calls, fetcher } = fakeSites()
    const art = newArt(fetcher)
    await art.pictures([], { cachedOnly: true })
    const first = art.want(['Sapphire Ring'])
    const second = art.want(['Rapid Shot'])
    await Promise.all([first, second])
    expect(calls.some((c) => c.includes('SapphireRing'))).toBe(false)
    expect(calls.some((c) => c.includes('RapidShot'))).toBe(true)
  })

  it('saves everything in the background and reports progress', async () => {
    const { fetcher } = fakeSites()
    const art = newArt(fetcher)
    await art.download(['Sapphire Ring', 'Rapid Shot', 'Gold Ring', 'Not An Item', passiveArtKey('passives/KeystoneBloodMagic')])
    // Gold Ring's picture is on neither site; a name the game does not have needs nothing.
    expect(art.state).toMatchObject({ status: 'done', total: 5, done: 5, found: 3 })
    expect(await art.groups()).toEqual({ gems: ['Rapid Shot'], uniques: ["Kalandra's Touch"] })
  })

  it('waits as long as a site asks when it is busy, then carries on', async () => {
    const { fetcher } = fakeSites()
    let busy = 1
    const slow = (async (input: string | URL, init?: RequestInit) => {
      if (String(input).endsWith('.webp') && busy-- > 0) return new Response('', { status: 429, headers: { 'retry-after': '1' } })
      return fetcher(input, init)
    }) as unknown as typeof fetch
    const art = newArt(slow)
    const waits: number[] = []
    art.on('state', (s) => s.status === 'waiting' && waits.push(s.resumeAt ?? 0))
    await art.download(['Sapphire Ring'])
    expect(waits.length).toBeGreaterThan(0)
    expect(art.state.found).toBe(1)
  })

  it('stops asking after a "too many requests", and waits longer each time', async () => {
    const { fetcher } = fakeSites()
    let pictureCalls = 0
    const busy = (async (input: string | URL, init?: RequestInit) => {
      if (!String(input).endsWith('.webp')) return fetcher(input, init)
      pictureCalls++
      return new Response('', { status: 429 })
    }) as unknown as typeof fetch
    const art = newArt(busy)
    expect(await art.pictures(['Sapphire Ring'])).toEqual({})
    expect(await art.pictures(['Rapid Shot'])).toEqual({})
    expect(pictureCalls).toBe(1)
    const site = (art as unknown as { busy: Record<string, { until: number }> }).busy['https://repoe-fork.github.io/poe2']
    expect(site.until - Date.now()).toBeGreaterThan(55_000)
    site.until = 0
    await art.pictures(['Rapid Shot'])
    expect(site.until - Date.now()).toBeGreaterThan(115_000)
  })

  it('has no pictures, and does not fail, when RePoE cannot be reached', async () => {
    const { fetcher } = fakeSites({ repoeDown: true })
    const art = newArt(fetcher)
    expect(await art.pictures(['Sapphire Ring'])).toEqual({})
    expect(artUrl('abc.webp')).toBe('poeasy-art://img/abc.webp')
  })

  it('serves only saved pictures when asked not to fetch', async () => {
    const { calls, fetcher } = fakeSites()
    const art = newArt(fetcher)
    expect(await art.pictures(['Sapphire Ring'], { cachedOnly: true })).toEqual({})
    expect(calls.filter((c) => c.endsWith('.webp'))).toHaveLength(0)
  })
})

describe('ItemArt on a shaky connection', () => {
  it('tries a step again after a network error instead of giving up', async () => {
    const { fetcher } = fakeSites()
    let drops = 1
    const shaky = (async (input: string | URL, init?: RequestInit) => {
      if (String(input).endsWith('SapphireRing.webp') && drops-- > 0) throw new Error('socket hang up')
      return fetcher(input, init)
    }) as unknown as typeof fetch
    const art = newArt(shaky)
    await art.download(['Sapphire Ring', 'Rapid Shot'])
    expect(art.state).toMatchObject({ status: 'done', done: 2, found: 2 })
  })
})

describe('ItemArt fetching many at once', () => {
  const NAMES = Array.from({ length: 300 }, (_, i) => `Base ${i}`)
  const PASSIVES = Array.from({ length: 6 }, (_, i) => passiveArtKey(`passives/P${i}`))
  const LIST = { fetchedAt: Date.now(), names: Object.fromEntries(NAMES.map((n, i) => [n, `Art/2DItems/B${i}`])), gems: [], uniques: [] }
  /** Has every item on RePoE and every passive on poe2db; notes how many were asked at the same time. */
  function busySites(answer: (url: string, n: number) => Response | null = () => null) {
    const now = { repoe: 0, poe2db: 0 }
    const most = { repoe: 0, poe2db: 0 }
    const urls: string[] = []
    const fetcher = (async (input: string | URL) => {
      const url = String(input)
      const site = url.includes('repoe') ? 'repoe' : 'poe2db'
      urls.push(url)
      most[site] = Math.max(most[site], ++now[site])
      const own = answer(url, urls.length)
      await new Promise((r) => setTimeout(r, 3))
      now[site]--
      if (own) return own
      return url.includes('SkillIcons') === (site === 'poe2db') ? new Response(WEBP, { headers: { 'content-type': 'image/webp' } }) : new Response('', { status: 404 })
    }) as unknown as typeof fetch
    const art = new ItemArt(mkdtempSync(join(tmpdir(), 'poeasy-art-')), () => 'test', fetcher, async () => LIST, 0)
    return { art, most, urls }
  }

  it('asks RePoE for 32 pictures at a time and poe2db for one, with the list that came with the app', async () => {
    const { art, most, urls } = busySites()
    const parts: boolean[] = []
    art.on('state', (s) => s.status === 'done' && parts.push(s.passives))
    await art.download(NAMES, PASSIVES)
    expect(most.poe2db).toBe(1)
    // A busy computer may not reach the last place in line.
    expect(most.repoe).toBeGreaterThan(24)
    expect(most.repoe).toBeLessThanOrEqual(32)
    expect(urls.some((u) => u.endsWith('.json'))).toBe(false)
    expect(art.state).toMatchObject({ status: 'done', passives: true, total: 306, done: 306, found: 306 })
    expect(parts).toContain(false)
  })

  it('keeps to 32 when several asks run together, and counts what is missing', async () => {
    const { art, most } = busySites()
    expect(await art.coverage([...NAMES, 'Base 1', 'Not An Item'])).toEqual({ total: 300, missing: 300 })
    await Promise.all([art.first(NAMES.slice(0, 200)), art.pictures(NAMES.slice(150)), art.want(NAMES.slice(100, 250))])
    expect(most.repoe).toBeLessThanOrEqual(32)
    expect(await art.coverage(NAMES)).toEqual({ total: 300, missing: 0 })
  })

  it('puts a page before the background at poe2db, and never waits for itself', async () => {
    const { art, urls } = busySites()
    const all = art.download([], PASSIVES)
    await new Promise((r) => setTimeout(r, 12))
    await art.want([passiveArtKey('passives/P5')])
    await all
    const order = urls.filter((u) => u.includes('poe2db')).map((u) => u.match(/P(\d)/)![1])
    expect(order.indexOf('5')).toBeLessThan(5)
    expect(new Set(order).size).toBe(order.length)
  })

  it('goes slower once RePoE asks it to, and still gets everything', async () => {
    let told = false
    const { art, most } = busySites((_url, n) => (n === 40 && !told ? ((told = true), new Response('', { status: 429, headers: { 'retry-after': '1' } })) : null))
    const waits: number[] = []
    art.on('state', (s) => s.status === 'waiting' && waits.push(s.resumeAt!))
    await art.download(NAMES)
    expect(new Set(waits).size).toBe(1)
    expect((art as unknown as { atOnce: number }).atOnce).toBe(16)
    expect(most.repoe).toBeLessThanOrEqual(32)
    expect(art.state).toMatchObject({ status: 'done', found: 300 })
  })

  it('does not hold up RePoE while poe2db asks to wait', async () => {
    let told = false
    const { art, urls } = busySites((url) => (url.includes('poe2db') && !told ? ((told = true), new Response('', { status: 429, headers: { 'retry-after': '4' } })) : null))
    let doneWhenWaiting = 0
    art.on('state', (s) => s.status === 'waiting' && (doneWhenWaiting ||= s.done))
    // The passives stand first here, as an item only poe2db has would.
    await art.download([...PASSIVES, ...NAMES])
    expect(doneWhenWaiting).toBe(300)
    expect(art.state).toMatchObject({ status: 'done', found: 306 })
    // RePoE is not asked twice for what it does not have.
    expect(urls.filter((u) => u.includes('repoe') && u.includes('SkillIcons'))).toHaveLength(6)
  }, 20_000)

  it('gives a picture by name: fetched when missing, and again when its file was deleted', async () => {
    const { art, urls } = busySites()
    expect((await art.byName('Base 3'))?.length).toBeGreaterThan(0)
    expect((await art.byName('Base 3'))?.length).toBeGreaterThan(0)
    expect(urls).toHaveLength(1)
    const shown = (await art.pictures(['Base 3'], { cachedOnly: true }))['Base 3']
    rmSync(join((art as unknown as { dir: string }).dir, shown.split('/').pop()!))
    expect((await art.byName('Base 3'))?.length).toBeGreaterThan(0)
    expect(urls).toHaveLength(2)
    expect(await art.byName('Not An Item')).toBeNull()
  })

  it('does not remember a refusal as "there is no picture"', async () => {
    let refuse = true
    const { art } = busySites(() => (refuse ? new Response('no', { status: 403, headers: { 'content-type': 'text/html' } }) : null))
    expect(await art.byName('Base 1')).toBeNull()
    refuse = false
    expect(await art.byName('Base 1')).not.toBeNull()
  })

  it('carries on past a few pictures that fail', async () => {
    const failed = new Set<string>()
    const { art } = busySites((url) => (/B(7|150)\.webp/.test(url) && !failed.has(url) ? (failed.add(url), new Response('', { status: 500 })) : null))
    await art.download(NAMES)
    expect(failed.size).toBe(2)
    expect(art.state).toMatchObject({ status: 'done', found: 300 })
  })
})
