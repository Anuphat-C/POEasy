<script setup lang="ts">
import { computed } from 'vue'
import type { BuildItemDetail, BuildModLine } from '@shared/build'

/** An item laid out the way the game's tooltip reads: name, properties, requirements, mods. */
const props = defineProps<{ item: BuildItemDetail; slotLabel?: string; image?: string | null }>()

const rarity = computed(() => {
  const r = props.item.rarity.toLowerCase()
  return r === 'relic' ? 'unique' : r
})
const title = computed(() => props.item.title ?? null)
const base = computed(() => (props.item.title ? (props.item.baseName ?? '') : props.item.name))

const requires = computed(() => {
  const r = props.item.requires
  const parts: string[] = []
  if (r.level) parts.push(`Level ${r.level}`)
  if (r.str && r.str > 0) parts.push(`${r.str} Str`)
  if (r.dex && r.dex > 0) parts.push(`${r.dex} Dex`)
  if (r.int && r.int > 0) parts.push(`${r.int} Int`)
  return parts.join(', ')
})

/** Mods split into the blocks the game separates with a line. */
const blocks = computed(() => {
  const order: BuildModLine['kind'][] = ['enchant', 'rune', 'implicit', 'explicit']
  return order
    .map((kind) => ({ kind, mods: props.item.mods.filter((m) => m.kind === kind) }))
    .filter((b) => b.mods.length)
})
const modClass = (m: BuildModLine): string[] => [
  `k-${m.kind}`,
  m.crafted ? 'crafted' : '',
  m.fractured ? 'fractured' : '',
  m.desecrated ? 'desecrated' : '',
  m.mutated ? 'mutated' : '',
  m.unsupported ? 'unsupported' : ''
]
const hasUnsupported = computed(() => props.item.mods.some((m) => m.unsupported))
</script>

<template>
  <article class="card" :class="`r-${rarity}`">
    <header class="head">
      <img v-if="image" :src="image" alt="" class="art" />
      <span v-if="title" class="name">{{ title }}</span>
      <span class="name" :class="{ base: !!title }">{{ base }}</span>
    </header>
    <div class="body">
      <p v-if="item.unsupported" class="note">Path of Building does not know this item's base, so it is left out of the numbers.</p>
      <p class="kind">
        {{ item.baseType ?? item.type }}<template v-if="slotLabel">, in {{ slotLabel }}</template>
      </p>
      <dl v-if="item.properties.length" class="props">
        <div v-for="p in item.properties" :key="p.label">
          <dt>{{ p.label }}</dt>
          <dd class="num" :class="{ aug: p.augmented }">{{ p.value }}</dd>
        </div>
      </dl>
      <p v-if="requires || item.itemLevel" class="reqs">
        <template v-if="requires">Requires {{ requires }}</template>
        <template v-if="requires && item.itemLevel">. </template>
        <template v-if="item.itemLevel">Item level {{ item.itemLevel }}</template>
      </p>
      <ul v-for="b in blocks" :key="b.kind" class="mods" :class="`block-${b.kind}`">
        <li v-for="(m, i) in b.mods" :key="i" :class="modClass(m)">{{ m.text }}</li>
      </ul>
      <p v-if="item.corrupted" class="corrupted">Corrupted</p>
      <p v-if="hasUnsupported" class="legend">Greyed lines are not counted by Path of Building.</p>
    </div>
  </article>
</template>

<style scoped>
.card {
  --rc: var(--r-normal);
  border: 1px solid color-mix(in srgb, var(--rc) 45%, var(--stone-line));
  background: #141c20;
}
.r-magic { --rc: var(--r-magic); }
.r-rare { --rc: var(--r-rare); }
.r-unique { --rc: var(--r-unique); }
.head {
  display: grid;
  justify-items: center;
  gap: 0;
  padding: var(--space-2) var(--space-4);
  background: linear-gradient(180deg, color-mix(in srgb, var(--rc) 22%, #141c20), color-mix(in srgb, var(--rc) 8%, #141c20));
  border-bottom: 1px solid color-mix(in srgb, var(--rc) 40%, var(--stone-line));
  text-align: center;
}
.art {
  max-width: 132px;
  max-height: 150px;
  margin: var(--space-1) 0 var(--space-2);
  object-fit: contain;
  filter: drop-shadow(0 4px 10px rgb(0 0 0 / 60%));
}
.name {
  color: var(--rc);
  font-size: var(--t-md);
  font-weight: 600;
  line-height: 1.25;
}
.name.base {
  font-weight: 500;
}
.body {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-3) var(--space-4) var(--space-4);
  text-align: center;
}
.body > * + * {
  padding-top: var(--space-2);
  border-top: 1px solid color-mix(in srgb, var(--rc) 18%, var(--stone-line));
}
.kind,
.reqs {
  margin: 0;
  color: var(--bone-dim);
}
.reqs {
  font-size: var(--t-xs);
}
.props {
  display: grid;
  gap: 1px;
  margin: 0;
}
.props div {
  display: flex;
  justify-content: center;
  gap: var(--space-2);
}
.props dt {
  color: var(--bone-dim);
}
.props dt::after {
  content: ':';
}
.props dd {
  margin: 0;
  color: var(--bone);
}
.props dd.aug {
  color: var(--r-magic);
}
.mods {
  display: grid;
  gap: 2px;
  margin: 0;
  padding-left: 0;
  list-style: none;
  white-space: pre-line;
}
.mods li {
  color: var(--r-magic);
}
.k-enchant,
.k-rune {
  color: #b4c8ff;
}
.mods li.crafted {
  color: #b4b4ff;
}
.mods li.fractured {
  color: #c8a96e;
}
.mods li.desecrated {
  color: #b9a3e8;
}
.mods li.mutated {
  color: #d58ad6;
}
.mods li.unsupported {
  color: #7d8784;
}
.corrupted {
  margin: 0;
  color: var(--bad);
  font-weight: 600;
}
.note {
  margin: 0;
  color: var(--warn);
}
.legend {
  margin: 0;
  font-size: var(--t-xs);
  color: var(--bone-dim);
}
</style>
