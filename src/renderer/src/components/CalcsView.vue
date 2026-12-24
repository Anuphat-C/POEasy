<script lang="ts">
import { reactive } from 'vue'
import type { CalcsQuery } from '@shared/calcs'

/** Kept while the app is open, so leaving the tab does not lose the skill picked or what was folded. */
const kept = reactive<{ build: string; query: CalcsQuery; folds: Record<string, boolean> }>({ build: '', query: {}, folds: {} })
</script>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { type BuildCalcs, type CalcsCell, type CalcsMode, type CalcsPart, type CalcsRow, type CalcsSection, findCalcs } from '@shared/calcs'
import { pobColor, pobPlain } from '@shared/pobText'
import CalcsSourceCard from './CalcsSourceCard.vue'
import PobText from './PobText.vue'

/** Path of Building's Calcs tab: every number of the build, and what it is made of. */
const props = defineProps<{
  /** Which build is open; another one starts from its own main skill. */
  build: string
  /** Changes when the build or the gear being tried does. */
  rev: string
  /** Names of the gear being tried. */
  trying: string[]
}>()

const calcs = ref<BuildCalcs | null>(null)
const error = ref('')
const working = ref(false)
let run = 0
async function load(): Promise<void> {
  if (kept.build !== props.build) {
    kept.build = props.build
    kept.query = {}
  }
  const mine = ++run
  working.value = true
  const answer = await window.poeasy.build.calcs({ ...kept.query })
  if (mine !== run) return
  working.value = false
  card.value = null
  error.value = answer.ok ? '' : answer.error
  if (answer.ok) calcs.value = answer.result
}
watch(() => [props.build, props.rev], () => void load())

function choose(patch: CalcsQuery): void {
  kept.query = { ...kept.query, ...patch }
  void load()
}
const chosen = computed(() => calcs.value?.chosen)
const choices = computed(() => calcs.value?.choices)
/** Another skill starts from its own setup, not from the last skill's part. */
const chooseGroup = (group: number): void => choose({ group, skill: undefined, statSet: undefined, part: undefined })
const chooseSkill = (skill: number): void => choose({ group: chosen.value?.group, skill, statSet: undefined, part: undefined })
const picked = (e: Event): number => Number((e.target as HTMLSelectElement).value)

const MODES: { id: CalcsMode; label: string; hint: string }[] = [
  { id: 'EFFECTIVE', label: 'Against an enemy', hint: 'Curses, debuffs and the enemy\'s resistances count too: your real damage.' },
  { id: 'COMBAT', label: 'In combat', hint: 'Charges and combat buffs count: your character sheet in a fight.' },
  { id: 'BUFFED', label: 'With auras', hint: 'Auras and buffs count: standing in your hideout with them on.' },
  { id: 'UNBUFFED', label: 'No buffs', hint: 'No auras, buffs or other skills count: standing in town.' }
]
const modeHint = computed(() => MODES.find((m) => m.id === chosen.value?.mode)?.hint)

/* ------------------------------------------------------------------ layout */
const find = ref('')
const found = computed(() => findCalcs(calcs.value?.sections ?? [], find.value))
const AREAS: { id: CalcsSection['area']; title: string }[] = [
  { id: 'offence', title: 'Damage' },
  { id: 'resources', title: 'Attributes, life and mana' },
  { id: 'defence', title: 'Defences' }
]
const areas = computed(() =>
  AREAS.map((a) => {
    const all = found.value.sections.filter((s) => s.area === a.id)
    const lists = [
      { kind: 'wide', list: all.filter((s) => s.wide) },
      { kind: 'small', list: all.filter((s) => !s.wide) }
    ]
    // Damage reads from the hit table down; defences from resistances and armour to what gets through.
    return { ...a, lists: a.id === 'defence' ? lists.reverse() : lists, any: all.length > 0 }
  }).filter((a) => a.any)
)
const key = (s: CalcsSection, p: CalcsPart): string => `${s.id}/${p.id}`
/** Closed at first where PoB closes them, and where the build has nothing but zeroes. */
const folded = (s: CalcsSection, p: CalcsPart): boolean =>
  find.value.trim() ? false : (kept.folds[key(s, p)] ?? (!!p.folded || p.rows.every((r) => !r.label || r.cells.every(idle))))
const fold = (s: CalcsSection, p: CalcsPart): void => void (kept.folds[key(s, p)] = !folded(s, p))
const tone = (s: CalcsSection): string | undefined => (s.color ? pobColor(s.color) : undefined)
/** A table when rows have several numbers; a plain list otherwise. */
const isTable = (p: CalcsPart): boolean => p.rows.some((r) => r.cells.length > 1)
/** Zeroes and untouched multipliers step back, so the numbers that matter stand out. */
const idle = (c: CalcsCell): boolean => /^(x 1|[-+x\s0.,%/sm()to]*)$/.test(pobPlain(c.text))

/* -------------------------------------------------- where a number comes from */
interface Card {
  id: string
  title: string
  cell: CalcsCell
  anchor: { left: number; right: number; top: number; bottom: number }
  pinned: boolean
}
const card = ref<Card | null>(null)
const heading = (p: CalcsPart, r: CalcsRow, i: number): string => {
  const column = isTable(p) ? pobPlain(p.rows.find((x) => !x.label)?.cells[i]?.text ?? '').replace(/:$/, '') : ''
  return [r.label, column && column !== 'All Types' && column !== 'Total' ? column : ''].filter(Boolean).join(', ')
}
function show(e: Event, id: string, p: CalcsPart, r: CalcsRow, i: number, pinned: boolean): void {
  const cell = r.cells[i]
  if (!cell.source?.length || (card.value?.pinned && !pinned)) return
  const { left, right, top, bottom } = (e.currentTarget as HTMLElement).getBoundingClientRect()
  card.value = { id, title: heading(p, r, i), cell, anchor: { left, right, top, bottom }, pinned }
}
function press(e: Event, id: string, p: CalcsPart, r: CalcsRow, i: number): void {
  if (card.value?.pinned && card.value.id === id) card.value = null
  else show(e, id, p, r, i, true)
}
function focused(e: FocusEvent, id: string, p: CalcsPart, r: CalcsRow, i: number): void {
  if ((e.currentTarget as HTMLElement).matches(':focus-visible')) show(e, id, p, r, i, false)
}
const leave = (): void => {
  if (card.value && !card.value.pinned) card.value = null
}
watch(find, () => (card.value = null))
void load()
</script>

<template>
  <div class="calcs" @wheel.passive="leave">
    <div v-if="calcs" class="bar">
      <label v-if="choices!.groups.length" class="pick">
        <span>Skill</span>
        <select class="field" :value="chosen!.group" @change="chooseGroup(picked($event))">
          <option v-for="(g, i) in choices!.groups" :key="i" :value="i + 1">{{ g }}</option>
        </select>
      </label>
      <label v-if="choices!.skills.length > 1" class="pick">
        <span>Active skill</span>
        <select class="field" :value="chosen!.skill" @change="chooseSkill(picked($event))">
          <option v-for="(g, i) in choices!.skills" :key="i" :value="i + 1">{{ g }}</option>
        </select>
      </label>
      <label v-if="choices!.statSets.length > 1" class="pick">
        <span>Stat set</span>
        <select class="field" :value="chosen!.statSet ?? 1" @change="choose({ group: chosen!.group, skill: chosen!.skill, statSet: picked($event) })">
          <option v-for="(g, i) in choices!.statSets" :key="i" :value="i + 1">{{ g }}</option>
        </select>
      </label>
      <label v-if="choices!.parts.length > 1" class="pick">
        <span>Skill part</span>
        <select class="field" :value="chosen!.part ?? 1" @change="choose({ group: chosen!.group, skill: chosen!.skill, part: picked($event) })">
          <option v-for="(g, i) in choices!.parts" :key="i" :value="i + 1">{{ g }}</option>
        </select>
      </label>
      <label v-if="choices!.hasMinion || chosen!.minion" class="pick">
        <span>Numbers for</span>
        <select class="field" :value="chosen!.minion ? 2 : 1" @change="choose({ minion: picked($event) === 2 })">
          <option :value="1">Your character</option>
          <option :value="2">The minion</option>
        </select>
      </label>
      <label class="pick" :title="modeHint">
        <span>Situation</span>
        <select class="field" :value="chosen!.mode" @change="choose({ mode: ($event.target as HTMLSelectElement).value as CalcsMode })">
          <option v-for="m in MODES" :key="m.id" :value="m.id" :title="m.hint">{{ m.label }}</option>
        </select>
      </label>
      <input v-model="find" class="field find" type="search" placeholder="Find a stat, item or passive" aria-label="Find a stat, item or passive" />
    </div>
    <p v-if="calcs" class="muted note" aria-live="polite">
      <template v-if="found.by === 'source' && found.sections.length">Every number that “{{ find.trim() }}” adds to. </template>
      <template v-else-if="find.trim() && !found.sections.length">Nothing here has “{{ find.trim() }}” in its name or its sources. </template>
      Point at a number to see how it is worked out and which item, passive or skill it comes from. Click to keep it open.
      <template v-if="trying.length"> Counts {{ trying.join(', ') }}, which you are trying on.</template>
    </p>

    <p v-if="error" class="error-text" role="alert">{{ error }}</p>
    <p v-else-if="!calcs && working" class="muted">Path of Building is working out the numbers…</p>

    <div v-if="calcs" class="areas" :class="{ working }">
      <section v-for="a in areas" :key="a.id" class="area">
        <h3>{{ a.title }}</h3>
        <div v-for="{ kind, list } in a.lists" :key="kind" :class="kind">
          <article v-for="s in list" :key="s.id" class="box" :style="{ '--tone': tone(s) }">
            <template v-for="p in s.parts" :key="p.id">
              <button class="head" :aria-expanded="!folded(s, p)" @click="fold(s, p)">
                <span class="name">{{ p.label }}</span>
                <span v-if="p.extra" class="extra num"><PobText :text="p.extra" /></span>
                <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true" :class="{ shut: folded(s, p) }">
                  <path d="M1.5 3.5 5 7l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.6" />
                </svg>
              </button>
              <div v-if="!folded(s, p)" class="scroll">
                <table :class="{ grid: isTable(p) }">
                  <tbody>
                    <tr v-for="(r, ri) in p.rows" :key="ri" :class="{ names: !r.label }">
                      <th :scope="r.label ? 'row' : undefined" :style="r.color ? { color: pobColor(r.color) } : undefined">{{ r.label }}</th>
                      <td v-for="(c, ci) in r.cells" :key="ci" class="num" :class="{ idle: idle(c) }">
                        <button
                          v-if="c.source"
                          class="cell"
                          data-calc
                          :class="{ on: card?.id === `${key(s, p)}/${ri}/${ci}` }"
                          @pointerenter="show($event, `${key(s, p)}/${ri}/${ci}`, p, r, ci, false)"
                          @pointerleave="leave"
                          @focus="focused($event, `${key(s, p)}/${ri}/${ci}`, p, r, ci)"
                          @blur="leave"
                          @click="press($event, `${key(s, p)}/${ri}/${ci}`, p, r, ci)"
                        >
                          <PobText :text="c.text" />
                        </button>
                        <PobText v-else :text="r.label ? c.text : c.text.replace(/:$/, '')" />
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </template>
          </article>
        </div>
      </section>
    </div>

    <CalcsSourceCard
      v-if="card"
      :title="card.title"
      :value="card.cell.text"
      :source="card.cell.source!"
      :anchor="card.anchor"
      :pinned="card.pinned"
      :find="found.by === 'source' ? find : ''"
      @close="card = null"
    />
  </div>
</template>

<style scoped>
.calcs {
  display: grid;
  gap: var(--space-3);
  min-width: 0;
}
.bar {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  gap: var(--space-2) var(--space-3);
}
.pick {
  display: grid;
  gap: 2px;
}
.pick span {
  font-size: var(--t-xs);
  color: var(--bone-dim);
}
.pick select {
  max-width: 230px;
}
.find {
  flex: 1 1 220px;
  max-width: 340px;
  margin-left: auto;
}
.note {
  margin: 0;
  font-size: var(--t-xs);
}
.areas {
  display: grid;
  gap: var(--space-5);
  transition: opacity 0.15s;
}
.areas.working {
  opacity: 0.55;
}
.area {
  min-width: 0;
}
.area h3 {
  margin: 0 0 var(--space-2);
  font-size: var(--t-md);
  font-weight: 600;
}
.small {
  columns: 3 280px;
  column-gap: var(--space-3);
  /* The last box of the longest column loses its own margin. */
  margin-bottom: var(--space-3);
}
.box {
  margin-bottom: var(--space-3);
  border: 1px solid var(--stone-line);
  border-top: 2px solid var(--tone, var(--stone-line));
  background: var(--stone-1);
  break-inside: avoid;
}
.head {
  display: flex;
  align-items: baseline;
  gap: var(--space-2);
  width: 100%;
  padding: var(--space-1) var(--space-3);
  border: 0;
  background: none;
  text-align: left;
  cursor: pointer;
}
.scroll + .head,
.head + .head {
  border-top: 1px solid var(--stone-line);
}
.head:hover {
  background: var(--stone-2);
}
.name {
  font-weight: 600;
}
.extra {
  flex: 1;
  color: var(--bone-dim);
}
.head svg {
  flex: none;
  align-self: center;
  margin-left: auto;
  color: var(--bone-dim);
}
.shut {
  transform: rotate(-90deg);
}
.scroll {
  overflow-x: auto;
  padding: 0 var(--space-2) var(--space-2) var(--space-3);
}
table {
  width: 100%;
  border-collapse: collapse;
}
th {
  padding: 1px var(--space-3) 1px 0;
  color: var(--bone-dim);
  font-weight: 400;
  text-align: left;
  white-space: nowrap;
}
td {
  padding: 1px 0;
  font-weight: 600;
  text-align: right;
}
.grid th {
  width: 150px;
}
.grid td {
  min-width: 88px;
  white-space: nowrap;
}
/* Over the full width a plain list keeps its values by their names. */
.wide table:not(.grid) {
  width: auto;
}
.wide table:not(.grid) th {
  width: 150px;
}
.wide table:not(.grid) td {
  text-align: left;
}
.names td {
  color: var(--bone-dim);
  font-weight: 500;
}
.cell {
  padding: 0 var(--space-1);
  border: 0;
  border-radius: var(--r-frame);
  background: none;
  font-weight: inherit;
  text-align: inherit;
  cursor: help;
}
.cell:hover,
.cell.on {
  background: color-mix(in srgb, var(--brass) 28%, transparent);
}
td > span:only-child {
  padding: 0 var(--space-1);
}
.idle {
  color: color-mix(in srgb, var(--bone-dim) 75%, transparent);
  font-weight: 400;
}
@container content (max-width: 620px) {
  .find {
    max-width: none;
    margin-left: 0;
  }
}
</style>
