<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { TryChange, TryOnView, TryOption } from '@shared/pricecheck'
import type { PriceSummary } from '@shared/types'
import PriceTag from '../PriceTag.vue'

/**
 * Tries a rune or a catalyst on the item before buying it: the numbers, the build and the search
 * below all follow, and the cost is right here.
 */
const props = defineProps<{
  view: TryOnView
  /** Changes with every item, and with every change to it. */
  itemId: number
  icons: PriceSummary['currencyIcons']
  smallCurrency: 'exalted' | 'chaos'
}>()
const emit = defineEmits<{ change: [change: TryChange | null] }>()

const options = ref<TryOption[]>([])
const status = ref<'idle' | 'loading' | 'ready' | 'error'>('idle')
const error = ref('')
/** Which socket the list is open for; 0 for a catalyst. */
const picking = ref<number | null>(null)
const query = ref('')
const search = ref<HTMLInputElement | null>(null)
const QUALITIES = [5, 10, 15, 20, 30, 40, 50]
const quality = ref(20)

const rune = computed(() => props.view.kind === 'rune')
const sockets = computed<(string | null)[]>(() =>
  props.view.now?.kind === 'rune' ? props.view.now.sockets : Array.from({ length: props.view.sockets }, () => null)
)
const catalyst = computed(() => (props.view.now?.kind === 'catalyst' ? props.view.now : null))

// Another item: what was loaded was for the one before. A change to the same item keeps it.
watch(
  () => [props.itemId, props.view.now === null] as const,
  ([, untouched]) => {
    if (!untouched) return
    picking.value = null
    options.value = []
    status.value = 'idle'
    quality.value = 20
  }
)

async function open(socket: number): Promise<void> {
  if (picking.value === socket) {
    picking.value = null
    return
  }
  picking.value = socket
  query.value = ''
  if (status.value === 'idle' || status.value === 'error') {
    status.value = 'loading'
    const answer = await window.poeasy.priceCheck.tryOptions()
    status.value = answer.ok ? 'ready' : 'error'
    if (answer.ok) options.value = answer.result ?? []
    else error.value = answer.error
  }
  await nextTick()
  search.value?.focus()
}

const found = computed(() => {
  const words = query.value.toLowerCase().split(/\s+/).filter(Boolean)
  return options.value.filter((o) => {
    const text = `${o.name} ${o.lines.join(' ')}`.toLowerCase()
    return words.every((w) => text.includes(w))
  })
})

function pick(o: TryOption): void {
  if (!rune.value) emit('change', { kind: 'catalyst', name: o.name, quality: quality.value })
  else {
    const next = [...sockets.value]
    // The first pick goes in every socket, as most items are filled; each can be changed after.
    const first = next.every((n) => n === null)
    for (let i = 0; i < next.length; i++) if (i === picking.value || (first && !o.single)) next[i] = o.name
    // Only one of these fits in an item.
    if (o.single) next.forEach((n, i) => n === o.name && i !== picking.value && (next[i] = null))
    emit('change', { kind: 'rune', sockets: next })
  }
  picking.value = null
}
function empty(socket: number): void {
  const next = sockets.value.map((n, i) => (i === socket ? null : n))
  picking.value = null
  emit('change', next.some(Boolean) ? { kind: 'rune', sockets: next } : null)
}
function setQuality(value: number): void {
  quality.value = value
  if (catalyst.value) emit('change', { ...catalyst.value, quality: value })
}

const optionOf = (name: string | null): TryOption | undefined => options.value.find((o) => o.name === name)
/** What the runes cost together, or one catalyst; null when a price is missing. */
const cost = computed(() => {
  const names = rune.value ? sockets.value.filter((n): n is string => !!n) : catalyst.value ? [catalyst.value.name] : []
  const prices = names.map((n) => optionOf(n)?.price)
  if (!names.length || prices.some((p) => !p)) return null
  const sum = (c: 'divine' | 'exalted' | 'chaos'): number | null =>
    prices.some((p) => p![c] === null) ? null : prices.reduce((s, p) => s + p![c]!, 0)
  return { divine: sum('divine'), exalted: sum('exalted'), chaos: sum('chaos') }
})
</script>

<template>
  <section class="try" :aria-label="rune ? 'Try runes' : 'Try a catalyst'">
    <div class="line">
      <span class="label">{{ rune ? 'Try runes' : 'Try a catalyst' }}</span>
      <template v-if="rune">
        <span v-for="(name, i) in sockets" :key="i" class="slot" :class="{ filled: name, open: picking === i }">
          <button type="button" :aria-expanded="picking === i" :title="name ?? 'Pick what goes in this socket'" @click="open(i)">
            <img v-if="optionOf(name)?.image" :src="optionOf(name)!.image!" alt="" />
            {{ name ?? `Socket ${i + 1}` }}
          </button>
          <button v-if="name" type="button" class="clear" :aria-label="`Take ${name} out of socket ${i + 1}`" @click="empty(i)">×</button>
        </span>
      </template>
      <template v-else>
        <span class="slot" :class="{ filled: catalyst, open: picking === 0 }">
          <button type="button" :aria-expanded="picking === 0" @click="open(0)">
            <img v-if="optionOf(catalyst?.name ?? null)?.image" :src="optionOf(catalyst!.name)!.image!" alt="" />
            {{ catalyst?.name ?? 'Pick one' }}
          </button>
          <button v-if="catalyst" type="button" class="clear" aria-label="Take the catalyst off" @click="emit('change', null)">×</button>
        </span>
        <label class="quality">
          at
          <select :value="quality" aria-label="Quality from the catalyst" @change="setQuality(Number(($event.target as HTMLSelectElement).value))">
            <option v-for="q in QUALITIES" :key="q" :value="q">{{ q }}%</option>
          </select>
        </label>
      </template>
      <span v-if="cost" class="cost">
        <PriceTag :entry="cost" :icons="icons" :small-currency="smallCurrency" class="tag" />
        {{ rune ? 'for them' : 'each' }}
      </span>
    </div>
    <p v-if="view.now" class="note">
      {{ rune ? 'Everything below is for the item with these runes; any already in it are gone.' : 'Everything below is for the item with this quality.' }}
    </p>

    <div v-if="picking !== null" class="list">
      <p v-if="status === 'loading'" class="note">Reading what fits. The first time takes a few seconds.</p>
      <p v-else-if="status === 'error'" class="error-text">{{ error }}</p>
      <template v-else>
        <input
          ref="search"
          v-model="query"
          class="field"
          type="search"
          :placeholder="rune ? 'Search by name or effect' : 'Search by name or modifier'"
          aria-label="Search"
          @keydown.enter.stop="found.length && pick(found[0])"
          @keydown.esc.stop="picking = null"
        />
        <ul>
          <li v-for="o in found" :key="o.name">
            <button type="button" @click="pick(o)">
              <span class="icon"><img v-if="o.image" :src="o.image" alt="" loading="lazy" /></span>
              <span class="what">
                <b>{{ o.name }}</b>
                <span v-for="(l, i) in o.lines" :key="i">{{ rune ? l : `Strengthens ${l}` }}</span>
              </span>
              <PriceTag v-if="o.price" :entry="o.price" :icons="icons" :small-currency="smallCurrency" class="tag" />
            </button>
          </li>
        </ul>
        <p v-if="!found.length" class="note">{{ options.length ? 'Nothing matches that.' : rune ? 'No rune fits this item.' : 'No catalyst works on these modifiers.' }}</p>
      </template>
    </div>
  </section>
</template>

<style scoped>
.try {
  display: grid;
  gap: var(--space-1);
  padding: var(--space-2) var(--space-3);
  border-bottom: 1px solid var(--stone-line);
}
p,
ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
.line {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}
.label,
.note,
.quality,
.cost {
  color: var(--bone-dim);
}
.slot {
  display: inline-flex;
  align-items: stretch;
  max-width: 100%;
  height: 28px;
  border: 1px dashed var(--stone-line);
  border-radius: var(--r-control);
}
.slot.filled {
  border-style: solid;
  border-color: var(--brass);
  background: var(--stone-1);
}
.slot.open,
.slot:hover {
  background: var(--stone-2);
}
.slot button {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  padding: 0 var(--space-2);
  border: 0;
  border-radius: var(--r-control);
  background: none;
  color: var(--bone-dim);
  white-space: nowrap;
  cursor: pointer;
}
.slot.filled button {
  color: var(--bone);
}
.slot img {
  width: 18px;
  height: 18px;
  object-fit: contain;
}
.slot .clear {
  padding: 0 6px;
  border-left: 1px solid var(--stone-line);
  font-size: var(--t-md);
}
.quality select {
  height: 28px;
  border: 0;
  border-radius: var(--r-control);
  background: var(--stone-1);
  color: var(--bone);
}
.cost {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
}
.tag {
  height: 22px;
  padding: 0 6px 0 5px;
}
.tag :deep(.amount) {
  font-size: var(--t-sm);
}
.tag :deep(.orb) {
  width: 16px;
  height: 16px;
}
.list {
  display: grid;
  gap: var(--space-1);
}
.field {
  width: 100%;
  height: 30px;
}
.list ul {
  overflow-y: auto;
  max-height: 260px;
  border: 1px solid var(--stone-line);
  border-radius: var(--r-control);
}
.list li + li {
  border-top: 1px solid rgb(51 68 75 / 0.4);
}
.list li button {
  display: grid;
  grid-template-columns: 28px 1fr auto;
  align-items: center;
  gap: var(--space-2);
  width: 100%;
  padding: 5px var(--space-2);
  border: 0;
  background: none;
  text-align: left;
  cursor: pointer;
}
.list li button:hover,
.list li button:focus-visible {
  background: var(--stone-2);
}
.icon img {
  width: 28px;
  height: 28px;
  object-fit: contain;
}
.what {
  display: grid;
  color: var(--bone-dim);
  line-height: 1.25;
}
.what b {
  color: var(--bone);
  font-size: var(--t-sm);
  font-weight: 600;
}
</style>
