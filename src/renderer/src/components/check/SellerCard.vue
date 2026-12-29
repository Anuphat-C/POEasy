<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import type { ListingSlot } from '@shared/build'
import type { CheckFilters } from '@shared/pricecheck'
import { compareWithSeller, type SellerItem, type SellerLine } from '@shared/sellerItem'
import GameLines from './GameLines.vue'
import { frameStyle } from './gameFrame'

/**
 * The item behind a listing in the game's own item window. What the player's item has on each line
 * stands at the edge; what the game does not show, such as DPS, goes in a strip under the window.
 */
const props = defineProps<{
  item: SellerItem
  filters: Pick<CheckFilters, 'stats' | 'equipment'>
  /** The listing it belongs to: its top and bottom edge in the window. */
  row: { top: number; bottom: number }
  /** What it changes in the player's build. */
  impact?: ListingSlot | null
  /** False when more of a mod is not a good thing, as on a waystone. */
  judged: boolean
}>()

const compared = computed(() => compareWithSeller(props.item, props.filters, props.judged))

/** From top to bottom as the game lists them on an item. */
const ORDER: SellerLine['kind'][][] = [['enchant'], ['rune'], ['implicit'], ['explicit', 'fractured', 'desecrated', 'crafted']]
const mods = computed(() => ORDER.map((kinds) => compared.value.lines.filter((l) => kinds.includes(l.kind))).filter((g) => g.length))
const hasYours = computed(() => mods.value.some((g) => g.some((l) => l.yours !== null)))
/** A gem's level and quality are in the window already. */
const totals = computed(() => compared.value.lines.filter((l) => (l.kind === 'number' || l.kind === 'pseudo') && (l.yours !== null || /DPS|rune sockets/i.test(l.text))))

const look = computed(() => props.item.look)
const frame = computed(() => (['Magic', 'Rare', 'Unique', 'Gem'].includes(props.item.rarity) ? props.item.rarity.toLowerCase() : 'normal'))
const twoLines = computed(() => props.item.title !== props.item.baseType && (frame.value === 'rare' || frame.value === 'unique'))
const requires = computed(() => look.value.requires)
/** A waystone's mods all say tier 1. */
const showTiers = computed(() => props.judged && mods.value.some((g) => g.some((l) => l.tiers)))
/** Magic items carry their mods in the name, which gets long. */
const nameSize = computed(() => (props.item.title.length > 38 ? 'smaller' : props.item.title.length > 29 ? 'small' : undefined))

const TAGS: Partial<Record<SellerLine['kind'], string>> = { desecrated: 'desecrated', crafted: 'crafted', rune: 'rune', enchant: 'enchant', implicit: 'implicit', fractured: 'fractured' }
/** The game colours the others; these two look like any other mod. */
const NAMED: SellerLine['kind'][] = ['desecrated', 'crafted']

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
onMounted(() => {
  void place()
  // The game's lettering is wider than the one shown until it is loaded.
  void document.fonts.ready.then(place)
})
watch(() => [props.item, props.row], place)
</script>

<template>
  <aside ref="card" class="item-card" :style="{ top: `${top}px` }" role="tooltip">
    <div class="window" :class="[frame, { edges: hasYours || showTiers }]" :style="frameStyle(frame)">
      <header :class="{ double: twoLines }">
        <img v-if="look.skillIcon" class="skill" :src="look.skillIcon" alt="" />
        <p class="name" :class="nameSize">{{ item.title }}</p>
        <p v-if="twoLines" class="name">{{ item.baseType }}</p>
      </header>
      <div class="body">
        <section v-if="look.properties.length">
          <GameLines :lines="look.properties" />
          <p v-for="e in look.effects" :key="e" class="mod">{{ e }}</p>
        </section>
        <section v-if="item.itemLevel || requires.length">
          <p v-if="item.itemLevel" class="label">Item Level: <span class="value">{{ item.itemLevel }}</span></p>
          <p v-if="requires.length" class="label needs">
            <span>Requires:&nbsp;</span>
            <template v-for="(r, i) in requires" :key="i"
              ><span v-if="i">,&nbsp;</span
              ><span class="value">{{ r.mode === 1 ? `${r.values[0]?.text ?? ''} ${r.name}` : `${r.name} ${r.values[0]?.text ?? ''}` }}</span></template
            >
          </p>
        </section>
        <section v-if="look.description" class="describes">
          <p>{{ look.description }}</p>
        </section>
        <section v-for="(p, i) in look.pages" :key="`p${i}`">
          <p v-if="p.name" class="form">{{ p.name }}</p>
          <GameLines :lines="p.properties" />
          <p v-for="(s, k) in p.stats" :key="k" class="mod">{{ s }}</p>
        </section>
        <section v-for="(g, i) in mods" :key="`m${i}`">
          <p v-if="!i && hasYours" class="yours-head">Yours</p>
          <div v-for="(l, n) in g" :key="n" class="row">
            <span class="tier num" :class="{ best: l.tiers?.some((t) => /^[PS]1$/.test(t)) }">{{ showTiers ? l.tiers?.join(' ') : '' }}</span>
            <p class="mod" :class="l.kind">
              {{ l.text }}<template v-if="l.copies"> ×{{ l.copies }}</template
              ><span v-if="NAMED.includes(l.kind)" class="tag"> ({{ TAGS[l.kind] }})</span>
            </p>
            <span class="yours num" :class="l.verdict">{{ l.yours ?? '' }}</span>
          </div>
        </section>
        <section v-if="item.marks.length">
          <p v-for="m in item.marks" :key="m" :class="m === 'Corrupted' || m === 'Unidentified' ? 'bad' : 'mod'">{{ m }}</p>
        </section>
        <section v-if="look.flavour.length" class="flavour">
          <p v-for="(f, i) in look.flavour" :key="i">{{ f }}</p>
        </section>
      </div>
    </div>
    <div v-if="impact?.chips.length || totals.length || (hasYours && compared.missing.length)" class="strip">
      <p v-if="impact?.chips.length" class="on-build">
        <span v-for="c in impact.chips" :key="c.key">{{ c.label }} <b class="num" :class="c.better ? 'better' : 'worse'">{{ c.text }}</b></span>
      </p>
      <ul v-if="totals.length" class="totals">
        <li v-for="(l, i) in totals" :key="i">
          {{ l.text }}<span v-if="l.yours !== null" class="num" :class="l.verdict"> (yours {{ l.yours }})</span>
        </li>
      </ul>
      <template v-if="hasYours && compared.missing.length">
        <p class="only">Only on yours</p>
        <ul>
          <li v-for="m in compared.missing" :key="m.text">
            {{ m.text }}<template v-if="m.copies"> ×{{ m.copies }}</template
            ><span v-if="TAGS[m.kind]" class="tag"> ({{ TAGS[m.kind] }})</span>
          </li>
        </ul>
      </template>
    </div>
  </aside>
</template>

<style scoped>
/* The pointer passes through, so moving on to the next listing works even where the card covers it. */
.item-card {
  /* The game's own colours, not POEasy's. */
  --g-label: #8f8f8f;
  --g-value: #fff;
  --g-mod: #8888ff;
  --g-bad: #e02020;
  position: fixed;
  z-index: 5;
  right: var(--space-2);
  left: var(--space-2);
  max-height: 100vh;
  overflow: hidden;
  box-shadow: 0 8px 28px rgb(0 0 0 / 0.75);
  pointer-events: none;
}
p,
ul {
  margin: 0;
  padding: 0;
  list-style: none;
}
.window {
  background: #000;
  color: var(--g-label);
  font-family: 'Item Small Caps', var(--font);
  font-size: 15px;
  line-height: 1.3;
  text-align: center;
}
.normal {
  --name: #c8c8c8;
  --edge: #6b6659;
}
.magic {
  --name: #8888ff;
  --edge: #4d4d96;
}
.rare {
  --name: #ffff77;
  --edge: #8f7a2e;
}
.unique {
  --name: #ef6916;
  --edge: #9a4a1f;
}
.gem {
  --name: #1ba29b;
  --edge: #2c6f69;
}
/* The plain edge stands in until the pictures are saved; they cover it. */
header {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: center;
  height: 40px;
  padding: 0 36px;
  background:
    var(--left) left / auto 100% no-repeat,
    var(--right) right / auto 100% no-repeat,
    var(--middle) center / auto 100% repeat-x,
    linear-gradient(var(--edge), var(--edge)) top / 100% 2px no-repeat,
    linear-gradient(var(--edge), var(--edge)) bottom / 100% 2px no-repeat,
    #0c0b09;
}
header.double {
  height: 62px;
  padding: 0 54px;
}
.name {
  overflow: hidden;
  color: var(--name);
  font-size: 20px;
  line-height: 1.2;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.name.small {
  font-size: 17px;
}
.name.smaller {
  font-size: 14px;
}
.skill {
  position: absolute;
  top: 2px;
  left: 36px;
  width: 36px;
  height: 36px;
}
.body {
  padding: 5px var(--space-2) 8px;
}
/* The game's divider: a line of light that fades out to both sides. */
section + section {
  margin-top: 3px;
  padding-top: 9px;
  background: var(--line) top center no-repeat;
}
section {
  position: relative;
}
/* The game writes gems from the left. */
.gem header {
  padding-left: 82px;
}
.gem header,
.gem .body {
  text-align: left;
}
.gem .body {
  padding-inline: var(--space-4);
}
.gem .needs {
  justify-content: flex-start;
}
.gem .mod {
  text-wrap: wrap;
}
.value {
  color: var(--g-value);
}
.needs {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
}
.row {
  display: grid;
  grid-template-columns: 1fr minmax(0, auto) 1fr;
  gap: 4px;
}
.edges .row {
  grid-template-columns: minmax(34px, 1fr) minmax(0, auto) minmax(34px, 1fr);
}
.mod {
  color: var(--g-mod);
  text-wrap: balance;
  white-space: pre-line;
}
.mod.enchant,
.mod.rune,
.mod.crafted {
  color: #b4b4ff;
}
.mod.fractured {
  color: #a29162;
}
.bad {
  color: var(--g-bad);
}
.tag {
  color: var(--g-label);
}
.tier,
.yours,
.yours-head {
  font-family: var(--font);
  font-size: var(--t-xs);
  line-height: 19px;
}
.tier {
  color: var(--g-label);
  text-align: left;
}
.tier.best {
  color: var(--brass-hi);
  font-weight: 700;
}
.yours,
.yours-head {
  color: var(--bone);
  text-align: right;
  white-space: nowrap;
}
.yours-head {
  position: absolute;
  right: 0;
  bottom: 100%;
  font-weight: 600;
}
.better {
  color: var(--ok);
}
.worse {
  color: var(--bad);
}
.yours.better,
.yours.worse {
  font-weight: 700;
}
.form {
  color: var(--g-value);
}
.describes,
.flavour {
  font-family: 'Item Italic', var(--font);
}
.describes {
  color: #baad85;
}
.flavour {
  color: #af6025;
}
/* Under the game's window, in POEasy's own look. */
.strip {
  padding: 6px var(--space-3);
  border-top: 1px solid var(--stone-line);
  background: var(--stone-2);
  color: var(--bone-dim);
  font-size: var(--t-sm);
  line-height: 1.35;
}
.on-build {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--space-3);
  color: var(--bone);
}
.on-build + * {
  margin-top: 4px;
}
.totals {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0 var(--space-3);
  color: var(--bone);
}
.only {
  color: var(--bone);
  font-weight: 600;
}
.totals + .only {
  margin-top: 4px;
}
</style>
