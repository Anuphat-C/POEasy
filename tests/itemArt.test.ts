import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ItemArt, cleanArtName } from '../src/main/build/itemArt'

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
    expect(first['Sapphire Ring']).toBe(`data:image/png;base64,${PNG.toString('base64')}`)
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
    expect(cleanArtName('x'.repeat(101))).toBeNull()
  })
})
