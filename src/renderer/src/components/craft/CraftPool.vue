<script setup lang="ts">
import { computed, ref } from 'vue'
import { type Bench, type CraftItem, type OmenId, type PoolMod, canApply, currencyInfo, modOf, modText, nextModOdds } from '@shared/craft'
import type { Targets } from '@shared/craftSim'

/** Every mod that can roll on the base, by family, with the chance the currency in focus adds it. */
const props = defineProps<{
  bench: Bench
  item: CraftItem
  /** The currency in hand, else the last one used. */
  focus: string
  omens: OmenId[]
  /** Where the weights come from, said under the list. */
  weightNote: string
}>()
const targets = defineModel<Targets>('targets', { required: true })

const side = ref<'Prefix' | 'Suffix' | 'Desecrated'>('Prefix')
const open = ref<Set<string>>(new Set())
const focusInfo = computed(() => currencyInfo(props.focus, props.bench))
const check = computed(() => canApply(props.bench, props.item, props.focus, props.omens))
const odds = computed(() => new Map(nextModOdds(props.bench, props.item, props.focus, props.omens).map((o) => [o.mod.id, o.chance])))
const hash = (text: string): string => text.replace(/\((-?[\d.]+)-(-?[\d.]+)\)/g, '#').replace(/\d+(\.\d+)?/g, '#')

interface Family {
  key: string
  text: string
  type: string
  tiers: PoolMod[]
  chance: number
  weight: number
  onItem: boolean
  blocked: boolean
  minLevel: number
}
const families = computed<Family[]>(() => {
  const b = props.bench
  const groupsOnItem = new Set(props.item.mods.map((r) => modOf(b, r)?.group))
  const idsOnItem = new Set(props.item.mods.map((r) => r.id))
  const source = side.value === 'Desecrated' ? b.desecrated : b.pool.filter((m) => m.type === side.value)
  const map = new Map<string, PoolMod[]>()
  for (const m of source) {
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
        type: tiers[0].type,
        tiers,
        chance: tiers.reduce((s, m) => s + (odds.value.get(m.id) ?? 0), 0),
        weight: tiers.filter((m) => m.level <= props.item.itemLevel).reduce((s, m) => s + b.weight(m), 0),
        onItem: tiers.some((m) => idsOnItem.has(m.id)),
        blocked: !tiers.some((m) => idsOnItem.has(m.id)) && groupsOnItem.has(tiers[0].group),
        minLevel: Math.min(...tiers.map((m) => m.level))
      }
    })
    .sort((x, y) => y.chance - x.chance || y.weight - x.weight || x.text.localeCompare(y.text))
})
function toggle(key: string): void {
  const next = new Set(open.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  open.value = next
}
function toggleWant(f: Family): void {
  const next = new Map(targets.value)
  if (next.has(f.key)) next.delete(f.key)
  else next.set(f.key, f.tiers.length)
  targets.value = next
}
const pct = (p: number): string => (p <= 0 ? '' : p < 0.001 ? '<0.1%' : `${(p * 100).toFixed(p < 0.1 ? 1 : 0)}%`)
</script>

<template>
  <section class="pool" aria-label="Mods that can roll">
    <div class="pool-head">
      <p class="small">
        <template v-if="odds.size">Chance the next <strong>{{ focusInfo.name }}</strong> adds each mod.</template>
        <template v-else-if="!check.ok">{{ focusInfo.name }}: {{ check.reason }}</template>
        <template v-else>{{ focusInfo.name }} does not add a random mod. Pick up another currency to see its chances.</template>
      </p>
      <div class="sets" role="tablist" aria-label="Kind of mod">
        <button v-for="s in ['Prefix', 'Suffix', 'Desecrated'] as const" :key="s" role="tab" :aria-selected="side === s" :class="{ on: side === s }" @click="side = s">
          {{ s === 'Desecrated' ? 'Abyss only' : `${s}es` }}
        </button>
      </div>
    </div>
    <p v-if="side === 'Desecrated'" class="muted small">These come only from bones, revealed at the Well of Souls.</p>
    <ul class="families">
      <li v-for="f in families" :key="f.key" :class="{ on: f.onItem, blocked: f.blocked, none: !f.chance }">
        <div class="fam-row">
          <button class="fam" :aria-expanded="open.has(f.key)" @click="toggle(f.key)">
            <span class="caret" aria-hidden="true">{{ open.has(f.key) ? '−' : '+' }}</span>
            <span class="fam-text">{{ f.text }}</span>
            <span v-if="f.onItem" class="badge">On the item</span>
            <span v-else-if="f.blocked" class="badge dim">Kind taken</span>
            <span class="muted small">{{ f.tiers.length }} tiers</span>
            <span class="num chance">{{ pct(f.chance) }}</span>
          </button>
          <button v-if="side !== 'Desecrated'" class="want" :class="{ on: targets.has(f.key) }" :aria-pressed="targets.has(f.key)" @click="toggleWant(f)">
            {{ targets.has(f.key) ? 'Wanted' : 'Want' }}
          </button>
        </div>
        <table v-if="open.has(f.key)" class="tiers">
          <tbody>
            <tr v-for="m in f.tiers" :key="m.id" :class="{ high: m.level > item.itemLevel }">
              <td class="t">T{{ m.tier }}</td>
              <td>{{ modText(m).join(', ') }}</td>
              <td class="muted">{{ m.affix }}</td>
              <td class="num muted">level {{ m.level }}</td>
              <td class="num muted" title="Roll weight">{{ bench.weight(m).toLocaleString() }}</td>
              <td class="num chance">{{ m.level > item.itemLevel ? 'item level too low' : pct(odds.get(m.id) ?? 0) }}</td>
            </tr>
          </tbody>
        </table>
      </li>
    </ul>
    <p class="muted small credit">{{ weightNote }}</p>
  </section>
</template>

<style scoped>
.pool {
  display: grid;
  gap: var(--space-2);
}
.pool p {
  margin: 0;
}
.pool-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-2);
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
.families {
  margin: 0;
  padding: 0;
  list-style: none;
}
.families li {
  border-bottom: 1px solid color-mix(in srgb, var(--stone-line) 55%, transparent);
}
.fam-row {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.fam {
  display: grid;
  flex: 1;
  min-width: 0;
  grid-template-columns: 16px minmax(0, 1fr) auto auto 56px;
  align-items: center;
  gap: var(--space-2);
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
.fam:focus-visible,
.want:focus-visible {
  box-shadow: var(--focus);
  outline: none;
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
.want {
  flex: none;
  padding: 2px var(--space-2);
  border: 1px solid var(--stone-line);
  border-radius: var(--r-control);
  background: none;
  color: var(--bone-dim);
  font-size: var(--t-xs);
  cursor: pointer;
}
.want:hover {
  border-color: var(--brass);
  color: var(--bone);
}
.want.on {
  border-color: var(--ok);
  background: color-mix(in srgb, var(--ok) 16%, transparent);
  color: var(--ok);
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
.small {
  font-size: var(--t-xs);
}
.credit {
  margin-top: var(--space-2);
}
@container content (max-width: 560px) {
  .fam {
    grid-template-columns: 16px minmax(0, 1fr) 52px;
  }
  .fam .small,
  .fam .badge {
    display: none;
  }
  .tiers td:nth-child(3),
  .tiers td:nth-child(4),
  .tiers td:nth-child(5) {
    display: none;
  }
}
</style>
