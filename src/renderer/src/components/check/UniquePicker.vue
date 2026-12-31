<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import type { UniqueChoice } from '@shared/pricecheck'
import type { PriceSummary } from '@shared/types'
import { artKey } from '@shared/itemArtNames'
import { glyphOf } from '../../glyphs'
import PriceTag from '../PriceTag.vue'
import SlotGlyph from '../SlotGlyph.vue'

/**
 * Pictures of every unique an unidentified item can be. The player sees the picture in the game, so
 * matching pictures is quicker than knowing names.
 */
const props = defineProps<{
  baseType: string
  itemClass: string
  choices: UniqueChoice[]
  icons: PriceSummary['currencyIcons']
  smallCurrency: 'exalted' | 'chaos'
}>()
const emit = defineEmits<{ choose: [name: string] }>()

/** Pictures POEasy saved itself, for uniques poe.ninja has no price (and so no picture) for. */
const saved = ref<Record<string, string>>({})
const offPicture = window.poeasy.art.onPicture((key, url) => {
  const hit = props.choices.find((c) => !c.image && artKey(c.name) === key)
  if (hit) saved.value = { ...saved.value, [hit.name]: url }
})
onBeforeUnmount(offPicture)
watch(
  () => props.choices,
  async (list) => {
    const names = list.filter((c) => !c.image).map((c) => c.name)
    if (!names.length) return
    saved.value = await window.poeasy.build.art(names, true)
    const missing = names.filter((n) => !saved.value[n])
    if (missing.length) void window.poeasy.art.want(missing)
  },
  { immediate: true }
)
const picture = (c: UniqueChoice): string | null => c.image ?? saved.value[c.name] ?? null
</script>

<template>
  <section class="picker" aria-label="Which unique is it">
    <h2>Which {{ baseType }} is it?</h2>
    <p>Unidentified items do not say. Pick the picture you see in the game.</p>
    <ul>
      <li v-for="c in choices" :key="c.name">
        <button type="button" @click="emit('choose', c.name)">
          <span class="art"><img v-if="picture(c)" :src="picture(c)!" alt="" /><SlotGlyph v-else :kind="glyphOf(itemClass)" class="ph" /></span>
          <span class="name">{{ c.name }}</span>
          <PriceTag v-if="c.price" :entry="c.price" :icons="icons" :small-currency="smallCurrency" class="price" />
          <span v-else class="none">No price yet</span>
        </button>
      </li>
    </ul>
  </section>
</template>

<style scoped>
.picker {
  overflow-y: auto;
  padding: var(--space-3);
}
h2 {
  font-size: var(--t-md);
}
p {
  margin: 2px 0 var(--space-3);
  color: var(--bone-dim);
}
ul {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: var(--space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}
button {
  display: grid;
  grid-template-columns: 64px 1fr;
  grid-template-rows: 1fr auto;
  align-items: center;
  gap: 4px var(--space-2);
  width: 100%;
  height: 88px;
  padding: var(--space-2);
  border: 1px solid var(--stone-line);
  border-radius: var(--r-control);
  background: var(--stone-1);
  text-align: left;
  cursor: pointer;
}
button:hover {
  border-color: var(--r-unique);
  background: var(--stone-2);
}
.art {
  display: grid;
  grid-row: 1 / 3;
  place-items: center;
  width: 64px;
  height: 70px;
}
.art img {
  max-width: 64px;
  max-height: 70px;
}
.ph {
  width: 40px;
  height: 40px;
  color: color-mix(in srgb, var(--bone-dim) 60%, transparent);
}
.name {
  align-self: end;
  color: var(--r-unique);
  font-size: var(--t-sm);
  font-weight: 600;
  line-height: 1.15;
}
.price {
  justify-self: start;
  height: 22px;
  padding: 0 6px 0 5px;
}
.price :deep(.amount) {
  font-size: var(--t-sm);
}
.price :deep(.orb) {
  width: 16px;
  height: 16px;
}
.none {
  color: var(--bone-dim);
}
</style>
