import { computed, ref, shallowRef } from 'vue'
import {
  type Inventory,
  type ItemDraft,
  type InventoryItem,
  addItem,
  addTab,
  allItems,
  clearTab,
  emptyInventory,
  mergeInventory,
  moveItem,
  readInventory,
  readItemText,
  removeItem,
  removeTab,
  renameTab,
  updateItem
} from '@shared/inventory'

/**
 * The player's inventory, shared by the Craft and Build pages and saved on every change. Nothing
 * is ever saved over an inventory that could not be read.
 */
export const inventory = shallowRef<Inventory>(emptyInventory())
export const items = computed(() => allItems(inventory.value))
export const activeTab = ref(inventory.value.tabs[0].id)
export const inventoryOpen = ref(false)
export const inventoryError = ref('')
/** What the last change removed, so it can be undone: words for it and the inventory before. */
export const undoable = shallowRef<{ text: string; before: Inventory } | null>(null)
let readable = false

function set(next: Inventory, undo?: string): void {
  undoable.value = undo ? { text: undo, before: inventory.value } : null
  inventory.value = next
  if (!next.tabs.some((t) => t.id === activeTab.value)) activeTab.value = next.tabs[0].id
  if (!readable) return
  void save(next)
}
async function save(next: Inventory): Promise<void> {
  try {
    // A plain copy: Vue's reactive objects cannot cross to the main process.
    await window.poeasy.inventory.save(JSON.parse(JSON.stringify(next)) as Inventory)
    inventoryError.value = ''
  } catch (err) {
    inventoryError.value = `The inventory could not be saved: ${err instanceof Error ? err.message : String(err)}`
  }
}

/** Before 0.1.1 crafts were kept as a plain list in the page's own storage; they move over once. */
const OLD_KEY = 'poeasy.savedCrafts'
async function takeOldCrafts(): Promise<void> {
  let old: { name: string; base: string; text: string }[] = []
  try {
    const list = JSON.parse(localStorage.getItem(OLD_KEY) ?? '[]') as unknown
    if (Array.isArray(list)) old = list.filter((c) => typeof c?.text === 'string' && typeof c?.base === 'string')
  } catch {
    // Damaged list: nothing to move.
  }
  if (!old.length) return
  const data = await window.poeasy.craftData()
  if (!data.ok) return
  let inv = inventory.value
  for (const c of [...old].reverse()) {
    const base = data.result?.bases.find((b) => b.name === c.base)
    const rarity = /^Rarity: Rare/m.test(c.text) ? 'rare' : /^Rarity: Magic/m.test(c.text) ? 'magic' : 'normal'
    inv = addItem(inv, { name: c.name || c.base, base: c.base, type: base?.type ?? '', subType: base?.subType, rarity, text: c.text }).inventory
  }
  set(inv)
  localStorage.removeItem(OLD_KEY)
}

export const inventoryReady = (async () => {
  try {
    const saved = await window.poeasy.inventory.load()
    readable = true
    inventory.value = saved ? readInventory(saved) : emptyInventory()
    activeTab.value = inventory.value.tabs[0].id
    await takeOldCrafts()
  } catch (err) {
    inventoryError.value = `The inventory could not be read, so changes are not saved: ${err instanceof Error ? err.message : String(err)}`
  }
})()

/* --------------------------------------------------------------- changes */
export function keep(draft: ItemDraft, tab = activeTab.value, at?: { x: number; y: number }): InventoryItem {
  const placed = addItem(inventory.value, draft, tab, at)
  set(placed.inventory)
  activeTab.value = placed.tab
  return placed.item
}
export const overwrite = (id: string, draft: ItemDraft): void => set(updateItem(inventory.value, id, draft))
export function move(id: string, tab: string, at?: { x: number; y: number }): boolean {
  const next = moveItem(inventory.value, id, tab, at)
  if (next) set(next)
  return !!next
}
export function discard(id: string): void {
  const item = items.value.find((i) => i.id === id)
  if (item) set(removeItem(inventory.value, id), `Deleted ${item.name}.`)
}
export function newTab(): void {
  const more = addTab(inventory.value)
  set(more.inventory)
  activeTab.value = more.tab
}
export const nameTab = (id: string, name: string): void => set(renameTab(inventory.value, id, name))
export function emptyTab(id: string): void {
  const tab = inventory.value.tabs.find((t) => t.id === id)
  if (tab?.items.length) set(clearTab(inventory.value, id), `Cleared ${tab.name}.`)
}
export function dropTab(id: string): void {
  const tab = inventory.value.tabs.find((t) => t.id === id)
  if (tab) set(removeTab(inventory.value, id), `Deleted ${tab.name}.`)
}
/** Adds the items of an exported file in tabs of their own. Says what happened. */
export function importItems(text: string): string {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return 'That file is not a POEasy inventory.'
  }
  const more = mergeInventory(inventory.value, raw)
  if (!more) return 'There are no items in that file.'
  set(more.inventory)
  activeTab.value = more.tab
  return `Imported ${more.count} ${more.count === 1 ? 'item' : 'items'}.`
}
/** Offers the whole inventory as a file to save. */
export function exportItems(): void {
  const url = URL.createObjectURL(new Blob([JSON.stringify(inventory.value, null, 1)], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = 'POEasy inventory.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
export function undoRemoval(): void {
  if (undoable.value) set(undoable.value.before)
}

/* -------------------------------------------------------------- pictures */
/** Pictures of the bases in the inventory, by base name. */
export const itemArt = shallowRef<Record<string, string>>({})
const asked = new Set<string>()
export async function wantItemArt(bases: string[]): Promise<void> {
  const fresh = [...new Set(bases)].filter((b) => !asked.has(b))
  if (!fresh.length) return
  fresh.forEach((b) => asked.add(b))
  const found = await window.poeasy.build.art(fresh)
  // One that could not be fetched (offline) is asked for again next time.
  fresh.forEach((b) => !found[b] && asked.delete(b))
  if (Object.keys(found).length) itemArt.value = { ...itemArt.value, ...found }
}

export const cardOf = (item: InventoryItem | ItemDraft): ReturnType<typeof readItemText> => readItemText(item.text)
