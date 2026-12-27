<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { type OverlayHud, stopwatchText } from '@shared/tools'
import { sharePercent } from '@shared/xp'

/** Over the game: the experience penalty of the zone, the stopwatch, and notes or a picture. */
const props = defineProps<{ hud: OverlayHud }>()

const now = ref(Date.now())
const tick = setInterval(() => {
  if (props.hud.timer?.startedAt) now.value = Date.now()
}, 200)
onBeforeUnmount(() => clearInterval(tick))

const spent = (t: NonNullable<OverlayHud['timer']>): number => t.elapsed + (t.startedAt === null ? 0 : Math.max(0, now.value - t.startedAt))
const tone = (share: number): string => (share >= 0.9 ? 'ok' : share >= 0.5 ? 'warn' : 'bad')
</script>

<template>
  <div class="hud" :class="hud.place" aria-hidden="true">
    <div v-if="hud.xp" class="chip" :class="tone(hud.xp.share)">
      <b class="num">{{ sharePercent(hud.xp.share) }}</b> experience
      <span class="dim num">level {{ hud.xp.level }} in a level {{ hud.xp.area }} zone</span>
    </div>
    <div v-if="hud.timer" class="chip" :class="{ still: hud.timer.startedAt === null }">
      <b class="num">{{ stopwatchText(spent(hud.timer)) }}</b> <span v-if="hud.timer.startedAt === null" class="dim">stopped</span>
    </div>
  </div>
  <pre v-if="hud.reference?.kind === 'notes'" class="notes">{{ hud.reference.text }}</pre>
  <img v-else-if="hud.reference" class="sheet" :src="hud.reference.url" :alt="hud.reference.name" />
</template>

<style scoped>
.hud {
  position: fixed;
  display: flex;
  gap: var(--space-2);
}
.bottom,
.top {
  left: 50%;
  transform: translateX(-50%);
}
.bottom {
  bottom: 9%;
}
.top {
  top: 1%;
}
.left,
.right {
  top: 45%;
  flex-direction: column;
}
.left {
  left: 1%;
  align-items: flex-start;
}
.right {
  right: 1%;
  align-items: flex-end;
}
.chip {
  padding: 3px var(--space-3);
  border-left: 3px solid var(--c, var(--brass));
  border-radius: var(--r-frame);
  background: rgb(23 32 36 / 0.86);
  white-space: nowrap;
}
.chip b {
  color: var(--c, var(--bone));
  font-size: var(--t-md);
}
.ok { --c: var(--ok); }
.warn { --c: var(--warn); }
.bad { --c: var(--bad); }
.still { --c: var(--bone-dim); }
.dim {
  color: var(--bone-dim);
}
.notes {
  position: fixed;
  top: 12%;
  right: 1%;
  max-width: min(420px, 34vw);
  max-height: 70vh;
  margin: 0;
  overflow: hidden;
  padding: var(--space-3) var(--space-4);
  border-top: 3px solid var(--brass);
  background: rgb(23 32 36 / 0.92);
  font-family: var(--font);
  font-size: var(--t-md);
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}
.sheet {
  position: fixed;
  top: 50%;
  left: 50%;
  max-width: 70vw;
  max-height: 74vh;
  transform: translate(-50%, -50%);
  box-shadow: 0 0 0 1px var(--stone-line), 0 12px 40px rgb(0 0 0 / 0.6);
}
</style>
