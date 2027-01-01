<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { formatPercent } from '@shared/format'
import { dayChange, sparkIn, unitFor } from '@shared/trend'
import type { AppState, PriceEntry } from '@shared/types'
import PricePanel from '../components/PricePanel.vue'
import PriceTag from '../components/PriceTag.vue'

const props = defineProps<{ state: AppState }>()

const query = ref('')
interface Row extends PriceEntry {
  day: number | null
  week: number | null
  line: string
}
const rows = ref<Row[]>([])
const loaded = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined

async function load(): Promise<void> {
  const [found, orbs] = await Promise.all([
    window.poeasy.searchPrices(query.value, 80),
    window.poeasy.pricesByName(['Exalted Orb', 'Chaos Orb'])
  ])
  rows.value = found.map((e) => {
    // Counted in the currency the price is shown in, like the graph.
    const spark = sparkIn(e, unitFor(e, props.state.config.smallCurrency), { exalted: orbs['Exalted Orb'], chaos: orbs['Chaos Orb'] })
    return { ...e, day: dayChange(spark), week: spark?.at(-1) ?? e.change7d, line: sparkline(spark) }
  })
  loaded.value = true
  // The price of the item in the graph moves on with the list, also when a search leaves it out.
  if (picked.value) picked.value = (await window.poeasy.pricesByName([picked.value.name]))[picked.value.name] ?? null
}
/** The item in the graph; the first on the list until one is pressed. */
const picked = ref<PriceEntry | null>(null)
const followed = computed(() => picked.value ?? rows.value[0] ?? null)
const isFollowed = (r: PriceEntry): boolean => followed.value?.id === r.id && followed.value.category === r.category

const list = ref<HTMLElement | null>(null)
async function follow(r: PriceEntry): Promise<void> {
  picked.value = r
  await nextTick()
  // On a narrow window the graph is above the list and may have scrolled away.
  const panel = list.value?.querySelector('.follow')
  if (panel && panel.getBoundingClientRect().bottom < 120) panel.scrollIntoView({ block: 'start' })
}

/** The last seven days as a little line, from before the first to now. */
function sparkline(spark: PriceEntry['spark']): string {
  const all = [0, ...(spark ?? [])].flatMap((v, i) => (v === null ? [] : [[i, v] as const]))
  if (all.length < 3) return ''
  const low = Math.min(...all.map(([, v]) => v))
  const span = Math.max(...all.map(([, v]) => v)) - low || 1
  return all.map(([i, v]) => `${((i / 7) * 60 + 2).toFixed(1)},${(18 - ((v - low) / span) * 14).toFixed(1)}`).join(' ')
}
watch(query, () => {
  clearTimeout(timer)
  timer = setTimeout(load, 120)
})
// Reload when a refresh lands or the league changes.
watch(
  () => [props.state.prices.fetchedAt, props.state.prices.league, props.state.config.smallCurrency],
  () => void load(),
  { immediate: true }
)

const categoryLabel = (c: string): string => c.replace(/([a-z])([A-Z])/g, '$1 $2')
</script>

<template>
  <div class="prices">
    <div class="head">
      <h1>Prices</h1>
      <p class="muted">
        Exchange prices for {{ state.prices.league }} from poe.ninja. Press an item for its graph. For gear, use the price check key in game.
      </p>
      <input
        v-model="query"
        class="field search"
        type="search"
        placeholder="Search by name, e.g. omen of"
        aria-label="Search prices"
        autofocus
      />
    </div>

    <p v-if="!state.prices.itemCount" class="muted">No prices loaded yet.</p>
    <p v-else-if="loaded && !rows.length" class="muted">Nothing matches “{{ query }}”. Check the spelling, or try part of the name.</p>

    <div v-else-if="rows.length" ref="list" class="split">
    <table>
      <thead>
        <tr>
          <th scope="col">Item</th>
          <th scope="col">Group</th>
          <th scope="col" class="right">Price</th>
          <th scope="col" class="right" title="Since yesterday">1 day</th>
          <th scope="col" class="right">7 days</th>
          <th scope="col" class="spark"><span class="sr-only">Last 7 days</span></th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="r in rows" :key="r.category + r.id" :class="{ on: isFollowed(r) }" @click="follow(r)">
          <td>
            <div class="item">
            <img v-if="r.image" :src="r.image" alt="" loading="lazy" />
            <button type="button" :aria-pressed="isFollowed(r)">{{ r.name }}</button>
            </div>
          </td>
          <td class="muted">{{ categoryLabel(r.category) }}</td>
          <td class="right">
            <PriceTag
              :entry="r"
              :icons="state.prices.currencyIcons"
              :small-currency="state.config.smallCurrency"
              :confidence="r.divine === null ? 'unknown' : 'sure'"
            />
          </td>
          <td v-for="(c, i) in [r.day, r.week]" :key="i" class="right num" :class="{ up: Math.round(c ?? 0) > 0, down: Math.round(c ?? 0) < 0 }">
            {{ formatPercent(c, 0) }}
          </td>
          <td class="spark">
            <svg width="64" height="20" viewBox="0 0 64 20" aria-hidden="true"><polyline :points="r.line" /></svg>
          </td>
        </tr>
      </tbody>
    </table>
    <PricePanel v-if="followed" class="follow" :entry="followed" :prices="state.prices" :small-currency="state.config.smallCurrency" />
    </div>
  </div>
</template>

<style scoped>
.prices {
  display: grid;
  gap: var(--space-4);
  max-width: 1400px;
}
/* The graph stays in sight beside the list, or above it when there is no room beside. */
.split {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(360px, 40%);
  align-items: start;
  gap: var(--space-5);
}
.follow {
  position: sticky;
  top: 0;
  max-height: calc(100vh - 48px);
}
@container content (max-width: 900px) {
  .split {
    grid-template-columns: minmax(0, 1fr);
  }
  .follow {
    position: static;
    order: -1;
    max-height: none;
  }
  .follow :deep(.list) {
    max-height: 130px;
  }
}
.head {
  display: grid;
  gap: var(--space-2);
}
.head p {
  margin: 0;
}
.search {
  width: 100%;
  max-width: 420px;
  margin-top: var(--space-2);
}
table {
  width: 100%;
  border-collapse: collapse;
}
th {
  padding: var(--space-2) var(--space-3);
  border-bottom: 1px solid var(--stone-line);
  text-align: left;
  font-weight: 500;
  color: var(--bone-dim);
}
td {
  padding: 6px var(--space-3);
  border-bottom: 1px solid rgb(51 68 75 / 0.5);
}
tbody tr {
  cursor: pointer;
}
tbody tr:hover {
  background: var(--stone-1);
}
tbody tr.on {
  background: var(--stone-2);
  box-shadow: inset 3px 0 var(--brass);
}
.item button {
  padding: 0;
  border: 0;
  background: none;
  font-weight: 500;
  text-align: left;
  cursor: pointer;
}
.sr-only {
  position: absolute;
  overflow: hidden;
  width: 1px;
  height: 1px;
  clip-path: inset(50%);
}
.spark {
  width: 76px;
}
.spark svg {
  display: block;
}
.spark polyline {
  fill: none;
  stroke: var(--bone-dim);
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
}
@container content (max-width: 1180px) {
  /* Beside the graph the group is the least needed column. */
  th:nth-child(2),
  td:nth-child(2) {
    display: none;
  }
}
.right {
  text-align: right;
}
@container content (max-width: 560px) {
  th,
  td {
    padding-inline: var(--space-2);
  }
  .spark {
    display: none;
  }
}
.item {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  font-weight: 500;
}
.item img {
  width: 28px;
  height: 28px;
  object-fit: contain;
}
.up {
  color: var(--ok);
}
.down {
  color: var(--bad);
}
</style>
