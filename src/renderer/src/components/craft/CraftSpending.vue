<script setup lang="ts">
import { ref } from 'vue'

/** What the craft has cost so far, at poe.ninja prices, always in view under the item. */
defineProps<{
  rows: { name: string; count: number; each: number | null; icon: string | null }[]
  total: number
  /** Uses of things poe.ninja has no price for. */
  unpriced: number
  money: (divine: number) => string
}>()
const open = ref(false)
</script>

<template>
  <section class="spending" aria-label="Total spending">
    <div class="line">
      <span class="muted">Total spending</span>
      <strong class="num">{{ rows.length ? money(total) : 'Nothing yet' }}</strong>
      <button v-if="rows.length" class="btn" :aria-expanded="open" @click="open = !open">{{ open ? 'Hide details' : 'View details' }}</button>
    </div>
    <table v-if="open && rows.length">
      <thead>
        <tr><th>Item</th><th>Price</th><th>Used</th><th>Total</th></tr>
      </thead>
      <tbody>
        <tr v-for="r in rows" :key="r.name">
          <td><span class="name"><img v-if="r.icon" :src="r.icon" alt="" />{{ r.name }}</span></td>
          <td class="num">{{ r.each == null ? 'No price' : money(r.each) }}</td>
          <td class="num">{{ r.count }}</td>
          <td class="num">{{ r.each == null ? '–' : money(r.each * r.count) }}</td>
        </tr>
      </tbody>
    </table>
    <p v-if="unpriced" class="muted">{{ unpriced }} {{ unpriced === 1 ? 'use has' : 'uses have' }} no poe.ninja price and {{ unpriced === 1 ? 'is' : 'are' }} not counted.</p>
  </section>
</template>

<style scoped>
.spending {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--stone-line);
  background: var(--stone-1);
}
.line {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  min-height: 28px;
}
.line strong {
  flex: 1;
  color: var(--divine);
  font-size: var(--t-md);
}
.btn {
  height: 28px;
  padding: 0 var(--space-3);
  font-size: var(--t-xs);
}
table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--t-xs);
}
th {
  color: var(--bone-dim);
  font-weight: 500;
  text-align: right;
}
th:first-child {
  text-align: left;
}
td,
th {
  padding: 3px 0 3px var(--space-2);
  border-top: 1px solid color-mix(in srgb, var(--stone-line) 60%, transparent);
}
td:first-child,
th:first-child {
  padding-left: 0;
}
td + td {
  text-align: right;
  white-space: nowrap;
}
.name {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
}
img {
  width: 22px;
  height: 22px;
  object-fit: contain;
}
p {
  margin: 0;
  font-size: var(--t-xs);
}
</style>
