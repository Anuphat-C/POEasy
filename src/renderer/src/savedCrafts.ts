import { ref } from 'vue'

/** An item saved from the Craft page, kept as game item text so the Build page can try it. */
export interface SavedCraft {
  id: string
  name: string
  base: string
  text: string
  savedAt: number
}

const KEY = 'poeasy.savedCrafts'
const MAX = 30

function load(): SavedCraft[] {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) ?? '[]') as unknown
    return Array.isArray(list) ? list.filter((c): c is SavedCraft => typeof c?.text === 'string' && typeof c?.id === 'string') : []
  } catch {
    return []
  }
}

/** Saved crafts, newest first; kept on this computer between runs. */
export const savedCrafts = ref<SavedCraft[]>(load())

const store = (): void => localStorage.setItem(KEY, JSON.stringify(savedCrafts.value))

export function saveCraft(name: string, base: string, text: string): SavedCraft {
  const craft: SavedCraft = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name, base, text, savedAt: Date.now() }
  savedCrafts.value = [craft, ...savedCrafts.value.filter((c) => c.text !== text)].slice(0, MAX)
  store()
  return craft
}

export function removeCraft(id: string): void {
  savedCrafts.value = savedCrafts.value.filter((c) => c.id !== id)
  store()
}
