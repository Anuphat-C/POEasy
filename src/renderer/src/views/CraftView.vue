<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type { BuildItemDetail } from '@shared/build'
import {
  type Bench,
  type CraftBase,
  type CraftData,
  type CraftItem,
  CURRENCIES,
  type CurrencyId,
  type CurrencyInfo,
  LIMITS,
  OMENS,
  type OmenId,
  type PoolMod,
  affixCounts,
  apply,
  canApply,
  craftableBases,
  currencyInfo,
  itemName,
  makeBench,
  modText,
  newItem,
  nextModOdds
} from '@shared/craft'
import type { PriceEntry } from '@shared/types'
import ItemCard from '../components/ItemCard.vue'

/* ------------------------------------------------------------------ data */
const data = ref<CraftData | null>(null)
const loadError = ref('')
const prices = ref<Record<string, PriceEntry>>({})

onMounted(async () => {
  const answer = await window.poeasy.craftData()
  if (!answer.ok) {
    loadError.value = answer.error
    return
  }
  data.value = answer.result
  const names = [...CURRENCIES.map((c) => c.ninja), ...Object.values(OMENS).map((o) => o.name), 'Divine Orb']
  prices.value = await window.poeasy.pricesByName(names)
})

const bases = computed(() => (data.value ? craftableBases(data.value) : []))
const classes = computed(() => [...new Set(bases.value.map((b) => b.type))].sort())
const itemClass = ref('Ring')
const baseQuery = ref('')
const classBases = computed(() => {
  const q = baseQuery.value.trim().toLowerCase()
  return bases.value.filter((b) => b.type === itemClass.value && (!q || b.name.toLowerCase().includes(q)))
})
const baseId = ref<string | null>(null)
const base = computed<CraftBase | null>(() => bases.value.find((b) => b.id === baseId.value) ?? null)
const itemLevel = ref(82)

watch(classes, (list) => {
  if (list.length && !list.includes(itemClass.value)) itemClass.value = list[0]
})
watch(
  [itemClass, bases],
  () => {
    if (!base.value || base.value.type !== itemClass.value) {
      const list = bases.value.filter((b) => b.type === itemClass.value)
      baseId.value = list[list.length - 1]?.id ?? null
    }
  },
  { immediate: true }
)

const bench = computed<Bench | null>(() => (data.value && base.value ? makeBench(data.value, base.value) : null))

/* -------------------------------------------------------------- the item */
interface Step {
  item: CraftItem
  /** What was used to get here (null for the starting item). */
  used: CurrencyId | null
  omens: OmenId[]
  note: string
}
const steps = ref<Step[]>([])
const at = ref(0)
const item = computed(() => steps.value[at.value]?.item ?? null)

function startOver(): void {
  if (!base.value) return
  const lvl = Math.max(1, Math.min(100, Math.round(itemLevel.value || 1)))
  itemLevel.value = lvl
  steps.value = [{ item: newItem(base.value, lvl), used: null, omens: [], note: `New ${base.value.name}, item level ${lvl}` }]
  at.value = 0
  omens.value = []
}
watch([baseId, itemLevel], startOver)
watch(bench, () => {
  if (!steps.value.length) startOver()
})

/* ------------------------------------------------------------ currencies */
const omens = ref<OmenId[]>([])
/** The currency whose odds the pool shows: the one pointed at, else the last one used. */
const pointed = ref<CurrencyId | null>(null)
const lastUsed = ref<CurrencyId>('exalt')
const focus = computed<CurrencyId>(() => pointed.value ?? lastUsed.value)

interface CurrencyGroup {
  label: string
  ids: CurrencyId[]
}
const groups: CurrencyGroup[] = [
  { label: 'Transmutation', ids: ['transmute', 'transmute2', 'transmute3'] },
  { label: 'Augmentation', ids: ['augment', 'augment2', 'augment3'] },
  { label: 'Regal', ids: ['regal', 'regal2', 'regal3'] },
  { label: 'Alchemy', ids: ['alchemy'] },
  { label: 'Exalted', ids: ['exalt', 'exalt2', 'exalt3'] },
  { label: 'Chaos', ids: ['chaos', 'chaos2', 'chaos3'] },
  { label: 'Annulment', ids: ['annul'] },
  { label: 'Divine', ids: ['divine'] },
  { label: 'Fracturing', ids: ['fracture'] }
]
const grade = (c: CurrencyInfo): string => (c.name.startsWith('Greater') ? 'Greater' : c.name.startsWith('Perfect') ? 'Perfect' : 'Normal')

/** Omens only count for the currency they change. */
const omensFor = (id: CurrencyId): OmenId[] => omens.value.filter((o) => currencyInfo(id).omens.includes(o))
const check = (id: CurrencyId) => (bench.value && item.value ? canApply(bench.value, item.value, id, omensFor(id)) : { ok: false, reason: '' })

function use(id: CurrencyId): void {
  if (!bench.value || !item.value) return
  const used = omensFor(id)
  const before = item.value
  let after: CraftItem
  try {
    after = apply(bench.value, before, id, used, Math.random)
  } catch {
    return
  }
  lastUsed.value = id
  steps.value = [...steps.value.slice(0, at.value + 1), { item: after, used: id, omens: used, note: describe(before, after) }]
  at.value = steps.value.length - 1
  // Omens are used up by the currency they change.
  omens.value = omens.value.filter((o) => !used.includes(o))
}
function toggleOmen(o: OmenId): void {
  omens.value = omens.value.includes(o) ? omens.value.filter((x) => x !== o) : [...omens.value, o]
}
const undo = (): void => {
  if (at.value > 0) at.value--
}
const redo = (): void => {
  if (at.value < steps.value.length - 1) at.value++
}

/** "Added +35 to maximum Life (prefix, tier 1)" and the like. */
function describe(before: CraftItem, after: CraftItem): string {
  const b = bench.value!
  const key = (r: { id: string; values: number[] }): string => `${r.id}:${r.values.join(',')}`
  const was = new Set(before.mods.map(key))
  const now = new Set(after.mods.map(key))
  const added = after.mods.filter((r) => !was.has(key(r)) && !before.mods.some((x) => x.id === r.id))
  const removed = before.mods.filter((r) => !after.mods.some((x) => x.id === r.id))
  const parts: string[] = []
  const label = (r: { id: string; values: number[] }): string => {
    const m = b.byId.get(r.id)!
    return `${modText(m, r.values).join(', ')} (${m.type.toLowerCase()}, tier ${m.tier})`
  }
  if (removed.length) parts.push(`removed ${removed.map(label).join('; ')}`)
  if (added.length) parts.push(`added ${added.map(label).join('; ')}`)
  if (!parts.length) {
    if (after.mods.some((r, i) => r.fractured && !before.mods[i]?.fractured)) parts.push(`fractured ${label(after.mods.find((r, i) => r.fractured && !before.mods[i]?.fractured)!)}`)
    else if (after.mods.some((r) => !was.has(key(r))) || before.mods.some((r) => !now.has(key(r)))) parts.push('rerolled the numbers')
    else parts.push('no change')
  }
  const text = parts.join(', ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/* ------------------------------------------------------------- spending */
const spent = computed(() => {
  const counts = new Map<string, number>()
  for (const s of steps.value.slice(1, at.value + 1)) {
    if (s.used) counts.set(currencyInfo(s.used).ninja, (counts.get(currencyInfo(s.used).ninja) ?? 0) + 1)
    for (const o of s.omens) counts.set(OMENS[o].name, (counts.get(OMENS[o].name) ?? 0) + 1)
  }
  let divine = 0
  let unpriced = 0
  for (const [name, n] of counts) {
    const p = prices.value[name]?.divine
    if (p == null) unpriced += n
    else divine += p * n
  }
  return { counts: [...counts.entries()], divine, unpriced }
})
const icon = (name: string): string | null => prices.value[name]?.image ?? null
const priceText = (name: string): string => {
  const p = prices.value[name]
  if (!p || p.divine == null) return 'no price'
  return p.divine >= 0.1 ? `${p.divine.toFixed(2)} div` : `${(p.exalted ?? 0).toFixed(1)} ex`
}

/* -------------------------------------------------------------- the card */
const art = ref<string | null>(null)
watch(
  base,
  async (b) => {
    art.value = null
    if (!b) return
    const found = await window.poeasy.build.art([b.name])
    if (base.value?.id === b.id) art.value = found[b.name] ?? null
  },
  { immediate: true }
)

const card = computed<BuildItemDetail | null>(() => {
  const b = bench.value
  const it = item.value
  if (!b || !it) return null
  return {
    name: itemName(b, it),
    baseName: b.base.name,
    rarity: it.rarity.toUpperCase(),
    baseType: b.base.type,
    itemLevel: it.itemLevel,
    properties: [],
    requires: { level: b.base.level > 1 ? b.base.level : undefined },
    mods: [
      ...b.base.implicits.map((text) => ({ kind: 'implicit' as const, text })),
      ...sortedMods.value.map(({ mod, rolled }) => ({ kind: 'explicit' as const, text: modText(mod, rolled.values).join('\n'), fractured: rolled.fractured }))
    ]
  }
})

const sortedMods = computed(() => {
  const b = bench.value
  const it = item.value
  if (!b || !it) return []
  return it.mods
    .map((rolled) => ({ rolled, mod: b.byId.get(rolled.id)! }))
    .sort((x, y) => (x.mod.type === y.mod.type ? 0 : x.mod.type === 'Prefix' ? -1 : 1))
})
const counts = computed(() => (bench.value && item.value ? affixCounts(bench.value, item.value) : { prefixes: 0, suffixes: 0 }))
const limit = computed(() => (item.value ? LIMITS[item.value.rarity] : 0))

/* -------------------------------------------------------------- the pool */
const side = ref<'Prefix' | 'Suffix'>('Prefix')
const open = ref<Set<string>>(new Set())
const odds = computed(() => {
  const b = bench.value
  const it = item.value
  if (!b || !it) return new Map<string, number>()
  return new Map(nextModOdds(b, it, focus.value, omensFor(focus.value)).map((o) => [o.mod.id, o.chance]))
})
/** "+(10-19) to maximum Life" becomes "+# to maximum Life": the family's name without numbers. */
const hash = (text: string): string => text.replace(/\((-?[\d.]+)-(-?[\d.]+)\)/g, '#').replace(/\d+(\.\d+)?/g, '#')

interface Family {
  key: string
  text: string
  tiers: PoolMod[]
  chance: number
  onItem: boolean
  blocked: boolean
  minLevel: number
}
const families = computed<Family[]>(() => {
  const b = bench.value
  const it = item.value
  if (!b || !it) return []
  const groupsOnItem = new Set(it.mods.map((r) => b.byId.get(r.id)?.group))
  const idsOnItem = new Set(it.mods.map((r) => r.id))
  const map = new Map<string, PoolMod[]>()
  for (const m of b.pool) {
    if (m.type !== side.value) continue
    const list = map.get(m.family)
    if (list) list.push(m)
    else map.set(m.family, [m])
  }
  return [...map.entries()]
    .map(([key, tiers]) => {
      tiers.sort((x, y) => x.tier - y.tier)
      return {
        key,
        text: hash(tiers[tiers.length - 1].lines.join(', ')),
        tiers,
        chance: tiers.reduce((s, m) => s + (odds.value.get(m.id) ?? 0), 0),
        onItem: tiers.some((m) => idsOnItem.has(m.id)),
        blocked: !tiers.some((m) => idsOnItem.has(m.id)) && groupsOnItem.has(tiers[0].group),
        minLevel: Math.min(...tiers.map((m) => m.level))
      }
    })
    .sort((x, y) => y.chance - x.chance || x.minLevel - y.minLevel || x.text.localeCompare(y.text))
})
function toggleFamily(key: string): void {
  const next = new Set(open.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  open.value = next
}
/** Nothing on this side can be added now (its slots are full), though the other side can. */
const sideFull = computed(
  () => (side.value === 'Prefix' ? counts.value.prefixes : counts.value.suffixes) >= limit.value && families.value.every((f) => !f.chance)
)
const pct = (p: number): string => (p <= 0 ? '' : p < 0.001 ? '<0.1%' : `${(p * 100).toFixed(p < 0.1 ? 1 : 0)}%`)
const rangeText = (m: PoolMod): string => modText(m).join(', ')
const focusInfo = computed(() => currencyInfo(focus.value))
const focusOmens = computed(() => omensFor(focus.value))
const relevantOmens = computed(() => {
  const ids = new Set<OmenId>([...focusInfo.value.omens, ...omens.value])
  return [...ids]
})
</script>

<template>
  <div class="craft">
    <header class="head">
      <div>
        <h1>Craft</h1>
        <p class="muted">
          Every mod, tier and item level comes from Path of Building's data. Chances are estimates: Path of Exile 2
          hides the real roll weights, so every tier is counted as equally likely.
        </p>
      </div>
    </header>

    <p v-if="loadError" class="error-text">{{ loadError }}</p>
    <p v-else-if="!data" class="muted">Reading mods from Path of Building…</p>

    <template v-else>
      <section class="pick" aria-label="Base item">
        <label>
          <span>Item class</span>
          <select v-model="itemClass" class="field">
            <option v-for="c in classes" :key="c" :value="c">{{ c }}</option>
          </select>
        </label>
        <label class="grow">
          <span>Base</span>
          <div class="base-row">
            <input v-model="baseQuery" class="field" type="search" placeholder="Filter bases" aria-label="Filter bases" />
            <select v-model="baseId" class="field" aria-label="Base">
              <option v-for="b in classBases" :key="b.id" :value="b.id">{{ b.name }} (level {{ b.level }})</option>
            </select>
          </div>
        </label>
        <label>
          <span>Item level</span>
          <input v-model.number="itemLevel" class="field num ilvl" type="number" min="1" max="100" />
        </label>
        <button class="btn" @click="startOver">Start over</button>
      </section>

      <div v-if="bench && item && card" class="bench">
        <div class="left">
          <ItemCard :item="card" :image="art" />

          <section class="on-item" aria-label="Mods on the item">
            <p class="slots">
              <span :class="{ full: counts.prefixes >= limit && limit > 0 }">Prefixes {{ counts.prefixes }} / {{ limit }}</span>
              <span :class="{ full: counts.suffixes >= limit && limit > 0 }">Suffixes {{ counts.suffixes }} / {{ limit }}</span>
            </p>
            <ul v-if="sortedMods.length">
              <li v-for="{ mod, rolled } in sortedMods" :key="mod.id">
                <span class="tag" :class="mod.type">{{ mod.type === 'Prefix' ? 'P' : 'S' }}{{ mod.tier }}</span>
                <span class="mod-text">{{ modText(mod, rolled.values).join(', ') }}</span>
                <span v-if="rolled.fractured" class="fr">Fractured</span>
                <span class="muted small">{{ mod.affix }} · level {{ mod.level }} · {{ rangeText(mod) }}</span>
              </li>
            </ul>
            <p v-else class="muted small">No mods yet. Start with an Orb of Transmutation or an Orb of Alchemy.</p>
          </section>

          <section class="history" aria-label="History">
            <div class="history-head">
              <h3>History</h3>
              <div class="row">
                <button class="btn btn-small" :disabled="at === 0" @click="undo">Undo</button>
                <button class="btn btn-small" :disabled="at >= steps.length - 1" @click="redo">Redo</button>
              </div>
            </div>
            <ol>
              <li
                v-for="(s, i) in steps"
                :key="i"
                :class="{ now: i === at, later: i > at }"
                @click="at = i"
              >
                <img v-if="s.used && icon(currencyInfo(s.used).ninja)" :src="icon(currencyInfo(s.used).ninja)!" alt="" />
                <span>
                  <strong v-if="s.used">{{ currencyInfo(s.used).name }}</strong>
                  <template v-if="s.omens.length"> with {{ s.omens.map((o) => OMENS[o].name.replace('Omen of ', '')).join(', ') }}</template>
                  <span class="note">{{ s.note }}</span>
                </span>
              </li>
            </ol>
            <p v-if="spent.counts.length" class="spent">
              Spent
              <span v-for="[name, n] in spent.counts" :key="name" class="spent-item">
                <img v-if="icon(name)" :src="icon(name)!" alt="" />{{ n }}× {{ name }}
              </span>
              <span class="num total">≈ {{ spent.divine.toFixed(2) }} divine</span>
              <span v-if="spent.unpriced" class="muted small">({{ spent.unpriced }} without a poe.ninja price)</span>
            </p>
          </section>
        </div>

        <div class="right">
          <section class="currencies" aria-label="Currency">
            <div v-for="g in groups" :key="g.label" class="cur-group">
              <span class="cur-label">{{ g.label }}</span>
              <div class="cur-row">
                <button
                  v-for="id in g.ids"
                  :key="id"
                  class="cur"
                  :class="{ focus: focus === id }"
                  :disabled="!check(id).ok"
                  :title="check(id).ok ? `${currencyInfo(id).name} (${priceText(currencyInfo(id).ninja)})` : `${currencyInfo(id).name}: ${check(id).reason}`"
                  @click="use(id)"
                  @pointerenter="pointed = id"
                  @pointerleave="pointed = null"
                  @focus="pointed = id"
                  @blur="pointed = null"
                >
                  <img v-if="icon(currencyInfo(id).ninja)" :src="icon(currencyInfo(id).ninja)!" alt="" />
                  <span>{{ g.ids.length > 1 ? grade(currencyInfo(id)) : 'Use' }}</span>
                </button>
              </div>
            </div>
          </section>

          <section v-if="relevantOmens.length" class="omens" aria-label="Omens">
            <span class="cur-label">Omens for {{ focusInfo.name }}</span>
            <div class="omen-row">
              <button
                v-for="o in relevantOmens"
                :key="o"
                class="omen"
                :class="{ on: omens.includes(o) }"
                :aria-pressed="omens.includes(o)"
                :title="`${OMENS[o].does} (${priceText(OMENS[o].name)})`"
                @click="toggleOmen(o)"
              >
                <img v-if="icon(OMENS[o].name)" :src="icon(OMENS[o].name)!" alt="" />
                {{ OMENS[o].name.replace('Omen of ', '') }}
              </button>
            </div>
            <p class="muted small">An omen is used up by the next currency it changes.</p>
          </section>

          <section class="pool" aria-label="Mods that can roll">
            <div class="pool-head">
              <h3>
                What {{ focusInfo.name }}<template v-if="focusOmens.length"> with {{ focusOmens.length === 1 ? 'the omen' : 'the omens' }}</template>
                can add
              </h3>
              <div class="sets" role="tablist" aria-label="Affix">
                <button role="tab" :aria-selected="side === 'Prefix'" :class="{ on: side === 'Prefix' }" @click="side = 'Prefix'">Prefixes</button>
                <button role="tab" :aria-selected="side === 'Suffix'" :class="{ on: side === 'Suffix' }" @click="side = 'Suffix'">Suffixes</button>
              </div>
            </div>
            <p v-if="odds.size && sideFull" class="muted small">
              {{ side === 'Prefix' ? 'Prefixes' : 'Suffixes' }} are full, so none can be added; see
              {{ side === 'Prefix' ? 'Suffixes' : 'Prefixes' }}.
            </p>
            <p v-if="!odds.size" class="muted small">
              {{ check(focus).ok ? `${focusInfo.name} does not add a mod.` : check(focus).reason }} Every mod that can roll on
              this base is listed below.
            </p>
            <ul class="families">
              <li v-for="f in families" :key="f.key" :class="{ on: f.onItem, blocked: f.blocked, none: !f.chance }">
                <button class="fam" :aria-expanded="open.has(f.key)" @click="toggleFamily(f.key)">
                  <span class="caret" aria-hidden="true">{{ open.has(f.key) ? '−' : '+' }}</span>
                  <span class="fam-text">{{ f.text }}</span>
                  <span v-if="f.onItem" class="badge">On the item</span>
                  <span v-else-if="f.blocked" class="badge dim">Group taken</span>
                  <span class="muted small">{{ f.tiers.length }} tiers</span>
                  <span class="num chance">{{ pct(f.chance) }}</span>
                </button>
                <table v-if="open.has(f.key)" class="tiers">
                  <tbody>
                    <tr v-for="m in f.tiers" :key="m.id" :class="{ high: m.level > item.itemLevel }">
                      <td class="t">T{{ m.tier }}</td>
                      <td>{{ rangeText(m) }}</td>
                      <td class="muted">{{ m.affix }}</td>
                      <td class="num muted">level {{ m.level }}</td>
                      <td class="num chance">{{ m.level > item.itemLevel ? 'item level too low' : pct(odds.get(m.id) ?? 0) }}</td>
                    </tr>
                  </tbody>
                </table>
              </li>
            </ul>
          </section>
        </div>
      </div>
    </template>
  </div>
</template>

<style scoped>
.craft {
  display: grid;
  gap: var(--space-5);
  max-width: 1480px;
}
.head p {
  max-width: 78ch;
  margin: var(--space-1) 0 0;
}
.pick {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--space-3);
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--stone-line);
  background: var(--stone-1);
}
.pick label {
  display: grid;
  gap: var(--space-1);
  color: var(--bone-dim);
  font-size: var(--t-xs);
}
.pick .grow {
  flex: 1 1 320px;
}
.base-row {
  display: grid;
  grid-template-columns: minmax(120px, 0.6fr) minmax(0, 1fr);
  gap: var(--space-2);
}
.ilvl {
  width: 90px;
}
.bench {
  display: grid;
  grid-template-columns: minmax(320px, 420px) minmax(0, 1fr);
  gap: var(--space-5);
  align-items: start;
}
.left,
.right {
  display: grid;
  gap: var(--space-4);
  min-width: 0;
}
h3 {
  margin: 0;
  font-size: var(--t-md);
}
.on-item ul,
.history ol,
.families {
  margin: 0;
  padding: 0;
  list-style: none;
}
.slots {
  display: flex;
  gap: var(--space-4);
  margin: 0 0 var(--space-2);
  color: var(--bone-dim);
  font-size: var(--t-xs);
}
.slots .full {
  color: var(--warn);
}
.on-item li {
  display: grid;
  grid-template-columns: 34px minmax(0, 1fr) auto;
  gap: 2px var(--space-2);
  padding: var(--space-1) 0;
  border-bottom: 1px solid color-mix(in srgb, var(--stone-line) 55%, transparent);
}
.on-item li .small {
  grid-column: 2 / -1;
}
.tag {
  align-self: start;
  padding: 1px 4px;
  border-radius: var(--r-control);
  font-size: var(--t-xs);
  font-weight: 700;
  text-align: center;
}
.tag.Prefix {
  background: color-mix(in srgb, var(--r-magic) 22%, transparent);
  color: var(--r-magic);
}
.tag.Suffix {
  background: color-mix(in srgb, var(--brass) 22%, transparent);
  color: var(--brass-hi);
}
.mod-text {
  color: var(--bone);
}
.fr {
  color: #d4b98a;
  font-size: var(--t-xs);
}
.small {
  font-size: var(--t-xs);
}
.history-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--space-2);
}
.row {
  display: flex;
  gap: var(--space-2);
}
.btn-small {
  padding: 2px var(--space-2);
  font-size: var(--t-xs);
}
.history ol {
  max-height: 260px;
  overflow-y: auto;
  border: 1px solid var(--stone-line);
}
.history li {
  display: flex;
  gap: var(--space-2);
  align-items: flex-start;
  padding: var(--space-1) var(--space-2);
  border-bottom: 1px solid color-mix(in srgb, var(--stone-line) 55%, transparent);
  font-size: var(--t-xs);
  cursor: pointer;
}
.history li:hover {
  background: var(--stone-2);
}
.history li.now {
  background: var(--stone-1);
  box-shadow: inset 3px 0 0 var(--brass);
}
.history li.later {
  opacity: 0.45;
}
.history img,
.spent img {
  width: 20px;
  height: 20px;
  flex: none;
}
.note {
  display: block;
  color: var(--bone-dim);
}
.spent {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-1) var(--space-3);
  margin: var(--space-2) 0 0;
  font-size: var(--t-xs);
  color: var(--bone-dim);
}
.spent-item {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  color: var(--bone);
}
.total {
  color: var(--divine);
  font-weight: 600;
}
.currencies {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3) var(--space-4);
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--stone-line);
  border-top: 3px solid var(--brass);
  background: var(--stone-1);
}
.cur-group {
  display: grid;
  gap: var(--space-1);
}
.cur-label {
  color: var(--bone-dim);
  font-size: var(--t-xs);
}
.cur-row {
  display: flex;
  gap: 4px;
}
.cur {
  display: grid;
  justify-items: center;
  gap: 2px;
  min-width: 58px;
  padding: 4px 6px;
  border: 1px solid var(--stone-line);
  border-radius: var(--r-control);
  background: var(--stone-0);
  color: var(--bone);
  font-size: var(--t-xs);
  cursor: pointer;
}
.cur img {
  width: 30px;
  height: 30px;
}
.cur:hover:not(:disabled),
.cur.focus:not(:disabled) {
  border-color: var(--brass);
}
.cur:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}
.cur:focus-visible,
.omen:focus-visible,
.fam:focus-visible {
  box-shadow: var(--focus);
  outline: none;
}
.omens {
  display: grid;
  gap: var(--space-1);
}
.omens p {
  margin: 0;
}
.omen-row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
.omen {
  display: inline-flex;
  align-items: center;
  gap: var(--space-1);
  padding: 3px var(--space-2);
  border: 1px solid var(--stone-line);
  border-radius: 999px;
  background: none;
  color: var(--bone-dim);
  font-size: var(--t-xs);
  cursor: pointer;
}
.omen img {
  width: 18px;
  height: 18px;
}
.omen.on {
  border-color: var(--brass);
  background: color-mix(in srgb, var(--brass) 18%, transparent);
  color: var(--bone);
}
.pool-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
  margin-bottom: var(--space-2);
}
.sets {
  display: inline-flex;
  border: 1px solid var(--stone-line);
  border-radius: var(--r-control);
}
.sets button {
  padding: 3px var(--space-3);
  border: 0;
  background: none;
  color: var(--bone-dim);
  font-size: var(--t-xs);
  cursor: pointer;
}
.sets button.on {
  background: var(--stone-2);
  color: var(--bone);
  font-weight: 600;
}
.families li {
  border-bottom: 1px solid color-mix(in srgb, var(--stone-line) 55%, transparent);
}
.fam {
  display: grid;
  grid-template-columns: 16px minmax(0, 1fr) auto auto 56px;
  align-items: center;
  gap: var(--space-2);
  width: 100%;
  padding: 5px var(--space-1);
  border: 0;
  background: none;
  color: var(--bone);
  text-align: left;
  cursor: pointer;
}
.fam:hover {
  background: var(--stone-1);
}
.caret {
  color: var(--bone-dim);
}
.chance {
  text-align: right;
  color: var(--ok);
  font-weight: 600;
}
.families li.none .fam-text {
  color: var(--bone-dim);
}
.families li.on .fam-text {
  color: var(--brass-hi);
}
.families li.blocked .fam-text {
  text-decoration: line-through;
  text-decoration-color: var(--stone-line);
}
.badge {
  padding: 0 6px;
  border-radius: var(--r-control);
  background: color-mix(in srgb, var(--brass) 20%, transparent);
  color: var(--brass-hi);
  font-size: var(--t-xs);
}
.badge.dim {
  background: var(--stone-2);
  color: var(--bone-dim);
}
.tiers {
  width: 100%;
  margin: 0 0 var(--space-2);
  border-collapse: collapse;
  font-size: var(--t-xs);
}
.tiers td {
  padding: 2px var(--space-2);
}
.tiers .t {
  width: 34px;
  color: var(--bone-dim);
  font-weight: 700;
}
.tiers tr.high {
  opacity: 0.45;
}
.tiers .chance {
  width: 110px;
}

@container content (max-width: 900px) {
  .bench {
    grid-template-columns: minmax(0, 1fr);
  }
  .left {
    max-width: 520px;
  }
}
@container content (max-width: 560px) {
  .base-row {
    grid-template-columns: minmax(0, 1fr);
  }
  .fam {
    grid-template-columns: 16px minmax(0, 1fr) 52px;
  }
  .fam .small,
  .fam .badge {
    display: none;
  }
  .tiers td:nth-child(3) {
    display: none;
  }
}
</style>
