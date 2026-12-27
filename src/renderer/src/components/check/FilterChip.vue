<script setup lang="ts">
import { stepped } from '@shared/format'
import { wheelStep } from './wheel'

/**
 * One search condition as a button: press the name to switch it on or off, type in its number to
 * change it. A lit frame means the search uses it.
 */
const props = defineProps<{
  label: string
  on: boolean
  hint?: string
  /** Red instead of brass, for corrupted. */
  danger?: boolean
  /** Shows a number to edit; leave out for a plain switch. */
  min?: number | null
}>()
const emit = defineEmits<{ toggle: []; 'update:min': [value: number | null] }>()

function read(e: Event): void {
  const v = (e.target as HTMLInputElement).value.replace(',', '.')
  const n = Number(v)
  emit('update:min', v.trim() === '' || !Number.isFinite(n) ? null : n)
}
/** One up or down with the arrow keys, without reaching for the digits. */
function step(by: 1 | -1, large = false): void {
  emit('update:min', Math.max(0, stepped(props.min ?? 0, by, large)))
}
function turn(e: WheelEvent): void {
  const by = wheelStep(e)
  if (by) step(by, e.shiftKey)
}
</script>

<template>
  <span class="chip" :class="{ on, danger }" :title="hint">
    <button type="button" :aria-pressed="on" @click="emit('toggle')">
      <slot>{{ label }}</slot>
    </button>
    <input
      v-if="min !== undefined"
      class="num"
      inputmode="numeric"
      :aria-label="`${label} at least`"
      :value="min ?? ''"
      placeholder="any"
      @input="read"
      @focus="($event.target as HTMLInputElement).select()"
      @keydown.up.prevent="step(1, $event.shiftKey)"
      @keydown.down.prevent="step(-1, $event.shiftKey)"
      @wheel="turn"
    />
  </span>
</template>

<style scoped>
.chip {
  display: inline-flex;
  align-items: stretch;
  max-width: 100%;
  height: 28px;
  border: 1px solid transparent;
  border-radius: var(--r-control);
  background: var(--stone-1);
  color: var(--bone-dim);
}
.chip:hover {
  background: var(--stone-2);
}
.chip.on {
  border-color: var(--brass);
  color: var(--bone);
}
.chip.danger.on {
  border-color: var(--bad);
  color: var(--bad);
}
button {
  overflow: hidden;
  min-width: 0;
  padding: 0 var(--space-2);
  border: 0;
  border-radius: var(--r-control);
  background: none;
  font-weight: 500;
  text-overflow: ellipsis;
  white-space: nowrap;
  cursor: pointer;
}
input {
  width: 34px;
  padding: 0;
  border: 0;
  border-left: 1px solid var(--stone-line);
  border-radius: 0 var(--r-control) var(--r-control) 0;
  background: none;
  font-weight: 700;
  text-align: center;
}
input:hover {
  background: rgb(255 255 255 / 0.05);
}
</style>
