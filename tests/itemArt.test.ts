import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { passiveArtKey, passiveFileTitle, passiveName } from '../src/shared/itemArtNames'
import { ItemArt, artUrl, cleanArtName, decodeEntities, wikiName } from '../src/main/build/itemArt'

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])

/** A stand-in for the wiki: knows a picture for "Sapphire Ring" and "Kalandra's Touch". */
function fakeWiki() {
  const calls: string[] = []
  const known: Record<string, string> = {
    "File:Sapphire Ring inventory icon.png": 'https://www.poe2wiki.net/images/3/30/Sapphire_Ring_inventory_icon.png',
    "File:Kalandra's Touch inventory icon.png": 'https://evil.example.com/k.png'
  }
  const fetcher = (async (input: string | URL) => {
    const url = new URL(String(input))
    calls.push(url.pathname)
    if (url.searchParams.get('action') === 'cargoquery') {
      calls.push('cargo')
      return new Response(
        JSON.stringify({
          cargoquery: url.searchParams.get('where')!.includes('"Opal Ring"')
            ? [{ title: { name: 'Opal Ring', 'inventory icon': 'File:Sapphire Ring inventory icon.png' } }]
            : []
        })
      )
    }
    if (url.pathname === '/api.php') {
      const titles = (url.searchParams.get('titles') ?? '').split('|')
      return new Response(
        JSON.stringify({
          query: {
            pages: titles.map((t) =>
              known[t] ? { title: t, imageinfo: [{ url: known[t], size: PNG.length }] } : { title: t, missing: true }
            )
          }
        }),
        { headers: { 'content-type': 'application/json' } }
      )
    }
    return new Response(PNG, { headers: { 'content-type': 'image/png' } })
  }) as unknown as typeof fetch
  return { calls, fetcher }
}

describe('ItemArt', () => {
  it('looks a build up in one call, downloads once and serves from disk after', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'poeasy-art-'))
    const { calls, fetcher } = fakeWiki()
    const art = new ItemArt(dir, () => 'test', fetcher)
    const first = await art.pictures(['Sapphire Ring', 'Grand Regalia', "Kalandra's Touch", 'Opal Ring', 'Sapphire Ring'])
    expect(Object.keys(first)).toEqual(['Sapphire Ring', 'Opal Ring'])
    expect(first['Sapphire Ring']).toMatch(/^poeasy-art:\/\/img\/[0-9a-f]{16}\.png$/)
    expect(first['Opal Ring']).toBe(first['Sapphire Ring'])
    const file = first['Sapphire Ring'].split('/').pop()!
    expect(await art.file(file)).toEqual(PNG)
    expect(await art.file('../index-v2.json')).toBeNull()
    // The item table, one lookup, one picture shared by both rings; the off-site picture is never fetched.
    expect(calls.filter((c) => c !== '/api.php')).toEqual(['cargo', '/images/3/30/Sapphire_Ring_inventory_icon.png'])

    const before = calls.length
    const again = new ItemArt(dir, () => 'test', fetcher)
    expect(Object.keys(await again.pictures(['Sapphire Ring', 'Grand Regalia']))).toEqual(['Sapphire Ring'])
    expect(calls).toHaveLength(before)
  })

  it('shows what is cached when the wiki cannot be reached', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'poeasy-art-'))
    const failing = (async () => {
      throw new Error('offline')
    }) as unknown as typeof fetch
    expect(await new ItemArt(dir, () => 'test', failing).pictures(['Sapphire Ring'])).toEqual({})
  })

  it('keeps names to what a wiki title can hold', () => {
    expect(cleanArtName("  Kalandra's   Touch ")).toBe("Kalandra's Touch")
    expect(cleanArtName('a|b[c]')).toBe('abc')
    expect(cleanArtName('x'.repeat(201))).toBeNull()
  })
})

describe('ItemArt background download', () => {
  it('finds Runeforged bases under the plain base and decodes wiki names', () => {
    expect(wikiName('Runeforged Chain Mail')).toBe('Chain Mail')
    expect(wikiName('Runemastered Iron Crown')).toBe('Iron Crown')
    expect(wikiName('Runic Gauntlets')).toBe('Runic Gauntlets')
    expect(decodeEntities('Kalandra&#039;s Touch')).toBe("Kalandra's Touch")
  })

  it('saves every name a batch at a time, shrunk, and reports progress', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'poeasy-art-'))
    const { fetcher } = fakeWiki()
    const small = Buffer.from([0x89, 0x50])
    const art = new ItemArt(dir, () => 'test', fetcher, () => small, 0)
    const seen: string[] = []
    art.on('state', (s) => seen.push(s.status))
    await art.download(['Sapphire Ring', 'Runeforged Sapphire Ring', 'Grand Regalia'])
    expect(art.state).toMatchObject({ status: 'done', total: 2, done: 2, found: 1 })
    expect(seen[0]).toBe('running')
    const cached = await art.pictures(['Runeforged Sapphire Ring'], { cachedOnly: true })
    expect(await art.file(cached['Runeforged Sapphire Ring'].split('/').pop()!)).toEqual(small)
  })

  it('waits as long as the wiki asks when it is busy, then carries on', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'poeasy-art-'))
    const { fetcher } = fakeWiki()
    let busy = 1
    const slow = (async (input: string | URL, init?: RequestInit) => {
      if (busy-- > 0) return new Response('', { status: 429, headers: { 'retry-after': '1' } })
      return fetcher(input, init)
    }) as unknown as typeof fetch
    const art = new ItemArt(dir, () => 'test', slow, null, 0)
    const waits: number[] = []
    const start = Date.now()
    art.on('state', (s) => s.status === 'waiting' && waits.push(Math.round(((s.resumeAt ?? 0) - start) / 1000)))
    await art.download(['Sapphire Ring'])
    expect(waits.length).toBeGreaterThan(0)
    expect(new Set(waits)).toEqual(new Set([1]))
    expect(art.state.found).toBe(1)
  })

  it('shares one index between a page and the download started together', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'poeasy-art-'))
    const { fetcher } = fakeWiki()
    const art = new ItemArt(dir, () => 'test', fetcher, null, 0)
    await Promise.all([art.pictures(['Grand Regalia'], { cachedOnly: true }), art.download(['Sapphire Ring'])])
    expect(art.state).toMatchObject({ done: 1, found: 1 })
    expect(Object.keys(await new ItemArt(dir, () => 'test', fetcher).pictures(['Sapphire Ring'], { cachedOnly: true }))).toEqual([
      'Sapphire Ring'
    ])
  })

  it('stops asking the wiki after a "too many requests", and waits longer each time', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'poeasy-art-'))
    let calls = 0
    const busy = (async () => {
      calls++
      return new Response('', { status: 429 })
    }) as unknown as typeof fetch
    const art = new ItemArt(dir, () => 'test', busy)
    expect(await art.pictures(['Sapphire Ring'])).toEqual({})
    expect(await art.pictures(['Opal Ring'])).toEqual({})
    expect(calls).toBe(1)
    const strikes = art as unknown as { busyUntil: number; strikes: number }
    expect(strikes.strikes).toBe(1)
    expect(strikes.busyUntil - Date.now()).toBeGreaterThan(55_000)
    strikes.busyUntil = 0
    await art.pictures(['Opal Ring'])
    expect(strikes.busyUntil - Date.now()).toBeGreaterThan(115_000)
  })

  it('announces each picture the moment it is saved, in the order asked', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'poeasy-art-'))
    const { fetcher } = fakeWiki()
    const art = new ItemArt(dir, () => 'test', fetcher)
    const seen: string[] = []
    art.on('picture', (key: string, url: string) => seen.push(`${key} ${url.startsWith('poeasy-art://img/')}`))
    await art.want(['Runeforged Opal Ring', 'Grand Regalia', 'Sapphire Ring'])
    // Opal Ring uses the Sapphire Ring picture: one download, both announced, Opal first as asked.
    expect(seen).toEqual(['Opal Ring true', 'Sapphire Ring true'])
    expect(Object.keys(await art.pictures(['Opal Ring', 'Grand Regalia'], { cachedOnly: true }))).toEqual(['Opal Ring'])
  })

  it('drops an older ask when a newer one comes, leaving its names for later', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'poeasy-art-'))
    const { fetcher } = fakeWiki()
    const art = new ItemArt(dir, () => 'test', fetcher)
    const first = art.want(['Sapphire Ring'])
    const second = art.want(['Grand Regalia'])
    await Promise.all([first, second])
    const index = (art as unknown as { index: Record<string, unknown> }).index
    expect(index['Sapphire Ring']).toBeUndefined()
    expect(index['Grand Regalia']).toMatchObject({ file: null })
  })

  it('fetches passive pictures by their wiki file name, without the item table', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'poeasy-art-'))
    const asked: string[] = []
    const fetcher = (async (input: string | URL) => {
      const url = new URL(String(input))
      if (url.searchParams.get('action') === 'cargoquery') {
        asked.push('cargo')
        return new Response(JSON.stringify({ cargoquery: [] }))
      }
      if (url.pathname === '/api.php') {
        const titles = (url.searchParams.get('titles') ?? '').split('|')
        asked.push(...titles)
        return new Response(
          JSON.stringify({
            query: { pages: titles.map((t) => ({ title: t, imageinfo: [{ url: 'https://www.poe2wiki.net/images/p.png', size: 5 }] })) }
          })
        )
      }
      return new Response(PNG, { headers: { 'content-type': 'image/png' } })
    }) as unknown as typeof fetch
    const art = new ItemArt(dir, () => 'test', fetcher)
    const got = await art.pictures([passiveArtKey('Blood Magic', 'KeystoneBloodMagic'), passiveArtKey('Gathering Winds', 'DeadEye/DeadeyeTailwind')])
    expect(Object.keys(got)).toHaveLength(2)
    // The passive table is asked by name; it knows neither here, so PoB's picture names are used.
    expect(asked).toEqual(['cargo', 'File:KeystoneBloodMagic passive skill icon.png', 'File:DeadeyeTailwind (DeadEye) passive skill icon.png'])
    expect(passiveName(passiveArtKey("Pale Sovereign's Demand", 'x'))).toBe("Pale Sovereign's Demand")
    expect(passiveFileTitle('Sapphire Ring')).toBeNull()
  })

  it('serves only cached pictures when asked not to reach the wiki', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'poeasy-art-'))
    const { calls, fetcher } = fakeWiki()
    const art = new ItemArt(dir, () => 'test', fetcher)
    expect(await art.pictures(['Sapphire Ring'], { cachedOnly: true })).toEqual({})
    expect(calls).toHaveLength(0)
    expect(artUrl('abc.png')).toBe('poeasy-art://img/abc.png')
  })
})
