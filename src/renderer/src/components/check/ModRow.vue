<script setup lang="ts">
import { computed } from 'vue'

/** One line of the search: the whole line switches it, the two boxes set its range. */
const props = defineProps<{
  text: string
  enabled: boolean
  min: number | null
  max: number | null
  value: number | null
  /** What a unique's mod can roll. */
  bounds?: { min: number; max: number }
  tier?: number
  /** Small word after the line: desecrated, fractured, ... */
  tag?: string
  strong?: boolean
  hint?: string
}>()
const emit = defineEmits<{
  'update:enabled': [on: boolean]
  'update:min': [value: number | null]
  'update:max': [value: number | null]
}>()

/** The numbers stand out from the words, so a line can be read at a glance. */
const parts = computed(() => props.text.split(/([+-]?\d[\d,]*(?:\.\d+)?%?)/).map((t, i) => ({ t, num: i % 2 === 1 })))

function read(e: Event): number | null {
  const v = (e.target as HTMLInputElement).value.replace(',', '.')
  const n = Number(v)
  return v.trim() === '' || !Number.isFinite(n) ? null : n
}
const selectAll = (e: Event): void => (e.target as HTMLInputElement).select()

const step = computed(() => {
  const b = props.bounds
  return b && [b.min, b.max, props.value ?? 0].every(Number.isInteger) ? 1 : 0.1
})
const at = (v: number): number => {
  const b = props.bounds!
  return Math.max(0, Math.min(100, ((v - b.min) / (b.max - b.min)) * 100))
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
        <span v-if="tag" class="tag">{{ tag }}</span>
      </span>
    </label>
    <input
      class="field num"
      inputmode="decimal"
      :aria-label="`${text}, minimum`"
      placeholder="min"
      title="Right-click to clear"
      :value="min ?? ''"
      @focus="selectAll"
      @input="emit('update:min', read($event))"
      @contextmenu.prevent="emit('update:min', null)"
    />
    <input
      class="field num"
      inputmode="decimal"
      :aria-label="`${text}, maximum`"
      placeholder="max"
      title="Right-click to clear"
      :value="max ?? ''"
      @focus="selectAll"
      @input="emit('update:max', read($event))"
      @contextmenu.prevent="emit('update:max', null)"
    />
    <div v-if="bounds" class="roll" title="This copy's roll between the lowest and the highest. Drag to set the minimum.">
      <span class="num end">{{ bounds.min }}</span>
      <span class="track">
        <span class="searched" :style="{ left: `${from}%` }" />
        <span v-if="roll !== null" class="mark" :style="{ left: `${roll}%` }" />
        <input
          type="range"
          :min="bounds.min"
          :max="bounds.max"
          :step="step"
          :value="min ?? bounds.min"
          :aria-label="`${text}, minimum on its roll range`"
          @input="emit('update:min', Number(($event.target as HTMLInputElement).value))"
        />
      </span>
      <span class="num end">{{ bounds.max }}</span>
    </div>
  </li>
</template>

<style scoped>
.row {
  display: grid;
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
.field::placeholder {
  color: color-mix(in srgb, var(--bone-dim) 55%, transparent);
  font-weight: 400;
}
/* Where this copy's roll sits, lined up with the text above it. */
.roll {
  display: grid;
  grid-column: 1;
  grid-template-columns: auto 1fr auto;
  align-items: center;
  gap: 6px;
  padding: 0 var(--space-3) 2px 24px;
  color: var(--bone-dim);
  font-size: var(--t-xs);
  line-height: 14px;
}
.track {
  position: relative;
  height: 6px;
  border-radius: 3px;
  background: var(--stone-2);
}
.searched {
  position: absolute;
  inset: 0 0 0 auto;
  border-radius: 3px;
  background: color-mix(in srgb, var(--bone-dim) 45%, transparent);
}
.on .searched {
  background: color-mix(in srgb, var(--brass) 60%, transparent);
}
.mark {
  position: absolute;
  top: -3px;
  width: 3px;
  height: 12px;
  margin-left: -1.5px;
  border-radius: 1px;
  background: var(--bone);
  pointer-events: none;
}
/* The slider itself is only a place to drag; the bar under it is what you see. */
.track input {
  position: absolute;
  inset: -6px 0;
  width: 100%;
  height: 18px;
  margin: 0;
  opacity: 0;
  cursor: ew-resize;
}
.track:focus-within {
  box-shadow: var(--focus);
}
</style>
