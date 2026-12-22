<script setup lang="ts">
/** Line drawings for equipment slots, drawn for POEasy (no game art). */
export type SlotKind =
  | 'weapon'
  | 'offhand'
  | 'helmet'
  | 'body'
  | 'gloves'
  | 'boots'
  | 'belt'
  | 'ring'
  | 'amulet'
  | 'flask'
  | 'charm'
  | 'jewel'

defineProps<{ kind: SlotKind }>()
</script>

<template>
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <template v-if="kind === 'weapon'">
      <path d="M14.5 3.5 20.5 3.5 20.5 9.5 9 21 3 15Z" />
      <path d="M7 13l4 4M5.5 17.5l-2 2" />
    </template>
    <template v-else-if="kind === 'offhand'">
      <path d="M12 3 19.5 6v5.5c0 4.6-3.3 8.1-7.5 9.5-4.2-1.4-7.5-4.9-7.5-9.5V6Z" />
      <path d="M12 7v10M8 11h8" />
    </template>
    <template v-else-if="kind === 'helmet'">
      <path d="M4 15.5V12a8 8 0 0 1 16 0v3.5" />
      <path d="M4 15.5h5.5V20H6.5L4 17.5ZM20 15.5h-5.5V20h3l2.5-2.5Z" />
      <path d="M12 4v8" />
    </template>
    <template v-else-if="kind === 'body'">
      <path d="M8.5 3.5 5 5 3 10l3 1.5V20.5h12V11.5L21 10l-2-5-3.5-1.5c-.7 1.8-2 2.7-3.5 2.7S9.2 5.3 8.5 3.5Z" />
      <path d="M9 12h6M9 15.5h6" />
    </template>
    <template v-else-if="kind === 'gloves'">
      <path d="M7 21v-5.5L4.5 11a1.6 1.6 0 0 1 2.8-1.5L9 12V5a1.5 1.5 0 0 1 3 0v5-6a1.5 1.5 0 0 1 3 0v6-4.5a1.5 1.5 0 0 1 3 0V16l-2 5Z" />
      <path d="M7 18h9" />
    </template>
    <template v-else-if="kind === 'boots'">
      <path d="M7 3h6v9l5.5 2.5c1.3.6 2 1.6 2 3V20.5H4.5V16L7 12Z" />
      <path d="M4.5 17.5h16M13 7H7" />
    </template>
    <template v-else-if="kind === 'belt'">
      <rect x="2.5" y="8.5" width="19" height="7" rx="1" />
      <rect x="9.5" y="7" width="5" height="10" rx="1" />
      <path d="M12 10v4" />
    </template>
    <template v-else-if="kind === 'ring'">
      <circle cx="12" cy="14" r="6.5" />
      <path d="M9.5 6.5 12 3.5l2.5 3" />
    </template>
    <template v-else-if="kind === 'amulet'">
      <path d="M5 3.5c0 5 3 8 7 8.5 4-.5 7-3.5 7-8.5" />
      <path d="M12 12v2" />
      <path d="M12 14.5 15.5 18 12 21.5 8.5 18Z" />
    </template>
    <template v-else-if="kind === 'flask'">
      <path d="M9.5 3h5M10 3v5.5L6 15a4.5 4.5 0 0 0 4 6.5h4a4.5 4.5 0 0 0 4-6.5l-4-6.5V3" />
      <path d="M7.5 14.5h9" />
    </template>
    <template v-else-if="kind === 'charm'">
      <path d="M12 3 18 7v6.5L12 21l-6-7.5V7Z" />
      <path d="M12 7.5 15 9.5v3L12 16l-3-3.5v-3Z" />
    </template>
    <template v-else>
      <path d="M7 4h10l4 5-9 11L3 9Z" />
      <path d="M3 9h18M12 20 8.5 9 12 4l3.5 5Z" />
    </template>
  </svg>
</template>
