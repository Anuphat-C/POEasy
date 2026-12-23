import { mkdtempSync } from 'node:fs'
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
  new ItemArt(dir, () => 'test', fetcher, 0)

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

  it('announces each picture the moment it is saved, in the order asked', async () => {
    const { fetcher } = fakeSites()
    const art = newArt(fetcher)
    const seen: string[] = []
    art.on('picture', (key: string, url: string) => seen.push(`${key} ${url.startsWith('poeasy-art://img/')}`))
    await art.want(['Rapid Shot', 'Grand Regalia', "Kalandra's Touch", 'Sapphire Ring'])
    expect(seen).toEqual(['Rapid Shot true', "Kalandra's Touch true", 'Sapphire Ring true'])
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
    const inner = art as unknown as { busyUntil: number }
    expect(inner.busyUntil - Date.now()).toBeGreaterThan(55_000)
    inner.busyUntil = 0
    await art.pictures(['Rapid Shot'])
    expect(inner.busyUntil - Date.now()).toBeGreaterThan(115_000)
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
