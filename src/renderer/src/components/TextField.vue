<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'

/**
 * A text box for a saved setting. What is being typed stays put while the rest of the app updates,
 * and is saved on leaving the box or on Enter; long texts also while typing.
 */
const props = defineProps<{ value: string; label: string; placeholder?: string; multiline?: boolean; max?: number }>()
const emit = defineEmits<{ change: [text: string] }>()

const draft = ref(props.value)
let timer: ReturnType<typeof setTimeout> | undefined
/** What was last handed over, so its echo does not replace what is typed since. */
let sent = props.value
watch(
  () => props.value,
  (v) => {
    if (v !== sent) draft.value = v
    sent = v
  }
)
function save(): void {
  clearTimeout(timer)
  if (draft.value === sent) return
  sent = draft.value
  emit('change', draft.value)
}
function onInput(): void {
  if (!props.multiline) return
  clearTimeout(timer)
  timer = setTimeout(save, 600)
}
onBeforeUnmount(save)
</script>

<template>
  <textarea v-if="multiline" v-model="draft" class="field area" :aria-label="label" :placeholder="placeholder" :maxlength="max" rows="5" @input="onInput" @blur="save" />
  <input v-else v-model="draft" class="field" type="text" :aria-label="label" :placeholder="placeholder" :maxlength="max" spellcheck="false" @blur="save" @keydown.enter="save" />
</template>

<style scoped>
.field {
  width: 100%;
  min-width: 0;
}
.area {
  height: auto;
  padding: var(--space-2) var(--space-3);
  color: inherit;
  font: inherit;
  resize: vertical;
}
</style>
