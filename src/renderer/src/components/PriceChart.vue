<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { formatAmount, formatPercent } from '@shared/format'
import { type TrendValue, niceTicks } from '@shared/trend'

/** One price over time. Point at it, or use the arrow keys, to read a single time. */
const props = defineProps<{
  points: TrendValue[]
  unit: string
  /** Hours instead of days. */
  hourly: boolean
  name: string
}>()

const HEIGHT = 220
const PAD = { top: 12, right: 14, bottom: 24, left: 52 }
const box = ref<HTMLElement | null>(null)
const width = ref(340)
let watcher: ResizeObserver | undefined
onMounted(() => {
  watcher = new ResizeObserver(([e]) => (width.value = Math.max(220, Math.round(e.contentRect.width))))
  watcher.observe(box.value!)
})
onBeforeUnmount(() => watcher?.disconnect())

const ticks = computed(() => niceTicks(Math.min(...props.points.map((p) => p.value)), Math.max(...props.points.map((p) => p.value))))
const range = computed(() => ({ from: props.points[0].at, to: props.points.at(-1)!.at }))
const x = (at: number): number => {
  const { from, to } = range.value
  const inner = width.value - PAD.left - PAD.right
  return PAD.left + (to === from ? inner : ((at - from) / (to - from)) * inner)
}
const y = (v: number): number => {
  const [low, high] = [ticks.value[0], ticks.value.at(-1)!]
  return PAD.top + (1 - (v - low) / (high - low)) * (HEIGHT - PAD.top - PAD.bottom)
}

const HOUR = 3_600_000
/** Runs of points without a hole in them: nothing is drawn for the time POEasy was closed. */
const runs = computed(() => {
  const hole = props.hourly ? 2.5 * HOUR : 60 * HOUR
  const out: TrendValue[][] = []
  for (const p of props.points) {
    const run = out.at(-1)
    if (run && p.at - run.at(-1)!.at <= hole) run.push(p)
    else out.push([p])
  }
  return out
})
const line = (run: TrendValue[]): string => run.map((p, i) => `${i ? 'L' : 'M'}${x(p.at).toFixed(1)} ${y(p.value).toFixed(1)}`).join('')
const area = (run: TrendValue[]): string => `${line(run)}L${x(run.at(-1)!.at).toFixed(1)} ${HEIGHT - PAD.bottom}L${x(run[0].at).toFixed(1)} ${HEIGHT - PAD.bottom}Z`

// poe.ninja's days are UTC days; hours are shown in the player's own time.
const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' })
const hour = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit' })
const dayHour = new Intl.DateTimeFormat('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })
const named = (at: number): string => (props.hourly ? dayHour : day).format(at)
/** As many times along the foot as fit, the first and the last always. */
const marks = computed(() => {
  const long = props.hourly && range.value.to - range.value.from > 20 * HOUR
  const room = Math.max(1, Math.floor((width.value - PAD.left - PAD.right) / (long ? 84 : 62)))
  const { from, to } = range.value
  if (from === to) return [{ at: to, text: named(to) }]
  const n = Math.min(room, props.hourly ? 4 : props.points.length - 1)
  const at = Array.from({ length: n + 1 }, (_, i) => from + ((to - from) * i) / n)
  // On a day there is a price for, not between two.
  const snapped = props.hourly ? at : at.map((t) => nearest(t).at)
  return [...new Set(snapped)].map((t) => ({ at: t, text: props.hourly && !long ? hour.format(t) : named(t) }))
})

function nearest(at: number): TrendValue {
  return props.points.reduce((a, b) => (Math.abs(b.at - at) < Math.abs(a.at - at) ? b : a))
}
const picked = ref<number | null>(null)
watch(
  () => props.points,
  () => (picked.value = null)
)
const shown = computed(() => (picked.value === null ? null : (props.points[picked.value] ?? null)))
function point(e: PointerEvent): void {
  const { from, to } = range.value
  const inner = width.value - PAD.left - PAD.right
  const px = e.clientX - box.value!.getBoundingClientRect().left
  picked.value = props.points.indexOf(nearest(from + ((px - PAD.left) / inner) * (to - from)))
}
function step(by: number): void {
  const last = props.points.length - 1
  picked.value = Math.max(0, Math.min(last, (picked.value ?? last + (by > 0 ? 0 : 1)) + by))
}
const last = computed(() => props.points.at(-1)!)
const summary = computed(
  () => `${props.name}, ${named(range.value.from)} to ${named(range.value.to)}: from ${formatAmount(props.points[0].value)} to ${formatAmount(last.value.value)} ${props.unit}`
)
</script>

<template>
  <div
    ref="box"
    class="chart"
    tabindex="0"
    role="img"
    :aria-label="summary"
    @pointermove="point"
    @pointerleave="picked = null"
    @blur="picked = null"
    @keydown.left.prevent="step(-1)"
    @keydown.right.prevent="step(1)"
    @keydown.esc="picked = null"
  >
    <svg :width="width" :height="HEIGHT" :viewBox="`0 0 ${width} ${HEIGHT}`" aria-hidden="true">
      <g v-for="t in ticks" :key="t">
        <line class="grid" :x1="PAD.left" :x2="width - PAD.right" :y1="y(t)" :y2="y(t)" />
        <text class="num" :x="PAD.left - 8" :y="y(t) + 4" text-anchor="end">{{ formatAmount(t) }}</text>
      </g>
      <text
        v-for="(m, i) in marks"
        :key="m.at"
        :x="x(m.at)"
        :y="HEIGHT - 6"
        :text-anchor="marks.length > 1 && i === 0 ? 'start' : i === marks.length - 1 ? 'end' : 'middle'"
      >
        {{ m.text }}
      </text>
      <template v-for="(r, i) in runs" :key="i">
        <path v-if="r.length > 1" class="area" :d="area(r)" />
        <path v-if="r.length > 1" class="line" :d="line(r)" />
        <circle v-else class="dot" :cx="x(r[0].at)" :cy="y(r[0].value)" r="3" />
      </template>
      <line v-if="shown" class="cross" :x1="x(shown.at)" :x2="x(shown.at)" :y1="PAD.top" :y2="HEIGHT - PAD.bottom" />
      <circle class="dot end" :cx="x((shown ?? last).at)" :cy="y((shown ?? last).value)" r="5" />
    </svg>
    <p v-if="shown" class="tip" :class="{ left: x(shown.at) > width / 2 }" :style="{ '--x': `${x(shown.at)}px` }">
      <b class="num">{{ formatAmount(shown.value) }}</b> {{ unit }}
      <span>{{ named(shown.at) }}<template v-if="shown.change !== null">, {{ formatPercent(shown.change) }}</template></span>
    </p>
  </div>
</template>

<style scoped>
.chart {
  position: relative;
  min-width: 0;
  border-radius: var(--r-frame);
  outline: none;
}
.chart:focus-visible {
  box-shadow: var(--focus);
}
svg {
  display: block;
  max-width: 100%;
}
text {
  fill: var(--bone-dim);
  font-size: var(--t-xs);
}
.grid {
  stroke: var(--stone-line);
  stroke-width: 1;
  opacity: 0.6;
}
.cross {
  stroke: var(--bone-dim);
  stroke-width: 1;
}
.line {
  fill: none;
  stroke: var(--brass);
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.area {
  fill: var(--brass);
  opacity: 0.1;
}
.dot {
  fill: var(--brass);
}
.end {
  stroke: var(--stone-1);
  stroke-width: 2;
}
.tip {
  position: absolute;
  top: 4px;
  left: calc(var(--x) + 10px);
  margin: 0;
  padding: 4px 8px;
  border: 1px solid var(--stone-line);
  border-radius: var(--r-control);
  background: var(--stone-0);
  color: var(--bone-dim);
  font-size: var(--t-xs);
  line-height: 1.35;
  white-space: nowrap;
  pointer-events: none;
}
.tip.left {
  right: calc(100% - var(--x) + 10px);
  left: auto;
}
.tip b {
  color: var(--bone);
  font-size: var(--t-md);
}
.tip span {
  display: block;
}
</style>
