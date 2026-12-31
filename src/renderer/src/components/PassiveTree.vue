<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { BuildTree, TreeNode } from '@shared/build'
import { passiveArtKey } from '@shared/itemArtNames'
import SlotGlyph from './SlotGlyph.vue'

/**
 * The passive tree drawn from Path of Building's own tree data: every passive, the links
 * between them (arcs on an orbit, straight lines otherwise) and the build's passives lit.
 * Drag to move, wheel to zoom, point at a passive to read it.
 */
const props = defineProps<{
  tree: BuildTree
  /** Pictures by passiveArtKey, for the build's notables, keystones and ascendancy passives. */
  art?: Record<string, string>
}>()

const RADIUS: Record<TreeNode['k'], number> = { n: 26, N: 40, K: 58, J: 40, C: 44, A: 44, M: 30 }
const KIND: Record<TreeNode['k'], string> = {
  n: 'Passive',
  N: 'Notable',
  K: 'Keystone',
  J: 'Jewel socket',
  C: 'Class start',
  A: 'Ascendancy start',
  M: 'Mastery'
}

const byId = computed(() => new Map(props.tree.nodes.map((n) => [n.id, n])))

/* ------------------------------------------------------------ shapes */
function circle(n: TreeNode, extra = 0): string {
  const r = RADIUS[n.k] + extra
  return `M${n.x - r} ${n.y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`
}
function linkPath(a: TreeNode, b: TreeNode, r?: number, side?: number): string {
  if (r && side) {
    const dx = b.x - a.x
    const dy = b.y - a.y
    const dist = Math.hypot(dx, dy)
    if (dist > 0 && dist < r * 2) {
      const perp = Math.sqrt(r * r - (dist * dist) / 4) * side
      const cx = a.x + dx / 2 + perp * (dy / dist)
      const cy = a.y + dy / 2 - perp * (dx / dist)
      const sweep = (a.x - cx) * (b.y - cy) - (a.y - cy) * (b.x - cx) > 0 ? 1 : 0
      return `M${a.x} ${a.y}A${r} ${r} 0 0 ${sweep} ${b.x} ${b.y}`
    }
  }
  return `M${a.x} ${a.y}L${b.x} ${b.y}`
}

/** Passive colour group: the build's own, a weapon set's, or not taken. */
const stateOf = (n: TreeNode): 'off' | 'on' | 'w1' | 'w2' => (!n.a ? 'off' : n.w === 1 ? 'w1' : n.w === 2 ? 'w2' : 'on')

const layers = computed(() => {
  const links: Record<string, string[]> = { off: [], on: [], w1: [], w2: [] }
  for (const [ia, ib, r, side] of props.tree.links) {
    const a = byId.value.get(ia)
    const b = byId.value.get(ib)
    if (!a || !b) continue
    const sa = stateOf(a)
    const sb = stateOf(b)
    const state = sa === 'off' || sb === 'off' ? 'off' : sa !== 'on' ? sa : sb
    links[state].push(linkPath(a, b, r, side))
  }
  const nodes: Record<string, string[]> = {}
  for (const n of props.tree.nodes) {
    const key = `${stateOf(n)}-${n.k === 'n' || n.k === 'M' ? 'small' : n.k}`
    ;(nodes[key] ??= []).push(circle(n))
  }
  return {
    links: Object.fromEntries(Object.entries(links).map(([k, v]) => [k, v.join('')])),
    nodes: Object.entries(nodes).map(([key, v]) => ({ key, d: v.join('') }))
  }
})

/* ------------------------------------------------------------ pictures */
const pictureOf = (n: TreeNode): string | null => (n.i && props.art?.[passiveArtKey(n.i)]) || null
/** Allocated passives with a picture, drawn inside their circle. */
const pictured = computed(() =>
  props.tree.nodes
    .filter((n) => n.a && pictureOf(n))
    .map((n) => {
      const r = RADIUS[n.k] - 6
      return { id: n.id, href: pictureOf(n)!, x: n.x - r, y: n.y - r, size: r * 2 }
    })
)

/* ------------------------------------------------------------ view box */
interface Box {
  x: number
  y: number
  w: number
  h: number
}
const svg = ref<SVGSVGElement | null>(null)
const view = ref<Box>({ x: 0, y: 0, w: 1, h: 1 })

function boundsOf(nodes: TreeNode[]): Box {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  for (const n of nodes) {
    minX = Math.min(minX, n.x)
    minY = Math.min(minY, n.y)
    maxX = Math.max(maxX, n.x)
    maxY = Math.max(maxY, n.y)
  }
  const pad = 600
  return { x: minX - pad, y: minY - pad, w: maxX - minX + pad * 2, h: maxY - minY + pad * 2 }
}
/** Fits a box into the view, keeping the element's aspect ratio. */
function show(box: Box): void {
  const el = svg.value
  const aspect = el && el.clientHeight ? el.clientWidth / el.clientHeight : 1.6
  let { x, y, w, h } = box
  if (w / h > aspect) {
    const nh = w / aspect
    y -= (nh - h) / 2
    h = nh
  } else {
    const nw = h * aspect
    x -= (nw - w) / 2
    w = nw
  }
  view.value = { x, y, w, h }
}
const mine = computed(() => props.tree.nodes.filter((n) => n.a && !n.asc))
const fitBuild = (): void => show(boundsOf(mine.value.length ? mine.value : props.tree.nodes))
const fitAll = (): void => show(boundsOf(props.tree.nodes.filter((n) => !n.asc)))
/** The ascendancy is drawn apart from the main tree, so it gets its own button. */
const ascNodes = computed(() => props.tree.nodes.filter((n) => n.asc))
const fitAscendancy = (): void => show(boundsOf(ascNodes.value))
function focus(n: TreeNode): void {
  show({ x: n.x - 1500, y: n.y - 1000, w: 3000, h: 2000 })
  pinned.value = n
}

watch(
  () => props.tree.loadedAt,
  () => requestAnimationFrame(fitBuild),
  { immediate: true }
)

function toTree(e: { clientX: number; clientY: number }): { x: number; y: number } {
  const rect = svg.value!.getBoundingClientRect()
  const v = view.value
  return { x: v.x + ((e.clientX - rect.left) / rect.width) * v.w, y: v.y + ((e.clientY - rect.top) / rect.height) * v.h }
}

function onWheel(e: WheelEvent): void {
  const p = toTree(e)
  const f = Math.exp(e.deltaY * 0.0015)
  const v = view.value
  const w = Math.min(60000, Math.max(800, v.w * f))
  const k = w / v.w
  view.value = { x: p.x - (p.x - v.x) * k, y: p.y - (p.y - v.y) * k, w, h: v.h * k }
}

let drag: { x: number; y: number; vx: number; vy: number; moved: boolean } | null = null
function onDown(e: PointerEvent): void {
  if (e.button !== 0) return
  drag = { x: e.clientX, y: e.clientY, vx: view.value.x, vy: view.value.y, moved: false }
  svg.value?.setPointerCapture(e.pointerId)
}
function onMove(e: PointerEvent): void {
  if (drag) {
    const rect = svg.value!.getBoundingClientRect()
    const dx = e.clientX - drag.x
    const dy = e.clientY - drag.y
    if (Math.abs(dx) + Math.abs(dy) > 3) drag.moved = true
    view.value = {
      ...view.value,
      x: drag.vx - (dx / rect.width) * view.value.w,
      y: drag.vy - (dy / rect.height) * view.value.h
    }
    return
  }
  queueHover(e)
}
function onUp(e: PointerEvent): void {
  const wasClick = drag && !drag.moved
  drag = null
  if (wasClick) pinned.value = nearest(e)
}

/* ------------------------------------------------------------ hover */
const hover = ref<TreeNode | null>(null)
const pinned = ref<TreeNode | null>(null)
const tipAt = ref({ x: 0, y: 0 })
let frame = 0
function nearest(e: { clientX: number; clientY: number }): TreeNode | null {
  const p = toTree(e)
  let best: TreeNode | null = null
  let bestD = Infinity
  for (const n of props.tree.nodes) {
    const d = Math.hypot(n.x - p.x, n.y - p.y) - RADIUS[n.k]
    if (d < bestD) {
      bestD = d
      best = n
    }
  }
  // Within a few screen pixels of the passive's edge.
  const pxPerUnit = svg.value!.clientWidth / view.value.w
  return bestD * pxPerUnit < 6 ? best : null
}
function queueHover(e: PointerEvent): void {
  cancelAnimationFrame(frame)
  const { clientX, clientY } = e
  frame = requestAnimationFrame(() => {
    if (!svg.value) return
    hover.value = nearest({ clientX, clientY })
    const rect = svg.value.getBoundingClientRect()
    tipAt.value = { x: clientX - rect.left, y: clientY - rect.top }
  })
}
onBeforeUnmount(() => cancelAnimationFrame(frame))

/* ------------------------------------------------------------ search */
const query = ref('')
const found = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (q.length < 2) return []
  return props.tree.nodes.filter((n) => n.n.toLowerCase().includes(q) || n.s.some((s) => s.toLowerCase().includes(q)))
})
const foundPath = computed(() => found.value.map((n) => circle(n, 30)).join(''))

/* ------------------------------------------------------------ lists */
const order = (a: TreeNode, b: TreeNode): number => a.n.localeCompare(b.n)
const keystones = computed(() => props.tree.nodes.filter((n) => n.a && n.k === 'K').sort(order))
const notables = computed(() => props.tree.nodes.filter((n) => n.a && n.k === 'N' && !n.asc).sort(order))
const ascendancy = computed(() => props.tree.nodes.filter((n) => n.a && n.asc && n.k === 'N').sort(order))
const sockets = computed(() => props.tree.nodes.filter((n) => n.a && n.k === 'J'))
const hasSets = computed(() => props.tree.nodes.some((n) => n.a && n.w))
/**
 * Allocated passives with no allocated neighbour, e.g. taken through a jewel such as From Nothing
 * ("can be Allocated without being connected to your tree"). Said in the tooltip so a lone lit
 * passive does not look like a drawing error.
 */
const unlinked = computed(() => {
  const linked = new Set<number>()
  for (const [a, b] of props.tree.links) {
    if (byId.value.get(a)?.a && byId.value.get(b)?.a) {
      linked.add(a)
      linked.add(b)
    }
  }
  return new Set(props.tree.nodes.filter((n) => n.a && !linked.has(n.id) && n.k !== 'C' && n.k !== 'A').map((n) => n.id))
})

const shown = computed(() => hover.value ?? pinned.value)
const tipStyle = computed(() => {
  const el = svg.value
  const left = el && tipAt.value.x > el.clientWidth - 300
  return left
    ? { right: `${(el?.clientWidth ?? 0) - tipAt.value.x + 16}px`, top: `${tipAt.value.y + 16}px` }
    : { left: `${tipAt.value.x + 16}px`, top: `${tipAt.value.y + 16}px` }
})
</script>

<template>
  <div class="tree-wrap">
    <div class="canvas">
      <div class="tools">
        <input v-model="query" class="field" type="search" placeholder="Find a passive, e.g. life" aria-label="Find a passive" />
        <span v-if="query.trim().length > 1" class="muted small">{{ found.length }} found</span>
        <span class="grow" />
        <button class="btn" @click="fitBuild">My passives</button>
        <button v-if="ascNodes.length" class="btn" @click="fitAscendancy">Ascendancy</button>
        <button class="btn" @click="fitAll">Whole tree</button>
      </div>
      <svg
        ref="svg"
        class="tree"
        :viewBox="`${view.x} ${view.y} ${view.w} ${view.h}`"
        role="img"
        :aria-label="`Passive tree, ${tree.used} passives allocated`"
        @wheel.prevent="onWheel"
        @pointerdown="onDown"
        @pointermove="onMove"
        @pointerup="onUp"
        @pointerleave="hover = null"
      >
        <path class="link off" :d="layers.links.off" />
        <path class="link on" :d="layers.links.on" />
        <path class="link w1" :d="layers.links.w1" />
        <path class="link w2" :d="layers.links.w2" />
        <defs>
          <clipPath id="passive-round" clipPathUnits="objectBoundingBox"><circle cx="0.5" cy="0.5" r="0.5" /></clipPath>
        </defs>
        <path v-for="l in layers.nodes" :key="l.key" class="node" :class="l.key.split('-')" :d="l.d" />
        <image
          v-for="p in pictured"
          :key="p.id"
          :href="p.href"
          :x="p.x"
          :y="p.y"
          :width="p.size"
          :height="p.size"
          clip-path="url(#passive-round)"
          class="pic"
        />
        <path v-if="foundPath" class="found" :d="foundPath" />
        <path v-if="pinned" class="pin" :d="circle(pinned, 26)" />
        <path v-if="hover" class="hover" :d="circle(hover, 18)" />
      </svg>
      <div v-if="hover" class="tip" :style="tipStyle">
        <img v-if="pictureOf(hover)" :src="pictureOf(hover)!" alt="" class="tip-pic" />
        <p class="tip-name" :class="hover.k">{{ hover.n }}</p>
        <p class="tip-kind">
          {{ KIND[hover.k] }}<template v-if="hover.asc"> · ascendancy</template>
          <template v-if="hover.a"> · allocated</template>
          <template v-if="hover.w"> · weapon set {{ hover.w }}</template>
        </p>
        <p v-if="unlinked.has(hover.id)" class="tip-note">Allocated without a path to your tree</p>
        <p v-if="hover.j" class="tip-jewel">{{ hover.j }}</p>
        <p v-for="(s, i) in hover.s" :key="i" class="tip-stat">{{ s }}</p>
      </div>
      <p class="legend">
        <span><i class="dot on" /> Allocated</span>
        <template v-if="hasSets">
          <span><i class="dot w1" /> Weapon set I</span>
          <span><i class="dot w2" /> Weapon set II</span>
        </template>
        <span><i class="dot off" /> Not taken</span>
        <span class="muted">Drag to move, scroll to zoom, click a passive to keep it in the side panel.</span>
      </p>
    </div>

    <aside class="side">
      <div class="counts">
        <p><span class="num big">{{ tree.used }}</span> passives</p>
        <p v-if="tree.ascendancy"><span class="num big">{{ tree.ascendancyUsed }}</span> {{ tree.ascendancy }}</p>
      </div>
      <section v-if="pinned && !hover" class="pinned">
        <img v-if="pictureOf(pinned)" :src="pictureOf(pinned)!" alt="" class="tip-pic" />
        <p class="tip-name" :class="pinned.k">{{ pinned.n }}</p>
        <p class="tip-kind">{{ KIND[pinned.k] }}<template v-if="!pinned.a"> · not taken</template></p>
        <p v-if="unlinked.has(pinned.id)" class="tip-note">Allocated without a path to your tree</p>
        <p v-if="pinned.j" class="tip-jewel">{{ pinned.j }}</p>
        <p v-for="(s, i) in pinned.s" :key="i" class="tip-stat">{{ s }}</p>
      </section>
      <section v-if="keystones.length">
        <h3>Keystones</h3>
        <button v-for="n in keystones" :key="n.id" class="item K" @click="focus(n)">
          <img v-if="pictureOf(n)" :src="pictureOf(n)!" alt="" class="item-pic" /><SlotGlyph v-else kind="passive" class="item-pic none" />{{ n.n }}
        </button>
      </section>
      <section v-if="ascendancy.length">
        <h3>Ascendancy</h3>
        <button v-for="n in ascendancy" :key="n.id" class="item" @click="focus(n)">
          <img v-if="pictureOf(n)" :src="pictureOf(n)!" alt="" class="item-pic" /><SlotGlyph v-else kind="passive" class="item-pic none" />{{ n.n }}
        </button>
      </section>
      <section v-if="sockets.length">
        <h3>Jewel sockets</h3>
        <button v-for="n in sockets" :key="n.id" class="item" @click="focus(n)">
          <img v-if="n.j && art?.[n.j]" :src="art[n.j]" alt="" class="item-pic jewel" /><SlotGlyph v-else kind="jewel" class="item-pic none" />{{ n.j ?? 'Empty socket' }}
        </button>
      </section>
      <section v-if="notables.length">
        <h3>Notables ({{ notables.length }})</h3>
        <button v-for="n in notables" :key="n.id" class="item" :class="{ found: found.includes(n) }" @click="focus(n)">
          <img v-if="pictureOf(n)" :src="pictureOf(n)!" alt="" class="item-pic" /><SlotGlyph v-else kind="passive" class="item-pic none" />{{ n.n }}
        </button>
      </section>
    </aside>
    <p v-if="shown === null" class="sr-only">Point at a passive to read it.</p>
  </div>
</template>

<style scoped>
.tree-wrap {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 240px;
  gap: var(--space-4);
}
.canvas {
  position: relative;
  display: grid;
  gap: var(--space-2);
  min-width: 0;
}
.tools {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.tools .field {
  width: 260px;
}
.grow {
  flex: 1;
}
.tree {
  display: block;
  width: 100%;
  height: min(640px, calc(100vh - 300px));
  min-height: 380px;
  border: 1px solid var(--stone-line);
  border-radius: var(--r-frame);
  background: radial-gradient(ellipse at center, #1b262a 0%, #111a1d 70%);
  cursor: grab;
  touch-action: none;
  user-select: none;
}
.tree:active {
  cursor: grabbing;
}
.link {
  fill: none;
  stroke-linecap: round;
}
.link.off {
  stroke: #2c3a3f;
  stroke-width: 10;
}
.link.on {
  stroke: var(--brass);
  stroke-width: 18;
}
.link.w1 {
  stroke: #d0705a;
  stroke-width: 18;
}
.link.w2 {
  stroke: #6fb38a;
  stroke-width: 18;
}
.node.off {
  fill: #1f2b2f;
  stroke: #3d4f55;
  stroke-width: 6;
}
.node.off.N,
.node.off.K {
  stroke: #6a6250;
  stroke-width: 8;
}
.node.off.J {
  fill: #18262b;
  stroke: #4f6a74;
}
.node.on {
  fill: var(--brass);
  stroke: var(--brass-hi);
  stroke-width: 8;
}
.node.w1 {
  fill: #d0705a;
  stroke: #eba08e;
  stroke-width: 8;
}
.node.w2 {
  fill: #6fb38a;
  stroke: #a4dcb8;
  stroke-width: 8;
}
.node.on.K,
.node.on.N {
  stroke: #fff0c8;
  stroke-width: 10;
}
.node.on.J {
  fill: #2f5a68;
  stroke: #8fd0e0;
  stroke-width: 10;
}
.node.C,
.node.A {
  fill: #3a3326;
  stroke: var(--brass);
}
.pic {
  pointer-events: none;
}
.found {
  fill: none;
  stroke: #8fd0e0;
  stroke-width: 14;
}
.pin {
  fill: none;
  stroke: var(--bone);
  stroke-width: 10;
  stroke-dasharray: 24 16;
}
.hover {
  fill: none;
  stroke: var(--bone);
  stroke-width: 12;
}
.tip {
  position: absolute;
  z-index: 2;
  max-width: 300px;
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--stone-line);
  border-radius: var(--r-control);
  background: rgb(14 20 23 / 96%);
  box-shadow: 0 8px 24px rgb(0 0 0 / 50%);
  pointer-events: none;
}
.tip p,
.pinned p {
  margin: 0;
}
.tip-name {
  color: var(--bone);
  font-weight: 600;
  font-size: var(--t-md);
}
.tip-name.N,
.tip-name.K {
  color: var(--brass-hi);
}
.tip-kind {
  margin-bottom: var(--space-1) !important;
  color: var(--bone-dim);
  font-size: var(--t-xs);
}
.tip-note {
  margin-bottom: var(--space-1) !important;
  color: var(--warn);
  font-size: var(--t-xs);
}
.tip-jewel {
  color: var(--r-unique);
}
.tip-stat {
  color: var(--r-magic);
  font-size: var(--t-sm);
}
.legend {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
  margin: 0;
  font-size: var(--t-xs);
  color: var(--bone-dim);
}
.dot {
  display: inline-block;
  width: 10px;
  height: 10px;
  margin-right: 4px;
  border-radius: 50%;
  vertical-align: -1px;
}
.dot.on {
  background: var(--brass);
}
.dot.w1 {
  background: #d0705a;
}
.dot.w2 {
  background: #6fb38a;
}
.dot.off {
  background: #1f2b2f;
  border: 1px solid #3d4f55;
}
.side {
  display: grid;
  align-content: start;
  gap: var(--space-3);
  max-height: min(700px, calc(100vh - 240px));
  overflow-y: auto;
  padding-right: var(--space-1);
}
.counts {
  display: flex;
  gap: var(--space-4);
}
.counts p {
  margin: 0;
  color: var(--bone-dim);
}
.big {
  display: block;
  color: var(--bone);
  font-size: var(--t-lg);
  font-weight: 600;
}
.pinned {
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--stone-line);
  border-radius: var(--r-control);
  background: var(--stone-1);
}
.side h3 {
  margin: 0 0 var(--space-1);
  color: var(--bone-dim);
  font-size: var(--t-xs);
  font-weight: 600;
}
.side section {
  align-content: start;
  display: grid;
}
.item {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: 3px var(--space-2);
  border: 0;
  border-radius: var(--r-control);
  background: none;
  color: var(--bone);
  text-align: left;
  cursor: pointer;
}
.item:hover {
  background: var(--stone-2);
}
.item:focus-visible {
  box-shadow: var(--focus);
  outline: none;
}
.item-pic {
  flex: none;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  object-fit: cover;
}
.item-pic.jewel {
  border-radius: 0;
  object-fit: contain;
}
.item-pic.none {
  border-radius: 0;
  color: var(--bone-dim);
}
.tip-pic {
  float: left;
  width: 40px;
  height: 40px;
  margin: 0 var(--space-2) var(--space-1) 0;
  border-radius: 50%;
  object-fit: cover;
}
.item.K {
  color: var(--brass-hi);
}
.item.found {
  color: #8fd0e0;
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0 0 0 0);
}
@container content (max-width: 860px) {
  .tree-wrap {
    grid-template-columns: minmax(0, 1fr);
  }
  .side {
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    max-height: none;
    overflow: visible;
  }
  .counts,
  .pinned {
    grid-column: 1 / -1;
  }
}
@container content (max-width: 560px) {
  .tools {
    flex-wrap: wrap;
  }
  .tools .field {
    width: 100%;
  }
  .tree {
    height: 60vh;
    min-height: 300px;
  }
  .tip {
    max-width: min(300px, 80vw);
  }
}
</style>
