<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import type { OverlayScene } from '@shared/types'
import type { OverlayHud } from '@shared/tools'
import Hud from './components/Hud.vue'
import PriceTag from './components/PriceTag.vue'

const scene = ref<OverlayScene | null>(null)
const off = window.poeasy.onOverlayScene((s) => (scene.value = s))
const hud = ref<OverlayHud | null>(null)
const offHud = window.poeasy.onOverlayHud((h) => (hud.value = h))
onBeforeUnmount(() => {
  off()
  offHud()
})

/** Spread the sample tags across the picture so misalignment shows anywhere on screen. */
const spots: { pos: Record<string, string>; center?: boolean }[] = [
  { pos: { left: '8%', top: '12%' } },
  { pos: { right: '8%', top: '12%' } },
  { pos: { left: '50%', top: '30%' }, center: true },
  { pos: { left: '8%', bottom: '14%' } },
  { pos: { right: '8%', bottom: '14%' } },
  { pos: { left: '50%', bottom: '30%' }, center: true }
]
</script>

<template>
  <div v-if="scene && scene.mode === 'check'" class="check">
    <span class="corner tl" />
    <span class="corner tr" />
    <span class="corner bl" />
    <span class="corner br" />

    <div class="note">
      <p class="note-title">Overlay check</p>
      <p>The brass corners should sit exactly on the corners of the game picture.</p>
    </div>

    <div
      v-for="(entry, i) in scene.samples"
      :key="entry.id"
      class="sample"
      :class="{ centered: spots[i]?.center }"
      :style="spots[i]?.pos"
    >
      <span class="sample-name">{{ entry.name }}</span>
      <PriceTag
        :entry="entry"
        :icons="scene.currencyIcons"
        :small-currency="scene.smallCurrency"
        :quantity="i === 2 ? 3 : 1"
        :confidence="i === 4 ? 'unsure' : 'sure'"
        :best="i === 0"
      />
    </div>
  </div>

  <template v-else-if="scene">
    <div class="labels" aria-hidden="true">
      <PriceTag
        v-for="l in scene.labels"
        :key="l.key"
        class="label"
        :class="{ centered: l.centered }"
        :size="l.centered ? 'cell' : 'row'"
        :style="{ left: `${l.x}px`, top: `${l.y}px` }"
        :entry="l.entry"
        :icons="scene.currencyIcons"
        :small-currency="scene.smallCurrency"
        :quantity="l.quantity"
        :confidence="l.confidence"
        :best="l.best"
      />
    </div>
    <Hud v-if="hud" :hud="hud" />
    <div v-if="scene.mode === 'toast'" class="toast" role="status">{{ scene.message }}</div>
  </template>
</template>

<style>
.overlay-body {
  background: transparent;
  overflow: hidden;
  user-select: none;
}
</style>

<style scoped>
.check {
  position: fixed;
  inset: 0;
  animation: appear 160ms ease-out;
}
@keyframes appear {
  from {
    opacity: 0;
  }
}
.corner {
  position: absolute;
  width: 48px;
  height: 48px;
  border: 0 solid var(--brass-hi);
}
.tl {
  top: 0;
  left: 0;
  border-top-width: 3px;
  border-left-width: 3px;
}
.tr {
  top: 0;
  right: 0;
  border-top-width: 3px;
  border-right-width: 3px;
}
.bl {
  bottom: 0;
  left: 0;
  border-bottom-width: 3px;
  border-left-width: 3px;
}
.br {
  bottom: 0;
  right: 0;
  border-bottom-width: 3px;
  border-right-width: 3px;
}
.note {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  max-width: 340px;
  padding: var(--space-4) var(--space-5);
  background: rgb(23 32 36 / 0.92);
  border: 1px solid var(--stone-line);
  border-top: 3px solid var(--brass);
  text-align: center;
}
.note p {
  margin: 0;
  color: var(--bone-dim);
}
.note .note-title {
  margin-bottom: var(--space-1);
  font-size: var(--t-lg);
  font-weight: 600;
  color: var(--bone);
}
.sample {
  position: absolute;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
}
.sample.centered {
  transform: translateX(-50%);
  align-items: center;
}
.label {
  position: absolute;
  transform: translateY(-50%);
  animation: appear 120ms ease-out;
}
.label.centered {
  transform: translate(-50%, -50%);
}
.toast {
  position: fixed;
  left: 50%;
  top: 18%;
  transform: translateX(-50%);
  padding: var(--space-2) var(--space-4);
  background: rgb(23 32 36 / 0.94);
  border: 1px solid var(--stone-line);
  border-left: 3px solid var(--brass);
  font-size: var(--t-md);
  animation: appear 120ms ease-out;
}
.sample-name {
  padding: 0 4px;
  font-size: var(--t-xs);
  color: var(--bone);
  text-shadow: 0 1px 2px #000;
}
</style>
