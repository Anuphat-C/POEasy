<script setup lang="ts">
import { computed } from 'vue'
import type { ParsedItem } from '@shared/item'
import { REFERENCE_NAMES, type ReferenceSite, referenceLinks } from '@shared/links'

/** Opens the item on the sites players look things up on, in their own browser. */
const props = defineProps<{ item: ParsedItem; baseType: string }>()

const TIPS: Record<ReferenceSite, string> = {
  wiki: "Opens the item's page on the community wiki",
  poe2db: 'Opens poe2db, with every mod this kind of item can have',
  craftofexile: 'Opens Craft of Exile with this item loaded',
  filterblade: 'Opens FilterBlade to see how a loot filter treats this item'
}
const sites = computed(() => referenceLinks(props.item, props.baseType, '').map((l) => l.site))
const open = (site: ReferenceSite): Promise<void> => window.poeasy.priceCheck.openReference(site)
</script>

<template>
  <nav class="look" aria-label="Look it up">
    <span>Look it up on</span>
    <button v-for="s in sites" :key="s" type="button" :title="`${TIPS[s]}, in your browser`" @click="open(s)">{{ REFERENCE_NAMES[s] }}</button>
  </nav>
</template>

<style scoped>
.look {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0 var(--space-3);
  padding: var(--space-1) var(--space-3);
  border-top: 1px solid var(--stone-line);
  background: var(--stone-1);
  color: var(--bone-dim);
}
button {
  height: 24px;
  padding: 0;
  border: 0;
  background: none;
  color: var(--brass-hi);
  cursor: pointer;
}
button:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}
</style>
