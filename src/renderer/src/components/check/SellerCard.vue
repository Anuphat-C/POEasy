<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import type { CheckFilters } from '@shared/pricecheck'
import { compareWithSeller, type SellerItem, type SellerLine } from '@shared/sellerItem'

/** The whole item behind a listing, next to what the player's own item has on each line. */
const props = defineProps<{
  item: SellerItem
  filters: Pick<CheckFilters, 'stats' | 'equipment'>
  /** The listing it belongs to: its top and bottom edge in the window. */
  row: { top: number; bottom: number }
  /** False when more of a mod is not a good thing, as on a waystone. */
  judged: boolean
}>()

const compared = computed(() => compareWithSeller(props.item, props.filters, props.judged))
/** Nothing in common (an unidentified item, say): no column for it then. */
const hasYours = computed(() => compared.value.lines.some((l) => l.yours !== null))

/** From top to bottom as the game lists them on an item. */
const ORDER: SellerLine['kind'][][] = [['number'], ['enchant'], ['rune'], ['implicit'], ['pseudo'], ['explicit', 'fractured', 'desecrated', 'crafted']]
const groups = computed(() => ORDER.map((kinds) => compared.value.lines.filter((l) => kinds.includes(l.kind))).filter((g) => g.length))
const facts = computed(() => [
  ...(props.item.title !== props.item.baseType ? [props.item.baseType] : []),
  ...(props.item.itemLevel ? [`Item level ${props.item.itemLevel}`] : []),
  ...(props.item.quality ? [`Quality ${props.item.quality}%`] : [])
])

const TAGS: Partial<Record<SellerLine['kind'], string>> = {
  enchant: 'enchant',
  rune: 'rune',
  implicit: 'implicit',
  fractured: 'fractured',
  desecrated: 'desecrated',
  crafted: 'crafted'
}
const parts = (text: string): { t: string; num: boolean }[] =>
  text.split(/([+-]?\d[\d,]*(?:\.\d+)?%?)/).map((t, i) => ({ t, num: i % 2 === 1 }))
const VERDICT = { better: 'Yours is higher', worse: 'Yours is lower', same: 'The same' }

/** Beside its listing, above it when there is room, and never past the edge of the window. */
const card = ref<HTMLElement | null>(null)
const top = ref(0)
const GAP = 4
async function place(): Promise<void> {
  await nextTick()
  const height = card.value?.offsetHeight ?? 0
  const { top: above, bottom: below } = props.row
  if (above - GAP - height >= 0) top.value = above - GAP - height
  else if (below + GAP + height <= window.innerHeight) top.value = below + GAP
  else top.value = Math.max(0, above > window.innerHeight - below ? 0 : window.innerHeight - height)
}
onMounted(place)
watch(() => [props.item, props.row], place)
</script>

<template>
  <aside ref="card" class="card" :class="`r-${item.rarity.toLowerCase()}`" :style="{ top: `${top}px` }" role="tooltip">
    <header>
      <p class="name">{{ item.title }}</p>
      <p class="facts">
        <span v-for="f in facts" :key="f">{{ f }}</span>
        <span v-for="m in item.marks" :key="m" class="mark">{{ m }}</span>
      </p>
      <p v-if="hasYours" class="yours-head">Yours</p>
    </header>
    <ul v-for="(g, i) in groups" :key="i">
      <li v-for="(l, n) in g" :key="n">
        <span class="text" :class="{ strong: l.kind === 'number' || l.kind === 'pseudo' }">
          <template v-for="(p, k) in parts(l.text)" :key="k"
            ><b v-if="p.num" class="num">{{ p.t }}</b
            ><template v-else>{{ p.t }}</template></template
          >
          <b v-if="l.copies" class="num"> ×{{ l.copies }}</b>
          <span v-if="l.tiers" class="tier num" :class="{ top: l.tiers.includes(1) }">{{ l.tiers.map((t) => `T${t}`).join(' + ') }}</span>
          <span v-if="TAGS[l.kind]" class="tag">{{ TAGS[l.kind] }}</span>
        </span>
        <span v-if="hasYours" class="yours num" :class="l.verdict" :title="l.verdict ? VERDICT[l.verdict] : undefined">{{ l.yours ?? '' }}</span>
      </li>
    </ul>
    <p v-if="!groups.length" class="missing">No mods.</p>
    <div v-if="hasYours && compared.missing.length" class="missing">
      <p>Only on yours</p>
      <ul>
        <li v-for="m in compared.missing" :key="m.text">
          <span class="text"
            >{{ m.text }}<b v-if="m.copies" class="num"> ×{{ m.copies }}</b> <span v-if="TAGS[m.kind]" class="tag">{{ TAGS[m.kind] }}</span></span
          >
        </li>
      </ul>
    </div>
  </aside>
</template>

<style scoped>
/* The pointer passes through, so moving on to the next listing works even where the card covers it. */
.card {
  position: fixed;
  z-index: 5;
  right: var(--space-2);
  left: var(--space-2);
  max-height: 100vh;
  overflow: hidden;
  border: 1px solid var(--rc);
  border-radius: var(--r-frame);
  background: var(--stone-1);
  box-shadow: 0 8px 24px rgb(0 0 0 / 0.55);
  pointer-events: none;
}
.r-normal { --rc: var(--r-normal); }
.r-magic { --rc: var(--r-magic); }
.r-rare { --rc: var(--r-rare); }
.r-unique { --rc: var(--r-unique); }
.r-gem { --rc: var(--r-gem); }
p,
ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
header {
  display: grid;
  grid-template-columns: 1fr auto;
  align-items: end;
  gap: 0 var(--space-3);
  padding: 6px var(--space-3);
  background: var(--stone-2);
}
.name {
  grid-column: 1 / -1;
  overflow: hidden;
  color: var(--rc);
  font-size: var(--t-md);
  font-weight: 600;
  line-height: 1.2;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.facts {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--space-3);
  grid-column: 1;
  color: var(--bone-dim);
}
.mark {
  color: var(--bad);
}
.yours-head {
  grid-column: 2;
  color: var(--bone);
  font-weight: 600;
}
.card > ul {
  padding: 4px 0;
}
.card > ul + ul,
.missing {
  border-top: 1px solid var(--stone-line);
}
li {
  display: grid;
  grid-template-columns: 1fr auto;
  gap: var(--space-3);
  padding: 1px var(--space-3);
  font-size: var(--t-sm);
  line-height: 1.3;
}
.text {
  color: var(--bone-dim);
  white-space: pre-line;
}
.text b {
  color: var(--bone);
}
.text.strong {
  color: var(--bone);
}
.tier {
  margin-left: 6px;
  color: var(--bone-dim);
  font-size: var(--t-xs);
}
.tier.top {
  color: var(--brass-hi);
  font-weight: 700;
}
.tag {
  margin-left: 6px;
  color: var(--brass);
  font-size: var(--t-xs);
}
.yours {
  color: var(--bone);
  text-align: right;
  white-space: nowrap;
}
.yours.better {
  color: var(--ok);
  font-weight: 700;
}
.yours.worse {
  color: var(--bad);
  font-weight: 700;
}
.missing {
  padding: 4px 0;
}
.missing > p,
p.missing {
  padding: 2px var(--space-3);
  color: var(--bone);
  font-weight: 600;
}
</style>
