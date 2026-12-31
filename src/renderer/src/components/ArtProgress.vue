<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import type { ArtDownloadState } from '@shared/types'

/**
 * How far the pictures of a new install are, in the title bar of every page. Later starts only fetch
 * the few a patch added, which is not worth a word, nor are the passives', which trickle in after.
 */
const MANY = 100
const art = ref<ArtDownloadState | null>(null)
const big = ref(false)
function take(s: ArtDownloadState | null): void {
  art.value = s
  if (!s || s.passives || s.status === 'done') big.value = false
  else if (s.total - s.done > MANY) big.value = true
}
const off = window.poeasy.art.onState(take)
onMounted(async () => {
  const s = await window.poeasy.art.state()
  if (!art.value) take(s)
})
onBeforeUnmount(off)

const percent = computed(() => (art.value?.total ? Math.floor((art.value.done / art.value.total) * 100) : 0))
const count = (n: number): string => n.toLocaleString('en-US')
const line = computed(() => {
  const s = art.value
  if (!s) return ''
  if (s.status === 'failed') return 'Some item pictures did not load.'
  if (s.status === 'waiting') return 'The picture site is busy. More pictures soon.'
  return `Getting item pictures, ${count(s.done)} of ${count(s.total)}`
})
const again = (): Promise<void> => window.poeasy.art.download()
</script>

<template>
  <div v-if="big && art" class="art-progress">
    <span class="line num">{{ line }}</span>
    <button v-if="art.status === 'failed'" @click="again">Try again</button>
    <span v-else class="bar" role="progressbar" aria-label="Item pictures" :aria-valuenow="percent" aria-valuemin="0" aria-valuemax="100">
      <span class="fill" :style="{ transform: `scaleX(${percent / 100})` }" />
    </span>
  </div>
</template>

<style scoped>
.art-progress {
  display: flex;
  flex: 0 1 auto;
  align-items: center;
  gap: var(--space-3);
  min-width: 0;
  /* Clear of the window buttons drawn by the title bar overlay. */
  margin-left: auto;
  margin-right: 140px;
  color: var(--bone-dim);
  font-size: var(--t-sm);
}
.art-progress:has(+ .update-ready) {
  margin-right: 0;
}
.line {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.bar {
  flex: none;
  width: clamp(48px, 10vw, 120px);
  height: 4px;
  overflow: hidden;
  border-radius: var(--r-frame);
  background: var(--stone-2);
}
.fill {
  display: block;
  height: 100%;
  background: var(--brass);
  transform-origin: left;
  transition: transform 250ms linear;
}
button {
  flex: none;
  padding: 0;
  border: 0;
  background: none;
  color: var(--brass-hi);
  font-weight: 600;
  cursor: pointer;
  -webkit-app-region: no-drag;
}
button:hover {
  text-decoration: underline;
}
@media (max-width: 700px) {
  .line {
    display: none;
  }
}
@media (max-width: 480px) {
  .art-progress:has(+ .update-ready) {
    display: none;
  }
}
@media (prefers-reduced-motion: reduce) {
  .fill {
    transition: none;
  }
}
</style>
