<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { TriedItem } from '@shared/build'
import { type InventoryItem, fitsSlot } from '@shared/inventory'
import { glyphOf } from '../glyphs'
import { itemArt, items, wantItemArt } from '../inventory'
import SlotGlyph from './SlotGlyph.vue'
import ItemTextCard from './ItemTextCard.vue'

/** What the inventory has for the picked gear slot: press one to wear it, or go back to your own. */
const props = defineProps<{ slot: string; tried: TriedItem | null; busy: boolean }>()
const emit = defineEmits<{ wear: [item: InventoryItem]; back: [] }>()

const fitting = computed(() => items.value.filter((i) => fitsSlot(i.type, props.slot)))
watch(fitting, (list) => void wantItemArt(list.map((i) => i.base)), { immediate: true })
const hover = ref<{ item: InventoryItem; style: Record<string, string> } | null>(null)
function show(e: Event, item: InventoryItem): void {
  const box = (e.currentTarget as HTMLElement).getBoundingClientRect()
  hover.value = {
    item,
    style: {
      left: `${Math.max(8, Math.min(box.left, window.innerWidth - 308))}px`,
      ...(box.bottom + 280 < window.innerHeight ? { top: `${box.bottom + 6}px` } : { bottom: `${window.innerHeight - box.top + 6}px` })
    }
  }
}
</script>

<template>
  <section class="choices" aria-label="Change this item">
    <h3>Change this item</h3>
    <div v-if="fitting.length || tried" class="list">
      <button v-if="tried" class="own" :disabled="busy" @click="emit('back')">Back to my own</button>
      <button
        v-for="i in fitting"
        :key="i.id"
        :class="[`r-${i.rarity}`, { on: tried?.text === i.text }]"
        :aria-pressed="tried?.text === i.text"
        :disabled="busy"
        @click="emit('wear', i)"
        @pointerenter="show($event, i)"
        @pointerleave="hover = null"
        @focus="show($event, i)"
        @blur="hover = null"
      >
        <img v-if="itemArt[i.base]" :src="itemArt[i.base]" alt="" />
        <SlotGlyph v-else :kind="glyphOf(i.type)" class="ph" />
        <span class="name">{{ i.name }}</span>
      </button>
    </div>
    <p v-else class="muted">The inventory has nothing for this slot. Items you save on the Craft page show up here.</p>
    <Teleport to="body">
      <ItemTextCard v-if="hover" class="hover" :style="hover.style" :item="hover.item" />
    </Teleport>
  </section>
</template>

<style scoped>
.choices {
  display: grid;
  gap: var(--space-2);
}
h3,
p {
  margin: 0;
  font-size: var(--t-sm);
}
.list {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
button {
  --rc: var(--r-normal);
  display: flex;
  align-items: center;
  gap: var(--space-2);
  max-width: 240px;
  min-height: 44px;
  padding: 2px var(--space-3) 2px var(--space-2);
  border: 1px solid color-mix(in srgb, var(--rc) 40%, var(--stone-line));
  border-radius: var(--r-frame);
  background: var(--stone-1);
  color: var(--rc);
  cursor: pointer;
}
button:hover:not(:disabled) {
  background: var(--stone-2);
}
button:disabled {
  cursor: default;
  opacity: 0.6;
}
button.on {
  border-color: var(--brass-hi);
  box-shadow: inset 0 0 0 1px var(--brass-hi);
}
.r-magic {
  --rc: var(--r-magic);
}
.r-rare {
  --rc: var(--r-rare);
}
.own {
  padding-left: var(--space-3);
  color: var(--bone);
}
img,
.ph {
  width: 36px;
  height: 36px;
  object-fit: contain;
}
.ph {
  padding: 4px;
  color: var(--bone-dim);
}
.name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.hover {
  position: fixed;
  z-index: 60;
  box-shadow: 0 10px 28px rgb(0 0 0 / 55%);
  pointer-events: none;
}
</style>
