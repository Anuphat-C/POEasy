<script setup lang="ts">
import { type GameLine, wordsOf } from '@shared/sellerItem'

/** Properties of an item as the game writes them: grey words, white numbers, blue where a mod changed one. */
defineProps<{ lines: GameLine[] }>()
</script>

<template>
  <p v-for="(l, i) in lines" :key="i" class="prop">
    <span v-for="(w, k) in wordsOf(l)" :key="k" :class="w.type === null ? undefined : `v v${w.type}`">{{ w.text }}</span>
  </p>
</template>

<style scoped>
.prop {
  margin: 0;
  color: var(--g-label);
}
.v {
  color: var(--g-value);
}
.v1 {
  color: var(--g-mod);
}
.v2 {
  color: var(--g-bad);
}
.v4 {
  color: #d8452f;
}
.v5 {
  color: #5a94cf;
}
.v6 {
  color: #ffd700;
}
.v7 {
  color: #d02090;
}
</style>
