<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { timeAgo } from '@shared/format'
import type { CheckedItem } from '@shared/history'
import type { AppState } from '@shared/types'
import PriceTag from '../components/PriceTag.vue'

defineProps<{ state: AppState }>()

const items = ref<CheckedItem[] | null>(null)
void window.poeasy.history.list().then((l) => (items.value = l))
const off = window.poeasy.history.onChange((l) => (items.value = l))
// Keeps "5 min ago" true.
const now = ref(Date.now())
const tick = setInterval(() => (now.value = Date.now()), 30_000)
onBeforeUnmount(() => {
  off()
  clearInterval(tick)
})

const query = ref('')
const shown = computed(() => {
  const words = query.value.toLowerCase().split(/\s+/).filter(Boolean)
  return (items.value ?? []).filter((i) => words.every((w) => `${i.title} ${i.baseType}`.toLowerCase().includes(w)))
})
const open = (id: string): Promise<void> => window.poeasy.history.open(id)
const remove = (id: string): Promise<void> => window.poeasy.history.remove(id)

/** Emptying the list cannot be undone, so it takes two presses. */
const sure = ref(false)
let sureTimer: ReturnType<typeof setTimeout> | undefined
function clearAll(): void {
  clearTimeout(sureTimer)
  if (sure.value) void window.poeasy.history.remove()
  sure.value = !sure.value
  if (sure.value) sureTimer = setTimeout(() => (sure.value = false), 4000)
}
onBeforeUnmount(() => clearTimeout(sureTimer))

function source(i: CheckedItem): string {
  if (i.from === 'ninja') return i.stack > 1 ? `poe.ninja, stack of ${i.stack.toLocaleString('en-US')}` : 'poe.ninja'
  if (i.listed === null) return 'Not searched'
  return i.listed ? `${i.listed.toLocaleString('en-US')} listed` : 'Nothing listed'
}
</script>

<template>
  <div class="history">
    <div class="head">
      <h1>History</h1>
      <p class="muted">The last items you price checked and what they were worth then. Open one to check it again, with the same mods ticked and without going back to the game.</p>
      <div v-if="items?.length" class="bar">
        <input v-model="query" class="field search" type="search" placeholder="Search by name" aria-label="Search checked items" />
        <button class="btn" @click="clearAll">{{ sure ? 'Press again to forget all' : 'Forget all' }}</button>
      </div>
    </div>

    <p v-if="items && !items.length" class="muted">
      Nothing here yet. Hover an item in game and press <kbd>{{ state.config.hotkeys.priceCheck }}</kbd>; it is kept here, on this computer only.
    </p>
    <p v-else-if="items && !shown.length" class="muted">No checked item is called “{{ query }}”.</p>

    <ul v-else>
      <li v-for="i in shown" :key="i.id">
        <button class="row" :title="`Price check ${i.title} again`" @click="open(i.id)">
          <span class="picture"><img v-if="i.image" :src="i.image" alt="" loading="lazy" /></span>
          <span class="names">
            <span class="title" :class="`r-${i.rarity.toLowerCase()}`">{{ i.title }}</span>
            <span class="sub">
              {{ [i.baseType !== i.title && i.baseType, i.league !== state.config.league && `in ${i.league}`].filter(Boolean).join(', ') }}
            </span>
          </span>
          <span class="price">
            <PriceTag
              :entry="i.worth"
              :icons="state.prices.currencyIcons"
              :small-currency="state.config.smallCurrency"
              :confidence="!i.worth ? 'unknown' : i.from === 'trade' && (i.listed ?? 0) < 4 ? 'unsure' : 'sure'"
            />
            <span class="sub">{{ source(i) }}</span>
          </span>
          <span class="price was">
            <template v-if="i.before">
              <PriceTag :entry="i.before.worth" :icons="state.prices.currencyIcons" :small-currency="state.config.smallCurrency" />
              <span class="sub">{{ timeAgo(i.before.at, now) }}</span>
            </template>
          </span>
          <span class="when">{{ timeAgo(i.at, now) }}</span>
        </button>
        <button class="forget" :aria-label="`Forget ${i.title}`" title="Forget this item" @click="remove(i.id)">
          <svg width="12" height="12" viewBox="0 0 14 14" aria-hidden="true"><path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="1.6" fill="none" /></svg>
        </button>
      </li>
    </ul>
  </div>
</template>

<style scoped>
.history {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: var(--space-4);
  max-width: 860px;
}
.head {
  display: grid;
  gap: var(--space-2);
}
p {
  max-width: 72ch;
  margin: 0;
}
.bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  margin-top: var(--space-2);
}
.search {
  flex: 1 1 200px;
  max-width: 420px;
}
.bar .btn {
  margin-left: auto;
}
ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
li {
  display: flex;
  align-items: center;
  border-bottom: 1px solid var(--stone-line);
}
li:hover {
  background: var(--stone-1);
}
.row {
  display: grid;
  flex: 1;
  grid-template-columns: 36px minmax(0, 1fr) 150px 150px 84px;
  align-items: center;
  gap: 2px var(--space-3);
  min-width: 0;
  padding: var(--space-2);
  border: 0;
  background: none;
  color: var(--bone);
  text-align: left;
  cursor: pointer;
}
.picture img {
  display: block;
  width: 36px;
  height: 36px;
  object-fit: contain;
}
.names,
.price {
  display: grid;
  gap: 2px;
  justify-items: start;
  min-width: 0;
}
.title {
  max-width: 100%;
  overflow: hidden;
  color: var(--rc);
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.r-normal { --rc: var(--r-normal); }
.r-magic { --rc: var(--r-magic); }
.r-rare { --rc: var(--r-rare); }
.r-unique { --rc: var(--r-unique); }
.r-gem { --rc: var(--r-gem); }
.r-currency,
.r-other { --rc: var(--r-currency); }
.sub,
.when {
  color: var(--bone-dim);
  font-size: var(--t-xs);
}
/* The price before stands back behind the newer one. */
.was {
  opacity: 0.7;
}
.when {
  text-align: right;
}
.forget {
  display: grid;
  flex: none;
  place-items: center;
  width: 32px;
  height: 32px;
  border: 0;
  border-radius: var(--r-control);
  background: none;
  color: var(--bone-dim);
  cursor: pointer;
}
.forget:hover {
  background: var(--stone-2);
  color: var(--bone);
}
@container content (max-width: 680px) {
  .row {
    grid-template-columns: 36px minmax(0, 1fr) auto;
  }
  .price:not(.was) {
    justify-items: end;
  }
  .picture {
    grid-row: span 2;
  }
  .was {
    grid-column: 2;
    grid-row: 2;
  }
  .was:empty {
    display: none;
  }
  .when {
    grid-column: 3;
  }
}
</style>
