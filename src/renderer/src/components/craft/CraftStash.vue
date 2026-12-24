<script setup lang="ts">
import { computed, ref } from 'vue'
import { type Check, type CurrencyGroup, type CurrencyInfo, OMENS, type OmenId } from '@shared/craft'

/**
 * A stash tab of crafting items, like the game's currency tab: click one to pick it up (it follows
 * the mouse), then click the item. Omens are switched on here and used up by the next currency
 * they change.
 */
const props = defineProps<{
  currencies: CurrencyInfo[]
  held: string | null
  activeOmens: OmenId[]
  icon: (name: string) => string | null
  price: (name: string) => string
  check: (id: string) => Check
}>()
const emit = defineEmits<{ pick: [id: string]; toggleOmen: [id: OmenId] }>()

type Tab = CurrencyGroup | 'omens'
const TABS: { id: Tab; label: string }[] = [
  { id: 'currency', label: 'Currency' },
  { id: 'essence', label: 'Essences' },
  { id: 'expedition', label: 'Expedition' },
  { id: 'omens', label: 'Omens' },
  { id: 'abyss', label: 'Abyss' },
  { id: 'conquerors', label: 'Conquerors' }
]
const tab = ref<Tab>('currency')
const shown = computed(() => props.currencies.filter((c) => c.group === tab.value))
const omenIds = Object.keys(OMENS) as OmenId[]

/** What the info line under the grid describes. */
const hover = ref<{ name: string; does: string; price: string; reason?: string } | null>(null)
function showCurrency(c: CurrencyInfo): void {
  const ch = props.check(c.id)
  hover.value = { name: c.name, does: c.does, price: props.price(c.ninja), reason: ch.ok ? undefined : ch.reason }
}
function showOmen(o: OmenId): void {
  hover.value = { name: OMENS[o].name, does: OMENS[o].does, price: props.price(OMENS[o].name) }
}
const short = (name: string): string =>
  name
    .replace(/^Orb of /, '')
    .replace(/ Orb$/, '')
    .replace(/^Omen of (the )?/, '')
    .replace(/^Essence of (the )?/, '')
    .replace(/^The (.*) Alloy$/, '$1')
    .replace(/ Alloy$/, '')
const initials = (name: string): string =>
  short(name)
    .split(/\s+/)
    .map((w) => w[0])
    .join('')
    .slice(0, 3)
</script>

<template>
  <section class="stash" aria-label="Crafting stash">
    <div class="tabs" role="tablist">
      <button v-for="t in TABS" :key="t.id" role="tab" :aria-selected="tab === t.id" :class="{ on: tab === t.id }" @click="tab = t.id">
        {{ t.label }}
      </button>
    </div>
    <div class="grid" @pointerleave="hover = null">
      <template v-if="tab === 'omens'">
        <button
          v-for="o in omenIds"
          :key="o"
          class="slot omen"
          :class="{ active: activeOmens.includes(o) }"
          :aria-pressed="activeOmens.includes(o)"
          :aria-label="OMENS[o].name"
          @click="emit('toggleOmen', o)"
          @pointerenter="showOmen(o)"
          @focus="showOmen(o)"
        >
          <img v-if="icon(OMENS[o].name)" :src="icon(OMENS[o].name)!" alt="" />
          <span v-else class="ph">{{ initials(OMENS[o].name) }}</span>
          <span class="lbl">{{ short(OMENS[o].name) }}</span>
        </button>
      </template>
      <template v-else>
        <button
          v-for="c in shown"
          :key="c.id"
          class="slot"
          :class="{ held: held === c.id, no: !check(c.id).ok }"
          :aria-label="c.name"
          @click="emit('pick', c.id)"
          @pointerenter="showCurrency(c)"
          @focus="showCurrency(c)"
        >
          <img v-if="icon(c.ninja)" :src="icon(c.ninja)!" alt="" />
          <span v-else class="ph">{{ initials(c.name) }}</span>
          <span class="lbl">{{ short(c.name) }}</span>
        </button>
        <p v-if="!shown.length" class="muted small none">Nothing here works on this item class.</p>
      </template>
    </div>
    <div class="info" aria-live="polite">
      <template v-if="hover">
        <strong>{{ hover.name }}</strong>
        <span class="price num">{{ hover.price }}</span>
        <span class="does">{{ hover.does }}</span>
        <span v-if="hover.reason" class="reason">{{ hover.reason }}</span>
      </template>
      <span v-else class="muted">
        Click a currency to pick it up, then click the item. Hold <kbd>Shift</kbd> to keep it in hand; right click or
        <kbd>Esc</kbd> puts it back.
      </span>
    </div>
  </section>
</template>

<style scoped>
.stash {
  display: grid;
  border: 1px solid var(--stone-line);
  background: #121315;
}
.tabs {
  display: flex;
  flex-wrap: wrap;
  border-bottom: 1px solid var(--stone-line);
}
.tabs button {
  padding: var(--space-2) var(--space-3);
  border: 0;
  border-bottom: 2px solid transparent;
  background: none;
  color: var(--bone-dim);
  font-size: var(--t-sm);
  cursor: pointer;
}
.tabs button.on {
  border-bottom-color: var(--brass);
  color: var(--bone);
  font-weight: 600;
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(64px, 1fr));
  gap: 4px;
  min-height: 160px;
  padding: var(--space-3);
  align-content: start;
}
.slot {
  display: grid;
  justify-items: center;
  align-content: start;
  gap: 2px;
  min-height: 70px;
  padding: 4px 2px;
  border: 1px solid #2a2c30;
  border-radius: 3px;
  background: radial-gradient(circle at 50% 35%, #23252a, #15161a);
  color: var(--bone-dim);
  cursor: pointer;
}
.slot img {
  width: 40px;
  height: 40px;
  object-fit: contain;
}
.ph {
  display: grid;
  place-items: center;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  background: #2a1d1a;
  color: #d0796a;
  font-size: 12px;
  font-weight: 700;
}
.lbl {
  overflow: hidden;
  max-width: 100%;
  font-size: 10px;
  line-height: 1.15;
  text-overflow: ellipsis;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
}
.slot:hover,
.slot:focus-visible {
  border-color: var(--brass);
  color: var(--bone);
  outline: none;
}
.slot.held {
  border-color: var(--brass-hi);
  box-shadow: inset 0 0 0 1px var(--brass-hi);
  opacity: 0.5;
}
.slot.no img,
.slot.no .ph {
  filter: grayscale(0.85) brightness(0.7);
}
.slot.omen.active {
  border-color: #b07de0;
  background: radial-gradient(circle at 50% 35%, #3a2a52, #1a1424);
  box-shadow: 0 0 10px rgba(176, 125, 224, 0.45);
  color: var(--bone);
}
.none {
  grid-column: 1 / -1;
}
.info {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px var(--space-3);
  min-height: 58px;
  padding: var(--space-2) var(--space-3);
  border-top: 1px solid var(--stone-line);
  font-size: var(--t-xs);
}
.info strong {
  color: var(--bone);
  font-size: var(--t-sm);
}
.price {
  color: var(--divine);
}
.does {
  flex-basis: 100%;
  color: var(--bone-dim);
}
.reason {
  flex-basis: 100%;
  color: var(--warn);
}
.small {
  font-size: var(--t-xs);
}
kbd {
  padding: 0 4px;
  border: 1px solid var(--stone-line);
  border-radius: 3px;
  font-size: 10px;
}
</style>
