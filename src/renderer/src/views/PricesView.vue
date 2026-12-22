<script setup lang="ts">
import { ref, watch } from 'vue'
import type { AppState, PriceEntry } from '@shared/types'
import PriceTag from '../components/PriceTag.vue'

const props = defineProps<{ state: AppState }>()

const query = ref('')
const rows = ref<PriceEntry[]>([])
const loaded = ref(false)
let timer: ReturnType<typeof setTimeout> | undefined

async function load(): Promise<void> {
  rows.value = await window.poeasy.searchPrices(query.value, 80)
  loaded.value = true
}
watch(query, () => {
  clearTimeout(timer)
  timer = setTimeout(load, 120)
})
// Reload when a refresh lands or the league changes.
watch(
  () => [props.state.prices.fetchedAt, props.state.prices.league],
  () => void load(),
  { immediate: true }
)

const categoryLabel = (c: string): string => c.replace(/([a-z])([A-Z])/g, '$1 $2')
const change = (v: number | null): string => (v === null ? '' : `${v > 0 ? '+' : ''}${Math.round(v)}%`)
</script>

<template>
  <div class="prices">
    <div class="head">
      <h1>Prices</h1>
      <p class="muted">
        Exchange prices for {{ state.prices.league }} from poe.ninja. For gear, use the price check key in game.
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

    <table v-else-if="rows.length">
      <thead>
        <tr>
          <th scope="col">Item</th>
          <th scope="col">Group</th>
          <th scope="col" class="right">Price</th>
          <th scope="col" class="right">7 days</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="r in rows" :key="r.category + r.id">
          <td class="item">
            <img v-if="r.image" :src="r.image" alt="" loading="lazy" />
            <span>{{ r.name }}</span>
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
          <td
            class="right num"
            :class="{ up: (r.change7d ?? 0) > 0, down: (r.change7d ?? 0) < 0 }"
          >
            {{ change(r.change7d) }}
          </td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.prices {
  display: grid;
  gap: var(--space-4);
  max-width: 760px;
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
tbody tr:hover {
  background: var(--stone-1);
}
.right {
  text-align: right;
}
@container content (max-width: 560px) {
  th,
  td {
    padding-inline: var(--space-2);
  }
  /* The group is the least needed column on a narrow page. */
  th:nth-child(2),
  td:nth-child(2) {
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
