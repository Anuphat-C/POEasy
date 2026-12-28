import { mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { FRAME_FILES, ItemFrames } from '../src/main/pricecheck/itemFrames'

const WEBP = Buffer.from('RIFF\0\0\0\0WEBPVP8 ', 'latin1')
const WOFF = Buffer.from('wOFF\0\0\0\0', 'latin1')
const answer = (body: Buffer | string, status = 200) => new Response(typeof body === 'string' ? body : new Uint8Array(body), { status })
const make = (reply: (url: string) => Response) => {
  const fetcher = vi.fn(async (url: string | URL | Request) => reply(String(url)))
  const dir = mkdtempSync(join(tmpdir(), 'poeasy-frames-'))
  return { fetcher, dir, frames: new ItemFrames(dir, () => 'test', fetcher as typeof fetch, 0) }
}

describe('the game\'s item window', () => {
  it('fetches a file once and then reads it from disk', async () => {
    const { frames, fetcher, dir } = make(() => answer(WEBP))
    const [a, b] = await Promise.all([frames.file('rare-left.webp'), frames.file('rare-left.webp')])
    expect([a, b]).toEqual([WEBP, WEBP])
    expect(await frames.file('rare-left.webp')).toEqual(WEBP)
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(readdirSync(dir)).toEqual(['rare-left.webp'])
  })
  it('only ever serves its own files', async () => {
    const { frames, fetcher } = make(() => answer(WEBP))
    for (const name of ['../config.json', 'other.webp', 'constructor', '']) expect(await frames.file(name)).toBeNull()
    expect(fetcher).not.toHaveBeenCalled()
  })
  it('does not save an error page, and waits before it asks again', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { frames, fetcher, dir } = make(() => answer('<html>busy</html>'))
    expect(await frames.file('smallcaps.woff')).toBeNull()
    expect(await frames.file('smallcaps.woff')).toBeNull()
    expect(fetcher).toHaveBeenCalledTimes(1)
    expect(readdirSync(dir)).toEqual([])
  })
  it('saves everything up front, and nothing twice', async () => {
    const { frames, fetcher, dir } = make((url) => answer(url.endsWith('.woff') ? WOFF : WEBP))
    await frames.save()
    await frames.save()
    expect(readdirSync(dir).sort()).toEqual(Object.keys(FRAME_FILES).sort())
    expect(fetcher).toHaveBeenCalledTimes(Object.keys(FRAME_FILES).length)
  })
})
