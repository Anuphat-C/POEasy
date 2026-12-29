<script setup lang="ts">
import { computed } from 'vue'
import { formatPrice } from '@shared/format'
import type { PriceEntry, PriceSummary } from '@shared/types'

/**
 * The tag POEasy pins next to items in the game. One look should give the price:
 * the orb icon names the currency, the number is the biggest thing on the tag.
 * Confidence: 'sure' is solid, 'unsure' is dimmed, 'unknown' shows a question mark.
 */
const props = withDefaults(
  defineProps<{
    entry: Pick<PriceEntry, 'divine' | 'exalted' | 'chaos'> | null
    icons: PriceSummary['currencyIcons']
    smallCurrency: 'exalted' | 'chaos'
    quantity?: number
    confidence?: 'sure' | 'unsure' | 'unknown'
    best?: boolean
    /** Smaller tags over the game: behind a row of text, or on a picture in a grid. */
    size?: 'row' | 'cell'
    /** Writes the currency's name after the number. */
    named?: boolean
  }>(),
  { quantity: 1, confidence: 'sure', best: false }
)

const price = computed(() => (props.entry ? formatPrice(props.entry, props.smallCurrency, props.quantity) : null))
const each = computed(() =>
  props.entry && props.quantity > 1 ? formatPrice(props.entry, props.smallCurrency, 1) : null
)
const shown = computed(() => (props.confidence === 'unknown' ? null : price.value))
const label = computed(() =>
  shown.value ? `${shown.value.amount} ${shown.value.currency}` : 'Price unknown'
)
</script>

<template>
  <span
    class="tag"
    :class="[`is-${confidence}`, { 'is-best': best }, size, shown ? `cur-${shown.currency}` : 'cur-none']"
    :aria-label="label"
  >
    <template v-if="shown">
      <img v-if="icons[shown.currency]" class="orb" :src="icons[shown.currency]!" alt="" />
      <span class="amount num">{{ shown.amount }}</span>
      <span v-if="named" class="unit">{{ shown.currency }}</span>
      <span v-if="each" class="each num">{{ each.amount }} each</span>
    </template>
    <span v-else class="amount">?</span>
  </span>
</template>

<style scoped>
.tag {
  --edge: var(--brass);
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px 0 8px;
  background: rgb(23 32 36 / 0.9);
  border: 1px solid var(--stone-line);
  border-left: 3px solid var(--edge);
  border-radius: 0 var(--r-control) var(--r-control) 0;
  white-space: nowrap;
  font-family: var(--font);
  color: var(--bone);
}
.cur-divine {
  --edge: var(--divine);
}
.cur-exalted {
  --edge: var(--exalted);
}
.cur-chaos {
  --edge: var(--chaos);
}
.cur-none {
  --edge: var(--stone-line);
}
.orb {
  width: 20px;
  height: 20px;
  object-fit: contain;
}
.amount {
  font-size: 18px;
  font-weight: 700;
  line-height: 1;
}
.unit {
  color: var(--edge);
  font-size: var(--t-sm);
  font-weight: 600;
}
.each {
  font-size: var(--t-xs);
  color: var(--bone-dim);
}
.row {
  gap: 5px;
  height: 24px;
  padding: 0 8px 0 6px;
}
.row .orb {
  width: 17px;
  height: 17px;
}
.row .amount {
  font-size: 15px;
}
.cell {
  gap: 2px;
  height: 16px;
  padding: 0 3px 0 2px;
  border-left-width: 2px;
}
.cell .orb {
  width: 11px;
  height: 11px;
}
.cell .amount {
  font-size: 11px;
}
.cell .each {
  display: none;
}
.is-unsure {
  opacity: 0.62;
}
/* Over a picture a see-through tag is hard to read; the ~ says it is approximate. */
.cell.is-unsure {
  opacity: 0.9;
}
.is-unsure .amount::before {
  content: '~';
  margin-right: 1px;
}
.is-unknown .amount {
  color: var(--bone-dim);
}
.is-best {
  border-color: var(--ok);
  border-left-color: var(--ok);
  box-shadow: 0 0 0 1px rgb(123 192 138 / 0.35);
}
</style>
