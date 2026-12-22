<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { type CraftBase, type CraftData, type CraftItem, craftableBases, newItem } from '@shared/craft'
import { parseGameItem } from '@shared/craftPaste'

/** First screen of the Craft page: start from a base, or carry on with an item copied in game. */
const props = defineProps<{ data: CraftData }>()
const emit = defineEmits<{ start: [base: CraftBase, item: CraftItem, note: string, unmatched: string[]] }>()

const bases = computed(() => craftableBases(props.data))
const classes = computed(() => [...new Set(bases.value.map((b) => b.type))].sort())
const itemClass = ref('Ring')
const query = ref('')
const classBases = computed(() => {
  const q = query.value.trim().toLowerCase()
  return bases.value.filter((b) => b.type === itemClass.value && (!q || b.name.toLowerCase().includes(q)))
})
const baseId = ref<string | null>(null)
const itemLevel = ref(82)
watch(
  [itemClass, bases],
  () => {
    if (!classBases.value.some((b) => b.id === baseId.value)) baseId.value = classBases.value[classBases.value.length - 1]?.id ?? null
  },
  { immediate: true }
)
watch(query, () => {
  if (!classBases.value.some((b) => b.id === baseId.value)) baseId.value = classBases.value[0]?.id ?? null
})

function startBase(): void {
  const base = bases.value.find((b) => b.id === baseId.value)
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
  <div class="start">
    <section class="way">
      <h2>Start from a base</h2>
      <p class="muted">Pick any base and item level, and craft it from a normal item.</p>
      <label>
        <span>Item class</span>
        <select v-model="itemClass" class="field">
          <option v-for="c in classes" :key="c" :value="c">{{ c }}</option>
        </select>
      </label>
      <label>
        <span>Base</span>
        <input v-model="query" class="field" type="search" placeholder="Filter bases" aria-label="Filter bases" />
        <select v-model="baseId" class="field" aria-label="Base" size="6">
          <option v-for="b in classBases" :key="b.id" :value="b.id">{{ b.name }} (level {{ b.level }})</option>
        </select>
      </label>
      <label>
        <span>Item level</span>
        <input v-model.number="itemLevel" class="field num ilvl" type="number" min="1" max="100" />
      </label>
      <button class="btn btn-primary" :disabled="!baseId" @click="startBase">Start crafting</button>
    </section>

    <section class="way">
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
  align-items: start;
}
.way {
  display: grid;
  gap: var(--space-3);
  padding: var(--space-4) var(--space-5);
  border: 1px solid var(--stone-line);
  border-top: 3px solid var(--brass);
  background: var(--stone-1);
}
h2 {
  margin: 0;
  font-size: var(--t-lg);
}
.way p {
  margin: 0;
}
label {
  display: grid;
  gap: var(--space-1);
  color: var(--bone-dim);
  font-size: var(--t-xs);
}
select[size] {
  min-height: 150px;
}
.ilvl {
  width: 110px;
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
.btn {
  justify-self: start;
}
@container content (max-width: 760px) {
  .start {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
