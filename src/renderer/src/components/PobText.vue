<script setup lang="ts">
import { computed } from 'vue'
import { pobSpans } from '@shared/pobText'

/** Path of Building text in its own colours. */
const props = defineProps<{ text: string }>()
const spans = computed(() => pobSpans(props.text))
</script>

<template>
  <span><span v-for="(s, i) in spans" :key="i" :style="s.color ? { color: s.color } : undefined">{{ s.text }}</span></span>
</template>
