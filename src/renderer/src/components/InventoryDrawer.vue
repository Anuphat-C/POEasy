<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { GRID, type InventoryItem, fitsSlot, isFree, itemSize } from '@shared/inventory'
import type { PriceEntry } from '@shared/types'
import { type ItemDrop, beginDrag, drag } from '../itemDrag'
import {
  activeTab,
  discard,
  dropTab,
  emptyTab,
  exportItems,
  importItems,
  inventory,
  inventoryError,
  inventoryOpen,
  itemArt,
  items,
  keep,
  move,
  nameTab,
  newTab,
  undoRemoval,
  undoable,
  wantItemArt
} from '../inventory'
import ContextMenu, { type MenuItem } from './ContextMenu.vue'
import ItemTextCard from './ItemTextCard.vue'

/**
 * The player's stash of crafts, open beside the Craft and Build pages. Items are dragged around in
 * it, out onto the build's gear, and in from the bench; the same things can be done with a click.
 */
const props = defineProps<{ hasBuild: boolean }>()
const emit = defineEmits<{ craft: [item: InventoryItem]; wear: [item: InventoryItem, slot: string] }>()

const tab = computed(() => inventory.value.tabs.find((t) => t.id === activeTab.value) ?? inventory.value.tabs[0])
watch(items, (list) => void wantItemArt(list.map((i) => i.base)), { immediate: true })

/* --------------------------------------------------------------- picking */
const pickedId = ref<string | null>(null)
const picked = computed(() => tab.value.items.find((i) => i.id === pickedId.value) ?? null)
const hover = ref<{ item: InventoryItem; style: Record<string, string> } | null>(null)
const gridEl = ref<HTMLElement | null>(null)
function showCard(item: InventoryItem): void {
  const box = gridEl.value!.getBoundingClientRect()
  const cell = box.width / GRID
  // Beside the stash when there is room, else over its far side.
  const left = box.left > 316 ? box.left - 312 : box.left + (item.x < GRID / 2 ? box.width - 300 : 0)
  hover.value = { item, style: { left: `${left}px`, top: `${Math.max(48, Math.min(box.top + item.y * cell, window.innerHeight - 320))}px` } }
}

const percent = (cells: number): string => `${(cells / GRID) * 100}%`
const boxStyle = (b: { x: number; y: number; w: number; h: number }): Record<string, string> => ({
  left: percent(b.x), top: percent(b.y), width: percent(b.w), height: percent(b.h)
})

/* -------------------------------------------------------------- dragging */
function startDrag(e: PointerEvent, item: InventoryItem): void {
  const cell = gridEl.value!.getBoundingClientRect().width / GRID
  const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
  const grab = { x: (e.clientX - box.left) / cell, y: (e.clientY - box.top) / cell }
  beginDrag(e, () => {
    hover.value = null
    return { draft: item, id: item.id, grab }
  })
}
/** The cells an item held at this point would take. */
function cellsAt(x: number, y: number, held: { draft: { type: string; subType?: string }; grab: { x: number; y: number } }) {
  const box = gridEl.value!.getBoundingClientRect()
  const size = itemSize(held.draft.type, held.draft.subType)
  const at = (point: number, start: number, grab: number, n: number): number =>
    Math.max(0, Math.min(GRID - n, Math.round(((point - start) / box.width) * GRID - grab)))
  return { x: at(x, box.left, held.grab.x, size.w), y: at(y, box.top, held.grab.y, size.h), ...size }
}
const landing = computed(() => {
  if (!drag.item || drag.over !== 'inventory' || !gridEl.value) return null
  const box = cellsAt(drag.x, drag.y, drag.item)
  return { box, free: isFree(tab.value, box, drag.item.id ?? undefined) }
})
const note = ref('')
let noteTimer = 0
function say(text: string): void {
  note.value = text
  clearTimeout(noteTimer)
  noteTimer = window.setTimeout(() => (note.value = ''), 4000)
}
watch(pickedId, () => (note.value = ''))

/** On smaller windows the inventory lies over the page. It makes way for what is under it. */
const WIDE = window.matchMedia('(min-width: 1440px)')
const tabsEl = ref<HTMLElement | null>(null)
const tucked = ref(false)
watch([() => drag.item, () => drag.x, () => drag.y], ([held, x, y]) => {
  if (!held) tucked.value = false
  if (!held?.id || WIDE.matches || tucked.value) return
  const box = gridEl.value!.getBoundingClientRect()
  tucked.value = x < box.left || x > box.right || y > box.bottom || y < tabsEl.value!.getBoundingClientRect().top
})
function makeWay(): void {
  if (!WIDE.matches) inventoryOpen.value = false
}

function onDrop(e: Event): void {
  const drop = (e as CustomEvent<ItemDrop>).detail
  const { x, y } = cellsAt(drop.x, drop.y, drop)
  if (!drop.id) pickedId.value = keep(drop.draft, tab.value.id, { x, y }).id
  else if (!move(drop.id, tab.value.id, { x, y })) say('Another item is in the way.')
}
function onTabDrop(e: Event, id: string): void {
  const drop = (e as CustomEvent<ItemDrop>).detail
  if (!drop.id) keep(drop.draft, id)
  else if (!move(drop.id, id)) say('That tab has no room for this item.')
  else activeTab.value = id
}
// Holding an item over a tab opens it, so it can be put in a chosen place.
watch(
  () => drag.over,
  (over, _was, stop) => {
    if (!over?.startsWith('tab:')) return
    const timer = setTimeout(() => (activeTab.value = over.slice(4)), 500)
    stop(() => clearTimeout(timer))
  }
)

/* ----------------------------------------------------------------- menus */
const menu = ref<{ x: number; y: number; items: MenuItem[]; label: string; pick: (id: string) => void } | null>(null)
function picksFromMenu(id: string): void {
  const m = menu.value
  menu.value = null
  m?.pick(id)
}
const SLOTS: [slot: string, label: string][] = [
  ['Weapon 1', 'weapon'], ['Weapon 2', 'off hand'], ['Weapon 1 Swap', 'weapon, second set'], ['Weapon 2 Swap', 'off hand, second set'],
  ['Helmet', 'helmet'], ['Body Armour', 'body armour'], ['Gloves', 'gloves'], ['Boots', 'boots'], ['Belt', 'belt'], ['Amulet', 'amulet'],
  ['Ring 1', 'left ring'], ['Ring 2', 'right ring']
]
const slotsOf = (item: InventoryItem): [string, string][] => SLOTS.filter(([slot]) => fitsSlot(item.type, slot))
const wearItems = (item: InventoryItem): MenuItem[] =>
  slotsOf(item).map(([slot, label]) => ({ id: `wear:${slot}`, label: `Wear as ${label}`, disabled: !props.hasBuild }))

function act(id: string, item: InventoryItem): void {
  if (id === 'craft') {
    emit('craft', item)
    makeWay()
  } else if (id.startsWith('wear:')) {
    emit('wear', item, id.slice(5))
    makeWay()
  } else if (id === 'delete') discard(item.id)
}
function itemMenu(e: MouseEvent, item: InventoryItem): void {
  hover.value = null
  pickedId.value = item.id
  menu.value = {
    x: e.clientX,
    y: e.clientY,
    label: item.name,
    items: [{ id: 'craft', label: 'Continue crafting' }, ...wearItems(item), { id: 'delete', label: 'Delete', danger: true, apart: true }],
    pick: (id) => act(id, item)
  }
}
/** One place it fits: wear it there. More: ask which. */
function wear(e: MouseEvent, item: InventoryItem): void {
  const choices = wearItems(item)
  if (choices.length === 1) return act(choices[0].id, item)
  menu.value = { x: e.clientX, y: e.clientY, label: 'Slot', items: choices, pick: (id) => act(id, item) }
}

const fileEl = ref<HTMLInputElement | null>(null)
async function readFileIn(): Promise<void> {
  const file = fileEl.value?.files?.[0]
  if (!file) return
  say(importItems(await file.text()))
  // The same file can be chosen again.
  if (fileEl.value) fileEl.value.value = ''
}

const naming = ref<string | null>(null)
const vFocus = { mounted: (el: HTMLInputElement) => el.select() }
function finishNaming(e: Event): void {
  if (naming.value) nameTab(naming.value, (e.target as HTMLInputElement).value)
  naming.value = null
}
const asking = ref<'clear' | 'delete' | null>(null)
watch(() => tab.value.id, () => {
  asking.value = null
  pickedId.value = null
})
function tabMenu(e: MouseEvent, id: string): void {
  activeTab.value = id
  menu.value = {
    x: e.clientX,
    y: e.clientY,
    label: 'Tab',
    items: [
      { id: 'rename', label: 'Rename tab' },
      { id: 'clear', label: 'Clear tab', disabled: !tab.value.items.length, danger: true, apart: true },
      { id: 'delete', label: 'Delete tab', disabled: inventory.value.tabs.length < 2, danger: true }
    ],
    pick: (what) => {
      if (what === 'rename') naming.value = id
      else ask(what as 'clear' | 'delete')
    }
  }
}
/** An empty tab goes at once; one with items asks first. */
function ask(what: 'clear' | 'delete'): void {
  if (what === 'delete' && !tab.value.items.length) dropTab(tab.value.id)
  else asking.value = what
}
function confirmed(): void {
  if (asking.value === 'clear') emptyTab(tab.value.id)
  else dropTab(tab.value.id)
  asking.value = null
}

function onKey(e: KeyboardEvent, item: InventoryItem): void {
  if (e.key === 'Delete') discard(item.id)
}

/* ---------------------------------------------------------------- prices */
const prices = ref<Record<string, PriceEntry>>({})
watch(
  () => [...new Set([...items.value.flatMap((i) => (i.spent ?? []).map(([n]) => n)), 'Exalted Orb'])].join('|'),
  async (names) => (prices.value = await window.poeasy.pricesByName(names.split('|'))),
  { immediate: true }
)
function cost(item: InventoryItem): string | undefined {
  if (!item.spent?.length) return undefined
  const divine = item.spent.reduce((sum, [name, n]) => sum + (prices.value[name]?.divine ?? 0) * n, 0)
  const exalt = prices.value['Exalted Orb']?.divine
  if (!divine) return undefined
  return divine < 1 && exalt ? `${(divine / exalt).toFixed(divine / exalt < 10 ? 1 : 0)} exalted` : `${divine.toFixed(2)} divine`
}

function onEscape(e: KeyboardEvent): void {
  if (e.key === 'Escape' && !e.defaultPrevented && !drag.item && !document.querySelector('dialog[open]')) inventoryOpen.value = false
}
onMounted(() => window.addEventListener('keydown', onEscape))
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onEscape)
  clearTimeout(noteTimer)
})
</script>

<template>
  <aside class="drawer" :class="{ tucked }" aria-label="Inventory">
    <header>
      <h2>Inventory</h2>
      <div class="tools">
        <input ref="fileEl" type="file" accept=".json,application/json" hidden @change="readFileIn" />
        <button class="btn btn-small" title="Add items from a file you exported" @click="fileEl?.click()">Import</button>
        <button class="btn btn-small" title="Save every tab to a file" :disabled="!items.length" @click="exportItems">Export</button>
        <button class="btn btn-small" @click="inventoryOpen = false">Close</button>
      </div>
    </header>
    <p v-if="inventoryError" class="error-text">{{ inventoryError }}</p>

    <div ref="tabsEl" class="tabs">
      <template v-for="t in inventory.tabs" :key="t.id">
        <input
          v-if="naming === t.id"
          v-focus
          class="field name"
          maxlength="24"
          :value="t.name"
          aria-label="Tab name"
          @keydown.enter.prevent="finishNaming"
          @keydown.esc.prevent.stop="naming = null"
          @blur="finishNaming"
        />
        <button
          v-else
          :class="{ on: t.id === tab.id, over: drag.over === `tab:${t.id}` }"
          :aria-pressed="t.id === tab.id"
          :data-drop="`tab:${t.id}`"
          title="Double-click to rename, right-click for more"
          @click="activeTab = t.id"
          @dblclick="naming = t.id"
          @contextmenu.prevent="tabMenu($event, t.id)"
          @item-drop="onTabDrop($event, t.id)"
        >
          {{ t.name }}
        </button>
      </template>
      <button class="plus" aria-label="New tab" title="New tab" @click="newTab">+</button>
    </div>

    <div ref="gridEl" class="grid" data-drop="inventory" @item-drop="onDrop" @pointerleave="hover = null" @click.self="pickedId = null">
      <button
        v-for="i in tab.items"
        :key="i.id"
        class="item"
        :class="[`r-${i.rarity}`, { on: i.id === pickedId, lifted: drag.item?.id === i.id }]"
        :style="boxStyle(i)"
        :aria-label="`${i.name}, ${i.base}`"
        :aria-pressed="i.id === pickedId"
        @pointerdown="startDrag($event, i)"
        @pointerenter="!drag.item && showCard(i)"
        @pointerleave="hover = null"
        @click="pickedId = i.id === pickedId ? null : i.id"
        @contextmenu.prevent="itemMenu($event, i)"
        @keydown="onKey($event, i)"
      >
        <img v-if="itemArt[i.base]" :src="itemArt[i.base]" alt="" draggable="false" />
        <span v-else>{{ i.base }}</span>
      </button>
      <div v-if="landing" class="landing" :class="{ no: !landing.free }" :style="boxStyle(landing.box)" />
      <p v-if="!items.length && !drag.item" class="empty">Nothing kept yet. Craft an item, then press Save to inventory or drag it here.</p>
    </div>

    <div class="foot" aria-live="polite">
      <template v-if="asking">
        <span>{{ asking === 'clear' ? 'Clear' : 'Delete' }} {{ tab.name }} and its {{ tab.items.length }} {{ tab.items.length === 1 ? 'item' : 'items' }}?</span>
        <button class="btn btn-small" @click="asking = null">Keep</button>
        <button class="btn btn-small bad" @click="confirmed">{{ asking === 'clear' ? 'Clear tab' : 'Delete tab' }}</button>
      </template>
      <span v-else-if="note" class="note">{{ note }}</span>
      <template v-else-if="picked">
        <strong :class="`t-${picked.rarity}`">{{ picked.name }}</strong>
        <button class="btn btn-small" @click="act('craft', picked)">Continue crafting</button>
        <button
          v-if="slotsOf(picked).length"
          class="btn btn-small btn-primary"
          :disabled="!hasBuild"
          :title="hasBuild ? undefined : 'Choose a build on the Build page first'"
          @click="wear($event, picked)"
        >
          Wear on my build
        </button>
        <button class="btn btn-small bad" @click="discard(picked.id)">Delete</button>
      </template>
      <template v-else-if="undoable">
        <span>{{ undoable.text }}</span>
        <button class="btn btn-small" @click="undoRemoval">Undo</button>
      </template>
      <template v-else>
        <span class="muted">{{ items.length ? 'Drag an item onto a gear slot on the Build page to wear it.' : '' }}</span>
        <button v-if="tab.items.length" class="btn btn-small" @click="ask('clear')">Clear tab</button>
      </template>
    </div>

    <Teleport to="body">
      <ItemTextCard v-if="hover && !menu && !drag.item" class="hover" :style="hover.style" :item="hover.item" :cost="cost(hover.item)" />
    </Teleport>
    <ContextMenu v-if="menu" :x="menu.x" :y="menu.y" :items="menu.items" :label="menu.label" @pick="picksFromMenu" @close="menu = null" />
  </aside>
</template>

<style scoped>
.drawer {
  display: grid;
  align-content: start;
  gap: var(--space-3);
  padding: var(--space-4);
  overflow-y: auto;
  border-left: 1px solid var(--stone-line);
  background: var(--stone-0);
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.drawer.tucked {
  transform: translateX(100%);
  transition: transform 160ms ease-out;
  pointer-events: none;
}
@media (prefers-reduced-motion: reduce) {
  .drawer.tucked {
    transition: none;
  }
}
.btn-small {
  height: 28px;
  padding: 0 var(--space-3);
  font-size: var(--t-xs);
}
.tools {
  display: flex;
  gap: var(--space-2);
}
.tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 3px;
  margin-bottom: calc(var(--space-3) * -1);
}
/* Tabs stand on the stash's frame, lit like the game's when open. */
.tabs button {
  max-width: 160px;
  overflow: hidden;
  padding: 4px var(--space-3);
  border: 1px solid color-mix(in srgb, var(--brass) 40%, var(--stone-line));
  border-bottom: 0;
  border-radius: var(--r-control) var(--r-control) 0 0;
  background: color-mix(in srgb, var(--brass) 14%, var(--stone-0));
  color: var(--bone-dim);
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
}
.tabs button.on {
  background: color-mix(in srgb, var(--brass) 38%, var(--stone-0));
  color: var(--bone);
  font-weight: 600;
}
.tabs button.over {
  border-color: var(--brass-hi);
}
.tabs .name {
  width: 130px;
  height: 30px;
}
.grid {
  position: relative;
  width: 100%;
  aspect-ratio: 1;
  border: 1px solid color-mix(in srgb, var(--brass) 55%, var(--stone-line));
  background:
    linear-gradient(to right, #2b3130 1px, transparent 1px) 0 0 / calc(100% / 12) 100%,
    linear-gradient(to bottom, #2b3130 1px, transparent 1px) 0 0 / 100% calc(100% / 12),
    #0e1214;
  touch-action: none;
}
.item {
  --rc: var(--r-normal);
  position: absolute;
  display: grid;
  place-items: center;
  padding: 2px;
  overflow: hidden;
  border: 1px solid color-mix(in srgb, var(--rc) 45%, transparent);
  border-radius: var(--r-frame);
  background: color-mix(in srgb, var(--rc) 12%, transparent);
  color: var(--rc);
  font-size: 10px;
  line-height: 1.1;
  cursor: grab;
}
.item.r-magic {
  --rc: var(--r-magic);
}
.item.r-rare {
  --rc: var(--r-rare);
}
.item:hover {
  background: color-mix(in srgb, var(--rc) 24%, transparent);
}
.item.on {
  border-color: var(--brass-hi);
  box-shadow: inset 0 0 0 1px var(--brass-hi);
}
.item.lifted {
  opacity: 0.3;
}
.item img {
  position: absolute;
  inset: 2px;
  width: calc(100% - 4px);
  height: calc(100% - 4px);
  object-fit: contain;
}
.landing {
  position: absolute;
  background: color-mix(in srgb, var(--ok) 30%, transparent);
  pointer-events: none;
}
.landing.no {
  background: color-mix(in srgb, var(--bad) 35%, transparent);
}
.empty {
  position: absolute;
  inset: 0;
  display: grid;
  place-content: center;
  margin: 0;
  padding: var(--space-6);
  color: var(--bone-dim);
  text-align: center;
  pointer-events: none;
}
.foot {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  min-height: 64px;
  align-content: flex-start;
}
.foot > :first-child {
  flex: 1 1 100%;
}
.bad {
  color: var(--bad);
}
.note {
  color: var(--warn);
}
.t-magic {
  color: var(--r-magic);
}
.t-rare {
  color: var(--r-rare);
}
.hover {
  position: fixed;
  z-index: 60;
  box-shadow: 0 10px 28px rgb(0 0 0 / 55%);
  pointer-events: none;
}
</style>
