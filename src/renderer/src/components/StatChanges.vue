<script setup lang="ts">
import { computed } from 'vue'
import { type BuildStatRow, formatStatValue } from '@shared/build'

/**
 * Every stat that moves, with its value before and after. Gains are green, losses red, judged
 * the way Path of Building judges them (a lower cost is a gain).
 */
const props = withDefaults(
  defineProps<{
    rows: BuildStatRow[]
    compact?: boolean
    /** Column names for the two values, e.g. "Without" / "With". */
    beforeLabel?: string
    afterLabel?: string
    /** Hide the "N better / N worse" tally, for tables that only list what something adds. */
    tally?: boolean
    /** Plain grey rows, for what the worn gear gives; green and red are kept for comparisons. */
    neutral?: boolean
  }>(),
  { beforeLabel: 'Before', afterLabel: 'After', tally: true }
)

const groups = computed(() => {
  const minion = props.rows.filter((r) => r.group === 'minion')
  const player = props.rows.filter((r) => r.group !== 'minion')
  return [
    ...(minion.length ? [{ id: 'minion', title: 'Minion', rows: minion }] : []),
    ...(player.length ? [{ id: 'player', title: minion.length ? 'Character' : '', rows: player }] : [])
  ]
})
const gains = computed(() => props.rows.filter((r) => r.better).length)
const losses = computed(() => props.rows.length - gains.value)

function change(r: BuildStatRow): string {
  const d = formatStatValue(r.diff, r.fmt, true)
  return r.percent !== undefined && Math.abs(r.percent) >= 0.05 && Number.isFinite(r.percent)
    ? `${d} (${r.percent > 0 ? '+' : '−'}${Math.abs(r.percent).toFixed(1)}%)`
    : d
}
</script>

<template>
  <div class="changes" :class="{ compact, neutral }">
    <p v-if="tally" class="tally">
      <span class="up">{{ gains }} better</span>
      <span class="down">{{ losses }} worse</span>
    </p>
    <table v-for="g in groups" :key="g.id">
      <caption v-if="g.title">{{ g.title }}</caption>
      <thead>
        <tr>
          <th scope="col">Stat</th>
          <th scope="col" class="n">{{ beforeLabel }}</th>
          <th scope="col" class="n">{{ afterLabel }}</th>
          <th scope="col" class="n">Change</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="r in g.rows" :key="r.group + r.stat + r.label" :class="r.better ? 'up' : 'down'">
          <th scope="row">{{ r.label }}</th>
          <td class="n num">{{ formatStatValue(r.before, r.fmt) }}</td>
          <td class="n num">{{ formatStatValue(r.after, r.fmt) }}</td>
          <td class="n num diff">{{ change(r) }}</td>
        </tr>
      </tbody>
    </table>
  </div>
</template>

<style scoped>
.changes {
  display: grid;
  gap: var(--space-2);
}
.tally {
  display: flex;
  gap: var(--space-3);
  margin: 0;
  font-size: var(--t-xs);
  font-weight: 600;
}
.tally .up {
  color: var(--ok);
}
.tally .down {
  color: var(--bad);
}
table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--t-sm);
}
caption {
  padding: var(--space-1) 0;
  text-align: left;
  color: var(--bone-dim);
  font-weight: 600;
}
thead th {
  padding: 0 var(--space-2) var(--space-1);
  border-bottom: 1px solid var(--stone-line);
  color: var(--bone-dim);
  font-size: var(--t-xs);
  font-weight: 500;
  text-align: left;
}
tbody th {
  padding: 3px var(--space-2);
  text-align: left;
  font-weight: 500;
  color: var(--bone);
}
td {
  padding: 3px var(--space-2);
  color: var(--bone-dim);
  white-space: nowrap;
}
tbody tr {
  border-bottom: 1px solid color-mix(in srgb, var(--stone-line) 55%, transparent);
}
tbody tr:last-child {
  border-bottom: 0;
}
.n {
  text-align: right;
}
.diff {
  font-weight: 600;
}
tr.up .diff {
  color: var(--ok);
}
tr.down .diff {
  color: var(--bad);
}
tr.up th::before,
tr.down th::before {
  display: inline-block;
  width: 3px;
  height: 0.9em;
  margin-right: var(--space-2);
  vertical-align: -1px;
  content: '';
}
tr.up th::before {
  background: var(--ok);
}
tr.down th::before {
  background: var(--bad);
}
.neutral tr .diff {
  color: var(--bone);
}
.neutral tr th::before {
  background: var(--stone-line);
}
/* Narrow pages: the first value column goes; Change still shows the difference. */
@container content (max-width: 480px) {
  th:nth-child(2),
  td:nth-child(2) {
    display: none;
  }
  tbody th,
  td {
    padding-inline: var(--space-1);
  }
}
.compact table {
  font-size: var(--t-xs);
}
.compact tbody th,
.compact td {
  padding: 2px var(--space-1);
}
</style>
