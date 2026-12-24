<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import type { CalcsSource } from '@shared/calcs'
import { pobPlain } from '@shared/pobText'
import PobText from './PobText.vue'

/** Where one number comes from: beside the number while it is pointed at, or kept open. */
const props = defineProps<{
  title: string
  value: string
  source: CalcsSource[]
  /** The number's place on screen. */
  anchor: { left: number; right: number; top: number; bottom: number }
  pinned: boolean
  /** Rows with these words stand out. */
  find: string
}>()
const emit = defineEmits<{ close: [] }>()

const el = ref<HTMLElement | null>(null)
const at = ref({ left: 0, top: 0, height: '', ready: false })
const GAP = 8
async function place(): Promise<void> {
  at.value.height = ''
  await nextTick()
  if (!el.value) return
  const { offsetWidth: w, offsetHeight: h } = el.value
  const { innerWidth: W, innerHeight: H } = window
  const a = props.anchor
  const fit = (v: number, size: number, room: number): number => Math.max(GAP, Math.min(v, room - size - GAP))
  // Beside the number when there is room, else under or over it, so the number itself stays readable.
  if (a.right + GAP + w <= W - GAP || a.left - GAP - w >= GAP) {
    const left = a.right + GAP + w <= W - GAP ? a.right + GAP : a.left - GAP - w
    at.value = { left, top: fit(a.top - 8, h, H), height: '', ready: true }
    return
  }
  const under = H - a.bottom - 2 * GAP
  const over = a.top - 2 * GAP
  const below = h <= under || under >= over
  const height = Math.min(h, below ? under : over)
  at.value = { left: fit(a.left, w, W), top: below ? a.bottom + GAP : a.top - GAP - height, height: `${height}px`, ready: true }
  // A scroll bar makes the card a little wider than it was measured.
  await nextTick()
  if (el.value) at.value.left = fit(a.left, el.value.offsetWidth, W)
}
watch(() => [props.anchor, props.source], () => void place())

function onKey(e: KeyboardEvent): void {
  if (e.key === 'Escape') emit('close')
}
function onDown(e: PointerEvent): void {
  const t = e.target as Element
  // Another number swaps the card by itself.
  if (props.pinned && !el.value?.contains(t) && !t.closest('[data-calc]')) emit('close')
}
onMounted(() => {
  void place()
  window.addEventListener('keydown', onKey)
  window.addEventListener('pointerdown', onDown, { capture: true })
})
onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKey)
  window.removeEventListener('pointerdown', onDown, { capture: true })
})
const found = (cells: string[]): boolean => {
  const q = props.find.trim().toLowerCase()
  return !!q && cells.some((c) => pobPlain(c).toLowerCase().includes(q))
}
</script>

<template>
  <Teleport to="body">
    <div
      ref="el"
      class="card"
      :class="{ pinned, ready: at.ready }"
      :role="pinned ? 'dialog' : 'tooltip'"
      :aria-label="`Where ${title} comes from`"
      :style="{ left: `${at.left}px`, top: `${at.top}px`, maxHeight: at.height || undefined }"
    >
      <header>
        <h4>{{ title }}</h4>
        <strong class="num"><PobText :text="value" /></strong>
        <button v-if="pinned" class="x" aria-label="Close (Esc)" @click="emit('close')">×</button>
      </header>
      <div class="body">
        <template v-for="(b, i) in source" :key="i">
          <div v-if="b.kind === 'text'" class="lines num">
            <p v-for="(l, k) in b.lines" :key="k"><PobText :text="l || ' '" /></p>
          </div>
          <div v-else class="block">
            <h5 v-if="b.label">{{ b.label }}</h5>
            <table>
              <thead>
                <tr>
                  <th v-for="c in b.cols" :key="c.key" scope="col" :class="{ right: c.right }">{{ c.label }}</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="(r, k) in b.rows" :key="k" :class="{ found: found(r.cells) }">
                  <td v-for="(c, n) in r.cells" :key="n" :class="[`c-${b.cols[n].key}`, { right: b.cols[n].right }]" :title="b.cols[n].key === 'source' ? r.total : undefined">
                    <PobText :text="c" />
                  </td>
                </tr>
              </tbody>
            </table>
            <p v-if="b.footer" class="muted footer">{{ b.footer }}</p>
          </div>
        </template>
      </div>
      <p v-if="!pinned" class="muted hint">Click the number to keep this open.</p>
    </div>
  </Teleport>
</template>

<style scoped>
.card {
  position: fixed;
  z-index: 60;
  display: flex;
  flex-direction: column;
  width: max-content;
  max-width: min(720px, calc(100vw - 16px));
  max-height: calc(100vh - 16px);
  border: 1px solid color-mix(in srgb, var(--brass) 45%, var(--stone-line));
  border-radius: var(--r-frame);
  background: var(--stone-0);
  box-shadow: 0 10px 28px rgb(0 0 0 / 55%);
  font-size: var(--t-xs);
  visibility: hidden;
  pointer-events: none;
}
.card.ready {
  visibility: visible;
}
.card.pinned {
  border-color: var(--brass);
  pointer-events: auto;
}
header {
  display: flex;
  flex: none;
  align-items: baseline;
  gap: var(--space-3);
  padding: var(--space-2) var(--space-3);
  border-bottom: 1px solid var(--stone-line);
  background: var(--stone-1);
}
h4,
h5 {
  margin: 0;
  font-weight: 600;
}
h4 {
  font-size: var(--t-sm);
}
h5 {
  margin-bottom: 2px;
  color: var(--bone-dim);
}
header strong {
  flex: 1;
  font-size: var(--t-sm);
}
.x {
  align-self: center;
  width: 22px;
  height: 22px;
  border: 0;
  border-radius: var(--r-control);
  background: none;
  color: var(--bone-dim);
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
}
.x:hover {
  background: var(--stone-2);
  color: var(--bone);
}
.body {
  display: grid;
  gap: var(--space-3);
  overflow: auto;
  min-height: 0;
  padding: var(--space-2) var(--space-3);
}
.lines p {
  margin: 0;
  font-size: var(--t-sm);
  white-space: pre-wrap;
}
table {
  border-collapse: collapse;
}
th,
td {
  padding: 2px var(--space-3) 2px 0;
  text-align: left;
  vertical-align: top;
}
th:last-child,
td:last-child {
  padding-right: 0;
}
th {
  color: var(--bone-dim);
  font-weight: 500;
  white-space: nowrap;
}
td {
  border-top: 1px solid color-mix(in srgb, var(--stone-line) 60%, transparent);
  font-variant-numeric: tabular-nums;
}
.right {
  text-align: right;
}
.c-displayValue,
.c-source {
  white-space: nowrap;
}
.c-displayValue {
  font-weight: 600;
}
.c-tags,
.c-flags {
  max-width: 200px;
  color: var(--bone-dim);
}
.found {
  background: color-mix(in srgb, var(--brass) 20%, transparent);
}
.footer {
  margin: var(--space-1) 0 0;
  white-space: pre-wrap;
}
.hint {
  flex: none;
  margin: 0;
  padding: 0 var(--space-3) var(--space-2);
}
</style>
