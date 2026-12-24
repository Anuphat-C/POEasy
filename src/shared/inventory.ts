/**
 * Items kept from the Craft page: stash tabs of 12 by 12 cells, each item taking the room it takes
 * in game. Everything here returns a new inventory, so the page can offer Undo by keeping the old one.
 */
import type { CraftItem, Rarity } from './craft'

export const GRID = 12

/** Currency and omens used, by poe.ninja name. */
export type Spending = [name: string, count: number][]

/** An item before it has a place in the inventory. */
export interface ItemDraft {
  name: string
  base: string
  /** Item class and kind as Path of Building names them, e.g. "Shield" and "Evasion". */
  type: string
  subType?: string
  rarity: Rarity
  /** The item as game item text. */
  text: string
  /** The item on the crafting bench, to carry on with it later. */
  craft?: CraftItem
  spent?: Spending
}
export interface InventoryItem extends ItemDraft {
  id: string
  savedAt: number
  x: number
  y: number
  w: number
  h: number
}
export interface InventoryTab {
  id: string
  name: string
  items: InventoryItem[]
}
export interface Inventory {
  version: 1
  tabs: InventoryTab[]
}

export const newId = (): string => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`
const newTab = (name: string): InventoryTab => ({ id: newId(), name, items: [] })
export const emptyInventory = (): Inventory => ({ version: 1, tabs: [newTab('Tab 1')] })

/* ----------------------------------------------------------------- sizes */

/** Cells each class takes, measured from the game's own pictures. */
const SIZE: Record<string, [number, number]> = {
  Ring: [1, 1], Amulet: [1, 1], Belt: [2, 1], Jewel: [1, 1], Charm: [1, 1], Flask: [1, 2],
  Helmet: [2, 2], Gloves: [2, 2], Boots: [2, 2], 'Body Armour': [2, 3], Focus: [2, 2], Quiver: [2, 3],
  Claw: [2, 2], Dagger: [1, 3], Wand: [1, 3], Sceptre: [2, 3], Spear: [1, 4], Flail: [2, 3], Staff: [1, 4],
  Quarterstaff: [1, 4], Buckler: [2, 2], Targe: [2, 3], 'Crest Shield': [2, 3], 'Tower Shield': [2, 4],
  Bow: [2, 4], Crossbow: [2, 4], Talisman: [2, 2], Trap: [2, 2], TrapTool: [2, 2],
  'One Hand Mace': [2, 3], 'One Hand Sword': [2, 3], 'One Hand Axe': [2, 3],
  'Two Hand Mace': [2, 4], 'Two Hand Sword': [2, 4], 'Two Hand Axe': [2, 4]
}
export function itemSize(type: string, subType?: string): { w: number; h: number } {
  // Items saved before Path of Building 0.28 say only "Shield": tower shields are tall, bucklers small.
  if (type === 'Shield') return { w: 2, h: subType === 'Armour' ? 4 : subType === 'Evasion' ? 2 : 3 }
  const [w, h] = SIZE[type] ?? [2, 2]
  return { w, h }
}

/* ------------------------------------------------------------ gear slots */

const TWO_HANDS = new Set(['Bow', 'Crossbow', 'Staff', 'Quarterstaff', 'Talisman', 'Trap', 'Two Hand Mace', 'Two Hand Sword', 'Two Hand Axe'])
const OFF_HAND = new Set(['Shield', 'Buckler', 'Targe', 'Crest Shield', 'Tower Shield', 'Focus', 'Quiver'])
const WORN = new Set(['Helmet', 'Body Armour', 'Gloves', 'Boots', 'Belt', 'Amulet'])

/** Whether the class goes in the build's slot ("Ring 2", "Weapon 1 Swap"). Path of Building has the last word. */
export function fitsSlot(type: string, slot: string): boolean {
  if (type === 'Ring') return slot.startsWith('Ring ')
  if (WORN.has(type)) return slot === type
  if (!slot.startsWith('Weapon ') || type === 'Jewel' || type === 'Charm' || type === 'Flask') return false
  if (!SIZE[type] && type !== 'Shield') return false
  if (slot.startsWith('Weapon 1')) return !OFF_HAND.has(type)
  return !TWO_HANDS.has(type) && type !== 'Spear'
}

/* --------------------------------------------------------------- placing */

type Box = Pick<InventoryItem, 'x' | 'y' | 'w' | 'h'>
const overlap = (a: Box, b: Box): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

/** Whether the box is inside the tab and free; `ignore` is the item being moved. */
export function isFree(tab: InventoryTab, box: Box, ignore?: string): boolean {
  if (box.x < 0 || box.y < 0 || box.x + box.w > GRID || box.y + box.h > GRID) return false
  return !tab.items.some((i) => i.id !== ignore && overlap(i, box))
}

/** First free place, column by column as the game fills a stash. */
export function findSpot(tab: InventoryTab, w: number, h: number, ignore?: string): { x: number; y: number } | null {
  for (let x = 0; x + w <= GRID; x++) for (let y = 0; y + h <= GRID; y++) if (isFree(tab, { x, y, w, h }, ignore)) return { x, y }
  return null
}

const withTab = (inv: Inventory, id: string, change: (tab: InventoryTab) => InventoryTab): Inventory => ({
  ...inv,
  tabs: inv.tabs.map((t) => (t.id === id ? change(t) : t))
})

export interface Placed {
  inventory: Inventory
  item: InventoryItem
  tab: string
}

/**
 * Puts a new item in: at the wanted cell when it is free, else the first free place in that tab,
 * the other tabs, or a tab made for it.
 */
export function addItem(inv: Inventory, draft: ItemDraft, tabId?: string, at?: { x: number; y: number }): Placed {
  const size = itemSize(draft.type, draft.subType)
  const order = [...inv.tabs.filter((t) => t.id === tabId), ...inv.tabs.filter((t) => t.id !== tabId)]
  for (const tab of order) {
    const spot = tab.id === tabId && at && isFree(tab, { ...at, ...size }) ? at : findSpot(tab, size.w, size.h)
    if (!spot) continue
    const item: InventoryItem = { ...draft, ...size, x: spot.x, y: spot.y, id: newId(), savedAt: Date.now() }
    return { inventory: withTab(inv, tab.id, (t) => ({ ...t, items: [...t.items, item] })), item, tab: tab.id }
  }
  const more = addTab(inv)
  return addItem(more.inventory, draft, more.tab)
}

export const allItems = (inv: Inventory): InventoryItem[] => inv.tabs.flatMap((t) => t.items)
export const tabOf = (inv: Inventory, id: string): InventoryTab | undefined => inv.tabs.find((t) => t.items.some((i) => i.id === id))

export const removeItem = (inv: Inventory, id: string): Inventory => ({
  ...inv,
  tabs: inv.tabs.map((t) => (t.items.some((i) => i.id === id) ? { ...t, items: t.items.filter((i) => i.id !== id) } : t))
})

/** Moves an item to a cell, or to the first free place of a tab. Null when there is no room. */
export function moveItem(inv: Inventory, id: string, tabId: string, at?: { x: number; y: number }): Inventory | null {
  const item = allItems(inv).find((i) => i.id === id)
  const tab = inv.tabs.find((t) => t.id === tabId)
  if (!item || !tab) return null
  const spot = at ? (isFree(tab, { ...at, w: item.w, h: item.h }, id) ? at : null) : findSpot(tab, item.w, item.h, id)
  if (!spot) return null
  return withTab(removeItem(inv, id), tabId, (t) => ({ ...t, items: [...t.items, { ...item, ...spot }] }))
}

/** Writes a changed item over the saved one, in the same place. */
export const updateItem = (inv: Inventory, id: string, draft: ItemDraft): Inventory => ({
  ...inv,
  tabs: inv.tabs.map((t) => ({ ...t, items: t.items.map((i) => (i.id === id ? { ...i, ...draft, savedAt: Date.now() } : i)) }))
})

/* ------------------------------------------------------------------ tabs */

export function addTab(inv: Inventory): { inventory: Inventory; tab: string } {
  let n = inv.tabs.length + 1
  while (inv.tabs.some((t) => t.name === `Tab ${n}`)) n++
  const tab = newTab(`Tab ${n}`)
  return { inventory: { ...inv, tabs: [...inv.tabs, tab] }, tab: tab.id }
}
export const renameTab = (inv: Inventory, id: string, name: string): Inventory =>
  name.trim() ? withTab(inv, id, (t) => ({ ...t, name: name.trim().slice(0, 24) })) : inv
export const clearTab = (inv: Inventory, id: string): Inventory => withTab(inv, id, (t) => ({ ...t, items: [] }))
/** Removes the tab and its items; the last tab is emptied instead. */
export const removeTab = (inv: Inventory, id: string): Inventory =>
  inv.tabs.length > 1 ? { ...inv, tabs: inv.tabs.filter((t) => t.id !== id) } : clearTab(inv, id)

/* --------------------------------------------------------------- reading */

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const RARITIES: Rarity[] = ['normal', 'magic', 'rare']

/** Reads a saved inventory, leaving out anything damaged and finding a place for items that overlap. */
export function readInventory(raw: unknown): Inventory {
  if (!isObject(raw) || !Array.isArray(raw.tabs)) return emptyInventory()
  let inv: Inventory = { version: 1, tabs: [] }
  const homeless: { draft: ItemDraft; tab: string }[] = []
  for (const t of raw.tabs) {
    if (!isObject(t)) continue
    const tab: InventoryTab = { id: typeof t.id === 'string' && t.id ? t.id : newId(), name: typeof t.name === 'string' && t.name ? t.name : `Tab ${inv.tabs.length + 1}`, items: [] }
    for (const i of Array.isArray(t.items) ? t.items : []) {
      if (!isObject(i) || typeof i.text !== 'string' || typeof i.base !== 'string') continue
      const draft: ItemDraft = {
        name: typeof i.name === 'string' && i.name ? i.name : i.base,
        base: i.base,
        type: typeof i.type === 'string' ? i.type : '',
        subType: typeof i.subType === 'string' ? i.subType : undefined,
        rarity: RARITIES.includes(i.rarity as Rarity) ? (i.rarity as Rarity) : 'rare',
        text: i.text,
        craft: isObject(i.craft) && Array.isArray(i.craft.mods) ? (i.craft as unknown as CraftItem) : undefined,
        spent: Array.isArray(i.spent)
          ? (i.spent.filter((s) => Array.isArray(s) && typeof s[0] === 'string' && Number.isFinite(s[1])) as Spending)
          : undefined
      }
      const box = { x: Number(i.x), y: Number(i.y), ...itemSize(draft.type, draft.subType) }
      if (Number.isInteger(box.x) && Number.isInteger(box.y) && isFree(tab, box))
        tab.items.push({ ...draft, ...box, id: typeof i.id === 'string' && i.id ? i.id : newId(), savedAt: Number(i.savedAt) || 0 })
      else homeless.push({ draft, tab: tab.id })
    }
    inv.tabs.push(tab)
  }
  if (!inv.tabs.length) return emptyInventory()
  for (const h of homeless) inv = addItem(inv, h.draft, h.tab).inventory
  return inv
}

/** Adds the tabs of an exported inventory after the ones already here. Null when it holds no items. */
export function mergeInventory(inv: Inventory, raw: unknown): { inventory: Inventory; count: number; tab: string } | null {
  const tabs = readInventory(raw)
    .tabs.filter((t) => t.items.length)
    // New ids: the file may be a copy of what is here.
    .map((t) => ({ ...t, id: newId(), items: t.items.map((i) => ({ ...i, id: newId() })) }))
  if (!tabs.length) return null
  return { inventory: { ...inv, tabs: [...inv.tabs, ...tabs] }, count: tabs.reduce((n, t) => n + t.items.length, 0), tab: tabs[0].id }
}

/* -------------------------------------------------------------- tooltips */

export interface ItemTextLine {
  text: string
  kind: 'enchant' | 'implicit' | 'explicit'
  flag?: 'fractured' | 'desecrated' | 'crafted'
}
/** The mod lines of an item written by `itemGameText`, for a small card. */
export function readItemText(text: string): { itemLevel: number | null; lines: ItemTextLine[]; corrupted: boolean } {
  const sections = text.split('\n--------\n').slice(1)
  const lines: ItemTextLine[] = []
  let itemLevel: number | null = null
  let corrupted = false
  for (const raw of sections.flatMap((s) => s.split('\n'))) {
    const level = /^Item Level: (\d+)/.exec(raw)
    if (level) itemLevel = Number(level[1])
    else if (raw === 'Corrupted') corrupted = true
    else if (raw) {
      const m = /^(.*?)(?: \((enchant|implicit|fractured|desecrated|crafted)\))?$/.exec(raw)!
      const mark = m[2]
      lines.push({
        text: m[1],
        kind: mark === 'enchant' ? 'enchant' : mark === 'implicit' || raw.startsWith('Grants Skill:') ? 'implicit' : 'explicit',
        flag: mark === 'fractured' || mark === 'desecrated' || mark === 'crafted' ? mark : undefined
      })
    }
  }
  return { itemLevel, lines, corrupted }
}
