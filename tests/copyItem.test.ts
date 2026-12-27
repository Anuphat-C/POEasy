import { beforeEach, expect, it, vi } from 'vitest'

const ITEM = 'Item Class: Rings\nRarity: Rare\nGale Coil\nSapphire Ring'
const pc = vi.hoisted(() => ({ text: '', sequence: 1, reads: 0, writes: [] as string[], onCopy: () => {} }))
const put = (text: string): void => {
  pc.text = text
  pc.sequence++
}
vi.mock('electron', () => ({
  clipboard: {
    readText: async () => {
      pc.reads++
      return pc.text
    },
    writeText: async (t: string) => {
      pc.writes.push(t)
      put(t)
    },
    clear: () => {
      pc.writes.push('<clear>')
      put('')
    }
  }
}))
vi.mock('../src/main/win32', () => ({ clipboardSequence: () => pc.sequence }))
vi.mock('../src/main/input', () => ({
  VK: { SHIFT: 1, CONTROL: 2, ALT: 3, C: 4 },
  isDown: () => false,
  sendKeys: () => pc.onCopy()
}))

import { copyHoveredItem, copyKeys } from '../src/main/pricecheck/copyItem'

beforeEach(() => Object.assign(pc, { text: 'my notes', sequence: 1, reads: 0, writes: [], onCopy: () => {} }))

it('returns the copied item and puts the earlier text back afterwards', async () => {
  pc.onCopy = () => void setTimeout(() => put(ITEM), 30)
  expect(await copyHoveredItem()).toBe(ITEM)
  await vi.waitFor(() => expect(pc.text).toBe('my notes'))
  expect(pc.writes).toEqual(['my notes'])
})

it('leaves the clipboard alone when the game copies nothing', async () => {
  expect(await copyHoveredItem(60)).toBeNull()
  expect(pc.writes).toEqual([])
  // Read once before the key press; while waiting it is only watched.
  expect(pc.reads).toBe(1)
})

it('notices the same item copied twice', async () => {
  pc.text = ITEM
  pc.onCopy = () => put(ITEM)
  expect(await copyHoveredItem()).toBe(ITEM)
})

it('keeps Alt down and lets go of Shift, with one Ctrl+C', () => {
  const [SHIFT, CONTROL, ALT, C] = [1, 2, 3, 4]
  const plain = [{ vk: CONTROL, up: false }, { vk: C, up: false }, { vk: C, up: true }, { vk: CONTROL, up: true }]
  expect(copyKeys((vk) => vk === ALT)).toEqual(plain)
  expect(copyKeys((vk) => vk === ALT || vk === SHIFT)).toEqual([{ vk: SHIFT, up: true }, ...plain])
  expect(copyKeys((vk) => vk === CONTROL)).toEqual(plain.slice(1, 3))
})

it('waits for the earlier text to be back before the next copy', async () => {
  pc.onCopy = () => put(ITEM)
  await copyHoveredItem()
  await copyHoveredItem()
  await vi.waitFor(() => expect(pc.text).toBe('my notes'))
  expect(pc.writes).toEqual(['my notes', 'my notes'])
})

it('puts back what was there when the game copied something else', async () => {
  pc.onCopy = () => put('hello')
  expect(await copyHoveredItem()).toBeNull()
  await vi.waitFor(() => expect(pc.text).toBe('my notes'))
})
