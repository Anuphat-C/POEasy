<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import type { Bench, CraftItem, PoolMod } from '@shared/craft'
import { RUNE } from '@shared/craftExpedition'
import {
  type Grade,
  type Move,
  NEW_BASE,
  STRATEGIES,
  Simulation,
  type StrategyStats,
  type Targets,
  hashed,
  meets,
  moveNames,
  nextMove,
  percentile,
  targetProblems,
  unmet,
  wantable
} from '@shared/craftSim'

/**
 * The goal in three steps: pick the mods you want, press one button, read one answer. The answer
 * is the cheapest way POEasy found, in a sentence, with the next step to take on the bench.
 */
const props = defineProps<{
  bench: Bench
  item: CraftItem
  /** Divine value of a currency or omen by poe.ninja name. */
  price: (name: string) => number | null
  exaltInDivine: number | null
}>()
const targets = defineModel<Targets>({ required: true })
const emit = defineEmits<{ move: [move: Move] }>()

/* --------------------------------------------------------- picking mods */
interface Family {
  key: string
  type: string
  text: string
  tiers: PoolMod[]
}
const families = computed<Family[]>(() => {
  const map = new Map<string, PoolMod[]>()
  for (const m of wantable(props.bench)) {
    const list = map.get(m.family)
    if (list) list.push(m)
    else map.set(m.family, [m])
  }
  return [...map.entries()]
    .map(([key, tiers]) => {
      tiers.sort((a, b) => a.tier - b.tier)
      return { key, type: tiers[0].type, text: hashed(tiers[0]) + (tiers[0].rune ? ` (needs ${RUNE.get(tiers[0].rune)?.name})` : ''), tiers }
    })
    .sort((a, b) => (a.type === b.type ? a.text.localeCompare(b.text) : a.type === 'Prefix' ? -1 : 1))
})
const query = ref('')
const found = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q) return []
  return families.value.filter((f) => !targets.value.has(f.key) && f.text.toLowerCase().includes(q)).slice(0, 12)
})
function add(f: Family): void {
  const next = new Map(targets.value)
  next.set(f.key, f.tiers.length)
  targets.value = next
  query.value = ''
}
function setTier(key: string, tier: number): void {
  const next = new Map(targets.value)
  next.set(key, tier)
  targets.value = next
}
function remove(key: string): void {
  const next = new Map(targets.value)
  next.delete(key)
  targets.value = next
}

const missing = computed(() => new Set(unmet(props.bench, props.item, targets.value).map((m) => m.family)))
const wants = computed(() =>
  [...targets.value].flatMap(([key, maxTier]) => {
    const f = families.value.find((x) => x.key === key)
    return f ? [{ ...f, maxTier, got: !missing.value.has(key) }] : []
  })
)
const gotCount = computed(() => wants.value.filter((w) => w.got).length)
const problems = computed(() => (targets.value.size ? targetProblems(props.bench, props.item, targets.value) : []))
const done = computed(() => targets.value.size > 0 && meets(props.bench, props.item, targets.value))
const tierLabel = (m: PoolMod, all: number): string =>
  m.tier === all ? 'Any tier' : m.tier === 1 ? `Only tier 1 (level ${m.level})` : `Tier ${m.tier} or better (level ${m.level}+)`

/* ------------------------------------------------------------ the cost */
const grade = ref<Grade>(1)
const useOmens = ref(false)
const basePrice = ref(0)
const stats = shallowRef<StrategyStats[]>([])
const running = ref(false)
const stale = ref(false)
let token = 0

const channel = new MessageChannel()
let queued: (() => void) | null = null
channel.port1.onmessage = () => {
  const fn = queued
  queued = null
  fn?.()
}
/** A message channel keeps going when the window is in the background, unlike timers. */
const yieldThen = (fn: () => void): void => {
  queued = fn
  channel.port2.postMessage(null)
}
const SIM_TIME_MS = 10_000

function estimate(): void {
  const mine = ++token
  const sim = new Simulation(
    props.bench,
    props.item,
    new Map(targets.value),
    { grade: grade.value, omens: useOmens.value },
    (name) => (name === NEW_BASE ? basePrice.value * (props.exaltInDivine ?? 0) : props.price(name)),
    Math.random
  )
  running.value = true
  stale.value = false
  const started = performance.now()
  let shown = 0
  const show = (): void => {
    stats.value = sim.stats.map((st) => ({ ...st, uses: new Map(st.uses), costs: [...st.costs] }))
    shown = performance.now()
  }
  const tick = (): void => {
    if (mine !== token) return
    const finished = sim.step(30)
    const now = performance.now()
    if (finished || now - started > SIM_TIME_MS) {
      show()
      running.value = false
      return
    }
    if (now - shown > 400) show()
    yieldThen(tick)
  }
  tick()
}
watch([() => props.item, targets, grade, useOmens, basePrice], () => {
  if (running.value) {
    token++
    running.value = false
  }
  if (stats.value.length) stale.value = true
})
watch(
  () => props.bench,
  () => {
    token++
    running.value = false
    stats.value = []
  }
)

const tries = computed(() => stats.value.reduce((n, st) => n + st.runs, 0))
function cost(divine: number | null): string {
  if (divine === null) return '—'
  const ex = props.exaltInDivine
  if (divine < 1 && ex) return `${Math.max(1, Math.round(divine / ex))} ex`
  return `${divine < 10 ? divine.toFixed(1) : Math.round(divine).toLocaleString()} div`
}
const short = (name: string): string => name.replace(/^Orb of /, '').replace(/ Orb$/, '').replace(/^Omen of /, '')
function moveText(move: Move): string {
  if (move.currency === 'base') return 'Start on a new base'
  const [cur, ...om] = moveNames(move)
  return om.length ? `Use ${short(cur)} with ${om.map(short).join(', ')}` : `Use ${short(cur)}`
}

interface Way {
  name: string
  does: string
  avg: number | null
  avgText: string
  halfText: string
  usesText: string
  failText: string
  move: Move | null
  state: string
}
const ways = computed<Way[]>(() =>
  stats.value
    .map((st): Way => {
      const info = STRATEGIES.find((x) => x.id === st.strategy)!
      const next = nextMove(props.bench, props.item, targets.value, st.strategy, { grade: grade.value, omens: useOmens.value })
      const avg = st.done ? st.costs.reduce((x, y) => x + y, 0) / st.done : null
      const uses = [...st.uses]
        .sort((x, y) => y[1] - x[1])
        .slice(0, 4)
        .map(([name, n]) => `${Math.max(1, Math.round(n / Math.max(1, st.done)))} ${name === NEW_BASE ? 'new bases' : short(name)}`)
        .join(', ')
      const failed = st.runs - st.done
      return {
        name: info.name,
        does: info.does,
        avg,
        avgText: cost(avg),
        halfText: cost(percentile(st.costs, 0.5)),
        usesText: uses,
        failText: failed && st.runs ? `${Math.round((failed / st.runs) * 100)}% of tries never got there.` : '',
        move: next === 'done' || next === 'stuck' ? null : next,
        state: next === 'done' ? 'Done' : next === 'stuck' ? 'This way cannot go on from here.' : ''
      }
    })
    .sort((a, b) => (a.avg ?? Infinity) - (b.avg ?? Infinity))
)
const best = computed(() => (ways.value[0]?.avg != null ? ways.value[0] : null))
const others = computed(() => (best.value ? ways.value.slice(1) : ways.value))
</script>

<template>
  <section class="goal" aria-label="Goal">
    <p class="intro">Tell POEasy the mods you want. It crafts the item thousands of times in the background and tells you the cheapest way to get there.</p>

    <div class="step">
      <h3>The mods you want</h3>
      <div class="search">
        <input v-model="query" class="field" type="search" placeholder="Type a mod, for example life, fire resistance, spell" aria-label="Find a mod to want" />
        <ul v-if="found.length" class="found" role="listbox">
          <li v-for="f in found" :key="f.key">
            <button @click="add(f)">
              <span class="tag" :class="f.type">{{ f.type === 'Prefix' ? 'Prefix' : 'Suffix' }}</span>
              {{ f.text }}
            </button>
          </li>
        </ul>
        <p v-else-if="query.trim()" class="muted small">No mod like that rolls on this base.</p>
      </div>
      <ul v-if="wants.length" class="wants">
        <li v-for="w in wants" :key="w.key" :class="{ got: w.got }">
          <span class="tick" :aria-label="w.got ? 'On the item' : 'Not yet'">{{ w.got ? '✓' : '○' }}</span>
          <span class="want-text">{{ w.text }}</span>
          <select class="field tier" :value="w.maxTier" :aria-label="`Tier for ${w.text}`" @change="setTier(w.key, Number(($event.target as HTMLSelectElement).value))">
            <option v-for="m in [...w.tiers].reverse()" :key="m.id" :value="m.tier">{{ tierLabel(m, w.tiers.length) }}</option>
          </select>
          <button class="x" :aria-label="`Stop wanting ${w.text}`" @click="remove(w.key)">×</button>
        </li>
      </ul>
      <p v-else class="muted small">Nothing yet. You can also press Want on any mod in the What can roll tab.</p>
      <p v-for="p in problems" :key="p" class="warn small">{{ p }}</p>
    </div>

    <template v-if="wants.length">
      <p v-if="done" class="okay">The item has every mod you want.</p>
      <div v-else class="step">
        <h3>Cost to get there</h3>
        <p class="muted small">{{ gotCount }} of {{ wants.length }} on the item now.</p>
        <button class="btn btn-primary big" :disabled="running || problems.length > 0" @click="estimate">
          {{ running ? `Crafting… ${tries.toLocaleString()} tries` : stats.length ? 'Estimate again' : 'Estimate the cost' }}
        </button>
        <details class="opts">
          <summary>Options</summary>
          <label>
            <span>Orbs to use</span>
            <select v-model.number="grade" class="field">
              <option :value="1">Normal orbs</option>
              <option :value="2">Greater orbs</option>
              <option :value="3">Perfect orbs</option>
            </select>
          </label>
          <label>
            <span>Price of a new base (exalted)</span>
            <input v-model.number="basePrice" class="field num" type="number" min="0" step="1" />
          </label>
          <label class="check">
            <input v-model="useOmens" type="checkbox" />
            <span>Use Sinistral and Dextral omens to keep what you hit</span>
          </label>
        </details>

        <p v-if="stale && ways.length" class="warn small">The item changed since this estimate. Estimate again to update it.</p>
        <div v-if="best" class="best">
          <p class="lead">
            Cheapest way: <strong>{{ best.name }}</strong>, about <strong class="num cost">{{ best.avgText }}</strong> on
            average. Half of tries cost <span class="num">{{ best.halfText }}</span> or less.
          </p>
          <p class="muted small">{{ best.does }}<template v-if="best.usesText"> Usually about {{ best.usesText }}.</template></p>
          <p v-if="best.failText" class="warn small">{{ best.failText }}</p>
          <button v-if="best.move" class="btn btn-primary" @click="emit('move', best.move)">Next step: {{ moveText(best.move) }}</button>
          <p v-else class="muted small">{{ best.state }}</p>
        </div>
        <p v-else-if="ways.length && !running" class="warn small">None of the ways POEasy knows got there. Try other tiers or fewer mods.</p>
        <details v-if="others.length" class="others">
          <summary>Other ways</summary>
          <ul>
            <li v-for="w in others" :key="w.name">
              <strong>{{ w.name }}</strong>: {{ w.avg != null ? `about ${w.avgText} on average` : 'did not get there' }}.
              <span class="muted">{{ w.does }}</span>
              <button v-if="w.move" class="btn btn-small" @click="emit('move', w.move)">{{ moveText(w.move) }}</button>
            </li>
          </ul>
        </details>
        <p v-if="ways.length" class="muted small">
          Based on {{ tries.toLocaleString() }} simulated crafts with poe.ninja prices.
          <template v-if="!basePrice"> New bases count as free; set their price in Options.</template>
        </p>
      </div>
    </template>
  </section>
</template>

<style scoped>
.goal {
  display: grid;
  gap: var(--space-4);
}
.goal p {
  margin: 0;
}
.intro {
  color: var(--bone-dim);
  font-size: var(--t-sm);
  max-width: 70ch;
}
.step {
  display: grid;
  gap: var(--space-2);
}
h3 {
  margin: 0;
  font-size: var(--t-md);
}
.search {
  position: relative;
}
.search .field {
  width: 100%;
}
.found {
  display: grid;
  margin: 2px 0 0;
  padding: 0;
  border: 1px solid var(--stone-line);
  background: var(--stone-1);
  list-style: none;
}
.found button {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  width: 100%;
  padding: var(--space-1) var(--space-2);
  border: 0;
  background: none;
  color: var(--bone);
  text-align: left;
  cursor: pointer;
}
.found button:hover,
.found button:focus-visible {
  background: var(--stone-2);
  outline: none;
}
.tag {
  flex: none;
  padding: 0 4px;
  border-radius: var(--r-control);
  font-size: 10px;
  font-weight: 700;
}
.tag.Prefix {
  background: color-mix(in srgb, var(--r-magic) 22%, transparent);
  color: var(--r-magic);
}
.tag.Suffix {
  background: color-mix(in srgb, var(--brass) 22%, transparent);
  color: var(--brass-hi);
}
.wants {
  display: grid;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.wants li {
  display: grid;
  grid-template-columns: 20px minmax(0, 1fr) minmax(150px, auto) 26px;
  align-items: center;
  gap: var(--space-2);
}
.tick {
  color: var(--bone-dim);
  text-align: center;
}
.got .tick,
.got .want-text {
  color: var(--ok);
}
.tier {
  font-size: var(--t-xs);
}
.x {
  width: 26px;
  height: 26px;
  border: 0;
  border-radius: var(--r-control);
  background: none;
  color: var(--bone-dim);
  font-size: var(--t-md);
  cursor: pointer;
}
.x:hover {
  background: var(--stone-2);
  color: var(--bone);
}
.big {
  justify-self: start;
  padding: var(--space-2) var(--space-5);
}
.opts summary,
.others summary {
  color: var(--bone-dim);
  font-size: var(--t-xs);
  cursor: pointer;
}
.opts {
  font-size: var(--t-xs);
}
.opts[open] {
  display: grid;
  gap: var(--space-2);
}
.opts label {
  display: grid;
  gap: 2px;
  color: var(--bone-dim);
  max-width: 260px;
}
.opts label.check {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  max-width: none;
  color: var(--bone);
}
.best {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-4);
  border: 1px solid color-mix(in srgb, var(--ok) 40%, var(--stone-line));
  border-left: 3px solid var(--ok);
  background: color-mix(in srgb, var(--ok) 6%, var(--stone-1));
}
.best .btn {
  justify-self: start;
}
.lead {
  font-size: var(--t-md);
  line-height: 1.45;
}
.cost {
  color: var(--divine);
}
.others ul {
  display: grid;
  gap: var(--space-2);
  margin: var(--space-2) 0 0;
  padding-left: var(--space-4);
  font-size: var(--t-xs);
}
.others .btn {
  margin-left: var(--space-2);
}
.btn-small {
  padding: 2px var(--space-2);
  font-size: var(--t-xs);
}
.small {
  font-size: var(--t-xs);
}
.warn {
  color: var(--warn);
}
.okay {
  color: var(--ok);
  font-weight: 600;
}
@container content (max-width: 560px) {
  .wants li {
    grid-template-columns: 20px minmax(0, 1fr) 26px;
  }
  .wants .tier {
    grid-column: 2 / 3;
  }
}
</style>
