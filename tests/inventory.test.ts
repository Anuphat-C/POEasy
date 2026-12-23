import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { InventoryStore } from '../src/main/inventoryStore'
import {
  type Inventory,
  type ItemDraft,
  addItem,
  addTab,
  allItems,
  clearTab,
  emptyInventory,
  fitsSlot,
  isFree,
  itemSize,
  mergeInventory,
  moveItem,
  readInventory,
  readItemText,
  removeItem,
  removeTab,
  updateItem
} from '../src/shared/inventory'

const draft = (type: string, name = type): ItemDraft => ({ name, base: `Test ${type}`, type, rarity: 'rare', text: `Rarity: Rare\n${name}` })
const fill = (inv: Inventory, type: string, n: number): Inventory => {
  for (let i = 0; i < n; i++) inv = addItem(inv, draft(type), inv.tabs[0].id).inventory
  return inv
}

describe('inventory', () => {
  it('puts items at the wanted cell, or the first free place', () => {
    const inv = emptyInventory()
    const tab = inv.tabs[0].id
    const a = addItem(inv, draft('Body Armour'), tab, { x: 5, y: 5 })
    expect(a.item).toMatchObject({ x: 5, y: 5, w: 2, h: 3 })
    const b = addItem(a.inventory, draft('Bow'), tab, { x: 6, y: 6 })
    expect(b.item).toMatchObject({ x: 0, y: 0, w: 2, h: 4 })
    expect(inv.tabs[0].items).toHaveLength(0)
  })

  it('opens a new tab when every tab is full', () => {
    const full = fill(emptyInventory(), 'Bow', 18)
    expect(full.tabs).toHaveLength(1)
    const more = addItem(full, draft('Bow'), full.tabs[0].id)
    expect(more.inventory.tabs.map((t) => t.name)).toEqual(['Tab 1', 'Tab 2'])
    expect(more.tab).toBe(more.inventory.tabs[1].id)
  })

  it('moves items within and between tabs, never onto another', () => {
    let inv = fill(emptyInventory(), 'Helmet', 2)
    const [a, b] = allItems(inv)
    const tab = inv.tabs[0].id
    expect(moveItem(inv, a.id, tab, { x: b.x, y: b.y })).toBeNull()
    expect(moveItem(inv, a.id, tab, { x: 11, y: 0 })).toBeNull()
    // It may overlap the cells it leaves.
    expect(allItems(moveItem(inv, b.id, tab, { x: b.x, y: b.y + 1 })!).find((i) => i.id === b.id)!.y).toBe(b.y + 1)
    const more = addTab(inv)
    inv = moveItem(more.inventory, a.id, more.tab)!
    expect(inv.tabs.map((t) => t.items.length)).toEqual([1, 1])
  })

  it('updates, removes and clears', () => {
    const inv = fill(emptyInventory(), 'Ring', 3)
    const [a] = allItems(inv)
    expect(allItems(updateItem(inv, a.id, draft('Ring', 'New name')))[0]).toMatchObject({ id: a.id, name: 'New name', x: a.x, y: a.y })
    expect(allItems(removeItem(inv, a.id))).toHaveLength(2)
    expect(allItems(clearTab(inv, inv.tabs[0].id))).toHaveLength(0)
    expect(removeTab(inv, inv.tabs[0].id).tabs).toHaveLength(1)
  })

  it('reads back what it saved and survives damage', () => {
    const inv = fill(emptyInventory(), 'Ring', 3)
    expect(readInventory(JSON.parse(JSON.stringify(inv)))).toEqual(inv)
    expect(readInventory('nonsense').tabs).toHaveLength(1)
    const broken = JSON.parse(JSON.stringify(inv))
    broken.tabs[0].items[1].x = broken.tabs[0].items[0].x
    broken.tabs[0].items[1].y = broken.tabs[0].items[0].y
    broken.tabs[0].items.push({ junk: true })
    const read = readInventory(broken)
    expect(allItems(read)).toHaveLength(3)
    for (const i of read.tabs[0].items) expect(isFree(read.tabs[0], i, i.id)).toBe(true)
  })

  it('adds an exported inventory in tabs of its own', () => {
    const inv = fill(emptyInventory(), 'Ring', 2)
    const both = mergeInventory(inv, JSON.parse(JSON.stringify(inv)))!
    expect(both.count).toBe(2)
    expect(both.inventory.tabs.map((t) => t.items.length)).toEqual([2, 2])
    expect(new Set(allItems(both.inventory).map((i) => i.id)).size).toBe(4)
    expect(mergeInventory(inv, { some: 'file' })).toBeNull()
  })

  it('knows sizes and slots', () => {
    expect(itemSize('Shield', 'Armour')).toEqual({ w: 2, h: 4 })
    expect(itemSize('Shield', 'Evasion')).toEqual({ w: 2, h: 2 })
    expect(fitsSlot('Ring', 'Ring 2')).toBe(true)
    expect(fitsSlot('Focus', 'Weapon 1')).toBe(false)
    expect(fitsSlot('Focus', 'Weapon 2 Swap')).toBe(true)
    expect(fitsSlot('Wand', 'Weapon 1')).toBe(true)
    expect(fitsSlot('Jewel', 'Weapon 1')).toBe(false)
    expect(fitsSlot('Helmet', 'Gloves')).toBe(false)
  })

  it('reads the lines of an item for its card', () => {
    const card = readItemText(
      'Rarity: Rare\nDoom Loop\nTest Ring\n--------\nItem Level: 80\n--------\n+(5) x (implicit)\n--------\n+12 to maximum Life (fractured)\n+8 to Strength\n--------\nCorrupted'
    )
    expect(card).toMatchObject({ itemLevel: 80, corrupted: true })
    expect(card.lines.map((l) => [l.kind, l.flag, l.text])).toEqual([
      ['implicit', undefined, '+(5) x'],
      ['explicit', 'fractured', '+12 to maximum Life'],
      ['explicit', undefined, '+8 to Strength']
    ])
  })
})

describe('InventoryStore', () => {
  const dir = (): string => mkdtempSync(join(tmpdir(), 'poeasy-inv-'))
  it('saves and loads', () => {
    const store = new InventoryStore(join(dir(), 'new'))
    expect(store.load()).toBeNull()
    store.save({ version: 1, tabs: [] })
    expect(store.load()).toEqual({ version: 1, tabs: [] })
  })
  it('sets an unreadable file aside instead of losing it', () => {
    const d = dir()
    writeFileSync(join(d, 'inventory.json'), '{"tabs": [')
    expect(new InventoryStore(d).load()).toBeNull()
    expect(readdirSync(d)).toEqual([expect.stringMatching(/^inventory-unreadable-\d+\.json$/)])
  })
})
