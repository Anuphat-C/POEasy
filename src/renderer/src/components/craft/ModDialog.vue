<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { type Bench, type CraftItem, type PoolMod, modOf, modText, rangesOf } from '@shared/craft'
import { canAddByHand } from '@shared/craftEdit'
import { RUNE } from '@shared/craftExpedition'
import { tagsOf } from '@shared/craftTags'

/** One mod on the item, up close: change its numbers, or see what it is and its other tiers. */
const props = defineProps<{ bench: Bench; item: CraftItem; index: number; view: 'values' | 'details' }>()
const emit = defineEmits<{ values: [values: number[]]; tier: [mod: PoolMod]; close: [] }>()

const dialog = ref<HTMLDialogElement | null>(null)
onMounted(() => dialog.value?.showModal())

const slot = computed(() => props.item.mods[props.index])
const mod = computed(() => (slot.value ? modOf(props.bench, slot.value) : undefined))
const ranges = computed(() => (mod.value ? rangesOf(mod.value) : []))
const draft = ref<number[]>([...(slot.value?.values ?? [])])
ranges.value.forEach((r, i) => (draft.value[i] ??= r.min))
const text = computed(() => (mod.value ? modText(mod.value, draft.value) : []))
const step = (decimals: number): number => Number((10 ** -decimals).toFixed(decimals))
const setAll = (side: 'min' | 'max'): void => void (draft.value = ranges.value.map((r) => r[side]))

const tiers = computed(() => {
  const m = mod.value
  if (!m) return []
  return [...props.bench.byId.values()].filter((t) => t.family === m.family && t.pool === m.pool).sort((a, b) => a.tier - b.tier)
})
const tags = computed(() => (mod.value ? tagsOf(mod.value) : []))
const POOL: Record<string, string> = {
  normal: 'Any currency',
  desecrated: 'Only from bones, at the Well of Souls',
  bloodmark: 'Only from Bloodvials',
  essence: 'Only from essences',
  corrupted: 'Only from Vaal Orbs',
  alloy: 'Only from an Alloy',
  otherworldly: 'Only from an Altered Collarbone, at the Well of Souls',
  genesis: 'Only on jewellery born from the Genesis Tree'
}
const from = computed(() => (mod.value?.rune ? `Any currency, with ${RUNE.get(mod.value.rune)?.name} in a socket` : POOL[mod.value?.pool ?? 'normal']))
</script>

<template>
  <dialog ref="dialog" class="dialog" aria-labelledby="mod-dialog-title" @close="emit('close')" @click.self="dialog?.close()">
    <form v-if="mod" method="dialog" class="inner" @submit="view === 'values' && emit('values', draft)">
      <h2 id="mod-dialog-title">{{ view === 'values' ? 'Modify values' : 'Modifier details' }}</h2>
      <p class="text">
        <span v-for="(t, i) in text" :key="i">{{ t }}</span>
      </p>

      <template v-if="view === 'values'">
        <div v-for="(r, i) in ranges" :key="i" class="range">
          <input v-model.number="draft[i]" type="range" :min="r.min" :max="r.max" :step="step(r.decimals)" :aria-label="`Value ${i + 1}`" />
          <input v-model.number="draft[i]" class="field num" type="number" :min="r.min" :max="r.max" :step="step(r.decimals)" :aria-label="`Value ${i + 1} as a number`" />
          <span class="muted num ends">{{ r.min }} to {{ r.max }}</span>
        </div>
        <div class="buttons">
          <button type="button" class="btn" @click="setAll('min')">Lowest</button>
          <button type="button" class="btn" @click="setAll('max')">Highest</button>
          <span class="gap" />
          <button type="button" class="btn" @click="dialog?.close()">Cancel</button>
          <button type="submit" class="btn btn-primary">Set values</button>
        </div>
      </template>

      <template v-else>
        <dl>
          <div><dt>Name</dt><dd>{{ mod.affix || 'None' }}</dd></div>
          <div><dt>Kind</dt><dd>{{ mod.type }}, tier {{ mod.tier }} of {{ mod.tiers }}</dd></div>
          <div><dt>Needs item level</dt><dd class="num">{{ mod.level }}</dd></div>
          <div><dt>Comes from</dt><dd>{{ from }}</dd></div>
          <div v-if="tags.length"><dt>Tags</dt><dd><span v-for="t in tags" :key="t.id" class="tag" :style="{ color: t.color }">{{ t.label }}</span></dd></div>
        </dl>
        <table v-if="tiers.length > 1">
          <caption>Tiers. Press one to put it on the item instead.</caption>
          <tbody>
            <tr v-for="t in tiers" :key="t.id" :class="{ now: t.id === mod.id }">
              <td class="num">T{{ t.tier }}</td>
              <td>
                <button type="button" :disabled="t.id === mod.id || !canAddByHand(bench, item, t).ok" @click="emit('tier', t)">{{ modText(t).join(', ') }}</button>
              </td>
              <td class="muted num">level {{ t.level }}</td>
              <td class="muted num">weight {{ bench.weight(t).toLocaleString() }}</td>
            </tr>
          </tbody>
        </table>
        <div class="buttons"><span class="gap" /><button type="submit" class="btn">Close</button></div>
      </template>
    </form>
  </dialog>
</template>

<style scoped>
.dialog {
  width: min(560px, calc(100vw - 32px));
  max-height: calc(100vh - 64px);
  padding: 0;
  border: 1px solid var(--stone-line);
  border-top: 3px solid var(--brass);
  background: var(--stone-1);
  color: var(--bone);
}
.dialog::backdrop {
  background: rgb(8 12 14 / 60%);
}
.inner {
  display: grid;
  gap: var(--space-4);
  padding: var(--space-4) var(--space-5) var(--space-5);
}
.text {
  display: grid;
  margin: 0;
  padding: var(--space-3);
  background: #0c0d0e;
  color: #8888ff;
  font-size: var(--t-md);
  text-align: center;
}
.range {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 92px 92px;
  align-items: center;
  gap: var(--space-3);
}
.range input[type='range'] {
  accent-color: var(--brass);
}
.ends {
  font-size: var(--t-xs);
}
.buttons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
.gap {
  flex: 1;
}
dl {
  display: grid;
  gap: var(--space-1);
  margin: 0;
}
dl div {
  display: grid;
  grid-template-columns: 130px minmax(0, 1fr);
}
dt {
  color: var(--bone-dim);
}
dd {
  display: flex;
  flex-wrap: wrap;
  gap: 0 var(--space-3);
  margin: 0;
}
table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--t-xs);
}
caption {
  padding-bottom: var(--space-1);
  color: var(--bone-dim);
  text-align: left;
}
td {
  padding: 2px var(--space-2);
}
td button {
  width: 100%;
  padding: 2px 0;
  border: 0;
  background: none;
  text-align: left;
  cursor: pointer;
}
td button:disabled {
  color: var(--bone-dim);
  cursor: default;
}
tr:hover td {
  background: var(--stone-2);
}
tr.now td,
tr.now td button {
  color: var(--brass-hi);
}
</style>
