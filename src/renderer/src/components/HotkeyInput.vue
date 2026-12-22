<script setup lang="ts">
import { ref } from 'vue'

/** Records a key combination in Electron accelerator form, e.g. "Alt+Shift+P". */
const props = defineProps<{ value: string }>()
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
    :aria-label="recording ? 'Press the new key combination' : `Hotkey ${value}, click to change`"
    @click="recording = !recording"
    @keydown="onKey"
    @blur="recording = false"
  >
    <kbd v-if="!recording">{{ value }}</kbd>
    <span v-else>Press keys…</span>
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
.recording {
  border-color: var(--brass);
  color: var(--brass-hi);
}
</style>
