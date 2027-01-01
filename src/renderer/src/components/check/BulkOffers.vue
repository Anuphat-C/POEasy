<script setup lang="ts">
import { computed } from 'vue'
import type { BulkView, NinjaPrice } from '@shared/pricecheck'
import type { PriceSummary } from '@shared/types'
import PriceTag from '../PriceTag.vue'

/** What a stackable item trades for: a full stack, how much changes hands, and where to see who sells it. */
const props = defineProps<{
  bulk: BulkView
  name: string
  price: NinjaPrice | null
  icons: PriceSummary['currencyIcons']
  smallCurrency: 'exalted' | 'chaos'
}>()

const count = (n: number): string => (n >= 10 ? Math.round(Number(n.toPrecision(2))) : Math.round(n * 10) / 10).toLocaleString('en-US')
const perHour = computed(() => {
  const n = props.bulk.perHour
  if (n === null) return null
  return n >= 1 ? `About ${count(n)} traded an hour` : 'Less than one traded an hour'
})
/** Fewer trades than this and the average price is a rough guide. */
const thin = computed(() => props.bulk.perHour !== null && props.bulk.perHour < 5)
const openSite = (): void => {
  if (props.bulk.url) void window.poeasy.priceCheck.openTrade(props.bulk.url)
}
</script>

<template>
  <section class="bulk" aria-label="Exchange">
    <dl>
      <div v-if="bulk.full && bulk.full !== bulk.size && price">
        <dt>Full stack of {{ bulk.full.toLocaleString('en-US') }}</dt>
        <dd><PriceTag :entry="price" :icons="icons" :small-currency="smallCurrency" :quantity="bulk.full" class="tag" /></dd>
      </div>
      <div v-if="perHour">
        <dt>{{ perHour }}</dt>
        <dd v-if="thin" class="thin">Few trades: the price is a rough guide</dd>
      </div>
    </dl>

    <p v-if="!bulk.url" class="note">The trade site's exchange does not list this.</p>
    <div v-else class="head">
      <p class="note">Who sells it now: the trade site shows this only when you are logged in there.</p>
      <button type="button" class="btn" title="Opens the exchange page of pathofexile.com/trade in your browser" @click="openSite">Trade site</button>
    </div>
  </section>
</template>

<style scoped>
.bulk {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-3);
}
dl,
dd,
p {
  margin: 0;
}
dl {
  display: grid;
  gap: var(--space-1);
}
dl > div {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  min-height: 24px;
}
dt {
  font-size: var(--t-sm);
}
.thin {
  color: var(--warn);
}
.note {
  color: var(--bone-dim);
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding-top: var(--space-2);
  border-top: 1px solid var(--stone-line);
}
.head .btn {
  flex: none;
  height: 30px;
}
.tag {
  height: 22px;
}
.tag :deep(.amount) {
  font-size: var(--t-sm);
}
.tag :deep(.orb) {
  width: 16px;
  height: 16px;
}
</style>
