<script setup lang="ts">
import { computed } from 'vue'
import type { ItemDraft } from '@shared/inventory'
import { cardOf } from '../inventory'

/** A kept item's name and mods, small enough to show beside the mouse. */
const props = defineProps<{ item: ItemDraft; cost?: string }>()
const card = computed(() => cardOf(props.item))
</script>

<template>
  <article class="card" :class="`r-${item.rarity}`">
    <header>
      <strong>{{ item.name }}</strong>
      <span v-if="item.name !== item.base">{{ item.base }}</span>
    </header>
    <p v-if="card.itemLevel" class="meta">Item level <span class="num">{{ card.itemLevel }}</span></p>
    <ul v-if="card.lines.length">
      <li v-for="(l, i) in card.lines" :key="i" :class="[l.kind, l.flag]">{{ l.text }}</li>
    </ul>
    <p v-else class="meta">No mods</p>
    <p v-if="card.corrupted" class="corrupted">Corrupted</p>
    <p v-if="cost" class="meta">Cost to craft: about {{ cost }}</p>
  </article>
</template>

<style scoped>
.card {
  --rc: var(--r-normal);
  width: 300px;
  border: 1px solid color-mix(in srgb, var(--rc) 50%, var(--stone-line));
  background: #0c0d0e;
  text-align: center;
}
.r-magic {
  --rc: var(--r-magic);
}
.r-rare {
  --rc: var(--r-rare);
}
header {
  display: grid;
  padding: var(--space-2) var(--space-3);
  background: color-mix(in srgb, var(--rc) 14%, #0c0d0e);
  color: var(--rc);
}
p {
  margin: 0;
  padding: var(--space-1) var(--space-3);
}
.meta {
  color: var(--bone-dim);
  font-size: var(--t-xs);
}
ul {
  margin: 0;
  padding: var(--space-1) var(--space-3) var(--space-2);
  color: #8888ff;
  list-style: none;
}
.enchant {
  color: #b8daf2;
}
.fractured {
  color: #a29162;
}
.desecrated {
  color: #6fd790;
}
.crafted {
  color: #b4b4ff;
}
.corrupted {
  color: var(--bad);
  font-weight: 600;
}
</style>
