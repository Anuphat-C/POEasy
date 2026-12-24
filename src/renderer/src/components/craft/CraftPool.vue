<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { type Bench, type CraftItem, type OmenId, type PoolMod, canApply, currencyInfo, modOf, modText, nextModOdds } from '@shared/craft'
import { canAddByHand } from '@shared/craftEdit'
import { RUNE } from '@shared/craftExpedition'
import type { Targets } from '@shared/craftSim'
import { type TagFilter, cycleTag, passesTags, tagsIn, tagsOf } from '@shared/craftTags'

/**
 * Every mod the base can have, by family, with the chance the currency in focus adds it. Pressing
 * a tier puts it on the item or takes it off again; tags narrow the list.
 */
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
const filter = defineModel<TagFilter>('filter', { required: true })
const emit = defineEmits<{ toggle: [mod: PoolMod] }>()

type Side = 'Prefix' | 'Suffix' | 'Rune' | 'Essence' | 'Alloy' | 'Desecrated' | 'Otherworldly' | 'Genesis' | 'Blood' | 'Corrupted'
const SIDES: { id: Side; label: string; note?: string }[] = [
  { id: 'Prefix', label: 'Prefixes' },
  { id: 'Suffix', label: 'Suffixes' },
  { id: 'Rune', label: 'Rune' },
  { id: 'Essence', label: 'Essence', note: 'These come only from essences.' },
  { id: 'Alloy', label: 'Alloy', note: 'These come only from Alloys (Expedition).' },
  { id: 'Desecrated', label: 'Abyss', note: 'These come only from bones, revealed at the Well of Souls.' },
  { id: 'Otherworldly', label: 'Otherworldly', note: 'These come only from an Altered Collarbone, revealed at the Well of Souls.' },
  { id: 'Genesis', label: 'Genesis Tree', note: 'Only jewellery born from the Genesis Tree (Breach) has these. No currency adds them, but you can put them on by hand.' },
  { id: 'Blood', label: 'Bloodmark', note: 'These come only from Bloodvials, at the Reforging Bench.' },
  { id: 'Corrupted', label: 'Corrupted', note: 'Enchantments a Vaal Orb can add. An item holds one.' }
]
const side = ref<Side>('Prefix')
const sources = computed<Record<Side, PoolMod[]>>(() => {
  const b = props.bench
  const all = [...b.byId.values()]
  return {
    Prefix: b.pool.filter((m) => m.type === 'Prefix'),
    Suffix: b.pool.filter((m) => m.type === 'Suffix'),
    Rune: b.runeMods,
    Essence: all.filter((m) => m.pool === 'essence'),
    Alloy: all.filter((m) => m.pool === 'alloy'),
    Desecrated: b.desecrated,
    Otherworldly: b.otherworldly,
    Genesis: all.filter((m) => m.pool === 'genesis'),
    Blood: all.filter((m) => m.pool === 'bloodmark'),
    Corrupted: all.filter((m) => m.pool === 'corrupted')
  }
})
const sides = computed(() => SIDES.filter((s) => sources.value[s.id].length))
watch(sides, (list) => {
  if (!list.some((s) => s.id === side.value)) side.value = 'Prefix'
})
const runeName = (m: PoolMod): string => (m.rune ? (RUNE.get(m.rune)?.name ?? '') : '')
const note = computed(() => {
  if (side.value !== 'Rune') return SIDES.find((s) => s.id === side.value)?.note
  const runes = [...new Set(props.bench.runeMods.map((m) => m.rune!))].map((id) => RUNE.get(id)!)
  const names = runes.map((r) => `${r.name} (${r.mods})`).join(' or ')
  return `Any currency can roll these once ${names} is in a socket. Their real weights are not known, so each counts as a typical mod.`
})
const lords = /^(amanamu|kurgal|ulaman)_mod$/
const tags = computed(() =>
  tagsIn(Object.values(sources.value).flat()).filter((t) => side.value === 'Desecrated' || !lords.test(t.id) || filter.value.has(t.id))
)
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
  const idsOnItem = new Set([...props.item.mods.map((r) => r.id), props.item.enchant?.id])
  const source = sources.value[side.value].filter((m) => passesTags(m, filter.value))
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
        blocked: tiers[0].type !== 'Corrupted' && !tiers.some((m) => idsOnItem.has(m.id)) && groupsOnItem.has(tiers[0].group),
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
const onItem = (m: PoolMod): boolean => props.item.enchant?.id === m.id || props.item.mods.some((r) => r.id === m.id)
/** What the family's own button does: take the mod off, or put its best tier this item can have on. */
const best = (f: Family): PoolMod => f.tiers.find(onItem) ?? f.tiers.find((m) => m.level <= props.item.itemLevel) ?? f.tiers[0]
/** Why the mod cannot be put on, for the tooltip. */
const why = (m: PoolMod): string | undefined => (onItem(m) ? undefined : canAddByHand(props.bench, props.item, m).reason)
const TAG_STATE = { only: 'Showing only these. Press to hide them instead.', not: 'Hidden. Press to stop filtering by it.' }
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
        <button v-for="s in sides" :key="s.id" role="tab" :aria-selected="side === s.id" :class="{ on: side === s.id }" @click="side = s.id">
          {{ s.label }}
        </button>
      </div>
    </div>
    <div class="filter" role="group" aria-label="Filter by tag">
      <button
        v-for="t in tags"
        :key="t.id"
        :class="filter.get(t.id)"
        :style="{ '--tag': t.color ?? 'var(--bone)' }"
        :title="filter.has(t.id) ? TAG_STATE[filter.get(t.id)!] : `Show only ${t.label.toLowerCase()} mods. Press again to hide them.`"
        @click="filter = cycleTag(filter, t.id)"
      >
        {{ filter.get(t.id) === 'not' ? `Not ${t.label.toLowerCase()}` : t.label }}
      </button>
      <button v-if="filter.size" class="reset" @click="filter = new Map()">Clear filter</button>
    </div>
    <p v-if="note" class="muted small">{{ note }}</p>
    <p v-if="!families.length" class="muted">No mod here has these tags.</p>
    <ul class="families">
      <li v-for="f in families" :key="f.key" :class="{ on: f.onItem, blocked: f.blocked, none: !f.chance }">
        <div class="fam-row">
          <button class="fam" :aria-expanded="open.has(f.key)" @click="toggle(f.key)">
            <span class="caret" aria-hidden="true">{{ open.has(f.key) ? '−' : '+' }}</span>
            <span class="fam-text">{{ f.text }}<span v-if="f.tiers[0].rune" class="tag">{{ runeName(f.tiers[0]) }}</span><span v-for="t in tagsOf(f.tiers[0])" :key="t.id" class="tag" :style="{ color: t.color }">{{ t.label }}</span></span>
            <span v-if="f.onItem" class="badge">On the item</span>
            <span v-else-if="f.blocked" class="badge dim">Kind taken</span>
            <span class="muted small">{{ f.tiers.length === 1 ? '1 tier' : `${f.tiers.length} tiers` }}</span>
            <span class="num chance">{{ pct(f.chance) }}</span>
          </button>
          <button class="want put" :disabled="!!why(best(f))" :title="why(best(f)) ?? (f.onItem ? 'Take it off the item' : 'Put the best tier on the item')" @click="emit('toggle', best(f))">
            {{ f.onItem ? 'Remove' : 'Add' }}
          </button>
          <button v-if="side === 'Prefix' || side === 'Suffix' || side === 'Rune'" class="want" :class="{ on: targets.has(f.key) }" :aria-pressed="targets.has(f.key)" @click="toggleWant(f)">
            {{ targets.has(f.key) ? 'Wanted' : 'Want' }}
          </button>
        </div>
        <table v-if="open.has(f.key)" class="tiers">
          <tbody>
            <tr v-for="m in f.tiers" :key="m.id" :class="{ high: !!why(m), now: onItem(m) }" :title="why(m)" @click="!why(m) && emit('toggle', m)">
              <td class="t">T{{ m.tier }}</td>
              <td>{{ modText(m).join(', ') }}</td>
              <td class="muted">{{ m.affix }}</td>
              <td class="num muted">level {{ m.level }}</td>
              <td class="num muted" title="Roll weight">{{ bench.weight(m).toLocaleString() }}</td>
              <td class="num chance">{{ m.level > item.itemLevel ? 'item level too low' : pct(odds.get(m.id) ?? 0) }}</td>
              <td class="act"><button :disabled="!!why(m)" @click.stop="emit('toggle', m)">{{ onItem(m) ? 'Remove' : 'Add' }}</button></td>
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
  flex-wrap: wrap;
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
/* Named columns, so the numbers line up whether or not the row has a badge. */
.fam > * {
  grid-row: 1;
}
.fam > .small {
  grid-column: 4;
}
.fam > .chance {
  grid-column: 5;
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
.want:hover:not(:disabled) {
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
.tiers tr {
  cursor: pointer;
}
.tiers tr:hover {
  background: var(--stone-2);
}
.tiers tr.high {
  opacity: 0.45;
  cursor: default;
}
.tiers tr.now {
  color: var(--brass-hi);
}
.act {
  width: 56px;
  text-align: right;
}
.act button {
  padding: 0;
  border: 0;
  background: none;
  color: var(--brass-hi);
  cursor: pointer;
}
.act button:disabled {
  visibility: hidden;
}
.put {
  min-width: 58px;
}
.want:disabled {
  opacity: 0.35;
  cursor: default;
}
/* Inline blocks, so a long row of tags can wrap between them. */
.tag {
  display: inline-block;
  margin-left: var(--space-2);
  color: var(--bone-dim);
  font-size: 11px;
  opacity: 0.85;
}
.filter {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.filter button {
  padding: 2px var(--space-2);
  border: 1px solid var(--stone-line);
  border-radius: var(--r-control);
  background: var(--stone-0);
  color: var(--tag);
  font-size: var(--t-xs);
  cursor: pointer;
}
.filter button:hover {
  border-color: var(--tag);
}
.filter button.only {
  border-color: var(--tag);
  background: color-mix(in srgb, var(--tag) 24%, var(--stone-0));
  font-weight: 600;
}
.filter button.not {
  border-style: dashed;
  border-color: var(--tag);
  text-decoration: line-through;
}
.filter .reset {
  --tag: var(--brass-hi);
  border-color: transparent;
  background: none;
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
  .fam > .chance {
    grid-column: 3;
  }
  .fam .small,
  .fam .tag,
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
