<script lang="ts">
export interface MenuItem {
  id: string
  label: string
  /** Shown with a tick, for things that are on. */
  on?: boolean
  danger?: boolean
  disabled?: boolean
  /** A line above, to set it apart. */
  apart?: boolean
}
</script>

<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'

/** A right-click menu at the mouse. Closes on a choice, Escape, or a click anywhere else. */
const props = defineProps<{ x: number; y: number; items: MenuItem[]; label: string }>()
const emit = defineEmits<{ pick: [id: string]; close: [] }>()

const el = ref<HTMLElement | null>(null)
const at = ref({ left: props.x, top: props.y })
const before = document.activeElement as HTMLElement | null

onMounted(async () => {
  await nextTick()
  const box = el.value!.getBoundingClientRect()
  at.value = {
    left: Math.max(4, Math.min(props.x, window.innerWidth - box.width - 4)),
    top: Math.max(4, Math.min(props.y, window.innerHeight - box.height - 4))
  }
  el.value!.focus({ preventScroll: true })
  window.addEventListener('pointerdown', outside, { capture: true })
  window.addEventListener('wheel', close, { passive: true })
  window.addEventListener('blur', close)
})
onBeforeUnmount(() => {
  window.removeEventListener('pointerdown', outside, { capture: true })
  window.removeEventListener('wheel', close)
  window.removeEventListener('blur', close)
  if (el.value?.contains(document.activeElement)) before?.focus?.({ preventScroll: true })
})
const close = (): void => emit('close')
function outside(e: PointerEvent): void {
  if (!el.value?.contains(e.target as Node)) close()
}
function onKey(e: KeyboardEvent): void {
  const buttons = [...el.value!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
  const now = buttons.indexOf(document.activeElement as HTMLButtonElement)
  if (e.key === 'Escape' || e.key === 'Tab') close()
  else if (e.key === 'ArrowDown') buttons[(now + 1) % buttons.length]?.focus()
  else if (e.key === 'ArrowUp') buttons[(now - 1 + buttons.length) % buttons.length]?.focus()
  else return
  e.preventDefault()
  e.stopPropagation()
}
</script>

<template>
  <Teleport to="body">
    <div ref="el" class="menu" role="menu" tabindex="-1" :aria-label="label" :style="{ left: `${at.left}px`, top: `${at.top}px` }" @keydown="onKey" @contextmenu.prevent>
      <button
        v-for="i in items"
        :key="i.id"
        :role="i.on === undefined ? 'menuitem' : 'menuitemcheckbox'"
        :aria-checked="i.on"
        :class="{ danger: i.danger, apart: i.apart }"
        :disabled="i.disabled"
        @click="emit('pick', i.id)"
      >
        <span>{{ i.label }}</span>
        <span v-if="i.on" aria-hidden="true">✓</span>
      </button>
    </div>
  </Teleport>
</template>

<style scoped>
.menu {
  position: fixed;
  z-index: 70;
  display: grid;
  min-width: 190px;
  padding: var(--space-1);
  border: 1px solid color-mix(in srgb, var(--brass) 45%, var(--stone-line));
  border-radius: var(--r-frame);
  background: var(--stone-1);
  box-shadow: 0 10px 28px rgb(0 0 0 / 55%);
  outline: none;
}
button {
  display: flex;
  justify-content: space-between;
  gap: var(--space-4);
  padding: 6px var(--space-3);
  border: 0;
  border-radius: var(--r-frame);
  background: none;
  text-align: left;
  cursor: pointer;
}
button:hover:not(:disabled),
button:focus-visible {
  background: color-mix(in srgb, var(--brass) 22%, transparent);
  box-shadow: none;
  outline: none;
}
button:disabled {
  color: color-mix(in srgb, var(--bone-dim) 60%, transparent);
  cursor: default;
}
.apart {
  margin-top: 5px;
}
.apart::before {
  position: absolute;
  right: var(--space-2);
  left: var(--space-2);
  margin-top: -9px;
  border-top: 1px solid var(--stone-line);
  content: '';
}
.danger {
  color: var(--bad);
}
</style>
