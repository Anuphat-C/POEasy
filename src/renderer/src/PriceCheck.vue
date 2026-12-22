<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { type BuildSlotCompare, impactChips } from '@shared/build'
import { timeAgo } from '@shared/format'
import type { CheckFilters, PriceCheckView } from '@shared/pricecheck'
import type { AppState } from '@shared/types'
import PriceTag from './components/PriceTag.vue'
import StatChanges from './components/StatChanges.vue'

const view = ref<PriceCheckView | null>(null)
const app = ref<AppState | null>(null)
/** Local, editable copy of the filters; sent with each search. */
const filters = ref<CheckFilters | null>(null)
const searchedWith = ref('')

void window.poeasy.getState().then((s) => (app.value = s))
const offState = window.poeasy.onState((s) => (app.value = s))
const offView = window.poeasy.priceCheck.onView((v) => {
  const newItem = v.item !== view.value?.item
  view.value = v
  if (newItem || !filters.value) filters.value = v.filters ? structuredClone(v.filters) : null
  if (v.phase === 'searching' && v.filters) searchedWith.value = JSON.stringify(v.filters)
})
void window.poeasy.priceCheck.get().then((v) => {
  if (!view.value) {
    view.value = v
    filters.value = v.filters ? structuredClone(v.filters) : null
  }
})

function onKey(e: KeyboardEvent): void {
  if (e.key === 'Escape') void window.poeasy.priceCheck.close()
  if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') search()
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  offState()
  offView()
})

const item = computed(() => view.value?.item ?? null)
const rarityClass = computed(() => `r-${(item.value?.rarity ?? 'normal').toLowerCase()}`)
const changed = computed(() => !!filters.value && JSON.stringify(filters.value) !== searchedWith.value)
const searching = computed(() => view.value?.phase === 'searching')
const icons = computed(
  () => app.value?.prices.currencyIcons ?? { divine: null, exalted: null, chaos: null }
)
const small = computed(() => app.value?.config.smallCurrency ?? 'exalted')

/** A divine amount as a price entry, so it renders with the same tag as everywhere else. */
function fromDivine(divine: number | null) {
  if (divine === null) return null
  const ex = app.value?.prices.exaltedPerDivine ?? null
  const ch = app.value?.prices.chaosPerDivine ?? null
  return { divine, exalted: ex ? divine * ex : null, chaos: ch ? divine * ch : null }
}

const typical = computed(() => fromDivine(view.value?.result?.typicalDivine ?? null))
const searchable = computed(() => filters.value?.stats.filter((s) => s.statId) ?? [])
const unsearchable = computed(() => filters.value?.stats.filter((s) => !s.statId) ?? [])

const closePanel = (): Promise<void> => window.poeasy.priceCheck.close()
/**
 * Opens the search in the browser right away. After a search, the trade site's own result page;
 * otherwise a link with the filters on screen filled in, so nobody waits for the panel's search.
 */
function openOnTrade(): void {
  const result = view.value?.result
  if (result && !changed.value) void window.poeasy.priceCheck.openTrade(result.url)
  else if (filters.value) void window.poeasy.priceCheck.openTradeSearch(JSON.parse(JSON.stringify(filters.value)))
}

function search(): void {
  if (!filters.value || searching.value) return
  void window.poeasy.priceCheck.search(JSON.parse(JSON.stringify(filters.value)))
}

const corruptOptions: { value: boolean | null; label: string }[] = [
  { value: null, label: 'Any' },
  { value: true, label: 'Corrupted' },
  { value: false, label: 'Not corrupted' }
]
/** "1 min ago" when the result on screen is an earlier search reused (not a fresh one). */
const reusedAgo = computed(() => {
  const at = view.value?.result?.searchedAt
  if (!at || Date.now() - at < 10_000) return ''
  return timeAgo(at)
})

function numberOrNull(v: string): number | null {
  const n = Number(v.replace(',', '.'))
  return v.trim() === '' || !Number.isFinite(n) ? null : n
}

const currencyName: Record<string, string> = {
  divine: 'divine',
  exalted: 'exalted',
  chaos: 'chaos',
  regal: 'regal',
  alch: 'alchemy',
  vaal: 'vaal',
  annul: 'annulment',
  aug: 'augmentation',
  transmute: 'transmute',
  mirror: 'mirror'
}
const cur = (c: string): string => currencyName[c] ?? c.replace(/-/g, ' ')

// Countdown for the trade site's search limit.
const retry = ref<number | null>(null)
let retryTimer: ReturnType<typeof setInterval> | undefined
watch(
  () => view.value?.retryInSeconds,
  (s) => {
    clearInterval(retryTimer)
    retry.value = s ?? null
    if (s) {
      retryTimer = setInterval(() => {
        retry.value = retry.value && retry.value > 1 ? retry.value - 1 : null
        if (!retry.value) clearInterval(retryTimer)
      }, 1000)
    }
  }
)

// ----- build impact -----
const compare = computed(() => view.value?.compare ?? null)
const slotChoice = ref<string | null>(null)
watch(
  () => compare.value?.result,
  () => (slotChoice.value = null)
)
/** Score used to pick the slot shown first: damage change, then effective HP. */
function slotScore(slot: BuildSlotCompare): number {
  const stat = compare.value?.dpsStat ?? 'CombinedDPS'
  const dps = slot.rows.find((r) => r.group === 'player' && r.stat === stat) ?? slot.rows.find((r) => r.stat === 'TotalDPS')
  const ehp = slot.rows.find((r) => r.stat === 'TotalEHP')
  const pct = (r?: { diff: number; before: number }): number => (r && r.before ? r.diff / Math.abs(r.before) : 0)
  return pct(dps) * 2 + pct(ehp)
}
const slots = computed(() => compare.value?.result?.slots ?? [])
const activeSlot = computed<BuildSlotCompare | null>(() => {
  if (!slots.value.length) return null
  return (
    slots.value.find((sl) => sl.slot === slotChoice.value) ??
    [...slots.value].sort((a, b) => slotScore(b) - slotScore(a))[0]
  )
})
const chips = computed(() => (activeSlot.value ? impactChips(activeSlot.value.rows, compare.value?.dpsStat ?? null) : []))
const impactTitle = computed(() => {
  const name = compare.value?.buildName ?? 'your build'
  const sl = activeSlot.value
  if (sl?.toggle) return `In ${name}, switched on`
  return sl && slots.value.length === 1 ? `In ${name}, as ${sl.label}` : `In ${name}`
})
const replacingName = computed(() => {
  const r = activeSlot.value?.replacing
  return r ? (r.title ?? r.name) : null
})

const kindLabel: Record<string, string> = {
  implicit: 'implicit',
  rune: 'rune',
  enchant: 'enchant',
  desecrated: 'desecrated',
  fractured: 'fractured',
  crafted: 'crafted'
}
</script>

<template>
  <div v-if="view && item && filters" class="panel">
    <header class="head" :class="rarityClass">
      <div class="names">
        <h1 class="title">{{ view.title }}</h1>
        <p class="sub">
          <span v-if="view.title !== view.baseType">{{ view.baseType }}</span>
          <span v-if="item.itemLevel" class="num">Item level {{ item.itemLevel }}</span>
          <span v-if="item.gemLevel" class="num">Level {{ item.gemLevel }}</span>
          <span v-if="item.corrupted" class="corrupted">Corrupted</span>
        </p>
      </div>
      <button class="close" aria-label="Close price check (Esc)" @click="closePanel">
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
          <path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="1.6" fill="none" />
        </svg>
      </button>
    </header>

    <section class="verdict" aria-live="polite">
      <template v-if="view.ninja && !view.result">
        <p class="label">Exchange price</p>
        <PriceTag :entry="view.ninja" :icons="icons" :small-currency="small" :quantity="1" class="big" />
        <p class="note">From poe.ninja, updated hourly. Search below for live listings.</p>
      </template>
      <template v-else-if="view.phase === 'searching' && !view.result">
        <p class="label">{{ retry ? `Waiting ${retry} s so the trade site does not lock you out…` : 'Searching the trade site…' }}</p>
        <div class="skeleton" />
      </template>
      <template v-else-if="view.result">
        <p class="label">{{ view.result.listings.length ? 'Typical price' : 'No listings found' }}</p>
        <PriceTag
          v-if="typical"
          :entry="typical"
          :icons="icons"
          :small-currency="small"
          :confidence="view.result.total < 4 ? 'unsure' : 'sure'"
          class="big"
        />
        <p class="note">
          <template v-if="view.result.listings.length">
            <span class="num">{{ view.result.total.toLocaleString('en-US') }}</span> listed.
            <template v-if="view.result.ignoredCheap">
              Skipped {{ view.result.ignoredCheap }} suspiciously cheap
              {{ view.result.ignoredCheap === 1 ? 'listing' : 'listings' }}.
            </template>
            <template v-if="view.result.total < 4">Few listings, so treat this as a rough guide.</template>
            <template v-if="reusedAgo"> From your search {{ reusedAgo }}, to save trade site searches.</template>
          </template>
          <template v-else>Untick a few mods or lower the minimums, then search again.</template>
        </p>
      </template>
      <p v-if="view.error" class="error-text">
        {{ retry ? `The trade site limits searches. Try again in ${retry} s.` : view.error }}
      </p>
    </section>

    <section v-if="compare" class="impact" aria-live="polite">
      <template v-if="compare.status === 'no-build'">
        <p class="note">Choose your build in POEasy (Build page) to see what this item would change.</p>
      </template>
      <template v-else>
        <div class="impact-head">
          <p class="label">{{ impactTitle }}</p>
          <div v-if="slots.length > 1" class="seg slots" role="tablist" aria-label="Slot">
            <button
              v-for="sl in slots"
              :key="sl.slot"
              role="tab"
              :aria-selected="activeSlot?.slot === sl.slot"
              :class="{ on: activeSlot?.slot === sl.slot }"
              @click="slotChoice = sl.slot"
            >
              {{ sl.label }}
            </button>
          </div>
        </div>
        <template v-if="compare.status === 'loading'">
          <div class="skeleton thin" />
        </template>
        <p v-else-if="compare.status === 'error'" class="error-text">{{ compare.error }}</p>
        <template v-else-if="compare.result">
          <p v-if="!slots.length" class="note">This item has no slot it can go in for this build.</p>
          <template v-else-if="activeSlot">
            <p v-if="replacingName" class="note">Replacing {{ replacingName }}</p>
            <ul v-if="chips.length" class="chips">
              <li v-for="c in chips" :key="c.key" :class="c.better ? 'up' : 'down'">
                <span class="chip-value num">{{ c.text }}</span>
                <span class="chip-label">{{ c.label }}</span>
              </li>
            </ul>
            <p v-else-if="!activeSlot.rows.length" class="note">No change to this build's numbers.</p>
            <details v-if="activeSlot.rows.length" class="all-changes">
              <summary>All changes ({{ activeSlot.rows.length }})</summary>
              <StatChanges :rows="activeSlot.rows" compact />
            </details>
          </template>
        </template>
      </template>
    </section>

    <section class="filters">
      <div class="row-controls">
        <div class="seg" role="radiogroup" aria-label="Which listings">
          <button
            role="radio"
            :aria-checked="filters.status === 'securable'"
            :class="{ on: filters.status === 'securable' }"
            @click="filters.status = 'securable'"
          >
            Instant buyout
          </button>
          <button
            role="radio"
            :aria-checked="filters.status === 'available'"
            :class="{ on: filters.status === 'available' }"
            @click="filters.status = 'available'"
          >
            Include in person
          </button>
        </div>
        <label v-if="item.rarity === 'Rare' && view.category" class="inline-check">
          <input v-model="filters.useBaseType" type="checkbox" />
          Only {{ view.baseType }}
        </label>
      </div>

      <div class="row-controls">
        <div class="seg" role="radiogroup" aria-label="Corrupted">
          <button
            v-for="o in corruptOptions"
            :key="String(o.value)"
            role="radio"
            :aria-checked="filters.corrupted === o.value"
            :class="{ on: filters.corrupted === o.value }"
            @click="filters.corrupted = o.value"
          >
            {{ o.label }}
          </button>
        </div>
      </div>

      <ul v-if="filters.equipment?.length" class="mods equip" aria-label="Item numbers">
        <li v-for="e in filters.equipment" :key="e.id" :class="{ off: !e.enabled }">
          <label class="mod-check">
            <input v-model="e.enabled" type="checkbox" />
            <span class="mod-text">
              {{ e.label }} <strong class="num stat-value">{{ e.value.toLocaleString('en-US') }}</strong>
            </span>
          </label>
          <input
            class="field num small"
            inputmode="decimal"
            :aria-label="`${e.label} minimum`"
            placeholder="min"
            :value="e.min ?? ''"
            @input="e.min = numberOrNull(($event.target as HTMLInputElement).value); e.enabled = true"
          />
          <input
            class="field num small"
            inputmode="decimal"
            :aria-label="`${e.label} maximum`"
            placeholder="max"
            :value="e.max ?? ''"
            @input="e.max = numberOrNull(($event.target as HTMLInputElement).value); e.enabled = true"
          />
        </li>
      </ul>

      <label v-if="item.itemLevel" class="ilvl">
        <span>Item level at least</span>
        <input
          class="field num small"
          inputmode="numeric"
          :value="filters.itemLevelMin ?? ''"
          placeholder="any"
          @input="filters.itemLevelMin = numberOrNull(($event.target as HTMLInputElement).value)"
        />
      </label>

      <ul v-if="searchable.length" class="mods">
        <li v-for="s in searchable" :key="s.key" :class="{ off: !s.enabled }">
          <label class="mod-check">
            <input v-model="s.enabled" type="checkbox" />
            <span class="mod-text">
              {{ s.text }}
              <span v-if="kindLabel[s.kind]" class="kind">{{ kindLabel[s.kind] }}</span>
            </span>
          </label>
          <input
            class="field num small"
            inputmode="decimal"
            aria-label="Minimum"
            placeholder="min"
            :value="s.min ?? ''"
            @input="s.min = numberOrNull(($event.target as HTMLInputElement).value); s.enabled = true"
          />
          <input
            class="field num small"
            inputmode="decimal"
            aria-label="Maximum"
            placeholder="max"
            :value="s.max ?? ''"
            @input="s.max = numberOrNull(($event.target as HTMLInputElement).value); s.enabled = true"
          />
        </li>
      </ul>
      <details v-if="unsearchable.length" class="unsearchable">
        <summary>{{ unsearchable.length }} {{ unsearchable.length === 1 ? 'line' : 'lines' }} the trade site cannot search</summary>
        <ul>
          <li v-for="s in unsearchable" :key="s.key">{{ s.text }}</li>
        </ul>
      </details>

      <div class="actions">
        <button class="btn btn-primary search" :disabled="searching || !!retry" @click="search">
          {{ searching ? 'Searching…' : view.result && !changed ? 'Search again' : 'Search' }}
        </button>
        <button class="btn trade" title="Opens pathofexile.com/trade in your browser with these filters" @click="openOnTrade">
          Open on trade site
        </button>
      </div>
    </section>

    <section v-if="view.result?.listings.length" class="listings">
      <h2>Cheapest listings</h2>
      <ol>
        <li
          v-for="(l, i) in view.result.listings"
          :key="l.id"
          :class="{ ignored: i < view.result.ignoredCheap }"
        >
          <span class="amount num">{{ l.amount }}</span>
          <span class="cur">{{ cur(l.currency) }}</span>
          <span class="age">{{ timeAgo(Date.parse(l.indexed)) }}</span>
          <span class="seller" :title="l.seller">{{ l.seller.replace(/#\d+$/, '') }}</span>
        </li>
      </ol>
    </section>

    <footer class="foot">
      <span class="league">{{ view.league }}</span>
    </footer>
  </div>
</template>

<style>
body {
  background: var(--stone-0);
  overflow-x: hidden;
}
</style>

<style scoped>
.panel {
  display: flex;
  flex-direction: column;
  height: 100vh;
  overflow-y: auto;
  border: 1px solid var(--stone-line);
}
.head {
  display: flex;
  align-items: flex-start;
  gap: var(--space-3);
  padding: var(--space-4) var(--space-4) var(--space-3);
  border-bottom: 1px solid var(--stone-line);
  border-top: 3px solid var(--rc);
}
.r-normal { --rc: var(--r-normal); }
.r-magic { --rc: var(--r-magic); }
.r-rare { --rc: var(--r-rare); }
.r-unique { --rc: var(--r-unique); }
.r-gem { --rc: var(--r-gem); }
.r-currency,
.r-other { --rc: var(--r-currency); }
.names {
  flex: 1;
  min-width: 0;
}
.title {
  font-size: var(--t-lg);
  color: var(--rc);
}
.sub {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
  margin: 2px 0 0;
  color: var(--bone-dim);
}
.corrupted {
  color: var(--bad);
}
.close {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  border: 0;
  border-radius: var(--r-control);
  background: none;
  color: var(--bone-dim);
  cursor: pointer;
}
.close:hover {
  background: var(--stone-2);
  color: var(--bone);
}
.verdict {
  display: grid;
  gap: var(--space-2);
  justify-items: start;
  padding: var(--space-4);
  border-bottom: 1px solid var(--stone-line);
}
.verdict p {
  margin: 0;
}
.label {
  color: var(--bone-dim);
}
.big {
  height: 44px;
  padding: 0 14px 0 12px;
  border-left-width: 4px;
}
.big :deep(.amount) {
  font-size: 30px;
}
.big :deep(.orb) {
  width: 30px;
  height: 30px;
}
.note {
  font-size: var(--t-xs);
  color: var(--bone-dim);
}
.skeleton {
  width: 140px;
  height: 44px;
  background: linear-gradient(90deg, var(--stone-1), var(--stone-2), var(--stone-1));
  background-size: 200% 100%;
  animation: shimmer 1.1s linear infinite;
}
@keyframes shimmer {
  to {
    background-position: -200% 0;
  }
}
.impact {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-4);
  border-bottom: 1px solid var(--stone-line);
  background: var(--stone-1);
}
.impact p {
  margin: 0;
}
.impact-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
}
.slots button {
  height: 24px;
  font-size: var(--t-xs);
}
.skeleton.thin {
  width: 100%;
  height: 26px;
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}
.chips li {
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  padding: 2px 8px;
  border-left: 3px solid var(--tone);
  background: var(--stone-0);
}
.up {
  --tone: var(--ok);
}
.down {
  --tone: var(--bad);
}
.chip-value {
  font-weight: 700;
  color: var(--tone);
}
.chip-label {
  font-size: var(--t-xs);
  color: var(--bone-dim);
}
.all-changes {
  font-size: var(--t-xs);
}
.all-changes summary {
  color: var(--bone-dim);
  cursor: pointer;
}
.all-changes > :deep(.changes) {
  margin-top: var(--space-2);
}
.filters {
  display: grid;
  gap: var(--space-3);
  padding: var(--space-4);
}
.row-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
}
.seg {
  display: inline-flex;
  border: 1px solid var(--stone-line);
  border-radius: var(--r-control);
  overflow: hidden;
}
.seg button {
  height: 30px;
  padding: 0 var(--space-3);
  border: 0;
  background: none;
  color: var(--bone-dim);
  cursor: pointer;
}
.seg button.on {
  background: var(--stone-2);
  color: var(--bone);
  font-weight: 600;
}
.inline-check,
.mod-check {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  cursor: pointer;
}
input[type='checkbox'] {
  width: 15px;
  height: 15px;
  accent-color: var(--brass);
  flex: none;
}
.ilvl {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  color: var(--bone-dim);
}
.field.small {
  width: 64px;
  height: 30px;
  padding: 0 var(--space-2);
  text-align: right;
}
.mods {
  display: grid;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.mods li {
  display: grid;
  grid-template-columns: 1fr 64px 64px;
  align-items: center;
  gap: var(--space-2);
  padding: 4px 0;
  border-bottom: 1px solid rgb(51 68 75 / 0.5);
}
.equip {
  padding-bottom: var(--space-2);
  border-bottom: 1px solid var(--stone-line);
}
.stat-value {
  margin-left: 4px;
  color: var(--bone);
}
.mods li.off .mod-text {
  color: var(--bone-dim);
}
.mod-text {
  line-height: 1.3;
}
.kind {
  margin-left: 4px;
  font-size: var(--t-xs);
  color: var(--brass);
}
.unsearchable {
  font-size: var(--t-xs);
  color: var(--bone-dim);
}
.unsearchable summary {
  cursor: pointer;
}
.unsearchable ul {
  margin: var(--space-1) 0 0;
  padding-left: var(--space-4);
}
.actions {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: var(--space-2);
}
.search,
.trade {
  justify-content: center;
}
.listings {
  padding: 0 var(--space-4) var(--space-4);
}
.listings h2 {
  margin-bottom: var(--space-2);
  font-size: var(--t-md);
}
.listings ol {
  margin: 0;
  padding: 0;
  list-style: none;
}
.listings li {
  display: grid;
  grid-template-columns: 56px 92px 72px 1fr;
  align-items: baseline;
  gap: var(--space-2);
  padding: 3px 0;
  border-bottom: 1px solid rgb(51 68 75 / 0.4);
}
.listings li.ignored {
  opacity: 0.45;
  text-decoration: line-through;
}
.amount {
  text-align: right;
  font-weight: 700;
  font-size: var(--t-md);
}
.cur {
  color: var(--bone);
}
.age,
.seller {
  font-size: var(--t-xs);
  color: var(--bone-dim);
}
.seller {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: auto;
  padding: var(--space-3) var(--space-4);
  border-top: 1px solid var(--stone-line);
}
.league {
  font-size: var(--t-xs);
  color: var(--bone-dim);
}
</style>
