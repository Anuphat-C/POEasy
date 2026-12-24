<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { type BuildSlotCompare, impactChips } from '@shared/build'
import { timeAgo } from '@shared/format'
import type { CheckFilters, PriceCheckView, StatFilter } from '@shared/pricecheck'
import type { AppState } from '@shared/types'
import PriceTag from './components/PriceTag.vue'
import StatChanges from './components/StatChanges.vue'

const view = ref<PriceCheckView | null>(null)
const app = ref<AppState | null>(null)
/** Local, editable copy of the filters; sent with each search. */
const filters = ref<CheckFilters | null>(null)
const searchedWith = ref('')
/** Waystone mods are folded away behind the eye button; they do not decide the price. */
const modsShown = ref(false)

void window.poeasy.getState().then((s) => (app.value = s))
const offState = window.poeasy.onState((s) => (app.value = s))
const offView = window.poeasy.priceCheck.onView((v) => {
  const newItem = v.item !== view.value?.item
  view.value = v
  if (newItem) modsShown.value = false
  if (newItem || !filters.value) {
    filters.value = v.filters ? structuredClone(v.filters) : null
    // The filters as opened count as searched: only a change made here searches again.
    searchedWith.value = v.filters ? JSON.stringify(v.filters) : ''
  }
  if (v.phase === 'searching' && v.filters) searchedWith.value = JSON.stringify(v.filters)
})
void window.poeasy.priceCheck.get().then((v) => {
  if (!view.value) {
    view.value = v
    filters.value = v.filters ? structuredClone(v.filters) : null
    searchedWith.value = v.filters ? JSON.stringify(v.filters) : ''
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
/** The item's own mod lines; totals (pseudo) stay visible when the mods are folded. */
const modLines = computed(() => filters.value?.stats.filter((s) => s.kind !== 'pseudo') ?? [])
const foldMods = computed(() => /^waystones?$/i.test(item.value?.itemClass ?? '') && modLines.value.length > 0)
const hideMods = computed(() => foldMods.value && !modsShown.value)
/** Folded mods that are still ticked still count in the search, so the button says so. */
const hiddenTicked = computed(() => modLines.value.filter((s) => s.enabled && s.statId).length)

/**
 * The lines by type, in the order the game's own tooltip has them: what comes with the base first,
 * then the totals and the rolled modifiers they add up. Fractured, desecrated and crafted lines are
 * rolled modifiers too and keep their own small label.
 */
const GROUPS: { title: string; has: StatFilter['kind'][] }[] = [
  { title: 'Enchants', has: ['enchant'] },
  { title: 'Implicits', has: ['implicit'] },
  { title: 'Runes', has: ['rune'] },
  { title: 'Totals', has: ['pseudo'] },
  { title: 'Modifiers', has: ['explicit', 'fractured', 'desecrated', 'crafted'] }
]
const statGroups = computed(() =>
  GROUPS.filter((g) => !hideMods.value || g.has.includes('pseudo'))
    .map((g) => ({ title: g.title, stats: searchable.value.filter((s) => g.has.includes(s.kind)) }))
    .filter((g) => g.stats.length)
)

/** The socket count sits by the item level; the other numbers are rows of their own. */
const sockets = computed(() => filters.value?.equipment?.find((e) => e.id === 'rune_sockets') ?? null)
const equipmentRows = computed(() => filters.value?.equipment?.filter((e) => e.id !== 'rune_sockets') ?? [])

/** Gear can be searched as its exact base or as any item of its class; uniques name their base. */
const hasBaseChoice = computed(
  () =>
    !!view.value?.category &&
    ['Rare', 'Magic', 'Normal'].includes(item.value?.rarity ?? '') &&
    // Waystones are searched by category and tier; their "base" names the tier only.
    !/^waystones?$/i.test(item.value?.itemClass ?? '')
)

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
  clearTimeout(autoTimer)
  if (!filters.value || searching.value) return
  searchedWith.value = JSON.stringify(filters.value)
  void window.poeasy.priceCheck.search(JSON.parse(JSON.stringify(filters.value)))
}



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
/** The orb picture for divine, exalted and chaos prices. */
const iconFor = (c: string): string | null =>
  c === 'divine' || c === 'exalted' || c === 'chaos' ? (icons.value[c] ?? null) : null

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

/**
 * Ticking a mod or changing a number searches again by itself a moment later, so the listings
 * follow the filters without pressing Search. Quick changes in a row make one search, a search
 * already running is let finish first, and the trade site's own wait is respected.
 */
const AUTO_SEARCH_MS = 700
let autoTimer: ReturnType<typeof setTimeout> | undefined
const filtersJson = computed(() => (filters.value ? JSON.stringify(filters.value) : ''))
watch([filtersJson, searching, () => retry.value], () => {
  clearTimeout(autoTimer)
  if (!filters.value || !changed.value || searching.value || retry.value) return
  autoTimer = setTimeout(search, AUTO_SEARCH_MS)
})
onBeforeUnmount(() => clearTimeout(autoTimer))
const autoNote = 'Listings update by themselves a moment after you change a filter.'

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
          <span v-if="item.itemLevel" class="num">ilvl {{ item.itemLevel }}</span>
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
        <PriceTag :entry="view.ninja" :icons="icons" :small-currency="small" :quantity="1" named class="big" />
        <p class="note">Exchange price from poe.ninja, updated hourly. Change a filter for live listings.</p>
      </template>
      <template v-else-if="view.phase === 'searching' && !view.result">
        <div class="skeleton" />
        <p class="note">{{ retry ? `Waiting ${retry} s so the trade site does not lock you out…` : 'Searching the trade site…' }}</p>
      </template>
      <template v-else-if="view.result">
        <PriceTag
          v-if="typical"
          :entry="typical"
          :icons="icons"
          :small-currency="small"
          :confidence="view.result.total < 4 ? 'unsure' : 'sure'"
          named
          class="big"
        />
        <p class="note">
          <template v-if="view.result.listings.length">
            <template v-if="typical">Typical price, </template>
            <span class="num">{{ view.result.total.toLocaleString('en-US') }}</span> listed.
            <template v-if="!typical"> No typical price until poe.ninja's exchange rates load.</template>
            <template v-if="view.result.ignoredCheap">
              Skipped {{ view.result.ignoredCheap }} suspiciously cheap.
            </template>
            <template v-if="view.result.total < 4"> Few listings: a rough guide.</template>
            <template v-if="reusedAgo"> From your search {{ reusedAgo }}.</template>
          </template>
          <template v-else>No listings. Untick a few mods or lower the minimums.</template>
        </p>
      </template>
      <p v-if="view.error" class="error-text">
        {{ retry ? `The trade site limits searches. Carrying on in ${retry} s.` : view.error }}
      </p>
    </section>

    <section v-if="compare" class="impact" aria-live="polite">
      <p v-if="compare.status === 'no-build'" class="note">Choose your build on the Build page to see what this item changes.</p>
      <template v-else>
        <div class="impact-head">
          <p class="label">{{ impactTitle }}<template v-if="replacingName">, replacing {{ replacingName }}</template></p>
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
        <div v-if="compare.status === 'loading'" class="skeleton thin" />
        <p v-else-if="compare.status === 'error'" class="error-text">{{ compare.error }}</p>
        <template v-else-if="compare.result">
          <p v-if="!slots.length" class="note">This item has no slot it can go in for this build.</p>
          <template v-else-if="activeSlot">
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

    <section class="filters" aria-label="Search filters">
      <div class="toolbar">
        <div class="seg" role="radiogroup" aria-label="Which listings">
          <button
            role="radio"
            :aria-checked="filters.status === 'securable'"
            :class="{ on: filters.status === 'securable' }"
            title="Listings you can buy straight away"
            @click="filters.status = 'securable'"
          >
            Instant
          </button>
          <button
            role="radio"
            :aria-checked="filters.status === 'available'"
            :class="{ on: filters.status === 'available' }"
            title="Also listings bought by whispering the seller"
            @click="filters.status = 'available'"
          >
            In person
          </button>
        </div>
        <button
          class="corruption"
          :class="{ on: filters.corrupted === true }"
          :aria-pressed="filters.corrupted === true"
          :title="filters.corrupted === true ? 'Searching corrupted items only. Click for items that are not corrupted.' : 'Searching items that are not corrupted. Click for corrupted items only.'"
          @click="filters.corrupted = filters.corrupted !== true"
        >
          Corruption
        </button>
        <label v-if="item.itemLevel" class="inline-check ilvl" title="Only items of at least this item level">
          <input v-model="filters.useItemLevel" type="checkbox" />
          <span>Item level</span>
          <input
            class="field num small"
            inputmode="numeric"
            aria-label="Item level at least"
            :value="filters.itemLevelMin ?? ''"
            placeholder="any"
            @input="filters.itemLevelMin = numberOrNull(($event.target as HTMLInputElement).value); filters.useItemLevel = filters.itemLevelMin !== null"
          />
        </label>
        <label v-if="sockets" class="inline-check ilvl" title="Only items with at least this many sockets for runes">
          <input v-model="sockets.enabled" type="checkbox" />
          <span>Sockets</span>
          <input
            class="field num small"
            inputmode="numeric"
            aria-label="Sockets at least"
            :value="sockets.min ?? ''"
            placeholder="any"
            @input="sockets!.min = numberOrNull(($event.target as HTMLInputElement).value); sockets!.enabled = sockets!.min !== null"
          />
        </label>
        <label v-if="hasBaseChoice" class="inline-check base" :title="`Only ${view.baseType}, not any item of its class`">
          <input v-model="filters.useBaseType" type="checkbox" />
          <span class="base-name">Base: {{ view.baseType }}</span>
        </label>
      </div>

      <ul v-if="equipmentRows.length || searchable.length" class="mods">
        <li v-for="e in equipmentRows" :key="e.id" class="equip" :class="{ off: !e.enabled }">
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
        <template v-for="g in statGroups" :key="g.title">
          <li class="group">{{ g.title }}</li>
          <li
            v-for="s in g.stats"
            :key="s.key"
            :class="{ off: !s.enabled, pseudo: s.kind === 'pseudo' }"
            :title="s.kind === 'pseudo' ? 'Added up over every line, as the trade site counts it. Searched instead of the lines it adds up.' : undefined"
          >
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
        </template>
        <li v-if="foldMods" class="fold">
          <button
            type="button"
            class="eye"
            :aria-expanded="modsShown"
            :title="modsShown ? 'Hide the mods' : 'Show the mods'"
            @click="modsShown = !modsShown"
          >
            <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
              <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" fill="none" stroke="currentColor" stroke-width="1.8" />
              <circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.8" />
              <path v-if="!modsShown" d="M4 20 20 4" stroke="currentColor" stroke-width="1.8" />
            </svg>
            <span>
              {{ modLines.length }} {{ modLines.length === 1 ? 'mod' : 'mods' }}{{ modsShown ? '' : ' hidden' }}<template
                v-if="hideMods && hiddenTicked"
                >, {{ hiddenTicked }} ticked</template
              >
            </span>
          </button>
        </li>
      </ul>
      <details v-if="unsearchable.length && !hideMods" class="unsearchable">
        <summary>{{ unsearchable.length }} {{ unsearchable.length === 1 ? 'line' : 'lines' }} the trade site cannot search</summary>
        <ul>
          <li v-for="s in unsearchable" :key="s.key">
            {{ s.text }} <span v-if="s.kind !== 'explicit'" class="kind">{{ s.kind }}</span>
          </li>
        </ul>
      </details>
    </section>

    <section v-if="view.result?.listings.length" class="listings" aria-label="Cheapest listings">
      <table>
        <thead>
          <tr>
            <th scope="col" class="price-col">Price</th>
            <th scope="col">Listed</th>
            <th scope="col">Seller</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(l, i) in view.result.listings" :key="l.id" :class="{ ignored: i < view.result.ignoredCheap }">
            <td class="price-col">
              <span class="amount num">{{ l.amount }}</span>
              <img v-if="iconFor(l.currency)" class="cur-icon" :src="iconFor(l.currency)!" alt="" />
              <span class="cur">{{ cur(l.currency) }}</span>
            </td>
            <td class="age">{{ timeAgo(Date.parse(l.indexed)) }}</td>
            <td class="seller" :title="l.seller">{{ l.seller.replace(/#\d+$/, '') }}</td>
          </tr>
        </tbody>
      </table>
    </section>

    <footer class="foot">
      <button class="btn btn-primary search" :disabled="searching || !!retry" @click="search">
        {{ searching ? 'Searching…' : changed ? 'Search now' : 'Search again' }}
      </button>
      <button class="btn trade" title="Opens pathofexile.com/trade in your browser with these filters" @click="openOnTrade">
        Open on trade site
      </button>
      <span class="league" :title="autoNote">{{ view.league }}</span>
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
/* Compact on purpose: the price, the build change, the filters and the first listings fit the
   panel without scrolling; only the listings scroll when there are many mods. */
.panel {
  display: flex;
  flex-direction: column;
  height: 100vh;
  overflow: hidden;
  border: 1px solid var(--stone-line);
  font-size: var(--t-xs);
}
.head {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-2) var(--space-2) var(--space-3);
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
  overflow: hidden;
  font-size: var(--t-md);
  color: var(--rc);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sub {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--space-2);
  margin: 0;
  color: var(--bone-dim);
}
.corrupted {
  color: var(--bad);
}
.close {
  display: grid;
  flex: none;
  place-items: center;
  width: 26px;
  height: 26px;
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
/* Price and its note side by side. */
.verdict {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-1) var(--space-3);
  padding: var(--space-2) var(--space-3);
  border-bottom: 1px solid var(--stone-line);
}
.verdict p {
  margin: 0;
}
.verdict .note {
  flex: 1 1 160px;
}
.verdict .error-text {
  flex-basis: 100%;
}
.label {
  color: var(--bone-dim);
}
.big {
  height: 34px;
  padding: 0 12px 0 10px;
  border-left-width: 4px;
}
.big :deep(.amount) {
  font-size: 22px;
}
.big :deep(.orb) {
  width: 24px;
  height: 24px;
}
.note {
  color: var(--bone-dim);
  line-height: 1.35;
}
.skeleton {
  width: 110px;
  height: 34px;
  background: linear-gradient(90deg, var(--stone-1), var(--stone-2), var(--stone-1));
  background-size: 200% 100%;
  animation: shimmer 1.1s linear infinite;
}
@keyframes shimmer {
  to {
    background-position: -200% 0;
  }
}
@media (prefers-reduced-motion: reduce) {
  .skeleton {
    animation: none;
  }
}
.impact {
  display: grid;
  gap: var(--space-1);
  padding: var(--space-2) var(--space-3);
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
  height: 22px;
}
.skeleton.thin {
  width: 100%;
  height: 22px;
}
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1);
  margin: 0;
  padding: 0;
  list-style: none;
}
.chips li {
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
  padding: 1px 6px;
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
  color: var(--bone-dim);
}
.all-changes summary {
  color: var(--bone-dim);
  cursor: pointer;
}
.all-changes > :deep(.changes) {
  margin-top: var(--space-1);
}
.filters {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  border-bottom: 1px solid var(--stone-line);
}
.toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}
.seg {
  display: inline-flex;
  border: 1px solid var(--stone-line);
  border-radius: var(--r-control);
  overflow: hidden;
}
.seg button {
  height: 24px;
  padding: 0 var(--space-2);
  border: 0;
  background: none;
  color: var(--bone-dim);
  font-size: var(--t-xs);
  cursor: pointer;
}
.seg button.on {
  background: var(--stone-2);
  color: var(--bone);
  font-weight: 600;
}
/* Two states: corrupted items only (red, bold) or not corrupted (quiet grey). */
.corruption {
  height: 24px;
  padding: 0 var(--space-2);
  border: 1px solid var(--stone-line);
  border-radius: var(--r-control);
  background: none;
  color: var(--bone-dim);
  font-size: var(--t-xs);
  cursor: pointer;
}
.corruption:hover,
.corruption:focus-visible {
  border-color: var(--bone-dim);
  outline: none;
}
.corruption.on {
  border-color: color-mix(in srgb, var(--bad) 70%, transparent);
  background: color-mix(in srgb, var(--bad) 14%, transparent);
  color: var(--bad);
  font-weight: 700;
}
.inline-check,
.mod-check {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
  cursor: pointer;
}
input[type='checkbox'] {
  width: 14px;
  height: 14px;
  accent-color: var(--brass);
  flex: none;
}
.ilvl {
  gap: var(--space-1);
}
.base {
  min-width: 0;
  max-width: 100%;
}
.base-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.field.small {
  width: 52px;
  height: 24px;
  padding: 0 var(--space-1);
  font-size: var(--t-xs);
  text-align: right;
}
.mods {
  display: grid;
  margin: 0;
  padding: 0;
  list-style: none;
}
.mods li {
  display: grid;
  grid-template-columns: 1fr 52px 52px;
  align-items: center;
  gap: var(--space-1);
  padding: 2px 0;
  border-bottom: 1px solid rgb(51 68 75 / 0.45);
}
/* What kind of line follows: enchants, implicits, runes, totals, modifiers. */
.mods li.group {
  display: block;
  padding: var(--space-2) 0 1px;
  border-bottom: 1px solid var(--stone-line);
  color: var(--brass);
  font-weight: 600;
}
.mods li.group:first-child {
  padding-top: 0;
}
.stat-value {
  margin-left: 2px;
  color: var(--bone);
}
.mods li.off .mod-text {
  color: var(--bone-dim);
}
.mod-text {
  line-height: 1.25;
}
.kind {
  margin-left: 4px;
  color: var(--brass);
}
/* Totals the trade site adds up: set apart from the item's own lines. */
.mods li.pseudo .mod-text {
  font-weight: 600;
}
.mods li.fold {
  display: block;
  border-bottom: 0;
}
.eye {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 3px 6px;
  border: 0;
  border-radius: var(--r-control);
  background: none;
  color: var(--bone-dim);
  font: inherit;
  cursor: pointer;
}
.eye:hover,
.eye:focus-visible {
  color: var(--bone);
  background: rgb(255 255 255 / 0.04);
  outline: none;
}
.eye[aria-expanded='true'] {
  color: var(--brass);
}
.unsearchable {
  color: var(--bone-dim);
}
.unsearchable summary {
  cursor: pointer;
}
.unsearchable ul {
  margin: var(--space-1) 0 0;
  padding-left: var(--space-4);
}
/* The listings take the room that is left and scroll inside it. */
.listings {
  flex: 1 1 auto;
  min-height: 120px;
  overflow-y: auto;
  padding: 0 var(--space-3);
}
.listings table {
  width: 100%;
  border-collapse: collapse;
}
.listings th {
  position: sticky;
  top: 0;
  padding: var(--space-1) 0;
  background: var(--stone-0);
  color: var(--bone-dim);
  font-weight: 600;
  text-align: left;
}
.listings td {
  padding: 2px 0;
  border-bottom: 1px solid rgb(51 68 75 / 0.4);
  white-space: nowrap;
}
.listings tr.ignored td {
  opacity: 0.45;
  text-decoration: line-through;
}
.price-col {
  width: 132px;
}
td.price-col {
  display: flex;
  align-items: center;
  gap: 4px;
}
.amount {
  min-width: 34px;
  font-weight: 700;
  font-size: var(--t-sm);
  text-align: right;
}
.cur-icon {
  width: 16px;
  height: 16px;
}
.cur {
  color: var(--bone);
}
.age,
.seller {
  color: var(--bone-dim);
}
.seller {
  max-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}
.foot {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin-top: auto;
  padding: var(--space-2) var(--space-3);
  border-top: 1px solid var(--stone-line);
  background: var(--stone-1);
}
.search,
.trade {
  justify-content: center;
}
.search {
  flex: 1;
}
.league {
  overflow: hidden;
  max-width: 110px;
  color: var(--bone-dim);
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
