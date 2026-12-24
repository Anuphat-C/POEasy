<script setup lang="ts">
import { computed } from 'vue'
import { type Bench, type CraftItem, type RolledMod, type Upcoming, itemName, modOf, modText, slotType } from '@shared/craft'
import { RUNE } from '@shared/craftExpedition'

/** A line that can be right-clicked: a mod by place, the corruption, or an Expedition rune. */
export type MenuTarget = number | 'enchant' | `rune:${string}`

/**
 * The item as the game's tooltip shows it, with each mod coloured by where it came from
 * (fractured, desecrated, essence, reforged, marks). Clicking it uses the currency in hand;
 * Forgemarks and Bloodvials are used by clicking the mod to replace. A right click on a mod (or its
 * dots) asks for the menu that edits it; anywhere else, the item's own menu.
 */
const props = defineProps<{
  bench: Bench
  item: CraftItem
  image?: string | null
  /** The currency in hand wants a mod picked: 'mod' any, 'suffix' suffixes only. */
  targeting?: 'mod' | 'suffix' | null
  /** The mods the currency in use can change, lit up as the game does. */
  upcoming?: Upcoming | null
  /** Mod ids the goal wants, to mark them. */
  wanted?: (id: string) => boolean
}>()
const emit = defineEmits<{ pickMod: [index: number]; reveal: [index: number]; menu: [index: MenuTarget | null, at: { x: number; y: number }] }>()
function askMenu(e: MouseEvent, index: MenuTarget | null): void {
  emit('menu', index, { x: e.clientX, y: e.clientY })
}

const name = computed(() => itemName(props.bench, props.item))
const lines = computed(() =>
  props.item.mods
    .map((r, index) => ({ r, index, type: slotType(props.bench, r), mod: modOf(props.bench, r) }))
    .sort((a, b) => (a.type === b.type ? 0 : a.type === 'Prefix' ? -1 : 1))
)
const enchant = computed(() => {
  const e = props.item.enchant
  const m = e ? props.bench.byId.get(e.id) : undefined
  return m ? modText(m, e!.values).join(', ') : null
})

const runes = computed(() => (props.item.runes ?? []).flatMap((id) => RUNE.get(id) ?? []))
const lit = computed(() => new Set(props.upcoming?.mods))

const MARK_NAME: Record<string, string> = {
  forge: 'Forgemark',
  greater: 'Greater Forgemark',
  perfect: 'Perfect Forgemark',
  upgrade: 'Upgrading Forgemark',
  blood: 'Bloodmark',
  abyss: 'Mark of the Abyssal Lord'
}
function markText(r: RolledMod): string {
  const m = r.mark!
  const vial = m.vial ? ` of ${m.vial.charAt(0).toUpperCase()}${m.vial.slice(1)}` : ''
  return MARK_NAME[m.kind] + vial
}
function replacedText(r: RolledMod): string | null {
  const rep = r.mark?.replaced
  const m = rep ? props.bench.byId.get(rep.id) : undefined
  return m ? `in place of ${modText(m, rep!.values).join(', ')}` : null
}
const canPick = (l: { r: RolledMod; type: string }): boolean =>
  !!props.targeting && !!l.r.id && !l.r.mark && !l.r.unrevealed && (props.targeting === 'mod' || l.type === 'Suffix')

function kind(l: { r: RolledMod; mod?: { pool?: string } }): string {
  const r = l.r
  if (r.unrevealed) return 'unrevealed'
  if (r.mark) return r.mark.kind === 'abyss' ? 'abyssmark' : 'mark'
  if (r.reforged) return 'reforged'
  if (r.fractured) return 'fractured'
  if (r.desecrated) return 'desecrated'
  if (r.essence || l.mod?.pool === 'essence') return 'essence'
  if (r.alloy || l.mod?.pool === 'alloy') return 'alloy'
  if (r.crafted) return 'crafted'
  return 'plain'
}
const SOURCE: Record<string, string> = {
  fractured: 'Fractured',
  desecrated: 'Desecrated',
  essence: 'Essence',
  alloy: 'Alloy',
  crafted: 'Crafted',
  reforged: 'Reforged',
  mark: 'Mark',
  abyssmark: 'Abyss',
  unrevealed: 'Unrevealed'
}
</script>

<template>
  <article class="card" :class="[`r-${item.rarity}`, { targeting: !!targeting }]" @contextmenu="askMenu($event, null)">
    <header class="head">
      <img v-if="image" :src="image" alt="" class="art" draggable="false" />
      <span class="name">{{ name }}</span>
    </header>
    <div class="body">
      <p class="kind">{{ bench.base.type }}<template v-if="bench.base.subType"> ({{ bench.base.subType }})</template></p>
      <p class="meta">Item level <span class="num">{{ item.itemLevel }}</span></p>
      <template v-if="bench.base.implicits.length || enchant || runes.length">
        <hr />
        <p v-for="r in runes" :key="r.id" class="rune" :title="r.name" @contextmenu.stop="askMenu($event, `rune:${r.id}`)">{{ r.line }}</p>
        <p v-if="enchant" class="enchant" @contextmenu.stop="askMenu($event, 'enchant')">{{ enchant }}</p>
        <p v-for="t in bench.base.implicits" :key="t" class="implicit">{{ t }}</p>
      </template>
      <hr v-if="lines.length" />
      <ul class="mods">
        <li
          v-for="l in lines"
          :key="l.index"
          class="line"
          :class="[kind(l), { can: canPick(l), dim: !!targeting && !canPick(l), lit: lit.has(l.index) }]"
          @contextmenu.stop="askMenu($event, l.index)"
          @click.stop="canPick(l) ? emit('pickMod', l.index) : l.r.unrevealed ? emit('reveal', l.index) : undefined"
        >
          <span class="tag" :class="l.type">{{ l.type === 'Prefix' ? 'P' : 'S' }}<template v-if="l.mod">{{ l.mod.tier }}</template></span>
          <span class="text">
            <template v-if="l.r.unrevealed">
              <span class="glyphs" aria-hidden="true">ᚦᛟᛞᚱᛉᛗᚹᛝ</span>
              <span class="reveal">Unrevealed {{ l.type.toLowerCase() }}: click to reveal at the Well of Souls</span>
            </template>
            <template v-else-if="l.r.mark">
              <span class="mark-name">{{ markText(l.r) }}</span>
              <span v-if="replacedText(l.r)" class="replaced">{{ replacedText(l.r) }}</span>
            </template>
            <template v-else-if="l.mod">
              <span v-for="(t, i) in modText(l.mod, l.r.values)" :key="i" class="mod-line">{{ t }}</span>
            </template>
          </span>
          <span v-if="SOURCE[kind(l)]" class="src">{{ SOURCE[kind(l)] }}</span>
          <span v-if="l.r.id && wanted?.(l.r.id)" class="want" title="Your goal wants this mod">✓</span>
          <button v-if="!targeting" class="more" aria-label="Edit this mod" title="Edit this mod (or right-click it)" @pointerdown.stop @click.stop="askMenu($event, l.index)">⋯</button>
        </li>
      </ul>
      <p v-if="!lines.length" class="empty">No mods</p>
      <template v-if="item.corrupted || item.sockets || item.reforged">
        <hr />
        <p v-if="item.sockets" class="meta">+{{ item.sockets }} extra socket{{ item.sockets > 1 ? 's' : '' }}</p>
        <p v-if="item.reforged" class="meta">Reforged (Conquerors of Wraeclast)</p>
        <p v-if="item.corrupted" class="corrupted">Corrupted</p>
      </template>
    </div>
  </article>
</template>

<style scoped>
.card {
  --rar: var(--bone);
  border: 1px solid color-mix(in srgb, var(--rar) 45%, var(--stone-line));
  background: #0c0d0e;
  text-align: center;
  user-select: none;
}
.r-normal {
  --rar: #c8c8c8;
}
.r-magic {
  --rar: #8888ff;
}
.r-rare {
  --rar: #ffff77;
}
.head {
  display: grid;
  justify-items: center;
  gap: 2px;
  padding: var(--space-3) var(--space-3) var(--space-2);
  background: linear-gradient(color-mix(in srgb, var(--rar) 16%, #111), color-mix(in srgb, var(--rar) 6%, #0c0d0e));
  border-bottom: 1px solid color-mix(in srgb, var(--rar) 40%, transparent);
}
.art {
  max-width: 120px;
  max-height: 140px;
  margin-bottom: var(--space-2);
  filter: drop-shadow(0 4px 10px rgba(0, 0, 0, 0.6));
}
.name {
  color: var(--rar);
  font-size: var(--t-lg);
  font-weight: 600;
}
.name.base {
  font-size: var(--t-md);
}
.body {
  padding: var(--space-2) var(--space-3) var(--space-3);
}
.body p {
  margin: 2px 0;
}
.kind,
.meta {
  color: #7f7f7f;
  font-size: var(--t-sm);
}
hr {
  width: 70%;
  margin: var(--space-2) auto;
  border: 0;
  border-top: 1px solid color-mix(in srgb, var(--rar) 30%, #333);
}
.implicit {
  color: #8888ff;
}
.enchant,
.rune {
  color: #b8daf2;
}
.mods {
  display: grid;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.line {
  position: relative;
  display: grid;
  grid-template-columns: 30px minmax(0, 1fr) auto auto;
  align-items: center;
  gap: var(--space-2);
  padding: 3px var(--space-2);
  border-left: 3px solid transparent;
  color: #8888ff;
  text-align: center;
}
.more {
  position: absolute;
  right: 2px;
  padding: 0 var(--space-2);
  border: 0;
  border-radius: var(--r-control);
  background: #1b1c22;
  color: var(--bone);
  opacity: 0;
  cursor: pointer;
}
.line:hover .more,
.more:focus-visible {
  opacity: 1;
}
.text {
  display: grid;
}
.tag {
  padding: 0 3px;
  border-radius: 3px;
  background: #1b1c22;
  color: #8f90a8;
  font-size: 11px;
  font-weight: 700;
}
.src {
  color: var(--bone-dim);
  font-size: 10px;
  text-transform: none;
}
.want {
  color: var(--ok);
  font-weight: 700;
}
/* Where each mod came from, in the game's colours where it has one. */
.line.fractured {
  color: #a29162;
  border-left-color: #a29162;
}
.line.desecrated {
  border-left-color: #2fbf5b;
  background: linear-gradient(90deg, rgba(47, 191, 91, 0.22), transparent 22%, transparent 78%, rgba(47, 191, 91, 0.22));
}
.line.unrevealed {
  border-left-color: #2fbf5b;
  color: #3ad36a;
  background: rgba(47, 191, 91, 0.1);
  cursor: pointer;
}
.line.unrevealed:hover {
  background: rgba(47, 191, 91, 0.2);
}
.glyphs {
  letter-spacing: 0.3em;
}
.reveal {
  color: #9fe7b4;
  font-size: var(--t-xs);
}
.line.essence {
  border-left-color: #c779d0;
  background: linear-gradient(90deg, rgba(199, 121, 208, 0.16), transparent 30%);
}
.line.alloy {
  border-left-color: #5fb8c4;
  background: linear-gradient(90deg, rgba(95, 184, 196, 0.16), transparent 30%);
}
.line.crafted {
  border-left-color: #b4b4ff;
  color: #b4b4ff;
}
.line.reforged {
  color: #a29162;
  border-left-color: #d0493a;
  background: linear-gradient(90deg, rgba(208, 73, 58, 0.18), transparent 30%);
}
.line.mark {
  border-left-color: #d0493a;
  color: #e3644f;
  background: rgba(208, 73, 58, 0.12);
}
.line.abyssmark {
  border-left-color: #2fbf5b;
  color: #6fd790;
  background: rgba(47, 191, 91, 0.12);
}
/* What the currency in use can change next. */
.line.lit {
  outline: 1px solid #e9b949;
  outline-offset: -1px;
  background: linear-gradient(90deg, rgba(233, 185, 73, 0.34), rgba(233, 185, 73, 0.16) 50%, rgba(233, 185, 73, 0.34));
}
.replaced {
  color: var(--bone-dim);
  font-size: var(--t-xs);
}
.targeting .line.can {
  cursor: crosshair;
  outline: 1px dashed color-mix(in srgb, var(--brass) 60%, transparent);
}
.targeting .line.can:hover {
  background: color-mix(in srgb, var(--brass) 22%, transparent);
}
.targeting .line.dim {
  opacity: 0.45;
}
.empty {
  color: #666;
  font-style: italic;
}
.corrupted {
  color: #d20000;
  font-weight: 600;
}
</style>
