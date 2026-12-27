<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue'
import { timeAgo } from '@shared/format'
import type { BulkView, NinjaPrice } from '@shared/pricecheck'
import type { PriceSummary } from '@shared/types'
import PriceTag from '../PriceTag.vue'

/** What a stackable item trades for: a full stack, how much changes hands, and who sells it now. */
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
const each = (v: number): string => (v >= 100 ? Math.round(v) : Number(v.toPrecision(3))).toLocaleString('en-US')
const icon = (c: string): string | null => (c === 'divine' || c === 'exalted' || c === 'chaos' ? props.icons[c] : null)
const refresh = (): Promise<void> => window.poeasy.priceCheck.searchBulk()
const openSite = (): void => {
  if (props.bulk.url) void window.poeasy.priceCheck.openTrade(props.bulk.url)
}
const onKey = (e: KeyboardEvent): void => {
  if (e.key === 'Enter' && props.bulk.status === 'error') void refresh()
}
onMounted(() => window.addEventListener('keydown', onKey))
onBeforeUnmount(() => window.removeEventListener('keydown', onKey))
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

    <p v-if="bulk.status === 'none'" class="note">The trade site's exchange does not list this.</p>
    <template v-else>
      <div class="head">
        <h2>Selling now</h2>
        <button type="button" class="btn" title="Opens the exchange page of pathofexile.com/trade in your browser" @click="openSite">Trade site</button>
      </div>
      <p v-if="bulk.status === 'loading'" class="note" role="status">Asking the trade site…</p>
      <p v-else-if="bulk.status === 'error'" class="error-text">
        {{ bulk.error }} <button type="button" class="again" @click="refresh">Try again</button>
      </p>
      <p v-else-if="!bulk.offers.length" class="note">Nobody online sells {{ name }} right now.</p>
      <table v-else>
        <thead>
          <tr>
            <th scope="col">Each</th>
            <th scope="col">Trade</th>
            <th scope="col" class="n">In stock</th>
            <th scope="col">Listed</th>
            <th scope="col">Seller</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="o in bulk.offers" :key="o.id" :class="{ bait: o.bait }">
            <td>
              <span class="money"
                ><b class="num">{{ each(o.pay / o.get) }}</b> <img v-if="icon(o.currency)" :src="icon(o.currency)!" :alt="o.currency" /><template v-else>{{ o.currency }}</template></span
              >
            </td>
            <td class="num dim">{{ o.pay }} for {{ o.get }}</td>
            <td class="num n">{{ o.stock.toLocaleString('en-US') }}</td>
            <td class="dim">{{ o.indexed ? timeAgo(Date.parse(o.indexed)) : '' }}</td>
            <td class="dim seller" :title="o.seller">{{ o.seller.replace(/#\d+$/, '') }}</td>
          </tr>
        </tbody>
      </table>
      <p v-if="bulk.offers.some((o) => o.bait)" class="note">Faded offers are under half the average price. Those sellers rarely answer.</p>
      <p v-if="bulk.status === 'done' && bulk.total > bulk.offers.length" class="note">{{ bulk.offers.length }} of {{ bulk.total }} offers, cheapest first.</p>
    </template>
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
.note,
.dim {
  color: var(--bone-dim);
}
.head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: var(--space-2);
  border-top: 1px solid var(--stone-line);
}
.head h2 {
  font-size: var(--t-md);
}
.head .btn {
  height: 30px;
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
table {
  width: 100%;
  border-collapse: collapse;
}
th {
  padding: var(--space-1) 0;
  color: var(--bone-dim);
  font-weight: 600;
  text-align: left;
}
td {
  padding: 3px 0;
  border-bottom: 1px solid rgb(51 68 75 / 0.4);
  white-space: nowrap;
}
.bait {
  opacity: 0.45;
}
.n {
  padding-right: var(--space-4);
  text-align: right;
}
.money {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: var(--t-sm);
}
.money img {
  width: 16px;
  height: 16px;
}
.seller {
  max-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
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
