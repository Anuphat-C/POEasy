<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { artKey } from '@shared/itemArtNames'
import { type CraftBase, type CraftData, type CraftItem, newItem, pickableBases } from '@shared/craft'
import { parseGameItem } from '@shared/craftPaste'

/**
 * First screen of the Craft page, split in two: on the left, start from a base (its picker, with
 * pictures, opens when chosen); on the right, carry on with an item copied in game.
 */
const props = defineProps<{ data: CraftData }>()
const emit = defineEmits<{ start: [base: CraftBase, item: CraftItem, note: string, unmatched: string[]] }>()

const picking = ref(false)
const bases = computed(() => pickableBases(props.data))
const classes = computed(() => [...new Set(bases.value.map((b) => b.type))].sort())
const itemClass = ref('Ring')
const query = ref('')
const classBases = computed(() => {
  const q = query.value.trim().toLowerCase()
  // Path of Building lists some bases more than once (variants); one tile per name is enough.
  const seen = new Set<string>()
  return bases.value
    .filter((b) => b.type === itemClass.value && (!q || b.name.toLowerCase().includes(q)))
    .sort((a, b) => b.level - a.level || a.name.localeCompare(b.name))
    .filter((b) => !seen.has(b.name) && !!seen.add(b.name))
})
const baseId = ref<string | null>(null)
const chosen = computed(() => bases.value.find((b) => b.id === baseId.value) ?? null)
const itemLevel = ref(82)
watch(
  [itemClass, bases],
  () => {
    query.value = ''
    if (!classBases.value.some((b) => b.id === baseId.value)) baseId.value = classBases.value[0]?.id ?? null
  },
  { immediate: true }
)

/**
 * Pictures of the bases. Saved ones show at once; for the rest the whole class is asked for in the
 * order shown, and each picture pops into its tile the moment it is saved, top to bottom. The
 * background download (started by the Craft page) steps aside meanwhile, and its pictures arrive
 * the same way.
 */
const art = ref<Record<string, string>>({})
watch(
  [picking, itemClass],
  async () => {
    if (!picking.value) return
    const cls = itemClass.value
    const names = classBases.value.map((b) => b.name).filter((n) => !art.value[n])
    if (!names.length) return
    const saved = await window.poeasy.build.art(names, true)
    if (Object.keys(saved).length) art.value = { ...art.value, ...saved }
    if (!picking.value || itemClass.value !== cls) return
    const missing = names.filter((n) => !saved[n])
    if (missing.length) void window.poeasy.art.want(missing)
  },
  { immediate: true }
)
const offPicture = window.poeasy.art.onPicture((key, url) => {
  const hits = bases.value.filter((b) => !art.value[b.name] && artKey(b.name) === key)
  if (hits.length) art.value = { ...art.value, ...Object.fromEntries(hits.map((b) => [b.name, url])) }
})
onBeforeUnmount(offPicture)

function startBase(): void {
  const base = chosen.value
  if (!base) return
  const lvl = Math.max(1, Math.min(100, Math.round(itemLevel.value || 1)))
  emit('start', base, newItem(base, lvl), `New ${base.name}, item level ${lvl}`, [])
}

const pasted = ref('')
const pasteError = ref('')
const unmatched = ref<string[]>([])

function usePasted(text: string): void {
  pasteError.value = ''
  unmatched.value = []
  const result = parseGameItem(text, props.data)
  if ('error' in result) {
    pasteError.value = result.error
    return
  }
  unmatched.value = result.unmatched
  const note = `${result.base.name} from the game, item level ${result.item.itemLevel}` + (result.unmatched.length ? ` (${result.unmatched.length} line(s) not recognised)` : '')
  emit('start', result.base, result.item, note, result.unmatched)
}
async function pasteFromGame(): Promise<void> {
  const text = await window.poeasy.build.pasteItem()
  if (!text) {
    pasteError.value = 'The clipboard has no item. In game, point at the item and press Ctrl+C (or Ctrl+Alt+C), then try again.'
    return
  }
  pasted.value = text
  usePasted(text)
}
</script>

<template>
  <div class="start" :class="{ picking }">
    <section class="way left">
      <template v-if="!picking">
        <button class="choose" @click="picking = true">
          <span class="choose-art" aria-hidden="true">
            <svg viewBox="0 0 48 48" width="56" height="56"><path d="M24 4l6 12 13 2-9.5 9 2.3 13L24 34l-11.8 6 2.3-13L5 18l13-2z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" /></svg>
          </span>
          <span class="choose-title">Start from a base</span>
          <span class="muted">Pick an item class and a base, see what it looks like, and craft it up from a normal item.</span>
          <span class="btn btn-primary">Choose a base</span>
        </button>
      </template>

      <template v-else>
        <div class="pick-head">
          <h2>Choose a base</h2>
          <button class="btn btn-small" @click="picking = false">Back</button>
        </div>
        <div class="class-chips" role="tablist" aria-label="Item class">
          <button v-for="c in classes" :key="c" role="tab" :aria-selected="itemClass === c" :class="{ on: itemClass === c }" @click="itemClass = c">
            {{ c }}
          </button>
        </div>
        <input v-model="query" class="field" type="search" :placeholder="`Filter ${itemClass.toLowerCase()} bases`" aria-label="Filter bases" />
        <div class="grid" role="listbox" :aria-label="`${itemClass} bases`">
          <button
            v-for="b in classBases"
            :key="b.id"
            role="option"
            class="tile"
            :class="{ on: b.id === baseId }"
            :aria-selected="b.id === baseId"
            @click="baseId = b.id"
            @dblclick="startBase"
          >
            <img v-if="art[b.name]" :src="art[b.name]" alt="" class="pop" />
            <span v-else class="ph" aria-hidden="true" />
            <span class="tile-name">{{ b.name }}</span>
            <span class="tile-level num">Level {{ b.level }}</span>
          </button>
          <p v-if="!classBases.length" class="muted small">No base matches.</p>
        </div>
        <div v-if="chosen" class="chosen">
          <img v-if="art[chosen.name]" :src="art[chosen.name]" alt="" />
          <div class="chosen-text">
            <strong>{{ chosen.name }}</strong>
            <span class="muted small">{{ chosen.type }}<template v-if="chosen.subType"> ({{ chosen.subType }})</template>, needs level {{ chosen.level }}</span>
            <span v-for="t in chosen.implicits" :key="t" class="implicit small">{{ t }}</span>
          </div>
          <label class="ilvl-label">
            <span>Item level</span>
            <input v-model.number="itemLevel" class="field num ilvl" type="number" min="1" max="100" />
          </label>
          <button class="btn btn-primary" @click="startBase">Start crafting</button>
        </div>
      </template>
    </section>

    <!-- Choosing a base takes the whole page; Back brings the paste box back. -->
    <section v-if="!picking" class="way right">
      <h2>Continue an item from the game</h2>
      <p class="muted">
        In game, point at the item and press <kbd>Ctrl</kbd>+<kbd>C</kbd> (<kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>C</kbd> gives
        exact tiers). Then paste it here and keep crafting it.
      </p>
      <button class="btn btn-primary" @click="pasteFromGame">Paste item from game</button>
      <label>
        <span>Or paste the text yourself</span>
        <textarea v-model="pasted" class="field paste" rows="8" placeholder="Item Class: Rings&#10;Rarity: Rare&#10;…" spellcheck="false" />
      </label>
      <button class="btn" :disabled="!pasted.trim()" @click="usePasted(pasted)">Use this text</button>
      <p v-if="pasteError" class="error-text">{{ pasteError }}</p>
      <div v-if="unmatched.length" class="warn">
        Not recognised, left off the item:
        <ul>
          <li v-for="l in unmatched" :key="l">{{ l }}</li>
        </ul>
      </div>
    </section>
  </div>
</template>

<style scoped>
.start {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: var(--space-5);
  align-items: stretch;
}
.start.picking {
  grid-template-columns: minmax(0, 1fr);
  align-items: start;
}
.way {
  display: grid;
  align-content: start;
  gap: var(--space-3);
  padding: var(--space-4) var(--space-5);
  border: 1px solid var(--stone-line);
  border-top: 3px solid var(--brass);
  background: var(--stone-1);
  min-width: 0;
}
h2 {
  margin: 0;
  font-size: var(--t-lg);
}
.way p {
  margin: 0;
}
.choose {
  display: grid;
  justify-items: center;
  align-content: center;
  gap: var(--space-3);
  min-height: 320px;
  padding: var(--space-5);
  border: 1px dashed color-mix(in srgb, var(--brass) 45%, var(--stone-line));
  background: none;
  color: var(--bone);
  text-align: center;
  cursor: pointer;
}
.choose:hover,
.choose:focus-visible {
  border-color: var(--brass);
  background: color-mix(in srgb, var(--brass) 6%, transparent);
  outline: none;
}
.choose-art {
  color: var(--brass-hi);
}
.choose-title {
  font-size: var(--t-lg);
  font-weight: 600;
}
.choose .muted {
  max-width: 40ch;
}
.pick-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.class-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.class-chips button {
  padding: 3px var(--space-2);
  border: 1px solid var(--stone-line);
  border-radius: 999px;
  background: none;
  color: var(--bone-dim);
  font-size: var(--t-xs);
  cursor: pointer;
}
.class-chips button.on {
  border-color: var(--brass);
  background: color-mix(in srgb, var(--brass) 18%, transparent);
  color: var(--bone);
  font-weight: 600;
}
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(112px, 1fr));
  grid-auto-rows: max-content;
  align-items: start;
  gap: var(--space-2);
  max-height: 420px;
  overflow-y: auto;
  padding: 2px;
}
.tile {
  display: grid;
  justify-items: center;
  align-content: start;
  gap: 2px;
  padding: var(--space-2);
  border: 1px solid #2a2c30;
  background: radial-gradient(circle at 50% 30%, #23252a, #121316);
  color: var(--bone);
  cursor: pointer;
}
.tile img,
.tile .ph {
  width: 64px;
  height: 76px;
  object-fit: contain;
}
.tile .ph {
  border-radius: 4px;
  background: #1b1d21;
}
.tile-name {
  font-size: var(--t-xs);
  line-height: 1.2;
  text-align: center;
}
.tile-level {
  color: var(--bone-dim);
  font-size: 10px;
}
.tile:hover,
.tile:focus-visible {
  border-color: var(--brass);
  outline: none;
}
.tile.on {
  border-color: var(--brass-hi);
  box-shadow: inset 0 0 0 1px var(--brass-hi);
  background: radial-gradient(circle at 50% 30%, #3a3222, #15140f);
}
.chosen {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3) var(--space-4);
  padding-top: var(--space-3);
  border-top: 1px solid var(--stone-line);
}
.chosen img {
  width: 56px;
  height: 68px;
  object-fit: contain;
}
.chosen-text {
  display: grid;
  flex: 1 1 200px;
  gap: 2px;
}
.implicit {
  color: #8888ff;
}
.ilvl-label {
  display: grid;
  gap: 2px;
}
label {
  display: grid;
  gap: var(--space-1);
  color: var(--bone-dim);
  font-size: var(--t-xs);
}
.ilvl {
  width: 96px;
}
.paste {
  min-height: 150px;
  font-family: var(--font-mono, ui-monospace, monospace);
  font-size: var(--t-xs);
  resize: vertical;
}
kbd {
  padding: 0 4px;
  border: 1px solid var(--stone-line);
  border-radius: 3px;
  background: var(--stone-0);
  font-size: var(--t-xs);
}
.warn {
  color: var(--warn);
  font-size: var(--t-xs);
}
.warn ul {
  margin: var(--space-1) 0 0;
  padding-left: var(--space-4);
}
.right .btn {
  justify-self: start;
}
.btn-small {
  padding: 2px var(--space-2);
  font-size: var(--t-xs);
}
.small {
  font-size: var(--t-xs);
}
/* A picture arriving fades in, so tiles visibly fill one after another. */
.pop {
  animation: pop-in 160ms ease-out;
}
@keyframes pop-in {
  from {
    opacity: 0;
    transform: scale(0.94);
  }
}
@media (prefers-reduced-motion: reduce) {
  .pop {
    animation: none;
  }
}
@container content (max-width: 860px) {
  .start,
  .start.picking {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
