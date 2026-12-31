<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { type BuildSlotCompare, impactChips } from '@shared/build'
import { timeAgo } from '@shared/format'
import { type CheckFilters, type EquipmentFilter, LISTED_WITHIN, PRICED_IN, type PriceCheckView, type StatFilter, type TryChange } from '@shared/pricecheck'
import type { MarkedMod } from '@shared/tools'
import type { AppState } from '@shared/types'
import PriceTag from './components/PriceTag.vue'
import StatChanges from './components/StatChanges.vue'
import FilterChip from './components/check/FilterChip.vue'
import ModRow from './components/check/ModRow.vue'
import BulkOffers from './components/check/BulkOffers.vue'
import LookUp from './components/check/LookUp.vue'
import MapMods from './components/check/MapMods.vue'
import TryOn from './components/check/TryOn.vue'
import SellerCard from './components/check/SellerCard.vue'
import { LISTING_ORDERS, type ListingOrder, listingRows, percentText } from '@shared/listingOrder'
import UniquePicker from './components/check/UniquePicker.vue'
import { WARM_UP_VIEW } from './components/check/warmUp'

const view = ref<PriceCheckView | null>(null)
const app = ref<AppState | null>(null)
/** Local, editable copy of the filters; sent with each search. */
const filters = ref<CheckFilters | null>(null)
const searchedWith = ref('')
/** The filters as the item was opened, to go back to after unticking everything. */
const opened = ref<CheckFilters | null>(null)
/** Lines that do not decide the price are folded away until asked for. */
const moreShown = ref(false)

void window.poeasy.getState().then((s) => (app.value = s))
const offState = window.poeasy.onState((s) => (app.value = s))
const offView = window.poeasy.priceCheck.onView((v) => {
  // Everything sent from the main process is a copy, so the item is told by its number.
  const newItem = v.id !== view.value?.id
  view.value = v
  if (newItem) moreShown.value = false
  if (newItem || !filters.value) {
    filters.value = v.filters ? structuredClone(v.filters) : null
    opened.value = v.filters ? structuredClone(v.filters) : null
    // The filters as opened count as searched: only a change made here searches again.
    searchedWith.value = v.filters ? JSON.stringify(v.filters) : ''
  }
  if (v.phase === 'searching' && v.filters) searchedWith.value = JSON.stringify(v.filters)
})
function start(v: PriceCheckView): void {
  view.value = v
  filters.value = v.filters ? structuredClone(v.filters) : null
  opened.value = v.filters ? structuredClone(v.filters) : null
  searchedWith.value = v.filters ? JSON.stringify(v.filters) : ''
}
const WARM_UP_MS = 1000
void window.poeasy.priceCheck.get().then((v) => {
  if (view.value) return
  if (v.item) return start(v)
  // Nothing to show yet: draw a made-up item while hidden, so the first real one appears at once.
  start(WARM_UP_VIEW)
  setTimeout(() => {
    if (view.value?.item?.name === WARM_UP_VIEW.item!.name && view.value.league === '') start(v)
  }, WARM_UP_MS)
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
const isWaystone = computed(() => /^waystones?$/i.test(item.value?.itemClass ?? ''))

/**
 * Lines that do not tell this item's price: a unique's mods without a roll, runes (anyone can swap
 * them), mods on a waystone, and lines the trade site cannot search. Morior Invictus is priced by
 * what is in its sockets, so there runes stay in sight. Implicits and enchants always do.
 */
const countsSockets = computed(() => !!filters.value?.stats.some((s) => /per socket filled/i.test(s.text)))
function isMinor(s: StatFilter): boolean {
  if (s.kind === 'pseudo') return false
  if (isWaystone.value || !s.statId) return true
  if (s.kind === 'implicit' || s.kind === 'enchant') return false
  return !!s.fixed || (s.kind === 'rune' && !countsSockets.value)
}
const minorLines = computed(() => {
  const all = filters.value?.stats ?? []
  const minor = all.filter(isMinor).sort((a, b) => Number(b.kind === 'rune') - Number(a.kind === 'rune'))
  // Nothing else to pick from: show them straight away.
  return isWaystone.value || equipmentRows.value.length || minor.length < all.length ? minor : []
})
/** Folded lines that are still ticked still count in the search, so the button says so. */
const minorTicked = computed(() => minorLines.value.filter((s) => s.enabled && s.statId).length)

/** From top to bottom as the game lists them on the item, with the totals right above the mods. */
const GROUPS: { title: string; has: StatFilter['kind'][] }[] = [
  { title: 'Enchants', has: ['enchant'] },
  { title: 'Runes', has: ['rune'] },
  { title: 'Implicits', has: ['implicit'] },
  { title: 'Totals', has: ['pseudo'] },
  { title: 'Modifiers', has: ['explicit', 'fractured', 'desecrated', 'crafted'] }
]
const statGroups = computed(() => {
  const shown = (filters.value?.stats ?? []).filter((s) => !minorLines.value.includes(s))
  return GROUPS.map((g) => ({ title: g.title, stats: shown.filter((s) => g.has.includes(s.kind)) })).filter((g) => g.stats.length)
})

function hintFor(s: StatFilter): string | undefined {
  if (s.open) return 'Only items with at least this much room left to craft on.'
  if (s.kind === 'pseudo') return 'Added up over every line, as the trade site counts it. Searched instead of the lines it adds up.'
  if (s.repeats) return 'At least this many Legacies the belt has more than once, whichever they are.'
  if ((s.copies ?? 1) > 1) return `This belt has it ${s.copies} times. Enter ${s.copies} as the minimum to find only belts that do too.`
  return undefined
}

/** The trade site counts weapons and armour as if they had 20% quality already. */
const equipmentHint = (e: EquipmentFilter): string | undefined =>
  e.own === undefined
    ? undefined
    : `${e.own.toLocaleString('en-US')} now, with ${item.value?.quality ?? 0}% quality. The trade site counts every item as if it had 20%, so POEasy does too.`

/** The socket count is a button in the top row; the other numbers are lines of their own. */
const sockets = computed(() => filters.value?.equipment?.find((e) => e.id === 'rune_sockets') ?? null)
const equipmentRows = computed(() => filters.value?.equipment?.filter((e) => e.id !== 'rune_sockets') ?? [])

/** Everything with a tick box, for the "3 of 7" button. */
const tickable = computed(() => [...equipmentRows.value, ...(filters.value?.stats.filter((s) => s.statId) ?? [])])
const ticked = computed(() => tickable.value.filter((s) => s.enabled).length)
/** Unticks every line at once, or ticks again what was ticked when the item was opened. */
function toggleAll(): void {
  if (ticked.value) {
    for (const s of tickable.value) s.enabled = false
    return
  }
  const stats = new Set(opened.value?.stats.filter((s) => s.enabled).map((s) => s.key))
  const equip = new Set(opened.value?.equipment.filter((e) => e.enabled).map((e) => e.id))
  const none = !stats.size && !equip.size
  for (const s of filters.value?.stats ?? []) s.enabled = !!s.statId && (stats.has(s.key) || (none && !isMinor(s) && !s.open))
  for (const e of equipmentRows.value) e.enabled = equip.has(e.id)
}

/** Gear can be searched as its exact base or as any item of its class; uniques name their base. */
const hasBaseChoice = computed(
  () =>
    !!view.value?.category &&
    ['Rare', 'Magic', 'Normal'].includes(item.value?.rarity ?? '') &&
    // Waystones are searched by category and tier; their "base" names the tier only.
    !isWaystone.value
)
const CLASS_NAMES: Record<string, string> = { Foci: 'focus', Staves: 'staff', Quarterstaves: 'quarterstaff', Gloves: 'gloves', Boots: 'boots' }
const anyOfClass = computed(() => {
  const c = item.value?.itemClass ?? ''
  return `Any ${CLASS_NAMES[c] ?? c.toLowerCase().replace(/s$/, '')}`
})

/** poe.ninja's seven day change in words. */
const trend = computed(() => {
  const c = view.value?.ninja?.change7d
  if (c === null || c === undefined || Math.abs(c) < 1) return null
  return { up: c > 0, text: `${c > 0 ? 'up' : 'down'} ${Math.abs(Math.round(c))}% in 7 days` }
})
const showItemLevel = computed(() => !!item.value?.itemLevel && !!view.value?.result?.listings.some((l) => l.itemLevel))
/** The listing under the pointer (or reached with Tab), whose item is shown in full. */
const pointed = ref<{ id: string; top: number; bottom: number } | null>(null)
const pointedItem = computed(() => view.value?.result?.listings.find((l) => l.id === pointed.value?.id)?.item ?? null)
const hasSellerItems = computed(() => !!view.value?.result?.listings.some((l) => l.item))
let pointedRow: HTMLElement | null = null
function pointAt(id: string, e: Event): void {
  pointedRow = e.currentTarget as HTMLElement
  const { top, bottom } = pointedRow.getBoundingClientRect()
  pointed.value = { id, top, bottom }
}
/** The card stays beside its listing; Tab scrolls the next one into view by itself. */
function followRow(): void {
  if (!pointed.value || !pointedRow) return
  const { top, bottom } = pointedRow.getBoundingClientRect()
  pointed.value = { ...pointed.value, top, bottom }
}
watch(
  () => view.value?.result,
  () => (pointed.value = null)
)

/** What to change when nothing is listed, for the condition most likely to be in the way. */
const emptyAdvice = computed(() => {
  if (ticked.value) return 'No listings. Untick a few stats or lower the minimums.'
  if (filters.value?.unidentified) return 'Nobody lists it unidentified. Press Unidentified to see identified ones.'
  if (filters.value?.corrupted) return 'No corrupted ones listed. Press Corrupted to see the others.'
  return filters.value?.status === 'securable' ? 'No instant buyouts listed. Try In person.' : 'No listings.'
})
const choose = (name: string | null): Promise<void> => window.poeasy.priceCheck.choose(name)

const closePanel = (): Promise<void> => window.poeasy.priceCheck.close()
/**
 * Opens the search in the browser right away. After a search, the trade site's own result page;
 * otherwise a link with the filters on screen filled in, so nobody waits for the panel's search.
 */
function openOnTrade(): void {
  const result = view.value?.result
  // In the browser the player may be logged in, and then the whole search fits.
  if (result && !changed.value && !result.leftOut.length) void window.poeasy.priceCheck.openTrade(result.url)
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
function tryOn(change: TryChange | null): void {
  clearTimeout(autoTimer)
  if (filters.value) void window.poeasy.priceCheck.tryOn(change && JSON.parse(JSON.stringify(change)), JSON.parse(JSON.stringify(filters.value)))
}
/** Remembered for the next items too, unlike the other filters. */
function toggleOnePerSeller(): void {
  if (!filters.value) return
  filters.value.onePerSeller = !filters.value.onePerSeller
  void window.poeasy.setConfig({ onePerSeller: filters.value.onePerSeller })
}
/** The colour changes at once; saving it comes back with the app's state. */
function markMods(mapMods: MarkedMod[]): void {
  if (app.value) app.value = { ...app.value, config: { ...app.value.config, mapMods } }
  void window.poeasy.setConfig({ mapMods: JSON.parse(JSON.stringify(mapMods)) })
}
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

// ----- listings on the build -----
const order = ref<ListingOrder>('price')
const impacts = computed(() => (Object.values(view.value?.impacts?.by ?? {}).some((s) => s?.length) ? view.value!.impacts : null))
const rows = computed(() => {
  const r = view.value?.result
  return r ? listingRows(r.listings, r.ignoredCheap, impacts.value, activeSlot.value?.slot ?? null, order.value) : []
})
const pointedImpact = computed(() => rows.value.find((r) => r.listing.id === pointed.value?.id)?.impact ?? null)
const tone = (v: number | null): string => (v === null || Math.abs(v) < 0.05 ? '' : v > 0 ? 'rise' : 'fall')

const kindLabel: Record<string, string> = {
  desecrated: 'desecrated',
  fractured: 'fractured',
  crafted: 'crafted'
}
</script>

<template>
  <div v-if="view && item && filters" class="panel">
    <header class="head" :class="rarityClass">
      <img v-if="view.image" class="picture" :src="view.image" alt="" />
      <div class="names">
        <h1 class="title">{{ view.title }}</h1>
        <p class="sub">
          <span v-if="view.title !== view.baseType">{{ view.baseType }}</span>
          <span v-if="item.gemLevel" class="num">Level {{ item.gemLevel }}</span>
          <span v-if="!item.identified">Unidentified</span>
          <button v-if="view.choices.length && view.phase !== 'choose'" type="button" class="again" @click="choose(null)">Pick another unique</button>
          <span class="league">{{ view.league }}</span>
        </p>
      </div>
      <button class="close" aria-label="Close price check (Esc)" @click="closePanel">
        <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">
          <path d="M2 2l10 10M12 2L2 12" stroke="currentColor" stroke-width="1.6" fill="none" />
        </svg>
      </button>
    </header>

    <UniquePicker
      v-if="view.phase === 'choose'"
      :base-type="view.baseType"
      :item-class="view.item?.itemClass ?? ''"
      :choices="view.choices"
      :icons="icons"
      :small-currency="small"
      @choose="choose"
    />

    <template v-else>
      <section class="verdict" aria-live="polite">
        <template v-if="view.ninja && !view.result && view.phase === 'ready'">
          <PriceTag :entry="view.ninja" :icons="icons" :small-currency="small" :quantity="view.bulk?.size ?? 1" named class="big" />
          <p class="note">
            <template v-if="view.bulk && view.bulk.size > 1">Your stack of {{ view.bulk.size.toLocaleString('en-US') }}. </template>
            {{ view.bulk ? 'Average exchange price from poe.ninja, updated hourly.' : 'Exchange price from poe.ninja, updated hourly. Change a filter for live listings.' }}
            <span v-if="trend" :class="trend.up ? 'rise' : 'fall'">{{ trend.text }}</span>
          </p>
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
            <template v-else>{{ emptyAdvice }}</template>
          </p>
        </template>
        <p v-else-if="view.phase === 'ready' && !view.error" class="note">Tick the mods that matter. Listings appear a moment later.</p>
        <p v-if="view.ninja && (view.result || view.phase !== 'ready')" class="ninja">
          <span>poe.ninja</span>
          <PriceTag :entry="view.ninja" :icons="icons" :small-currency="small" class="small" />
          <span v-if="trend" :class="trend.up ? 'rise' : 'fall'">{{ trend.text }}</span>
        </p>
        <p v-if="view.result?.leftOut.length" class="left-out">
          Without logging in, the trade site takes short searches only. Not searched: {{ view.result.leftOut.join('; ') }}.
          <template v-if="filters && !filters.useBaseType && view.category">Searching one base only leaves room for two more mods.</template>
          The Trade site button opens the whole search, for when you are logged in there.
        </p>
        <p v-if="view.error" class="error-text">
          {{ retry ? `The trade site limits searches. Carrying on in ${retry} s.` : view.error }}
        </p>
      </section>

      <div class="body" @scroll.passive="followRow">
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

        <MapMods v-if="isWaystone && item.rarity !== 'Unique'" :item="item" :marks="app?.config.mapMods ?? []" @change="markMods" />
        <BulkOffers v-if="view.bulk" :bulk="view.bulk" :name="view.title" :price="view.ninja" :icons="icons" :small-currency="small" />
        <template v-else>
        <TryOn v-if="view.tryOn" :view="view.tryOn" :item-id="view.id" :icons="icons" :small-currency="small" @change="tryOn" />

        <section class="filters" aria-label="Search filters">
          <div class="chips-row">
            <FilterChip
              v-if="item.itemLevel"
              label="Item level"
              :on="filters.useItemLevel"
              :min="filters.itemLevelMin"
              hint="Only items of at least this item level"
              @toggle="filters.useItemLevel = !filters.useItemLevel"
              @update:min="(n) => { filters!.itemLevelMin = n; filters!.useItemLevel = n !== null }"
            />
            <FilterChip
              v-if="sockets"
              label="Sockets"
              :on="sockets.enabled"
              :min="sockets.min"
              hint="Only items with at least this many rune sockets"
              @toggle="sockets.enabled = !sockets.enabled"
              @update:min="(n) => { sockets!.min = n; sockets!.enabled = n !== null }"
            />
            <FilterChip
              v-if="hasBaseChoice"
              :label="filters.useBaseType ? view.baseType : anyOfClass"
              :on="filters.useBaseType"
              :hint="filters.useBaseType ? `Only ${view.baseType}. Press for any base of its class.` : `Any base of its class. Press for ${view.baseType} only.`"
              @toggle="filters.useBaseType = !filters.useBaseType"
            />
            <FilterChip
              :label="filters.corrupted ? 'Corrupted' : 'Not corrupted'"
              :on="filters.corrupted === true"
              danger
              :hint="filters.corrupted ? 'Searching corrupted items only. Press for items that are not corrupted.' : 'Searching items that are not corrupted. Press for corrupted items only.'"
              @toggle="filters.corrupted = filters.corrupted !== true"
            />
            <FilterChip
              v-if="filters.unidentified !== null"
              label="Unidentified"
              :on="filters.unidentified"
              hint="Only listings that are not identified either"
              @toggle="filters.unidentified = !filters.unidentified"
            />
            <FilterChip
              v-if="filters.quality"
              label="Quality"
              :on="filters.quality.on"
              :min="filters.quality.min"
              hint="Only items with at least this much quality"
              @toggle="filters.quality.on = !filters.quality.on"
              @update:min="(n) => { filters!.quality!.min = n; filters!.quality!.on = n !== null }"
            />
            <FilterChip
              v-if="filters.element"
              :label="`Only ${filters.element.type} damage`"
              :on="filters.element.on"
              hint="Leaves out weapons with added damage of the other elements"
              @toggle="filters.element.on = !filters.element.on"
            />
            <FilterChip
              v-if="item.mirrored"
              label="Mirrored"
              :on="!!filters.mirrored"
              :hint="filters.mirrored ? 'Searching mirrored items only. Press for both.' : 'Searching items whether mirrored or not. Press for mirrored ones only.'"
              @toggle="filters.mirrored = !filters.mirrored"
            />
            <FilterChip
              v-if="item.sanctified"
              label="Sanctified"
              :on="!!filters.sanctified"
              :hint="filters.sanctified ? 'Searching sanctified items only. Press for both.' : 'Searching items whether sanctified or not. Press for sanctified ones only.'"
              @toggle="filters.sanctified = !filters.sanctified"
            />
            <FilterChip
              v-if="tickable.length"
              :label="`${ticked} of ${tickable.length} stats`"
              :on="ticked > 0"
              :hint="ticked ? 'Press to untick every line below.' : 'Press to tick every line below.'"
              @toggle="toggleAll"
            />
          </div>

          <ul v-if="equipmentRows.length || statGroups.length" class="mods">
            <ModRow
              v-for="e in equipmentRows"
              :key="e.id"
              v-model:enabled="e.enabled"
              :text="`${e.label} ${e.value.toLocaleString('en-US')}`"
              :value="e.value"
              :min="e.min"
              :max="e.max"
              :tag="e.own === undefined ? undefined : 'at 20% quality'"
              :hint="equipmentHint(e)"
              strong
              @update:min="(n) => { e.min = n; e.enabled = true }"
              @update:max="(n) => { e.max = n; e.enabled = true }"
            />
            <template v-for="g in statGroups" :key="g.title">
              <li v-if="statGroups.length > 1 || equipmentRows.length" class="group">{{ g.title }}</li>
              <ModRow
                v-for="s in g.stats"
                :key="s.key"
                v-model:enabled="s.enabled"
                :text="s.text"
                :value="s.value"
                :min="s.min"
                :max="s.max"
                :bounds="s.bounds"
                :no-max="!!s.repeats"
                :tier="s.tier"
                :tag="kindLabel[s.kind]"
                :strong="s.kind === 'pseudo'"
                :hint="hintFor(s)"
                @update:min="(n) => { s.min = n; s.enabled = true }"
                @update:max="(n) => { s.max = n; s.enabled = true }"
              />
            </template>
          </ul>

          <button v-if="minorLines.length" type="button" class="more" :aria-expanded="moreShown" @click="moreShown = !moreShown">
            <svg viewBox="0 0 12 12" width="10" height="10" aria-hidden="true">
              <path d="M2 4l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" />
            </svg>
            {{ moreShown ? 'Hide' : 'Show' }} {{ minorLines.length }}
            {{ isWaystone ? (minorLines.length === 1 ? 'mod' : 'mods') : minorLines.length === 1 ? 'line that rarely matters' : 'lines that rarely matter'
            }}<template v-if="!moreShown && minorTicked">, {{ minorTicked }} ticked</template>
          </button>
          <ul v-if="moreShown" class="mods">
            <template v-for="s in minorLines" :key="s.key">
              <ModRow
                v-if="s.statId"
                v-model:enabled="s.enabled"
                :text="s.text"
                :value="s.value"
                :min="s.min"
                :max="s.max"
                :bounds="s.bounds"
                :tier="s.tier"
                :tag="kindLabel[s.kind] ?? (s.kind === 'explicit' ? undefined : s.kind)"
                @update:min="(n) => { s.min = n; s.enabled = true }"
                @update:max="(n) => { s.max = n; s.enabled = true }"
              />
              <li v-else class="unsearchable" title="The trade site has no search for this line">{{ s.text }}</li>
            </template>
          </ul>
        </section>

        <div class="actions">
          <button class="btn btn-primary" :title="autoNote" :disabled="searching || !!retry" @click="search">
            {{ searching ? 'Searching…' : 'Search' }}
          </button>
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
          <button class="btn trade" title="Opens pathofexile.com/trade in your browser with these filters" @click="openOnTrade">Trade site</button>
        </div>

        <div class="which" role="group" aria-label="Which listings to show">
          <label :class="{ on: filters.listedWithin }">
            <span>Listed</span>
            <select :value="filters.listedWithin ?? ''" @change="filters.listedWithin = ($event.target as HTMLSelectElement).value || null">
              <option value="">any time</option>
              <option v-for="[id, name] in LISTED_WITHIN" :key="id" :value="id">within {{ name }}</option>
            </select>
          </label>
          <label :class="{ on: filters.pricedIn }">
            <span>Priced in</span>
            <select :value="filters.pricedIn ?? ''" @change="filters.pricedIn = ($event.target as HTMLSelectElement).value || null">
              <option value="">any currency</option>
              <option v-for="[id, name] in PRICED_IN" :key="id" :value="id">{{ name }}</option>
            </select>
          </label>
          <FilterChip
            label="One per seller"
            :on="!!filters.onePerSeller"
            hint="Only the cheapest listing of each seller. Stays as you leave it."
            @toggle="toggleOnePerSeller"
          />
        </div>

        <section v-if="view.result?.listings.length" class="listings" aria-label="Cheapest listings">
          <div v-if="impacts" class="order">
            <span id="order-label">Sort by</span>
            <div class="seg" role="radiogroup" aria-labelledby="order-label">
              <button v-for="[id, name, hint] in LISTING_ORDERS" :key="id" role="radio" :aria-checked="order === id" :class="{ on: order === id }" :title="hint" @click="order = id">
                {{ name }}
              </button>
            </div>
          </div>
          <table @mouseleave="pointed = null">
            <thead>
              <tr>
                <th scope="col" class="price-col">Price</th>
                <template v-if="impacts">
                  <th scope="col" class="gain">DPS</th>
                  <th scope="col" class="gain">Eff. HP</th>
                </template>
                <th v-else-if="showItemLevel" scope="col" class="ilvl">Item level</th>
                <th scope="col">Listed</th>
                <th scope="col">Seller</th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="{ listing: l, ignored, impact } in rows"
                :key="l.id"
                :class="{ ignored, pointed: l.item && pointed?.id === l.id }"
                :tabindex="l.item ? 0 : undefined"
                @mouseenter="pointAt(l.id, $event)"
                @focus="pointAt(l.id, $event)"
                @blur="pointed = null"
              >
                <td class="price-col">
                  <span class="amount num">{{ l.amount }}</span>
                  <img v-if="iconFor(l.currency)" class="cur-icon" :src="iconFor(l.currency)!" alt="" />
                  <span class="cur">{{ cur(l.currency) }}</span>
                </td>
                <template v-if="impacts">
                  <td class="gain num" :class="tone(impact?.dps ?? null)">{{ impact ? percentText(impact.dps) : '' }}</td>
                  <td class="gain num" :class="tone(impact?.ehp ?? null)">{{ impact ? percentText(impact.ehp) : '' }}</td>
                </template>
                <td v-else-if="showItemLevel" class="ilvl num">{{ l.itemLevel }}</td>
                <td class="age">{{ timeAgo(Date.parse(l.indexed)) }}</td>
                <td class="seller" :title="l.seller">{{ l.seller.replace(/#\d+$/, '') }}</td>
              </tr>
            </tbody>
          </table>
          <p v-if="hasSellerItems" class="note tip">
            Point at a listing to see the item as in the game, with yours at the edge.
            <template v-if="impacts"> DPS and effective HP are what it changes in {{ compare?.buildName ?? 'your build' }}, against what you wear now.</template>
          </p>
          <SellerCard v-if="pointed && pointedItem" :item="pointedItem" :impact="pointedImpact" :filters="filters" :row="pointed" :judged="!isWaystone" />
        </section>
        </template>
      </div>
      <LookUp :item="item" :base-type="view.baseType" />
    </template>
  </div>
</template>

<style>
body {
  background: var(--stone-0);
  overflow-x: hidden;
}
</style>

<style scoped>
/* The name and the price stay put; the build change, the filters and the listings scroll as one. */
.panel {
  display: flex;
  flex-direction: column;
  height: 100vh;
  overflow: hidden;
  border: 1px solid var(--stone-line);
  font-size: var(--t-xs);
}
.body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
}
.head {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-2) var(--space-2) var(--space-3);
  border-top: 3px solid var(--rc);
  background: var(--stone-1);
}
.r-normal { --rc: var(--r-normal); }
.r-magic { --rc: var(--r-magic); }
.r-rare { --rc: var(--r-rare); }
.r-unique { --rc: var(--r-unique); }
.r-gem { --rc: var(--r-gem); }
.r-currency,
.r-other { --rc: var(--r-currency); }
.picture {
  flex: none;
  width: 40px;
  height: 40px;
  object-fit: contain;
}
.names {
  flex: 1;
  min-width: 0;
}
.title {
  overflow: hidden;
  font-size: 18px;
  color: var(--rc);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sub {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--space-3);
  margin: 0;
  color: var(--bone-dim);
}
.league {
  margin-left: auto;
}
.again {
  padding: 0;
  border: 0;
  background: none;
  color: var(--brass-hi);
  text-decoration: underline;
  text-underline-offset: 3px;
  cursor: pointer;
}
.close {
  display: grid;
  flex: none;
  align-self: start;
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
/* Price and its note side by side. */
.verdict {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px var(--space-3);
  padding: var(--space-2) var(--space-3);
  border-bottom: 1px solid var(--stone-line);
}
.verdict p {
  margin: 0;
}
.verdict .note {
  flex: 1 1 160px;
}
.left-out {
  flex-basis: 100%;
  color: var(--brass-hi);
  line-height: 1.35;
}
.verdict .error-text {
  flex-basis: 100%;
}
.ninja {
  display: flex;
  flex-basis: 100%;
  align-items: center;
  gap: var(--space-2);
  color: var(--bone-dim);
}
.rise {
  color: var(--ok);
}
.fall {
  color: var(--bad);
}
.small {
  height: 20px;
  padding: 0 6px 0 4px;
}
.small :deep(.amount) {
  font-size: var(--t-sm);
}
.small :deep(.orb) {
  width: 14px;
  height: 14px;
}
.label {
  color: var(--bone-dim);
}
.big {
  height: 36px;
  padding: 0 12px 0 10px;
  border-left-width: 4px;
}
.big :deep(.amount) {
  font-size: 24px;
}
.big :deep(.orb) {
  width: 26px;
  height: 26px;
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
.chips-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: var(--space-3) var(--space-3) var(--space-2);
}
.mods {
  margin: 0;
  padding: 0;
  list-style: none;
}
.mods > * + * {
  border-top: 1px solid rgb(51 68 75 / 0.4);
}
.group {
  padding: var(--space-2) var(--space-3) 2px;
  color: var(--bone-dim);
}
.unsearchable {
  padding: 5px var(--space-3) 5px 36px;
  color: var(--bone-dim);
  font-size: var(--t-sm);
  line-height: 1.25;
}
.more {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  width: 100%;
  padding: 6px var(--space-3) 6px 15px;
  border: 0;
  border-top: 1px solid rgb(51 68 75 / 0.4);
  background: none;
  color: var(--bone-dim);
  text-align: left;
  cursor: pointer;
}
.more:hover {
  color: var(--bone);
}
.more[aria-expanded='true'] svg {
  transform: rotate(180deg);
}
/* Stays in reach while a long list of mods or listings scrolls by. */
.actions {
  position: sticky;
  z-index: 1;
  top: 0;
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  border-block: 1px solid var(--stone-line);
  background: var(--stone-0);
}
.actions .btn {
  justify-content: center;
  height: 30px;
}
.actions .btn-primary {
  min-width: 96px;
}
.trade {
  margin-left: auto;
}
.which {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding: var(--space-2) var(--space-3) 0;
}
.which label {
  display: inline-flex;
  align-items: center;
  height: 28px;
  padding-left: var(--space-2);
  border: 1px solid transparent;
  border-radius: var(--r-control);
  background: var(--stone-1);
  color: var(--bone-dim);
}
.which label:hover {
  background: var(--stone-2);
}
.which label.on {
  border-color: var(--brass);
  color: var(--bone);
}
.which select {
  height: 100%;
  padding: 0 4px;
  border: 0;
  border-radius: var(--r-control);
  background: none;
  color: var(--bone);
  cursor: pointer;
}
.which option {
  background: var(--stone-1);
}
.seg {
  display: inline-flex;
  border: 1px solid var(--stone-line);
  border-radius: var(--r-control);
  overflow: hidden;
}
.seg button {
  height: 28px;
  padding: 0 var(--space-2);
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
.slots button {
  height: 22px;
}
.listings {
  padding: 0 var(--space-3) var(--space-3);
}
.listings table {
  width: 100%;
  border-collapse: collapse;
}
.listings th {
  padding: var(--space-1) 0;
  color: var(--bone-dim);
  font-weight: 600;
  text-align: left;
}
.listings td {
  padding: 3px 0;
  border-bottom: 1px solid rgb(51 68 75 / 0.4);
  white-space: nowrap;
}
.listings tr.pointed td {
  background: var(--stone-2);
}
.order {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding-top: var(--space-2);
  color: var(--bone-dim);
}
.order .seg button {
  height: 24px;
}
.gain {
  width: 58px;
}
td.gain {
  font-weight: 600;
}
.tip {
  margin: var(--space-2) 0 0;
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
.ilvl {
  width: 64px;
}
</style>
