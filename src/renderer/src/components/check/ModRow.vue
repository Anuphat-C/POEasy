<script setup lang="ts">
import { computed } from 'vue'
import { stepped } from '@shared/format'
import { wheelStep } from './wheel'

/** One line of the search: the whole line switches it, the two boxes set its range. */
const props = defineProps<{
  text: string
  enabled: boolean
  min: number | null
  max: number | null
  value: number | null
  /** The ends of the bar for the minimum. */
  bounds?: { min: number; max: number }
  tier?: number
  /** Small word after the line: desecrated, fractured, ... */
  tag?: string
  /** Makes the word a switch: whether only items that got the mod this way are searched. */
  only?: boolean
  strong?: boolean
  /** The search has no upper end for this line. */
  noMax?: boolean
  hint?: string
}>()
const emit = defineEmits<{
  'update:enabled': [on: boolean]
  'update:min': [value: number | null]
  'update:max': [value: number | null]
  'update:only': [on: boolean]
}>()

/** The numbers stand out from the words, so a line can be read at a glance. */
const parts = computed(() => props.text.split(/([+-]?\d[\d,]*(?:\.\d+)?%?)/).map((t, i) => ({ t, num: i % 2 === 1 })))

function read(e: Event): number | null {
  const v = (e.target as HTMLInputElement).value.replace(',', '.')
  const n = Number(v)
  return v.trim() === '' || !Number.isFinite(n) ? null : n
}
const BOX_HINT = 'Click, then turn the mouse wheel or press the arrow keys to change it. Right-click to clear.'
/** An empty box starts from the item's own number. */
function nudge(which: 'min' | 'max', by: 1 | -1, large = false): void {
  const v = props[which] === null ? (props.value ?? 0) : stepped(props[which]!, by, large)
  if (which === 'min') emit('update:min', v)
  else emit('update:max', v)
}
function turn(which: 'min' | 'max', e: WheelEvent): void {
  const by = wheelStep(e)
  if (by) nudge(which, by, e.shiftKey)
}
const selectAll = (e: Event): void => (e.target as HTMLInputElement).select()

const step = computed(() => {
  const b = props.bounds
  return b && [b.min, b.max, props.value ?? 0].every(Number.isInteger) ? 1 : 0.1
})
/** Where a number sits on the bar, 0 to 1. */
const at = (v: number): number => {
  const b = props.bounds!
  return Math.max(0, Math.min(1, (v - b.min) / (b.max - b.min)))
}
const from = computed(() => (props.bounds ? at(props.min ?? props.bounds.min) : 0))
const roll = computed(() => (props.bounds && props.value !== null ? at(props.value) : null))
</script>

<template>
  <li class="row" :class="{ on: enabled }" :title="hint">
    <label class="line">
      <input type="checkbox" :checked="enabled" @change="emit('update:enabled', ($event.target as HTMLInputElement).checked)" />
      <span class="text" :class="{ strong }">
        <template v-for="(p, i) in parts" :key="i"
          ><b v-if="p.num" class="num">{{ p.t }}</b
          ><template v-else>{{ p.t }}</template></template
        >
        <span v-if="tier" class="tier num" :class="{ top: tier === 1 }" :title="`Tier ${tier}; 1 is the best`">T{{ tier }}</span>
        <button
          v-if="tag && only !== undefined"
          type="button"
          class="only"
          :aria-pressed="only"
          :title="only ? `Searching only items where this mod is ${tag}. Press to take it however an item got it.` : `Searched however an item got it. Press for only items where this mod is ${tag}.`"
          @click.prevent="emit('update:only', !only)"
        >
          {{ tag }}{{ only ? ' only' : '' }}
        </button>
        <span v-else-if="tag" class="tag">{{ tag }}</span>
      </span>
    </label>
    <input
      class="field num"
      inputmode="decimal"
      :aria-label="`${text}, minimum`"
      placeholder="min"
      :title="BOX_HINT"
      :value="min ?? ''"
      @focus="selectAll"
      @wheel="turn('min', $event)"
      @keydown.up.prevent="nudge('min', 1, $event.shiftKey)"
      @keydown.down.prevent="nudge('min', -1, $event.shiftKey)"
      @input="emit('update:min', read($event))"
      @contextmenu.prevent="emit('update:min', null)"
    />
    <span v-if="noMax" />
    <input
      v-else
      class="field num max"
      :class="{ set: max !== null }"
      inputmode="decimal"
      :aria-label="`${text}, maximum`"
      placeholder="max"
      :title="BOX_HINT"
      :value="max ?? ''"
      @focus="selectAll"
      @wheel="turn('max', $event)"
      @keydown.up.prevent="nudge('max', 1, $event.shiftKey)"
      @keydown.down.prevent="nudge('max', -1, $event.shiftKey)"
      @input="emit('update:max', read($event))"
      @contextmenu.prevent="emit('update:max', null)"
    />
    <div v-if="bounds" class="roll">
      <span class="track" :style="{ '--from': from }">
        <span class="fill" />
        <span v-if="roll !== null" class="mark" :style="{ '--at': roll }" />
        <input
          type="range"
          :min="bounds.min"
          :max="bounds.max"
          :step="step"
          :value="min ?? bounds.min"
          :aria-label="`${text}, minimum on the bar`"
          :title="`Drag to set the minimum, ${bounds.min} to ${bounds.max}. The line marks this item's roll: ${value}`"
          @input="emit('update:min', Number(($event.target as HTMLInputElement).value))"
        />
      </span>
    </div>
  </li>
</template>

<style scoped>
.row {
  display: grid;
  position: relative;
  grid-template-columns: 1fr 50px 50px;
  align-items: center;
  gap: 0 2px;
  padding: 3px var(--space-3) 3px 9px;
  border-left: 3px solid transparent;
}
.row:hover {
  background: rgb(255 255 255 / 0.03);
}
.row.on {
  border-left-color: var(--brass);
  background: rgb(201 164 92 / 0.07);
}
.line {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
  min-height: 26px;
  padding-right: var(--space-1);
  cursor: pointer;
}
input[type='checkbox'] {
  flex: none;
  width: 16px;
  height: 16px;
  margin: 0;
  accent-color: var(--brass);
  cursor: pointer;
}
.text {
  color: var(--bone-dim);
  font-size: var(--t-sm);
  line-height: 1.25;
}
.on .text,
.line:hover .text {
  color: var(--bone);
}
.text b {
  color: var(--bone);
  font-weight: 700;
}
.only {
  height: 18px;
  margin-left: 6px;
  padding: 0 5px;
  border: 1px solid color-mix(in srgb, var(--brass) 45%, transparent);
  border-radius: var(--r-control);
  background: none;
  color: var(--brass);
  font-size: var(--t-xs);
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
}
.only:hover {
  border-color: var(--brass-hi);
}
.only[aria-pressed='true'] {
  background: var(--brass);
  color: var(--brass-ink);
  font-weight: 600;
}
.strong {
  font-weight: 600;
}
.tier,
.tag {
  margin-left: 6px;
  color: var(--bone-dim);
  font-size: var(--t-xs);
  white-space: nowrap;
}
.tier.top,
.tag {
  color: var(--brass);
}
.field {
  width: 50px;
  height: 26px;
  padding: 0 4px;
  border-color: transparent;
  background: var(--stone-1);
  color: var(--bone-dim);
  text-align: center;
}
.on .field {
  color: var(--bone);
  font-weight: 600;
}
/* An upper limit is rarely wanted, so its box waits until the line is in use. */
.max:not(.set) {
  opacity: 0;
}
.on .max,
.row:hover .max,
.max:focus {
  opacity: 1;
}
.field::placeholder {
  color: color-mix(in srgb, var(--bone-dim) 55%, transparent);
  font-weight: 400;
}
/* The roll range lies along the foot of the line, so that it takes no room of its own: a handle for
   the minimum, and a mark where this item rolled. */
.roll {
  position: absolute;
  right: 122px;
  bottom: -1px;
  left: 33px;
  z-index: 1;
}
.row:has(.roll) {
  padding-bottom: 8px;
}
.track {
  --thumb: 10px;
  display: block;
  position: relative;
  height: 12px;
}
.track::before,
.fill {
  position: absolute;
  top: 5px;
  right: 0;
  left: 0;
  height: 2px;
  background: var(--stone-line);
  content: '';
}
/* The browser keeps the handle inside the bar, so its middle travels one handle less than the bar. */
.fill {
  right: auto;
  width: calc(var(--thumb) / 2 + var(--from) * (100% - var(--thumb)));
  background: color-mix(in srgb, var(--bone-dim) 60%, transparent);
}
.on .fill {
  background: var(--brass);
}
.mark {
  position: absolute;
  top: 2px;
  left: calc(var(--thumb) / 2 + var(--at) * (100% - var(--thumb)) - 1px);
  width: 2px;
  height: 8px;
  background: var(--bone-dim);
}
.track input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 12px;
  margin: 0;
  padding: 0;
  border: 0;
  outline: none;
  background: none;
  box-shadow: none;
  appearance: none;
  cursor: pointer;
}
.track input::-webkit-slider-thumb {
  width: var(--thumb);
  height: var(--thumb);
  border: 2px solid var(--stone-0);
  border-radius: 50%;
  background: var(--bone-dim);
  box-shadow: 0 0 0 1px var(--bone-dim);
  appearance: none;
  cursor: grab;
}
.on .track input::-webkit-slider-thumb {
  background: var(--brass-hi);
  box-shadow: 0 0 0 1px var(--brass-hi);
}
/* The handle shows where it can be used. */
.row:not(.on, :hover, :focus-within) .track input::-webkit-slider-thumb {
  opacity: 0;
}
.track input:active::-webkit-slider-thumb {
  cursor: grabbing;
}
.track input:hover::-webkit-slider-thumb,
.track input:focus-visible::-webkit-slider-thumb {
  box-shadow: 0 0 0 3px var(--brass-hi);
}
</style>
