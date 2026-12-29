<script setup lang="ts">
import { ref } from 'vue'
import { hotkeyFrom } from '@shared/hotkeys'

/** Records a key combination in Electron accelerator form, e.g. "Alt+Shift+P". */
const props = defineProps<{ value: string; clearable?: boolean; label?: string }>()
const emit = defineEmits<{ change: [combo: string] }>()

const recording = ref(false)
/** A key that was pressed alone but only works with Ctrl, Alt or Shift. */
const needs = ref('')

function record(on: boolean): void {
  recording.value = on
  needs.value = ''
}

function onKey(e: KeyboardEvent): void {
  if (!recording.value) return
  e.preventDefault()
  const alone = !e.ctrlKey && !e.altKey && !e.shiftKey
  if (e.key === 'Escape' && alone) return record(false)
  if (props.clearable && ['Backspace', 'Delete'].includes(e.key) && alone) {
    record(false)
    return emit('change', '')
  }
  const pressed = hotkeyFrom(e)
  if (!pressed) return
  if ('needs' in pressed) {
    needs.value = pressed.needs
    return
  }
  record(false)
  if (pressed.combo !== props.value) emit('change', pressed.combo)
}
</script>

<template>
  <button
    type="button"
    class="hotkey"
    :class="{ recording }"
    :aria-label="
      (label ? `${label}: ` : '') +
      (recording ? 'press the new key combination' : value ? `hotkey ${value}, click to change` : 'no hotkey, click to set one')
    "
    :title="clearable && value ? 'Click, then press the new keys, or Backspace for no key' : 'Click, then press the new keys'"
    @click="record(!recording)"
    @keydown="onKey"
    @blur="record(false)"
  >
    <span v-if="needs" role="status">Hold Ctrl, Alt or Shift with {{ needs }}</span>
    <span v-else-if="recording">Press keys…</span>
    <template v-else-if="value">
      <kbd>{{ value }}</kbd>
      <span class="change">Change</span>
    </template>
    <span v-else class="unset">Set a key</span>
  </button>
</template>

<style scoped>
.hotkey {
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  min-width: 170px;
  height: 34px;
  padding: 0 var(--space-3) 0 var(--space-2);
  border: 1px solid var(--stone-line);
  border-radius: var(--r-control);
  background: none;
  cursor: pointer;
  text-align: left;
  white-space: nowrap;
}
.hotkey:hover {
  border-color: var(--brass);
}
.change {
  color: var(--bone-dim);
  font-size: var(--t-xs);
}
.hotkey:hover .change {
  color: var(--brass-hi);
}
.unset {
  color: var(--bone-dim);
}
.recording {
  border-color: var(--brass);
  color: var(--brass-hi);
}
</style>
