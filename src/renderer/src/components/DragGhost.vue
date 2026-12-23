<script setup lang="ts">
import { itemSize } from '@shared/inventory'
import { computed, watch } from 'vue'
import { itemArt, wantItemArt } from '../inventory'
import { drag } from '../itemDrag'

/** The item in hand, following the mouse. */
const size = computed(() => (drag.item ? itemSize(drag.item.draft.type, drag.item.draft.subType) : { w: 1, h: 1 }))
const picture = computed(() => (drag.item ? itemArt.value[drag.item.draft.base] : undefined))
watch(() => drag.item?.draft.base, (base) => base && void wantItemArt([base]))
const CELL = 38
</script>

<template>
  <Teleport to="body">
    <div
      v-if="drag.item"
      class="ghost"
      aria-hidden="true"
      :style="{
        width: `${size.w * CELL}px`,
        height: `${size.h * CELL}px`,
        transform: `translate(${drag.x - drag.item.grab.x * CELL}px, ${drag.y - drag.item.grab.y * CELL}px)`
      }"
    >
      <img v-if="picture" :src="picture" alt="" />
      <span v-else>{{ drag.item.draft.name }}</span>
    </div>
  </Teleport>
</template>

<style scoped>
.ghost {
  position: fixed;
  top: 0;
  left: 0;
  z-index: 80;
  display: grid;
  place-items: center;
  color: var(--r-rare);
  font-size: var(--t-xs);
  text-align: center;
  filter: drop-shadow(0 6px 10px rgb(0 0 0 / 70%));
  pointer-events: none;
}
img {
  width: 100%;
  height: 100%;
  object-fit: contain;
}
</style>
