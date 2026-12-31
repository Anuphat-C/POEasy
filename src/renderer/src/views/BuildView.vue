<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { artKey, passiveArtKey } from '@shared/itemArtNames'
import {
  type BuildCompareResult,
  type BuildDetails,
  type BuildGearSlot,
  type BuildItemDetail,
  type BuildRemoveResult,
  type BuildSheetRow,
  type BuildSummary,
  type BuildTree,
  type LocalBuild,
  type TriedItem,
  dpsStatFor,
  impactChips,
  invertRows
} from '@shared/build'
import { timeAgo } from '@shared/format'
import type { AppState } from '@shared/types'
import ItemCard from '../components/ItemCard.vue'
import PassiveTree from '../components/PassiveTree.vue'
import SlotGlyph from '../components/SlotGlyph.vue'
import { type SlotKind, glyphOf } from '../glyphs'
import StatChanges from '../components/StatChanges.vue'
import CalcsView from '../components/CalcsView.vue'
import GearChoices from '../components/GearChoices.vue'
import { type InventoryItem, fitsSlot } from '@shared/inventory'
import { inventoryOpen, items as keptItems } from '../inventory'
import { type ItemDrop, drag } from '../itemDrag'

const props = defineProps<{
  state: AppState
  /** An item sent from the Craft page to try on this build. */
  incoming?: { text: string; seq: number } | null
  /** An item to wear in a slot, asked for from the inventory. */
  wearing?: { item: InventoryItem; slot: string; seq: number } | null
}>()
const emit = defineEmits<{ took: []; wore: [] }>()

const b = computed(() => props.state.build)
const summary = computed<BuildSummary | null>(() => b.value.summary)
const busy = computed(() => b.value.status === 'starting' || b.value.status === 'loading')
/** The chooser is open when no build is set, or the player asked to change it. */
const choosing = ref(false)
const showChooser = computed(() => choosing.value || b.value.status === 'none' || (b.value.status === 'error' && !summary.value))

const local = ref<LocalBuild[]>([])
const localFolder = ref<string | null>(null)
const localLoaded = ref(false)
const filter = ref('')
async function loadLocal(): Promise<void> {
  const list = await window.poeasy.build.listLocal()
  local.value = list.builds
  localFolder.value = list.folder
  localLoaded.value = true
}
onMounted(() => void loadLocal())
watch(showChooser, (open) => open && void loadLocal())

const shownLocal = computed(() => {
  const q = filter.value.trim().toLowerCase()
  const list = q
    ? local.value.filter((l) =>
        [l.name, l.folder, l.className, l.ascendancy].some((v) => v?.toLowerCase().includes(q))
      )
    : local.value
  return list.slice(0, 60)
})

const code = ref('')
const error = ref('')
const opening = ref(false)
async function useFile(path: string): Promise<void> {
  opening.value = true
  error.value = (await window.poeasy.build.useFile(path)) ?? ''
  opening.value = false
  if (!error.value) choosing.value = false
}
async function useCode(): Promise<void> {
  if (!code.value.trim()) return
  opening.value = true
  error.value = (await window.poeasy.build.useCode(code.value)) ?? ''
  opening.value = false
  if (!error.value) {
    code.value = ''
    choosing.value = false
  }
}
const reload = (): Promise<void> => window.poeasy.build.reload()
async function remove(): Promise<void> {
  await window.poeasy.build.clear()
  choosing.value = false
}

function compact(n: number | undefined): string {
  if (n === undefined || !Number.isFinite(n)) return '–'
  if (Math.abs(n) >= 1e6) return `${(n / 1e6).toFixed(2)}M`
  if (Math.abs(n) >= 1e4) return `${(n / 1e3).toFixed(1)}k`
  return Math.round(n).toLocaleString('en-US')
}

const dpsStat = computed(() => dpsStatFor(summary.value?.stats))
const dpsLabel: Record<string, string> = {
  FullDPS: 'Full DPS',
  CombinedDPS: 'DPS',
  MinionFullDPS: 'Minion DPS'
}
const s = computed(() => summary.value?.stats ?? {})
const vitals = computed(() =>
  [
    { key: 'Life', label: 'Life', tone: 'life' },
    { key: 'EnergyShield', label: 'Energy shield', tone: 'es' },
    { key: 'Mana', label: 'Mana', tone: 'mana' },
    { key: 'Spirit', label: 'Spirit', tone: 'spirit' },
    { key: 'TotalEHP', label: 'Effective HP', tone: 'plain' }
  ].filter((v) => (s.value[v.key] ?? 0) > 0)
)
const resists = computed(() => [
  { key: 'FireResist', label: 'Fire', tone: 'fire' },
  { key: 'ColdResist', label: 'Cold', tone: 'cold' },
  { key: 'LightningResist', label: 'Lightning', tone: 'lightning' },
  { key: 'ChaosResist', label: 'Chaos', tone: 'chaos' }
])

const identity = computed(() => {
  const x = summary.value
  if (!x) return ''
  return [x.ascendancy ?? x.className, x.level ? `level ${x.level}` : null].filter(Boolean).join(', ')
})
const sourceLine = computed(() => {
  const src = b.value.source
  if (!src) return ''
  if (src.kind === 'file') return 'Follows your Path of Building file. Save there and it updates here.'
  return src.link ? `Imported from ${src.link}.` : 'Imported from a build code.'
})
const statusLine = computed(() => {
  switch (b.value.status) {
    case 'starting':
      return 'Starting Path of Building…'
    case 'loading':
      return 'Reading the build…'
    default:
      return ''
  }
})
const hotkey = computed(() => props.state.config.hotkeys.priceCheck)

/* ---------------------------------------------------------------- details */
const details = ref<BuildDetails | null>(null)
async function loadDetails(): Promise<void> {
  details.value = b.value.status === 'none' ? null : await window.poeasy.build.details()
}
onMounted(() => void loadDetails())
// Fetch again only when a new read of the build lands, not on every app update.
watch(() => `${b.value.loadedAt}|${b.value.status}|${b.value.gearRev}`, () => void loadDetails())

/* ------------------------------------------------------------ item art */
/**
 * Pictures by name: gear and jewels, skill gems, and passives (by passiveArtKey). Saved ones show
 * at once; the rest are asked for together, gear first, and each pops in as soon as it is saved.
 * Everything is asked for when the build loads, so every tab has its pictures ready.
 */
const art = ref<Record<string, string>>({})
/** Names asked for, in order; each new ask repeats the ones still missing (it replaces the last). */
const wanted: string[] = []
/** Uniques have their own picture; everything else looks like its base item. */
function artNames(item: { title?: string; baseName?: string; name: string; rarity: string }): string[] {
  const unique = /unique|relic/i.test(item.rarity)
  return [unique ? item.title : undefined, item.baseName ?? (item.title ? undefined : item.name)].filter(
    (n): n is string => !!n
  )
}
function artFor(item: { title?: string; baseName?: string; name: string; rarity: string } | null | undefined): string | null {
  if (!item) return null
  for (const n of artNames(item)) if (art.value[n]) return art.value[n]
  return null
}
async function askArt(names: string[]): Promise<void> {
  const fresh = [...new Set(names)].filter((n) => !(n in art.value) && !wanted.includes(n))
  if (!fresh.length) return
  wanted.push(...fresh)
  const saved = await window.poeasy.build.art(fresh, true)
  if (Object.keys(saved).length) art.value = { ...art.value, ...saved }
  const missing = wanted.filter((n) => !art.value[n])
  if (missing.length) void window.poeasy.art.want(missing)
}
/** The tree's pictures, plus each socketed jewel's under its own name (a rare jewel's is its base's). */
const treeArt = computed(() => {
  const out: Record<string, string> = { ...art.value }
  for (const j of details.value?.jewels ?? []) {
    const pic = artFor(j.item)
    for (const name of [j.item.title, j.item.name]) if (pic && name) out[name] ??= pic
  }
  return out
})
const offPicture = window.poeasy.art.onPicture((key, url) => {
  const hits = wanted.filter((n) => !art.value[n] && artKey(n) === key)
  if (hits.length) art.value = { ...art.value, ...Object.fromEntries(hits.map((n) => [n, url])) }
})
onBeforeUnmount(offPicture)
const loadArt = (items: { title?: string; baseName?: string; name: string; rarity: string }[]): Promise<void> =>
  askArt(items.flatMap(artNames))
watch(details, (d) => {
  if (!d) return
  void askArt([
    ...[...d.gear.map((g) => g.item), ...d.jewels.map((j) => j.item)].flatMap(artNames),
    ...d.skills.flatMap((g) => g.gems.map((gem) => gem.name))
  ])
  // The tree is read now too, for its passive pictures.
  void loadTree()
})

type Tab = 'gear' | 'skills' | 'tree' | 'stats' | 'calcs' | 'try'
const tab = ref<Tab>('gear')
const tabs: { id: Tab; label: string }[] = [
  { id: 'gear', label: 'Gear' },
  { id: 'skills', label: 'Skills' },
  { id: 'tree', label: 'Passive tree' },
  { id: 'stats', label: 'Stats' },
  { id: 'calcs', label: 'Calcs' },
  { id: 'try', label: 'Try an item' }
]

/* ------------------------------------------------------------- passive tree */
const tree = ref<BuildTree | null>(null)
const treeError = ref('')
const treeLoading = ref(false)
async function loadTree(): Promise<void> {
  const loadedAt = props.state.build.loadedAt
  if (!loadedAt || tree.value?.loadedAt === loadedAt || treeLoading.value) return
  treeLoading.value = true
  treeError.value = ''
  try {
    const answer = await window.poeasy.build.tree()
    if (answer.ok) {
      tree.value = answer.result
      void askArt((answer.result?.nodes ?? []).filter((n) => n.a && n.i).map((n) => passiveArtKey(n.i!)))
    } else treeError.value = answer.error
  } finally {
    treeLoading.value = false
  }
}
watch(
  () => [tab.value, props.state.build.loadedAt] as const,
  ([t]) => {
    if (t === 'tree') void loadTree()
  }
)

/* ------------------------------------------------------------------- gear */
const gearBySlot = computed(() => new Map((details.value?.gear ?? []).map((g) => [g.slot, g])))
const hasSwap = computed(() => (details.value?.gear ?? []).some((g) => g.slot.includes('Swap')))
const weaponSet = ref<1 | 2>(1)

interface Cell {
  slot: string
  area: string
  kind: SlotKind
  label: string
}
const doll = computed<Cell[]>(() => {
  const swap = weaponSet.value === 2 ? ' Swap' : ''
  return [
    { slot: `Weapon 1${swap}`, area: 'weapon', kind: 'weapon', label: 'Weapon' },
    { slot: `Weapon 2${swap}`, area: 'offhand', kind: 'offhand', label: 'Off hand' },
    { slot: 'Helmet', area: 'helmet', kind: 'helmet', label: 'Helmet' },
    { slot: 'Amulet', area: 'amulet', kind: 'amulet', label: 'Amulet' },
    { slot: 'Body Armour', area: 'body', kind: 'body', label: 'Body armour' },
    { slot: 'Ring 1', area: 'ring1', kind: 'ring', label: 'Left ring' },
    { slot: 'Ring 2', area: 'ring2', kind: 'ring', label: 'Right ring' },
    { slot: 'Gloves', area: 'gloves', kind: 'gloves', label: 'Gloves' },
    { slot: 'Belt', area: 'belt', kind: 'belt', label: 'Belt' },
    { slot: 'Boots', area: 'boots', kind: 'boots', label: 'Boots' }
  ]
})
/** Flasks, charms and any extra ring, in a row under the figure. */
const belt = computed<Cell[]>(() => {
  const g = details.value?.gear ?? []
  const cells: Cell[] = [
    { slot: 'Flask 1', area: '', kind: 'flask', label: 'Life flask' },
    { slot: 'Flask 2', area: '', kind: 'flask', label: 'Mana flask' }
  ]
  for (const x of g) {
    if (x.slot.startsWith('Charm')) cells.push({ slot: x.slot, area: '', kind: 'charm', label: x.label })
    if (x.slot === 'Ring 3') cells.push({ slot: x.slot, area: '', kind: 'ring', label: 'Third ring' })
  }
  return cells
})

const selected = ref<string | null>(null)
const selectedLabel = ref('')
const selectedItem = computed<BuildItemDetail | null>(() => {
  const slot = selected.value
  if (!slot) return null
  return gearBySlot.value.get(slot)?.item ?? details.value?.jewels.find((j) => j.slot === slot)?.item ?? null
})
function pick(slot: string, label: string): void {
  selected.value = slot
  selectedLabel.value = label
}
/* ---------------------------------------------------------- trying gear on */
const trial = computed(() => details.value?.trial ?? null)
const triedIn = (slot: string): TriedItem | null => trial.value?.items.find((t) => t.slot === slot) ?? null
const trialOpen = ref(false)
const trialChips = computed(() => impactChips(trial.value?.rows ?? [], dpsStat.value))
/** The gear being tried stops the main skill, e.g. a bow for a crossbow skill. */
const noDamage = computed(() => (summary.value?.stats[dpsStat.value] ?? 0) < 1 && !!trial.value?.rows.some((r) => r.stat.endsWith('DPS') && r.before > 1))
const dressing = ref(false)
const dressError = ref('')
async function dress(work: () => Promise<string | null>): Promise<void> {
  if (dressing.value) return
  dressing.value = true
  dressError.value = ''
  try {
    dressError.value = (await work()) ?? ''
  } finally {
    dressing.value = false
  }
}
function wear(slot: string, label: string, item: { name: string; text: string }): Promise<void> {
  weaponSet.value = slot.endsWith(' Swap') ? 2 : slot.startsWith('Weapon') ? 1 : weaponSet.value
  pick(slot, label)
  return dress(() => window.poeasy.build.wear(slot, item.name, item.text))
}
const takeOff = (slot?: string): Promise<void> => dress(() => window.poeasy.build.unwear(slot))
function onGearDrop(e: Event, cell: Cell): void {
  const { draft } = (e as CustomEvent<ItemDrop>).detail
  if (fitsSlot(draft.type, cell.slot)) void wear(cell.slot, cell.label, draft)
  else dressError.value = `${draft.name} does not go in ${cell.label.toLowerCase()}.`
}
/** Slots light up for the item in hand. */
const dropClass = (slot: string): Record<string, boolean> => ({
  fits: !!drag.item && fitsSlot(drag.item.draft.type, slot),
  over: !!drag.item && drag.over === `gear:${slot}` && fitsSlot(drag.item.draft.type, slot),
  tried: !!triedIn(slot)
})
watch(
  [() => props.wearing?.seq, summary, busy],
  () => {
    if (!props.wearing || !summary.value || busy.value) return
    const { slot, item } = props.wearing
    tab.value = 'gear'
    void wear(slot, doll.value.find((c) => c.slot === slot)?.label ?? slot, item)
    emit('wore')
  },
  { immediate: true }
)

// Start on the body armour, or the first thing worn.
watch(details, (d) => {
  if (!d) return
  if (selected.value && (gearBySlot.value.has(selected.value) || /^(Ring|Weapon|Helmet|Amulet|Body|Gloves|Belt|Boots)/.test(selected.value) || d.jewels.some((j) => j.slot === selected.value))) return
  const first: BuildGearSlot | undefined = gearBySlot.value.get('Body Armour') ?? d.gear[0]
  if (first) pick(first.slot, first.slot === 'Body Armour' ? 'Body armour' : first.label)
  else selected.value = null
})

/** What taking the selected item off would change, cached per load. */
const removal = ref<{ key: string; result: BuildRemoveResult | null; error: string } | null>(null)
const removing = ref(false)
watch(
  () => [selected.value, details.value && `${details.value.loadedAt}.${details.value.gearRev}`] as const,
  async ([slot, at]) => {
    if (!slot || !at || !selectedItem.value) {
      removal.value = null
      return
    }
    const key = `${at}|${slot}`
    if (removal.value?.key === key) return
    removing.value = true
    const answer = await window.poeasy.build.remove(slot)
    if (selected.value !== slot) return
    removing.value = false
    removal.value = answer.ok ? { key, result: answer.result, error: '' } : { key, result: null, error: answer.error }
  },
  { immediate: true }
)
const removalIsToggle = computed(() => /^(Flask|Charm)/.test(selected.value ?? ''))
/** What the selected item gives the build: the removal result read the other way round. */
const gives = computed(() => invertRows(removal.value?.result?.rows ?? []))
const givesChips = computed(() => impactChips(gives.value, dpsStat.value))

const rarity = (r: string | undefined): string => {
  const x = (r ?? 'normal').toLowerCase()
  return `r-${x === 'relic' ? 'unique' : x}`
}

/* ------------------------------------------------------------------ stats */
const sheetGroups = computed(() => {
  const groups: { id: number; group: string; rows: BuildSheetRow[] }[] = []
  let cur: BuildSheetRow[] = []
  let group = ''
  const flush = (): void => {
    if (cur.length) groups.push({ id: groups.length, group, rows: cur })
    cur = []
  }
  for (const r of details.value?.sheet ?? []) {
    if (r.sep || r.group !== group) flush()
    group = r.group
    if (!r.sep) cur.push(r)
  }
  flush()
  return groups
})

/* --------------------------------------------------------------- changes */
const changeOpen = ref(false)
const change = computed(() => details.value?.lastChange ?? null)
const changeChips = computed(() => impactChips(change.value?.rows ?? [], dpsStat.value))

/* ------------------------------------------------------------ try an item */
const tryText = ref('')
const trying = ref(false)
const tryError = ref('')
const tryResult = ref<BuildCompareResult | null>(null)
const trySlot = ref(0)
/** Takes the item copied in game (Ctrl+C or Ctrl+Alt+C) from the clipboard and compares it. */
async function pasteAndTry(): Promise<void> {
  const text = await window.poeasy.build.pasteItem()
  if (!text) {
    tryError.value = 'The clipboard has no item. Point at an item in game, press Ctrl+C, then try again.'
    return
  }
  tryText.value = text
  await tryItem()
}

async function tryItem(): Promise<void> {
  if (!tryText.value.trim()) return
  trying.value = true
  tryError.value = ''
  const answer = await window.poeasy.build.tryItem(tryText.value)
  trying.value = false
  if (!answer.ok) {
    tryResult.value = null
    tryError.value = answer.error
    return
  }
  tryResult.value = answer.result
  trySlot.value = 0
  if (answer.result?.detail) void loadArt([answer.result.detail])
  if (answer.result && !answer.result.slots.length) tryError.value = 'This item does not fit any slot this build uses.'
}
/** PoB names granted skills by where they come from, e.g. "Tree:11641". */
function sourceName(source: string): string {
  if (/^Tree/i.test(source)) return 'Passive tree'
  if (/^Item/i.test(source)) return 'From an item'
  return source
}

/** Items saved on the Craft page, and the one Craft just sent: tried as soon as the build is ready. */
const pendingTry = ref(false)
function useSaved(text: string): void {
  tab.value = 'try'
  tryText.value = text
  tryResult.value = null
  tryError.value = ''
  pendingTry.value = true
}
watch(
  () => props.incoming?.seq,
  () => {
    if (!props.incoming) return
    useSaved(props.incoming.text)
    emit('took')
  },
  { immediate: true }
)
watch(
  [pendingTry, summary, busy],
  () => {
    if (!pendingTry.value || !summary.value || busy.value) return
    pendingTry.value = false
    void tryItem()
  },
  { immediate: true }
)
watch(
  () => keptItems.value.map((c) => c.base).join('|'),
  () => void askArt(keptItems.value.map((c) => c.base)),
  { immediate: true }
)
const tryActive = computed(() => tryResult.value?.slots[trySlot.value] ?? null)
const tryChips = computed(() => impactChips(tryActive.value?.rows ?? [], dpsStat.value))
</script>

<template>
  <div class="build">
    <h1>Build</h1>

    <!-- The current build -->
    <section v-if="b.source && !showChooser" class="current" aria-live="polite">
      <div class="who">
        <div class="names">
          <h2>{{ b.source.name }}</h2>
          <p class="muted">
            <span v-if="identity">{{ identity }}.</span>
            <span v-if="summary?.mainSkill"> Main skill: {{ summary.mainSkill }}</span>
          </p>
        </div>
        <div class="actions">
          <button class="btn" :disabled="busy" @click="reload">Reload</button>
          <button class="btn" @click="choosing = true">Change build</button>
        </div>
      </div>

      <p v-if="statusLine" class="status"><span class="spinner" aria-hidden="true" />{{ statusLine }}</p>
      <p v-if="b.status === 'error'" class="error-text">{{ b.message }}</p>

      <template v-if="summary">
        <div class="ledger">
          <div class="dps">
            <span class="label">{{ dpsLabel[dpsStat] ?? 'DPS' }}</span>
            <span class="value num">{{
              compact(dpsStat === 'MinionFullDPS' ? s.MinionFullDPS : s[dpsStat])
            }}</span>
          </div>
          <dl class="vitals">
            <div v-for="v in vitals" :key="v.key" :class="`tone-${v.tone}`">
              <dt>{{ v.label }}</dt>
              <dd class="num">{{ compact(s[v.key]) }}</dd>
            </div>
          </dl>
          <dl class="resists">
            <div v-for="r in resists" :key="r.key" :class="[`tone-${r.tone}`, { low: (s[r.key] ?? 0) < 75 && r.key !== 'ChaosResist' }]">
              <dt>{{ r.label }}</dt>
              <dd class="num">{{ Math.round(s[r.key] ?? 0) }}%</dd>
            </div>
          </dl>
        </div>

        <!-- What moved since the build was last read -->
        <section v-if="change && change.rows.length" class="changed" aria-live="polite">
          <div class="changed-head">
            <h3>Changed since the last save, {{ timeAgo(change.at) }}</h3>
            <button class="btn btn-small" @click="changeOpen = !changeOpen">
              {{ changeOpen ? 'Hide changes' : `Show all ${change.rows.length} changes` }}
            </button>
          </div>
          <ul v-if="changeChips.length" class="chips">
            <li v-for="c in changeChips" :key="c.key" :class="c.better ? 'up' : 'down'">
              <span class="num">{{ c.text }}</span> {{ c.label }}
            </li>
          </ul>
          <StatChanges v-if="changeOpen" :rows="change.rows" />
        </section>

        <div class="tabs" role="tablist" aria-label="Build sections">
          <button
            v-for="t in tabs"
            :key="t.id"
            role="tab"
            :aria-selected="tab === t.id"
            :class="{ on: tab === t.id }"
            @click="tab = t.id"
          >
            {{ t.label }}
          </button>
        </div>

        <p v-if="!details && busy && tab !== 'try'" class="muted">Path of Building is still reading the build's gear and skills.</p>

        <!-- Gear -->
        <section v-if="tab === 'gear' && trial" class="changed trial" aria-live="polite">
          <div class="changed-head">
            <h3>Trying {{ trial.items.map((t) => t.name).join(', ') }}, against your own gear</h3>
            <div class="row">
              <button v-if="trial.rows.length" class="btn btn-small" @click="trialOpen = !trialOpen">
                {{ trialOpen ? 'Hide changes' : `Show all ${trial.rows.length} changes` }}
              </button>
              <button class="btn btn-small" :disabled="dressing" @click="takeOff()">Back to my gear</button>
            </div>
          </div>
          <ul v-if="trialChips.length" class="chips">
            <li v-for="c in trialChips" :key="c.key" :class="c.better ? 'up' : 'down'">
              <span class="num">{{ c.text }}</span> {{ c.label }}
            </li>
          </ul>
          <p v-else-if="!trial.rows.length" class="muted small">No change to the numbers Path of Building shows.</p>
          <StatChanges v-if="trialOpen" :rows="trial.rows" />
          <p v-if="noDamage" class="small">{{ summary?.mainSkill ?? 'The main skill' }} deals no damage with this gear. It may need another kind of weapon.</p>
          <p class="muted small">Your build file stays as it is, and price checks in game still compare with your own gear.</p>
        </section>
        <p v-if="tab === 'gear' && dressError" class="error-text" role="alert">{{ dressError }}</p>

        <div v-if="tab === 'gear' && details" class="gear-view">
          <div class="figure">
            <div class="figure-head">
              <div v-if="hasSwap" class="sets" role="radiogroup" aria-label="Weapon set">
                <button role="radio" :aria-checked="weaponSet === 1" :class="{ on: weaponSet === 1 }" @click="weaponSet = 1">Weapons I</button>
                <button role="radio" :aria-checked="weaponSet === 2" :class="{ on: weaponSet === 2 }" @click="weaponSet = 2">Weapons II</button>
              </div>
              <button class="btn btn-small inv" :aria-expanded="inventoryOpen" @click="inventoryOpen = !inventoryOpen">
                Inventory<span v-if="keptItems.length" class="num muted">{{ keptItems.length }}</span>
              </button>
            </div>
            <div class="doll">
              <button
                v-for="c in doll"
                :key="c.area"
                class="tile"
                :class="[`a-${c.area}`, rarity(gearBySlot.get(c.slot)?.item.rarity), { empty: !gearBySlot.get(c.slot), on: selected === c.slot }, dropClass(c.slot)]"
                :style="{ gridArea: c.area }"
                :data-drop="`gear:${c.slot}`"
                @item-drop="onGearDrop($event, c)"
                :title="gearBySlot.get(c.slot) ? `${c.label}: ${gearBySlot.get(c.slot)!.item.title ?? gearBySlot.get(c.slot)!.item.name}` : `${c.label}: empty`"
                @click="pick(c.slot, c.label)"
              >
                <img v-if="artFor(gearBySlot.get(c.slot)?.item)" :src="artFor(gearBySlot.get(c.slot)?.item)!" alt="" class="art" />
                <SlotGlyph v-else :kind="c.kind" class="glyph" />
                <span v-if="triedIn(c.slot)" class="tile-tried">Trying</span>
                <span v-if="gearBySlot.get(c.slot)" class="tile-name">{{ gearBySlot.get(c.slot)!.item.title ?? gearBySlot.get(c.slot)!.item.name }}</span>
              </button>
            </div>
            <div class="belt-row">
              <button
                v-for="c in belt"
                :key="c.slot"
                class="tile small"
                :class="[rarity(gearBySlot.get(c.slot)?.item.rarity), { empty: !gearBySlot.get(c.slot), on: selected === c.slot }]"
                :disabled="!gearBySlot.get(c.slot)"
                :title="gearBySlot.get(c.slot) ? `${c.label}: ${gearBySlot.get(c.slot)!.item.title ?? gearBySlot.get(c.slot)!.item.name}` : `${c.label}: empty`"
                @click="pick(c.slot, c.label)"
              >
                <img v-if="artFor(gearBySlot.get(c.slot)?.item)" :src="artFor(gearBySlot.get(c.slot)?.item)!" alt="" class="art" />
                <SlotGlyph v-else :kind="c.kind" class="glyph" />
              </button>
            </div>

            <div v-if="details.jewels.length" class="jewels">
              <h3>Jewels in the passive tree</h3>
              <ul>
                <li v-for="j in details.jewels" :key="j.slot">
                  <button class="jewel" :class="[rarity(j.item.rarity), { on: selected === j.slot }]" @click="pick(j.slot, 'a passive tree socket')">
                    <img v-if="artFor(j.item)" :src="artFor(j.item)!" alt="" class="jewel-art" />
                    <SlotGlyph v-else kind="jewel" class="glyph" />
                    <span>{{ j.item.title ?? j.item.name }}</span>
                  </button>
                </li>
              </ul>
            </div>
          </div>

          <div v-if="selected" class="inspect">
            <ItemCard v-if="selectedItem" :item="selectedItem" :slot-label="selectedLabel" :image="artFor(selectedItem)" />
            <p v-else class="muted">Nothing is worn in {{ selectedLabel.toLowerCase() }}.</p>
            <GearChoices
              v-if="doll.some((c) => c.slot === selected)"
              class="choices"
              :slot="selected"
              :tried="triedIn(selected)"
              :busy="dressing"
              @wear="wear(selected!, selectedLabel, $event)"
              @back="takeOff(selected!)"
            />
            <section v-if="selectedItem" class="without">
              <h3>What this item gives your build</h3>
              <p class="muted small">
                Your build with this {{ removalIsToggle ? 'in use' : 'item' }} compared with
                {{ removalIsToggle ? 'not using it' : 'an empty slot' }}.
                To compare a new item, use Try an item.
              </p>
              <p v-if="removing && !removal" class="muted">Working it out…</p>
              <p v-else-if="removal?.error" class="error-text">{{ removal.error }}</p>
              <template v-else-if="removal?.result">
                <p v-if="!removal.result.rows.length" class="muted">
                  {{ removalIsToggle
                    ? "No change. Path of Building does not count it as in use; turn it on in PoB's Configuration tab to count it."
                    : 'No change to the numbers Path of Building shows.' }}
                </p>
                <template v-else>
                  <ul v-if="givesChips.length" class="chips">
                    <li v-for="c in givesChips" :key="c.key" class="plain">
                      <span class="num">{{ c.text }}</span> {{ c.label }}
                    </li>
                  </ul>
                  <StatChanges :rows="gives" before-label="Without" after-label="With" :tally="false" neutral />
                </template>
              </template>
            </section>
          </div>
        </div>

        <!-- Skills -->
        <div v-if="tab === 'skills' && details" class="skills">
          <p v-if="!details.skills.length" class="muted">This build has no skills set up in Path of Building.</p>
          <ul>
            <li v-for="(g, i) in details.skills" :key="i" class="skill" :class="{ main: g.main, off: !g.enabled }">
              <div class="skill-where">
                <span v-if="g.main" class="main-tag">Main skill</span>
                <span v-else-if="g.slot" class="muted">{{ g.slot }}</span>
                <span v-else-if="g.source" class="muted">{{ sourceName(g.source) }}</span>
                <span v-if="!g.enabled" class="muted">Turned off</span>
              </div>
              <div class="gems">
                <template v-for="(gem, k) in g.gems" :key="k">
                  <span v-if="!gem.support" class="gem active" :class="{ off: !gem.enabled }">
                    <img v-if="art[gem.name]" :src="art[gem.name]" alt="" class="gem-art pop" />
                    <SlotGlyph v-else kind="gem" class="gem-art none" />
                    {{ gem.name }}
                    <span class="gem-level num" :title="`Level ${gem.level}${gem.quality ? `, ${gem.quality}% quality` : ''}`"
                      >{{ gem.level }}<template v-if="gem.quality"> <span class="gem-q">+{{ gem.quality }}%</span></template></span
                    >
                  </span>
                </template>
                <span v-for="(gem, k) in g.gems.filter((x) => x.support)" :key="'s' + k" class="gem support" :class="{ off: !gem.enabled }">
                  <img v-if="art[gem.name]" :src="art[gem.name]" alt="" class="gem-art small pop" />
                  <SlotGlyph v-else kind="gem" class="gem-art small none" />
                  {{ gem.name }}<template v-if="gem.level && gem.level > 1"> <span class="gem-level num">{{ gem.level }}</span></template>
                </span>
              </div>
            </li>
          </ul>
        </div>

        <!-- Passive tree -->
        <div v-if="tab === 'tree'" class="tree-view">
          <p v-if="treeError" class="error-text">{{ treeError }}</p>
          <p v-else-if="!tree" class="muted">Drawing the passive tree…</p>
          <PassiveTree v-else :tree="tree" :art="treeArt" />
        </div>

        <!-- Stats -->
        <div v-if="tab === 'stats' && details" class="stats-view">
          <aside class="stats-side">
            <ul v-if="details.warnings.length" class="warnings">
              <li v-for="w in details.warnings" :key="w">{{ w }}</li>
            </ul>
            <dl v-if="details.passives" class="passives">
              <div><dt>Passive points</dt><dd class="num">{{ details.passives.used }}</dd></div>
              <div><dt>Ascendancy points</dt><dd class="num">{{ details.passives.ascendancy }}</dd></div>
              <div v-if="details.passives.keystones.length" class="keystones">
                <dt>Keystones</dt>
                <dd>{{ details.passives.keystones.join(', ') }}</dd>
              </div>
            </dl>
            <p class="muted small">The same list as Path of Building's side bar, for the main skill {{ summary.mainSkill ?? '' }}.</p>
          </aside>
          <div class="sheet">
            <dl v-for="g in sheetGroups" :key="g.id" class="sheet-group">
              <div v-for="r in g.rows" :key="r.key" :class="{ warn: r.warn, skillrow: r.skill }">
                <dt :style="r.color ? { color: r.color } : undefined">{{ g.group === 'minion' ? `Minion ${r.label}` : r.label }}</dt>
                <dd class="num">{{ r.text }}</dd>
              </div>
            </dl>
          </div>
        </div>

        <!-- Calcs -->
        <CalcsView
          v-if="tab === 'calcs' && details"
          :build="b.source.path ?? b.source.link ?? b.source.name"
          :rev="`${b.loadedAt}|${b.gearRev}`"
          :trying="trial?.items.map((t) => t.name) ?? []"
        />

        <!-- Try an item -->
        <div v-if="tab === 'try'" class="try">
          <p class="muted">
            Point at an item in game and press <kbd>Ctrl</kbd>+<kbd>C</kbd> (<kbd>Ctrl</kbd>+<kbd>Alt</kbd>+<kbd>C</kbd>
            works too), then press Paste item from game. Text copied from the trade site works as well. The price
            check key does the same in game.
          </p>
          <textarea
            v-model="tryText"
            class="field code"
            rows="6"
            spellcheck="false"
            placeholder="Item Class: Rings&#10;Rarity: Rare&#10;…"
            aria-label="Item text"
          />
          <section v-if="keptItems.length" class="saved-crafts" aria-label="From the inventory">
            <h3>From the inventory</h3>
            <ul>
              <li v-for="c in keptItems" :key="c.id" :class="{ on: c.text === tryText }">
                <button class="saved-try" :title="`Try ${c.name} on this build`" @click="useSaved(c.text)">
                  <img v-if="art[c.base]" :src="art[c.base]" alt="" />
                  <SlotGlyph v-else :kind="glyphOf(c.type)" class="ph" />
                  <span>
                    <strong>{{ c.name }}</strong>
                    <span class="muted small">{{ c.base }}</span>
                  </span>
                </button>
              </li>
            </ul>
          </section>
          <div class="row">
            <button class="btn btn-primary" :disabled="trying" @click="pasteAndTry">Paste item from game</button>
            <button class="btn" :disabled="trying || !tryText.trim()" @click="tryItem">
              {{ trying ? 'Working it out…' : 'Compare with my gear' }}
            </button>
          </div>
          <p v-if="tryError" class="error-text">{{ tryError }}</p>
          <div v-if="tryResult && tryActive" class="inspect try-result">
            <ItemCard v-if="tryResult.detail" :item="tryResult.detail" :image="artFor(tryResult.detail)" />
            <section class="without">
              <div v-if="tryResult.slots.length > 1" class="sets" role="radiogroup" aria-label="Slot">
                <button
                  v-for="(sl, i) in tryResult.slots"
                  :key="sl.slot"
                  role="radio"
                  :aria-checked="trySlot === i"
                  :class="{ on: trySlot === i }"
                  @click="trySlot = i"
                >
                  {{ sl.label }}
                </button>
              </div>
              <h3>
                {{ tryActive.toggle ? 'Using it' : `In ${tryActive.label}` }}
              </h3>
              <p v-if="tryActive.replacing" class="muted small">
                Replacing <span :class="rarity(tryActive.replacing.rarity)">{{ tryActive.replacing.title ?? tryActive.replacing.name }}</span>
              </p>
              <p v-if="!tryActive.rows.length" class="muted">No change to the numbers Path of Building shows.</p>
              <template v-else>
                <ul v-if="tryChips.length" class="chips">
                  <li v-for="c in tryChips" :key="c.key" :class="c.better ? 'up' : 'down'">
                    <span class="num">{{ c.text }}</span> {{ c.label }}
                  </li>
                </ul>
                <StatChanges :rows="tryActive.rows" />
              </template>
            </section>
          </div>
        </div>

        <p class="muted how">
          <template v-if="Object.keys(art).length">Pictures from the current game files, via RePoE and poe2db. </template>
          Press <kbd>{{ hotkey }}</kbd> on gear in game: the price check shows what it would change in this build,
          worked out by Path of Building {{ b.pobVersion }}.
        </p>
      </template>

      <p class="source muted">
        {{ sourceLine }}
        <template v-if="b.loadedAt"> Read {{ timeAgo(b.loadedAt) }}.</template>
        <a href="#" class="link" @click.prevent="remove">Remove build</a>
      </p>
    </section>

    <!-- Choosing a build -->
    <template v-if="showChooser">
      <p class="muted intro">
        Pick the build you play. POEasy then shows, in every price check, how an item would change your damage and
        defences. Nothing is sent to your account and no login is needed.
      </p>
      <p v-if="b.status === 'error' && b.message" class="error-text">{{ b.message }}</p>

      <section class="pick">
        <div class="pick-head">
          <h2>From Path of Building</h2>
          <input
            v-if="local.length > 6"
            v-model="filter"
            class="field"
            type="search"
            placeholder="Filter builds"
            aria-label="Filter builds"
          />
        </div>
        <p v-if="localLoaded && !localFolder" class="muted">
          Path of Building (PoE2) has no saved builds on this PC. Paste a code instead.
        </p>
        <p v-else-if="localLoaded && !local.length" class="muted">No builds in {{ localFolder }} yet.</p>
        <ul v-else class="local">
          <li v-for="l in shownLocal" :key="l.path">
            <button class="local-row" :disabled="opening" @click="useFile(l.path)">
              <span class="l-name">{{ l.name }}</span>
              <span class="l-class muted">{{ [l.ascendancy ?? l.className, l.level ? `lv ${l.level}` : null].filter(Boolean).join(' ') }}</span>
              <span class="l-folder muted">{{ l.folder }}</span>
              <span class="l-time muted">{{ timeAgo(l.modified) }}</span>
            </button>
          </li>
        </ul>
        <p v-if="localFolder && local.length" class="muted small">
          Builds from {{ localFolder }}. A build picked here updates whenever you save it in Path of Building.
        </p>
      </section>

      <section class="pick">
        <h2>Paste a code or link</h2>
        <textarea
          v-model="code"
          class="field code"
          rows="4"
          spellcheck="false"
          placeholder="Path of Building code, or a pobb.in / pastebin.com link"
          aria-label="Build code or link"
        />
        <div class="row">
          <button class="btn btn-primary" :disabled="opening || !code.trim()" @click="useCode">
            {{ opening ? 'Opening…' : 'Open build' }}
          </button>
          <button v-if="b.source" class="btn" :disabled="opening" @click="choosing = false">Keep current build</button>
        </div>
      </section>
      <p v-if="error" class="error-text">{{ error }}</p>
    </template>
  </div>
</template>

<style scoped>
.build {
  display: grid;
  gap: var(--space-5);
  max-width: 1480px;
}
.current {
  display: grid;
  gap: var(--space-4);
}
.who {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-4);
}
.names p {
  margin: 2px 0 0;
}
.actions {
  display: flex;
  gap: var(--space-2);
  flex: none;
}
.status {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin: 0;
  color: var(--bone-dim);
}
.spinner {
  width: 14px;
  height: 14px;
  border: 2px solid var(--stone-line);
  border-top-color: var(--brass);
  border-radius: 50%;
  animation: spin 0.8s linear infinite;
}
@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

/* The build's numbers, read like a character sheet: damage first, then what keeps you alive. */
.ledger {
  display: grid;
  grid-template-columns: minmax(170px, auto) 1fr;
  grid-template-areas:
    'dps vitals'
    'dps resists';
  border: 1px solid var(--stone-line);
  border-top: 3px solid var(--brass);
  background: var(--stone-1);
}
.dps {
  grid-area: dps;
  display: grid;
  align-content: center;
  gap: 2px;
  padding: var(--space-4) var(--space-5);
  border-right: 1px solid var(--stone-line);
}
.dps .label {
  color: var(--bone-dim);
}
.dps .value {
  font-size: 40px;
  font-weight: 700;
  line-height: 1;
  color: var(--brass-hi);
}
.vitals,
.resists {
  display: flex;
  flex-wrap: wrap;
  margin: 0;
}
.vitals {
  grid-area: vitals;
  border-bottom: 1px solid var(--stone-line);
}
.resists {
  grid-area: resists;
}
.vitals > div,
.resists > div {
  padding: var(--space-3) var(--space-4);
  min-width: 96px;
}
dt {
  font-size: var(--t-xs);
  color: var(--bone-dim);
}
dd {
  margin: 0;
  font-size: var(--t-lg);
  font-weight: 600;
  color: var(--tone, var(--bone));
}
.tone-life { --tone: #e27a6c; }
.tone-es { --tone: #9fc3e6; }
.tone-mana { --tone: #7f9cf0; }
.tone-spirit { --tone: #cfc39a; }
.tone-fire { --tone: #e8885a; }
.tone-cold { --tone: #8ec9e8; }
.tone-lightning { --tone: #e8d77a; }
.tone-chaos { --tone: #c18ad8; }
.resists .low dd::after {
  content: ' uncapped';
  font-size: var(--t-xs);
  font-weight: 500;
  color: var(--warn);
}
.how {
  margin: 0;
}
.r-normal { color: var(--r-normal); }
.r-magic { color: var(--r-magic); }
.r-rare { color: var(--r-rare); }
.r-unique { color: var(--r-unique); }
.source {
  margin: 0;
  font-size: var(--t-xs);
}
.source .link {
  margin-left: var(--space-2);
}
.intro {
  margin: 0;
  max-width: 62ch;
}
.pick {
  display: grid;
  gap: var(--space-3);
  max-width: 760px;
}
.pick-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
}
.pick-head .field {
  width: 220px;
}
.local {
  display: grid;
  margin: 0;
  padding: 0;
  list-style: none;
  max-height: 320px;
  overflow-y: auto;
  border: 1px solid var(--stone-line);
}
.local-row {
  display: grid;
  grid-template-columns: minmax(0, 2fr) minmax(0, 1.2fr) minmax(0, 1fr) 80px;
  gap: var(--space-3);
  align-items: baseline;
  width: 100%;
  padding: var(--space-2) var(--space-3);
  border: 0;
  border-bottom: 1px solid var(--stone-line);
  background: none;
  text-align: left;
  cursor: pointer;
}
.local li:last-child .local-row {
  border-bottom: 0;
}
.local-row:hover:not(:disabled) {
  background: var(--stone-2);
}
.l-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 600;
}
.l-class,
.l-folder,
.l-time {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: var(--t-xs);
}
.l-time {
  text-align: right;
}
.small {
  margin: 0;
  font-size: var(--t-xs);
}
.code {
  height: auto;
  padding: var(--space-2) var(--space-3);
  resize: vertical;
  font-size: var(--t-xs);
  word-break: break-all;
}
.row {
  display: flex;
  gap: var(--space-2);
}

h3 {
  margin: 0;
  font-size: var(--t-sm);
  font-weight: 600;
  color: var(--bone);
}
.btn-small {
  height: 28px;
  padding: 0 var(--space-3);
  font-size: var(--t-xs);
}

/* Change summaries: the few numbers a player decides on, then the full table on request. */
.chips {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}
.chips li {
  padding: 2px var(--space-2);
  border-radius: var(--r-control);
  font-size: var(--t-xs);
  font-weight: 600;
}
.chips .up {
  background: color-mix(in srgb, var(--ok) 16%, transparent);
  color: var(--ok);
}
.chips .down {
  background: color-mix(in srgb, var(--bad) 16%, transparent);
  color: var(--bad);
}
.chips .plain {
  background: color-mix(in srgb, var(--bone-dim) 14%, transparent);
  color: var(--bone);
}
.changed {
  display: grid;
  gap: var(--space-3);
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--stone-line);
  border-left: 3px solid var(--brass);
  background: var(--stone-1);
}
.changed-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
}

/* Section tabs */
.tabs {
  display: flex;
  gap: var(--space-5);
  border-bottom: 1px solid var(--stone-line);
}
.tabs button {
  position: relative;
  padding: var(--space-2) 0;
  border: 0;
  background: none;
  color: var(--bone-dim);
  font-size: var(--t-md);
  cursor: pointer;
}
.tabs button:hover {
  color: var(--bone);
}
.tabs button.on {
  color: var(--bone);
  font-weight: 600;
}
.tabs button.on::after {
  position: absolute;
  right: 0;
  bottom: -1px;
  left: 0;
  height: 2px;
  background: var(--brass);
  content: '';
}
.sets {
  display: inline-flex;
  justify-self: start;
  border: 1px solid var(--stone-line);
  border-radius: var(--r-control);
  overflow: hidden;
}
.sets button {
  height: 28px;
  padding: 0 var(--space-3);
  border: 0;
  background: none;
  color: var(--bone-dim);
  font-size: var(--t-xs);
  cursor: pointer;
}
.sets button.on {
  background: var(--stone-2);
  color: var(--bone);
  font-weight: 600;
}

/* Gear: the character's figure on the left, the picked item on the right. */
.gear-view,
.try-result {
  display: grid;
  grid-template-columns: minmax(340px, 400px) minmax(0, 1fr);
  gap: var(--space-5);
  align-items: start;
}
.figure {
  display: grid;
  gap: var(--space-3);
}
.doll {
  display: grid;
  grid-template-columns: repeat(8, minmax(0, 1fr));
  grid-auto-rows: 44px;
  grid-template-areas:
    'weapon weapon . helmet helmet . offhand offhand'
    'weapon weapon . helmet helmet amulet offhand offhand'
    'weapon weapon . body body . offhand offhand'
    'weapon weapon ring1 body body ring2 offhand offhand'
    'gloves gloves . body body . boots boots'
    'gloves gloves . belt belt . boots boots';
  gap: 6px;
  padding: var(--space-3);
  border: 1px solid var(--stone-line);
  background:
    radial-gradient(ellipse at 50% 40%, color-mix(in srgb, var(--brass) 7%, transparent), transparent 70%),
    var(--stone-1);
}
.tile {
  --rc: var(--r-normal);
  position: relative;
  display: grid;
  place-items: center;
  min-width: 0;
  padding: var(--space-1);
  border: 1px solid color-mix(in srgb, var(--rc) 50%, var(--stone-line));
  border-radius: var(--r-frame);
  background: linear-gradient(180deg, color-mix(in srgb, var(--rc) 14%, #121a1e), #121a1e);
  color: color-mix(in srgb, var(--rc) 70%, var(--bone-dim));
  cursor: pointer;
  overflow: hidden;
}
.tile:hover:not(:disabled) {
  border-color: var(--rc);
}
/* Where the item in hand can go. */
.tile.fits {
  border-color: var(--ok);
  box-shadow: inset 0 0 18px color-mix(in srgb, var(--ok) 30%, transparent);
}
.tile.over {
  box-shadow: inset 0 0 0 2px var(--ok), inset 0 0 24px color-mix(in srgb, var(--ok) 55%, transparent);
}
.tile.tried {
  border-color: var(--brass-hi);
}
.tile-tried {
  position: absolute;
  top: 0;
  left: 0;
  padding: 0 5px;
  background: var(--brass);
  color: var(--brass-ink);
  font-size: 10px;
  font-weight: 700;
}
.figure-head {
  display: flex;
  justify-content: space-between;
}
.figure-head .inv {
  margin-left: auto;
}
.trial p {
  margin: 0;
}
.changed-head {
  flex-wrap: wrap;
}
.tile.on {
  outline: 2px solid var(--brass-hi);
  outline-offset: 1px;
}
.tile.empty {
  --rc: var(--stone-line);
  border-style: dashed;
  background: transparent;
  color: color-mix(in srgb, var(--bone-dim) 45%, transparent);
  cursor: default;
}
.tile .art {
  position: absolute;
  inset: 4px 4px 16px;
  width: calc(100% - 8px);
  height: calc(100% - 20px);
  object-fit: contain;
  filter: drop-shadow(0 2px 4px rgb(0 0 0 / 55%));
}
.a-ring1 .art,
.a-ring2 .art,
.a-amulet .art,
.a-belt .art,
.tile.small .art {
  inset: 3px;
  width: calc(100% - 6px);
  height: calc(100% - 6px);
}
.tile-name {
  z-index: 1;
  text-shadow: 0 1px 2px #000, 0 0 6px #000;
}
.jewel-art {
  flex: none;
  width: 26px;
  height: 26px;
  object-fit: contain;
}
.tile .glyph {
  width: 26px;
  height: 26px;
  opacity: 0.9;
}
.a-weapon .glyph,
.a-offhand .glyph,
.a-body .glyph {
  width: 34px;
  height: 34px;
}
.tile-name {
  position: absolute;
  right: 3px;
  bottom: 3px;
  left: 3px;
  display: -webkit-box;
  overflow: hidden;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  color: var(--rc);
  font-size: 11px;
  font-weight: 600;
  line-height: 1.15;
  text-align: center;
}
.a-ring1 .tile-name,
.a-ring2 .tile-name,
.a-amulet .tile-name,
.a-belt .tile-name {
  display: none;
}
.a-belt .glyph {
  width: 22px;
  height: 22px;
}
.r-magic.tile,
.r-magic.jewel {
  --rc: var(--r-magic);
}
.r-rare.tile,
.r-rare.jewel {
  --rc: var(--r-rare);
}
.r-unique.tile,
.r-unique.jewel {
  --rc: var(--r-unique);
}
.belt-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.tile.small {
  width: 40px;
  height: 64px;
}
.tile.small .glyph {
  width: 22px;
  height: 22px;
}
.jewels {
  display: grid;
  gap: var(--space-2);
}
.jewels ul {
  display: grid;
  gap: 4px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.jewel {
  --rc: var(--r-normal);
  display: flex;
  align-items: center;
  gap: var(--space-2);
  width: 100%;
  padding: var(--space-1) var(--space-2);
  border: 1px solid var(--stone-line);
  border-radius: var(--r-control);
  background: var(--stone-1);
  color: var(--rc);
  text-align: left;
  cursor: pointer;
}
.jewel:hover {
  border-color: var(--rc);
}
.jewel.on {
  outline: 2px solid var(--brass-hi);
  outline-offset: 1px;
}
.jewel .glyph {
  flex: none;
  width: 18px;
  height: 18px;
}
.inspect {
  display: grid;
  gap: var(--space-4);
  align-content: start;
  min-width: 0;
}
.gear-view .inspect {
  grid-template-columns: minmax(0, 1fr);
}
.without {
  display: grid;
  gap: var(--space-2);
}
.without p {
  margin: 0;
}

/* Skills */
.skills ul {
  display: grid;
  gap: 0;
  margin: 0;
  padding: 0;
  list-style: none;
  border: 1px solid var(--stone-line);
}
.skill {
  display: grid;
  grid-template-columns: 130px minmax(0, 1fr);
  gap: var(--space-3);
  padding: var(--space-2) var(--space-3);
  border-bottom: 1px solid var(--stone-line);
}
.skill:last-child {
  border-bottom: 0;
}
.skill.main {
  background: color-mix(in srgb, var(--brass) 9%, var(--stone-1));
}
.skill.off {
  opacity: 0.55;
}
.skill-where {
  display: grid;
  align-content: start;
  font-size: var(--t-xs);
}
.main-tag {
  color: var(--brass-hi);
  font-weight: 600;
}
.gems {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-1) var(--space-2);
}
.gem {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
/* Gem pictures; a drawn gem where there is none. */
.gem-art {
  flex: none;
  width: 32px;
  height: 32px;
  object-fit: contain;
}
.gem-art.none {
  padding: 2px;
  color: color-mix(in srgb, var(--r-gem) 60%, transparent);
}
.gem-art.small {
  width: 20px;
  height: 20px;
  margin-left: -4px;
}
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
.gem.active {
  margin-right: var(--space-2);
  color: var(--r-gem);
  font-size: var(--t-md);
  font-weight: 600;
}
.gem.support {
  padding: 1px var(--space-2);
  border: 1px solid color-mix(in srgb, var(--r-gem) 35%, var(--stone-line));
  border-radius: var(--r-control);
  color: color-mix(in srgb, var(--r-gem) 60%, var(--bone));
  font-size: var(--t-xs);
}
.gem.off {
  text-decoration: line-through;
  opacity: 0.6;
}
.gem-q {
  color: color-mix(in srgb, var(--r-magic) 70%, var(--bone-dim));
}
.gem-level {
  color: var(--bone-dim);
  font-size: var(--t-xs);
  font-weight: 500;
}

/* Stats: PoB's side bar as a sheet. */
.stats-view {
  display: grid;
  grid-template-columns: 240px minmax(0, 1fr);
  gap: var(--space-5);
  align-items: start;
}
.stats-side {
  display: grid;
  gap: var(--space-3);
}
.warnings {
  display: grid;
  gap: var(--space-1);
  margin: 0;
  padding: var(--space-2) var(--space-3);
  list-style: none;
  border-left: 3px solid var(--bad);
  background: color-mix(in srgb, var(--bad) 10%, var(--stone-1));
  color: var(--bone);
}
.passives {
  display: grid;
  gap: var(--space-2);
  margin: 0;
}
.passives div {
  display: flex;
  justify-content: space-between;
  gap: var(--space-2);
}
.passives dd {
  font-size: var(--t-md);
  color: var(--bone);
}
.passives .keystones {
  display: grid;
}
.passives .keystones dd {
  font-size: var(--t-sm);
  font-weight: 500;
  color: var(--brass-hi);
}
.sheet {
  columns: 2 260px;
  column-gap: var(--space-5);
}
.sheet-group {
  display: grid;
  gap: 1px;
  margin: 0 0 var(--space-3);
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--stone-line);
  background: var(--stone-1);
  break-inside: avoid;
}
.sheet-group div {
  display: flex;
  justify-content: space-between;
  gap: var(--space-3);
}
.sheet-group dt {
  font-size: var(--t-sm);
  color: var(--bone-dim);
}
.sheet-group dd {
  font-size: var(--t-sm);
  font-weight: 600;
  color: var(--bone);
  text-align: right;
}
.sheet-group .warn dd {
  color: var(--bad);
}
.sheet-group .skillrow dt {
  color: var(--r-gem);
}

/* Try an item */
.saved-crafts h3 {
  margin: 0 0 var(--space-2);
  font-size: var(--t-sm);
}
.saved-crafts ul {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: var(--space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}
.saved-crafts li {
  display: flex;
  align-items: stretch;
  border: 1px solid var(--stone-line);
  background: var(--stone-0);
}
.saved-crafts li.on {
  border-color: var(--brass);
}
.saved-try {
  display: flex;
  flex: 1;
  align-items: center;
  gap: var(--space-2);
  min-width: 0;
  padding: var(--space-1) var(--space-2);
  border: 0;
  background: none;
  color: var(--bone);
  text-align: left;
  cursor: pointer;
}
.saved-try img,
.saved-try .ph {
  width: 32px;
  height: 38px;
  object-fit: contain;
}
.saved-try > span {
  display: grid;
  min-width: 0;
}
.saved-try strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.saved-try:hover,
.saved-try:focus-visible {
  background: color-mix(in srgb, var(--brass) 10%, transparent);
  outline: none;
}
.try {
  display: grid;
  gap: var(--space-3);
}
.try > p {
  margin: 0;
  max-width: 70ch;
}
.try .code {
  max-width: 760px;
}

/* Responsive: by the width the page gets, not the window. */
@container content (min-width: 1240px) {
  .gear-view,
  .try-result {
    grid-template-columns: minmax(380px, 440px) minmax(0, 1fr);
  }
  .doll {
    grid-auto-rows: 50px;
  }
  /* Wide pages: the item card and what it gives sit side by side. */
  .gear-view .inspect {
    grid-template-columns: minmax(320px, 440px) minmax(0, 1fr);
    align-items: start;
  }
  .sheet {
    columns: 3 260px;
  }
}
@container content (max-width: 860px) {
  .gear-view,
  .try-result {
    grid-template-columns: minmax(0, 1fr);
  }
  .figure {
    width: 100%;
    max-width: 460px;
  }
  .stats-view {
    grid-template-columns: minmax(0, 1fr);
  }
}
@container content (max-width: 620px) {
  .build {
    gap: var(--space-4);
  }
  .who {
    flex-wrap: wrap;
  }
  .ledger {
    grid-template-columns: minmax(0, 1fr);
    grid-template-areas: 'dps' 'vitals' 'resists';
  }
  .dps {
    grid-template-columns: auto 1fr;
    align-items: baseline;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-4);
    border-right: 0;
    border-bottom: 1px solid var(--stone-line);
  }
  .dps .value {
    font-size: 32px;
  }
  .vitals,
  .resists {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(92px, 1fr));
  }
  .vitals > div,
  .resists > div {
    min-width: 0;
    padding: var(--space-2) var(--space-3);
  }
  .tabs {
    overflow-x: auto;
    scrollbar-width: none;
  }
  .tabs button {
    flex: none;
  }
  .doll {
    grid-auto-rows: 38px;
    gap: 4px;
    padding: var(--space-2);
  }
  .skill {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-1);
  }
  .sheet {
    columns: 1;
  }
  .pick-head {
    flex-wrap: wrap;
  }
  .pick-head .field {
    width: 100%;
  }
  .local-row {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .local-row > :nth-child(2),
  .local-row > :nth-child(3) {
    display: none;
  }
  .row {
    flex-wrap: wrap;
  }
}
</style>
