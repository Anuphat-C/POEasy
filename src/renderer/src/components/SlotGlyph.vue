<script setup lang="ts">
import type { SlotKind } from '../glyphs'

/** Line drawings for kinds of items, drawn for POEasy (no game art). They stand in for a picture still on its way. */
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
    <template v-else-if="kind === 'sword'">
      <path d="M20.5 3.5 16.5 4.5 7.5 13.5l3 3 9-9Z" />
      <path d="M5.5 12.5l6 6M8.5 15.5 4 20" />
    </template>
    <template v-else-if="kind === 'axe'">
      <path d="M4.5 20.5 15.5 5.5" />
      <path d="M12.8 5.2C15 2.6 19.4 3.6 21 8c-3.4-.6-5.6.6-7 4.2Z" />
    </template>
    <template v-else-if="kind === 'mace'">
      <path d="M4 20l8.7-8.7" />
      <path d="M16 3.5 20.5 8 16 12.5 11.5 8ZM16 3.5V2M20.5 8H22M19.4 4.6l1-1" />
    </template>
    <template v-else-if="kind === 'dagger'">
      <path d="M19.5 4.5 17.5 9l-6 6-2.5-2.5 6-6Z" />
      <path d="M7.2 11.8l5 5M9 15l-4.5 4.5" />
    </template>
    <template v-else-if="kind === 'claw'">
      <path d="M6.5 19c-1.6-5.4-.6-11 3-15 .3 4.8-.2 9-1 15M11.5 19c-.6-5 .8-9.6 4.2-13-.2 4.8-1 8.5-2 13M16.5 19c.1-3.6 1.3-6.3 4-8.5-.3 3.3-1 5.9-2 8.5" />
      <path d="M4.5 19h15.5" />
    </template>
    <template v-else-if="kind === 'spear'">
      <path d="M3.5 20.5 14.5 9.5" />
      <path d="M20.5 3.5 19 10l-4.5-.5L14 5Z" />
    </template>
    <template v-else-if="kind === 'flail'">
      <path d="M4.5 20.5 10 11.5" />
      <path d="M10 11.5c.4-3 2-4.5 4-4.5" />
      <path d="M17.5 3.5 21 7l-3.5 3.5L14 7Z" />
    </template>
    <template v-else-if="kind === 'staff'">
      <path d="M4.5 20.5 13 9.5" />
      <path d="M13 9.5C11 6.5 13.5 3 17 3.5c3 .4 4.5 3.6 2.5 6-1.3 1.5-3.7 1-3.7-.8" />
    </template>
    <template v-else-if="kind === 'quarterstaff'">
      <path d="M3.5 18.5 18.5 3.5l2 2L5.5 20.5Z" />
      <path d="M8.5 13.5l2 2M13.5 8.5l2 2" />
    </template>
    <template v-else-if="kind === 'bow'">
      <path d="M5 4c8.5 0 15 6.5 15 15" />
      <path d="M5 4l15 15M5.5 18.5 18 6M18 6h-3.5M18 6v3.5" />
    </template>
    <template v-else-if="kind === 'crossbow'">
      <path d="M4 20 14.5 9.5" />
      <path d="M8 4.5c6 0 11.5 5.5 11.5 11.5M8 4.5l3.5 8 8 3.5" />
    </template>
    <template v-else-if="kind === 'wand'">
      <path d="M4.5 19.5 14 10" />
      <path d="M17 3l1 3 3 1-3 1-1 3-1-3-3-1 3-1Z" />
    </template>
    <template v-else-if="kind === 'sceptre'">
      <path d="M5 20.5 12.5 11" />
      <path d="M15.5 3 19.5 7.5 15.5 12 11.5 7.5ZM9 13.5l3 2.5" />
    </template>
    <template v-else-if="kind === 'quiver'">
      <path d="M7 9.5h9l-2 11H8.5Z" />
      <path d="M9 9.5V4M12 9.5V3M14.5 9.5l1-5.5M7.5 13h8" />
    </template>
    <template v-else-if="kind === 'focus'">
      <path d="M12 3.5a6 6 0 1 1 0 12 6 6 0 0 1 0-12Z" />
      <path d="M9 9.5a3 3 0 0 1 3-3M9 15l-1.5 5.5h9L15 15" />
    </template>
    <template v-else-if="kind === 'trap'">
      <path d="M3.5 15a8.5 8.5 0 0 1 17 0v3h-17Z" />
      <path d="M3.5 15 6.5 12l2.7 3L12 12l2.8 3 2.7-3 3 3" />
    </template>
    <template v-else-if="kind === 'talisman'">
      <path d="M12 3c4.5 2.2 7 5.8 7 10a7 7 0 0 1-14 0c0-4.2 2.5-7.8 7-10Z" />
      <path d="M8.5 11.5l2 1.5M15.5 11.5l-2 1.5M9.5 16.5c1.6.9 3.4.9 5 0" />
    </template>
    <template v-else-if="kind === 'gem'">
      <path d="M12 3l6.5 4.5v9L12 21l-6.5-4.5v-9Z" />
      <path d="M5.5 7.5 12 11.5l6.5-4M12 11.5V21" />
    </template>
    <template v-else-if="kind === 'orb'">
      <path d="M12 4a8 8 0 1 1 0 16 8 8 0 0 1 0-16Z" />
      <path d="M12 8.5a3.5 3.5 0 1 0 3.5 3.5" />
    </template>
    <template v-else-if="kind === 'tablet'">
      <path d="M6 3.5h12v17H6Z" />
      <path d="M9 8h6M9 12h6M9 16h3" />
    </template>
    <template v-else-if="kind === 'passive'">
      <path d="M12 4.5a7.5 7.5 0 1 1 0 15 7.5 7.5 0 0 1 0-15Z" />
      <path d="M12 9a3 3 0 1 1 0 6 3 3 0 0 1 0-6Z" />
    </template>
    <template v-else>
      <path d="M7 4h10l4 5-9 11L3 9Z" />
      <path d="M3 9h18M12 20 8.5 9 12 4l3.5 5Z" />
    </template>
  </svg>
</template>
