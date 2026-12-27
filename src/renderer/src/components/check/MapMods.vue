<script setup lang="ts">
import { computed } from 'vue'
import type { ParsedItem } from '@shared/item'
import { MAP_MARKS, MARK_NAMES, type MapMark, type MarkedMod, markOf, nextMark, setMark } from '@shared/tools'

/** The mods of a waystone, coloured by how the player marked them. Pressing one marks it. */
const props = defineProps<{ item: ParsedItem; marks: MarkedMod[] }>()
const emit = defineEmits<{ change: [marks: MarkedMod[]] }>()

const mods = computed(() => props.item.mods.map((m) => ({ text: m.text, mark: markOf(props.marks, m.text) })))
const counts = computed(() =>
  MAP_MARKS.map((mark) => ({ mark, n: mods.value.filter((m) => m.mark === mark).length })).filter((c) => c.n)
)
const cycle = (text: string, mark: MapMark | null): void => emit('change', setMark(props.marks, text, nextMark(mark)))
</script>

<template>
  <section class="map" aria-label="Waystone mods">
    <div class="head">
      <h2>Can you run it?</h2>
      <p class="sum">
        <span v-for="c in counts" :key="c.mark" :class="c.mark">{{ c.n }} {{ MARK_NAMES[c.mark].toLowerCase() }}</span>
        <span v-if="!counts.length && mods.length" class="none">Nothing marked</span>
      </p>
    </div>
    <p v-if="!mods.length" class="note">{{ item.identified ? 'This waystone has no mods.' : 'Identify it to see its mods.' }}</p>
    <ul v-else>
      <li v-for="(m, i) in mods" :key="i">
        <button type="button" :class="m.mark ?? 'plain'" :title="`${m.mark ? MARK_NAMES[m.mark] : 'Not marked'}. Press to change.`" @click="cycle(m.text, m.mark)">
          <span class="text">{{ m.text }}</span>
          <span v-if="m.mark" class="tag">{{ MARK_NAMES[m.mark] }}</span>
        </button>
      </li>
    </ul>
    <p v-if="mods.length" class="note">Press a mod to mark it dangerous, careful or good. POEasy remembers it for every waystone.</p>
  </section>
</template>

<style scoped>
.map {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-3);
  border-bottom: 1px solid var(--stone-line);
}
.head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 0 var(--space-3);
}
h2 {
  font-size: var(--t-md);
}
p,
ul {
  margin: 0;
}
ul {
  display: grid;
  gap: 2px;
  padding: 0;
  list-style: none;
}
.sum {
  display: flex;
  gap: var(--space-3);
  font-size: var(--t-sm);
  font-weight: 600;
}
.none,
.note {
  color: var(--bone-dim);
  font-weight: 400;
}
.danger { --c: var(--bad); }
.warn { --c: var(--warn); }
.good { --c: var(--ok); }
.sum span {
  color: var(--c, var(--bone-dim));
}
button {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  width: 100%;
  min-height: 28px;
  padding: 3px var(--space-2);
  border: 0;
  border-left: 3px solid var(--c, var(--stone-line));
  border-radius: 0 var(--r-control) var(--r-control) 0;
  background: color-mix(in srgb, var(--c, transparent) 14%, transparent);
  font-size: var(--t-sm);
  text-align: left;
  cursor: pointer;
}
button:hover {
  background: color-mix(in srgb, var(--c, var(--bone-dim)) 22%, transparent);
}
.tag {
  flex: none;
  color: var(--c);
  font-size: var(--t-xs);
  font-weight: 600;
}
</style>
