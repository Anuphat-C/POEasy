<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { formatAmount, formatPercent } from '@shared/format'
import { type Unit, percentBetween, unitFor, valuesIn } from '@shared/trend'
import type { PriceEntry, PriceSummary, PriceTrend } from '@shared/types'
import PriceChart from './PriceChart.vue'
import PriceTag from './PriceTag.vue'

/** How the price of one item moved, by the hour and by the day. */
const props = defineProps<{ entry: PriceEntry; prices: PriceSummary; smallCurrency: 'exalted' | 'chaos' }>()

const HOUR = 3_600_000
const RANGES = [
  { id: '24h', name: '24 hours', hourly: true, ms: 24 * HOUR },
  { id: '3d', name: '3 days', hourly: true, ms: 72 * HOUR },
  { id: '7d', name: '7 days', hourly: false, ms: 7 * 24 * HOUR },
  { id: 'league', name: 'League', hourly: false, ms: Infinity }
] as const
const rangeId = ref<(typeof RANGES)[number]['id']>('7d')
const range = computed(() => RANGES.find((r) => r.id === rangeId.value)!)

const chosenUnit = ref<Unit | null>(null)
const trend = ref<PriceTrend | null>(null)
const loading = ref(false)
let asked = 0
watch(
  () => [props.entry.category, props.entry.id, props.prices.fetchedAt, props.prices.league] as const,
  async ([category, id], before) => {
    const run = ++asked
    if (before?.[0] !== category || before?.[1] !== id) chosenUnit.value = null
    loading.value = true
    const answer = await window.poeasy.priceTrend(category, id).catch(() => null)
    if (run !== asked) return
    trend.value = answer
    loading.value = false
  },
  { immediate: true }
)

const UNITS: [Unit, string][] = [
  ['divine', 'Divine'],
  ['exalted', 'Exalted'],
  ['chaos', 'Chaos']
]
const units = computed(() => UNITS.filter(([id]) => id !== props.entry.id))
const unit = computed(() => chosenUnit.value ?? unitFor(props.entry, props.smallCurrency))

const points = computed(() => {
  const all = (range.value.hourly ? trend.value?.hourly : trend.value?.daily) ?? []
  const newest = all.at(-1)?.at ?? 0
  return valuesIn(all, unit.value, range.value.hourly ? Date.now() - range.value.ms : newest - range.value.ms)
})
const moved = computed(() => percentBetween(points.value[0]?.value, points.value.at(-1)?.value))
const low = computed(() => Math.min(...points.value.map((p) => p.value)))
const high = computed(() => Math.max(...points.value.map((p) => p.value)))
const tone = (v: number | null): string => (v === null || Math.abs(v) < 0.05 ? '' : v > 0 ? 'up' : 'down')

const day = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })
const hour = new Intl.DateTimeFormat('en-GB', { weekday: 'short', hour: '2-digit', minute: '2-digit' })
const named = (at: number): string => (range.value.hourly ? hour : day).format(at)
</script>

<template>
  <section class="panel" :aria-label="`Price of ${entry.name} over time`">
    <header>
      <img v-if="entry.image" :src="entry.image" alt="" />
      <h2>{{ entry.name }}</h2>
      <PriceTag :entry="entry" :icons="prices.currencyIcons" :small-currency="smallCurrency" :confidence="entry.divine === null ? 'unknown' : 'sure'" />
    </header>

    <div class="pickers">
      <div class="seg" role="radiogroup" aria-label="How far back">
        <button v-for="r in RANGES" :key="r.id" role="radio" :aria-checked="rangeId === r.id" :class="{ on: rangeId === r.id }" @click="rangeId = r.id">{{ r.name }}</button>
      </div>
      <label>
        in
        <select class="field" :value="unit" aria-label="Currency of the graph" @change="chosenUnit = ($event.target as HTMLSelectElement).value as Unit">
          <option v-for="[id, name] in units" :key="id" :value="id">{{ name }}</option>
        </select>
      </label>
    </div>

    <div :class="{ old: loading }" class="graph">
      <template v-if="points.length > 1">
        <PriceChart :points="points" :unit="unit" :hourly="range.hourly" :name="entry.name" />
        <dl>
          <div>
            <dt>Change</dt>
            <dd class="num" :class="tone(moved)">{{ formatPercent(moved) }}</dd>
          </div>
          <div>
            <dt>Lowest</dt>
            <dd class="num">{{ formatAmount(low) }}</dd>
          </div>
          <div>
            <dt>Highest</dt>
            <dd class="num">{{ formatAmount(high) }}</dd>
          </div>
        </dl>
      </template>
      <p v-else-if="!trend && loading" class="empty">Loading…</p>
      <p v-else-if="range.hourly" class="empty">
        POEasy notes every price once an hour while it is open, in the tray too. The line starts with the second note{{ points.length ? ', within the hour' : '' }}.
      </p>
      <p v-else-if="trend?.error" class="empty error-text">{{ trend.error }}</p>
      <p v-else class="empty">Nobody traded it on enough days for a line.</p>
    </div>

    <div v-if="points.length > 1" class="list">
      <table>
        <thead>
          <tr>
            <th scope="col">{{ range.hourly ? 'Hour' : 'Day' }}</th>
            <th scope="col" class="right">Price in {{ unit }}</th>
            <th scope="col" class="right">Change</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="p in [...points].reverse()" :key="p.at">
            <td>{{ named(p.at) }}</td>
            <td class="right num">{{ formatAmount(p.value) }}</td>
            <td class="right num" :class="tone(p.change)">{{ formatPercent(p.change) }}</td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style scoped>
.panel {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-width: 0;
  padding: var(--space-3);
  border: 1px solid var(--stone-line);
  border-radius: var(--r-frame);
  background: var(--stone-1);
}
header {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}
header img {
  width: 36px;
  height: 36px;
  object-fit: contain;
}
h2 {
  flex: 1;
  min-width: 0;
  font-size: var(--t-md);
}
.pickers {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}
.seg {
  display: inline-flex;
  overflow: hidden;
  border: 1px solid var(--stone-line);
  border-radius: var(--r-control);
}
.seg button {
  height: 28px;
  padding: 0 var(--space-2);
  border: 0;
  background: none;
  color: var(--bone-dim);
  cursor: pointer;
}
.seg button:hover {
  color: var(--bone);
}
.seg button.on {
  background: var(--stone-2);
  color: var(--bone);
  font-weight: 600;
}
.pickers label {
  color: var(--bone-dim);
}
.pickers select {
  height: 28px;
  padding: 0 4px;
}
.graph {
  min-height: 220px;
}
.old {
  opacity: 0.5;
}
.empty {
  margin: 0;
  padding: var(--space-5) var(--space-3);
  color: var(--bone-dim);
}
dl {
  display: flex;
  gap: var(--space-5);
  margin: var(--space-2) 0 0;
}
dt {
  color: var(--bone-dim);
  font-size: var(--t-xs);
}
dd {
  margin: 0;
  font-weight: 600;
}
.list {
  overflow-y: auto;
  min-height: 0;
  max-height: 260px;
}
table {
  width: 100%;
  border-collapse: collapse;
}
th {
  position: sticky;
  top: 0;
  padding: 4px var(--space-2) 4px 0;
  background: var(--stone-1);
  color: var(--bone-dim);
  font-size: var(--t-xs);
  font-weight: 500;
  text-align: left;
}
td {
  padding: 4px var(--space-2) 4px 0;
  border-top: 1px solid rgb(51 68 75 / 0.5);
}
.right {
  text-align: right;
}
.up {
  color: var(--ok);
}
.down {
  color: var(--bad);
}
</style>
