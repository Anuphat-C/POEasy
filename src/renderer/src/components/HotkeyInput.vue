<script setup lang="ts">
import { ref } from 'vue'

/** Records a key combination in Electron accelerator form, e.g. "Alt+Shift+P". */
const props = defineProps<{ value: string; clearable?: boolean }>()
const emit = defineEmits<{ change: [combo: string] }>()

const recording = ref(false)

const KEY_NAMES: Record<string, string> = {
  ' ': 'Space',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Escape: 'Esc',
  '+': 'Plus'
}

function onKey(e: KeyboardEvent): void {
  if (!recording.value) return
  e.preventDefault()
  if (e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.shiftKey) {
    recording.value = false
    return
  }
  if (props.clearable && ['Backspace', 'Delete'].includes(e.key) && !e.ctrlKey && !e.altKey && !e.shiftKey) {
    recording.value = false
    return emit('change', '')
  }
  if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return
  const mods = [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean) as string[]
  // A hotkey needs a modifier, except the function keys, so normal typing in game is never caught.
  const isF = /^F\d{1,2}$/.test(e.key)
  if (!mods.length && !isF) return
  const key = KEY_NAMES[e.key] ?? (e.key.length === 1 ? e.key.toUpperCase() : e.key)
  recording.value = false
  const combo = [...mods, key].join('+')
  if (combo !== props.value) emit('change', combo)
}
</script>

<template>
  <button
    type="button"
    class="hotkey"
    :class="{ recording }"
    :aria-label="recording ? 'Press the new key combination' : value ? `Hotkey ${value}, click to change` : 'No hotkey, click to set one'"
    :title="clearable && value ? 'Click, then press the new keys, or Backspace for no key' : undefined"
    @click="recording = !recording"
    @keydown="onKey"
    @blur="recording = false"
  >
    <span v-if="recording">Press keys…</span>
    <kbd v-else-if="value">{{ value }}</kbd>
    <span v-else class="unset">Set a key</span>
  </button>
</template>

<style scoped>
.hotkey {
  min-width: 140px;
  height: 34px;
  padding: 0 var(--space-2);
  border: 1px dashed transparent;
  border-radius: var(--r-control);
  background: none;
  cursor: pointer;
  text-align: left;
}
.hotkey:hover {
  border-color: var(--stone-line);
}
.unset {
  color: var(--bone-dim);
}
.recording {
  border-color: var(--brass);
  color: var(--brass-hi);
}
</style>
