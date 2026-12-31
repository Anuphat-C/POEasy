<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, reactive, ref, shallowRef, watch } from 'vue'
import {
  type Aim,
  type CraftBase,
  type CraftData,
  type CraftItem,
  CURRENCIES,
  type CurrencyInfo,
  EQUAL_WEIGHTS,
  type MeasuredWeights,
  OMENS,
  type OmenId,
  type PoolMod,
  type RolledMod,
  type Upcoming,
  type WeightModel,
  affixCounts,
  applyChecked,
  canApply,
  canReforge,
  chooseReveal,
  currencyInfo,
  itemGameText,
  itemName,
  limitsOf,
  makeBench,
  measuredWeights,
  modOf,
  modText,
  newItem,
  poe2dbPage,
  poolFor,
  rangesOf,
  reforge,
  rerollReveal,
  slotType,
  startReveal,
  upcoming
} from '@shared/craft'
import { ALLOYS, EXTRA_ESSENCES, RUNE } from '@shared/craftExpedition'
import { type Move, type Targets, isHit } from '@shared/craftSim'
import { type ModFlag, addByHand, canAddByHand, removeByHand, removeEnchant, setValues, toggleFlag } from '@shared/craftEdit'
import { parseGameItem } from '@shared/craftPaste'
import type { TagFilter } from '@shared/craftTags'
import { type InventoryItem, type ItemDraft, type Spending, itemSize } from '@shared/inventory'
import type { PriceEntry } from '@shared/types'
import ContextMenu, { type MenuItem } from '../components/ContextMenu.vue'
import CraftGoal from '../components/craft/CraftGoal.vue'
import CraftItemCard, { type MenuTarget } from '../components/craft/CraftItemCard.vue'
import CraftPool from '../components/craft/CraftPool.vue'
import CraftSpending from '../components/craft/CraftSpending.vue'
import CraftStart from '../components/craft/CraftStart.vue'
import CraftStash from '../components/craft/CraftStash.vue'
import ModDialog from '../components/craft/ModDialog.vue'
import { inventoryOpen, items as keptItems, keep, overwrite } from '../inventory'
import { beginDrag } from '../itemDrag'

/** An item from the inventory to carry on crafting; seq makes opening the same one again count. */
const props = defineProps<{ incoming?: { item: InventoryItem; seq: number } | null }>()

/** Try on the Build page: sends the item as game item text. */
const emit = defineEmits<{ tryOnBuild: [text: string]; took: [] }>()

/* ------------------------------------------------------------------ data */
const data = shallowRef<CraftData | null>(null)
const loadError = ref('')
const prices = ref<Record<string, PriceEntry>>({})
/** Wiki art for crafting items poe.ninja has no picture of (the Conquerors materials). */
const wikiIcons = ref<Record<string, string>>({})

let offState = (): void => undefined
onBeforeUnmount(() => offState())
onMounted(async () => {
  const answer = await window.poeasy.craftData()
  if (!answer.ok) {
    loadError.value = answer.error
    return
  }
  data.value = answer.result
  // Save every base picture in the background (once; later visits only check for new bases).
  void window.poeasy.art.download()
  const names = [
    ...CURRENCIES.map((c) => c.ninja),
    ...(answer.result?.essences ?? []).map((e) => e.name),
    ...[...ALLOYS, ...EXTRA_ESSENCES].map((a) => a.name),
    ...Object.values(OMENS).map((o) => o.name),
    'Divine Orb',
    'Exalted Orb'
  ]
  prices.value = await window.poeasy.pricesByName(names)
  // On a new install the page can be open before the prices are there.
  let pricedAt: number | null = null
  offState = window.poeasy.onState(async ({ prices: p }) => {
    if (!p.fetchedAt || p.fetchedAt === pricedAt) return
    pricedAt = p.fetchedAt
    prices.value = await window.poeasy.pricesByName(names)
  })
  const missing = names.filter((n) => !prices.value[n]?.image)
  if (missing.length) wikiIcons.value = await window.poeasy.build.art(missing)
})

const icon = (name: string): string | null => prices.value[name]?.image ?? wikiIcons.value[name] ?? null
const divineOf = (name: string): number | null => prices.value[name]?.divine ?? null
const exaltInDivine = computed(() => divineOf('Exalted Orb'))
function priceText(name: string): string {
  const p = prices.value[name]
  if (!p || p.divine == null) return 'No poe.ninja price'
  return p.divine >= 0.1 ? `${p.divine.toFixed(2)} divine` : `${(p.exalted ?? 0).toFixed(1)} exalted`
}

/* --------------------------------------------------------- base, weights */
const base = shallowRef<CraftBase | null>(null)
const measured = shallowRef<MeasuredWeights | null>(null)
const weightState = ref<'none' | 'loading' | 'ok' | 'failed'>('none')
watch(base, async (b) => {
  measured.value = null
  const page = b ? poe2dbPage(b) : null
  if (!b || !page) {
    weightState.value = 'none'
    return
  }
  weightState.value = 'loading'
  const answer = await window.poeasy.craftWeights(page)
  if (base.value !== b) return
  measured.value = answer.ok ? answer.result : null
  weightState.value = answer.ok ? 'ok' : 'failed'
})
const weights = computed<{ model: WeightModel; matched: number; total: number } | null>(() => {
  if (!data.value || !base.value || !measured.value) return null
  const normal = measuredWeights(poolFor(data.value, base.value), measured.value.normal)
  const abyss = measuredWeights(poolFor(data.value, base.value, 'desecrated'), measured.value.desecrated)
  return {
    model: (m) => (m.pool === 'desecrated' ? abyss.model(m) : normal.model(m)),
    matched: normal.matched,
    total: normal.matched + normal.missing
  }
})
const bench = computed(() => (data.value && base.value ? makeBench(data.value, base.value, weights.value?.model ?? EQUAL_WEIGHTS) : null))
const weightNote = computed(() => {
  if (weights.value)
    return `Roll weights from poe2db.tw (CC BY-NC-SA 3.0), found for ${weights.value.matched} of ${weights.value.total} mods; the rest count as a typical weight.`
  if (weightState.value === 'loading') return 'Getting roll weights from poe2db.tw…'
  if (weightState.value === 'failed') return 'poe2db.tw could not be reached, so every tier counts as equally likely for now.'
  return 'poe2db.tw has no roll weights for this item class, so every tier counts as equally likely.'
})

/* -------------------------------------------------------------- the item */
interface Step {
  item: CraftItem
  /** Currency used to get here (null for the start, the Well of Souls and the Reforging Bench). */
  used: string | null
  omens: OmenId[]
  /** What happened, for steps without a currency. */
  label?: string
  /** Spent before this session, for an item taken back out of the inventory. */
  spent?: Spending
  note: string
}
const steps = ref<Step[]>([])
const at = ref(0)
const item = computed(() => steps.value[at.value]?.item ?? null)
const targets = ref<Targets>(new Map())
const tab = ref<'pool' | 'goal'>('pool')

const tagFilter = ref<TagFilter>(new Map())
/** The item in the inventory this one came from, so saving can write over it. */
const keptId = ref<string | null>(null)
const craftTitle = ref('')
/** Lines of a pasted item that matched no mod (left off the item). */
const leftOff = ref<string[]>([])
function start(b: CraftBase, first: CraftItem, note: string, unmatched: string[], kept?: InventoryItem): void {
  leftOff.value = unmatched
  if (base.value?.id !== b.id) tagFilter.value = new Map()
  base.value = b
  steps.value = [{ item: first, used: null, omens: [], label: kept ? 'From the inventory' : 'Start', note, spent: kept?.spent }]
  keptId.value = kept?.id ?? null
  craftTitle.value = kept && first.rarity === 'rare' && kept.name !== kept.base ? kept.name : ''
  at.value = 0
  omens.value = []
  targets.value = new Map()
  held.value = null
}
function newItemScreen(): void {
  steps.value = []
  held.value = null
}
function push(step: Step): void {
  steps.value = [...steps.value.slice(0, at.value + 1), step]
  at.value = steps.value.length - 1
}
const undo = (): void => {
  if (at.value > 0) at.value--
}
const redo = (): void => {
  if (at.value < steps.value.length - 1) at.value++
}

/* ------------------------------------------------------ currency in hand */
const omens = ref<OmenId[]>([])
const held = ref<string | null>(null)
const lastUsed = ref('exalt')
const focus = computed(() => held.value ?? lastUsed.value)
const mouse = reactive({ x: 0, y: 0 })
const overItem = ref(false)
let shiftHeld = false
const message = ref('')
let messageTimer = 0
function say(text: string): void {
  message.value = text
  clearTimeout(messageTimer)
  messageTimer = window.setTimeout(() => (message.value = ''), 3500)
}

const info = (id: string): CurrencyInfo => currencyInfo(id, bench.value ?? undefined)
/** Omens only count for the currency they change. */
const omensFor = (id: string): OmenId[] => omens.value.filter((o) => info(id).omens.includes(o))
const check = (id: string, aim: Aim = {}) =>
  bench.value && item.value ? canApply(bench.value, item.value, id, omensFor(id), aim) : { ok: false, reason: '' }

const stash = computed<CurrencyInfo[]>(() => (bench.value ? [...bench.value.alloyInfo.values(), ...CURRENCIES, ...bench.value.essenceInfo.values()] : []))
const heldInfo = computed(() => (held.value ? info(held.value) : null))
const heldCheck = computed(() => (held.value ? check(held.value) : null))
const targeting = computed(() => (heldInfo.value?.target && heldCheck.value?.ok ? heldInfo.value.target : null))
const heldHint = computed(() => {
  if (!heldInfo.value || !heldCheck.value) return ''
  if (!heldCheck.value.ok) return heldCheck.value.reason ?? ''
  if (heldInfo.value.target === 'suffix') return 'Click the suffix to replace'
  if (heldInfo.value.target) return 'Click the mod to replace'
  return omensFor(held.value!).length ? `Click to use with ${omensFor(held.value!).map(omenShort).join(', ')}` : 'Click to use'
})

/**
 * The mods about to change, lit up as in the game: for the currency in hand, or with an omen on
 * and nothing in hand, for the currency that omen changes.
 */
const preview = computed<(Upcoming & { id: string }) | null>(() => {
  const b = bench.value
  const it = item.value
  if (!b || !it) return null
  const ids = held.value ? [held.value] : omens.value.length ? [lastUsed.value, ...stash.value.map((c) => c.id)] : []
  for (const id of ids) {
    if (!held.value && !omens.value.every((o) => info(id).omens.includes(o))) continue
    const next = upcoming(b, it, id, omensFor(id))
    if (next) return { ...next, id }
  }
  return null
})
const VERB: Record<Upcoming['verb'], string> = { replace: 'replaces', remove: 'removes', reroll: 'rerolls', transform: 'transforms', fracture: 'fractures' }
const previewNote = computed(() => {
  const p = preview.value
  if (!p) return ''
  const n = p.mods.length
  const which = p.count >= n ? (n === 1 ? 'the lit mod' : `all ${n} lit mods`) : `${p.count === 1 ? 'one' : 'two'} of the ${n} lit mods, at random`
  return `${info(p.id).name} ${VERB[p.verb]} ${which}${p.maybe ? ', or takes the free slot' : ''}.`
})

function pick(id: string): void {
  held.value = held.value === id ? null : id
  lastUsed.value = id
}
function toggleOmen(o: OmenId): void {
  omens.value = omens.value.includes(o) ? omens.value.filter((x) => x !== o) : [...omens.value, o]
}
const omenShort = (o: OmenId): string => OMENS[o].name.replace(/^Omen of (the )?/, '')

/** Uses a currency on the item; `forced` omens come from a suggested move. */
function useCurrency(id: string, aim: Aim = {}, keep = false, forced?: OmenId[]): void {
  const b = bench.value
  const before = item.value
  if (!b || !before) return
  const used = forced ?? omensFor(id)
  const ok = canApply(b, before, id, used, aim)
  if (!ok.ok) {
    say(`${info(id).name}: ${ok.reason}`)
    return
  }
  const after = applyChecked(b, before, id, used, Math.random, aim)
  push({ item: after, used: id, omens: used, note: describe(before, after) })
  lastUsed.value = id
  omens.value = omens.value.filter((o) => !used.includes(o))
  if (!keep) held.value = null
}
function clickItem(): void {
  if (!held.value) return
  if (heldInfo.value?.target && heldCheck.value?.ok) {
    say(heldHint.value)
    return
  }
  useCurrency(held.value, {}, shiftHeld)
}
function pickMod(index: number): void {
  if (held.value) useCurrency(held.value, { mod: index }, shiftHeld)
}
function useMove(move: Move): void {
  const b = bench.value
  const it = item.value
  if (!b || !it) return
  if (move.currency === 'base') {
    push({ item: newItem(b.base, it.itemLevel), used: null, omens: [], label: 'New base', note: `Started again on a new ${b.base.name}` })
    return
  }
  useCurrency(move.currency, {}, false, move.omens)
}

/* --------------------------------------------------------------- by hand */
function byHand(after: CraftItem, note: string): void {
  push({ item: after, used: null, omens: [], label: 'By hand', note })
}
/** A mod pressed in the pool goes on the item, or comes off when it is there already. */
function toggleMod(mod: PoolMod): void {
  const b = bench.value
  const it = item.value
  if (!b || !it) return
  const at = it.mods.findIndex((r) => r.id === mod.id)
  if (at >= 0) return removeMod(at)
  if (it.enchant?.id === mod.id) return byHand(removeEnchant(it), 'Removed the corruption')
  const ok = canAddByHand(b, it, mod)
  if (!ok.ok) return say(ok.reason ?? '')
  const after = addByHand(b, it, mod, Math.random)
  byHand(after, describe(it, after))
}
function removeMod(index: number): void {
  const it = item.value
  if (!it) return
  const after = removeByHand(it, index)
  byHand(after, describe(it, after))
}

const menu = ref<{ x: number; y: number; index: MenuTarget | null; items: MenuItem[] } | null>(null)
const modDialog = ref<{ index: number; view: 'values' | 'details' } | null>(null)
function openMenu(index: MenuTarget | null, at: { x: number; y: number }): void {
  const b = bench.value
  const it = item.value
  if (!b || !it) return
  // With a currency in hand a right click puts it back, as in game.
  if (held.value) {
    held.value = null
    return
  }
  let items: MenuItem[]
  if (index === null) {
    items = [
      { id: 'save', label: 'Save to inventory', disabled: savedNow.value },
      { id: 'try', label: 'Try on my build' },
      { id: 'copy', label: 'Copy item text' },
      { id: 'clear', label: 'Remove all modifiers', disabled: !it.mods.length, danger: true, apart: true }
    ]
  } else if (index === 'enchant') items = [{ id: 'remove', label: 'Remove corruption', danger: true }]
  else if (typeof index === 'string') items = [{ id: 'remove', label: 'Remove rune', danger: true }]
  else {
    const r = it.mods[index]
    const mod = modOf(b, r)
    // An item has one fractured and one Desecrated mod at most.
    const taken = (flag: ModFlag): boolean => it.mods.some((x, i) => i !== index && x[flag])
    items = mod
      ? [
          { id: 'details', label: 'View modifier details' },
          { id: 'values', label: 'Modify values', disabled: !rangesOf(mod).length },
          { id: 'fractured', label: 'Fractured modifier', on: !!r.fractured, disabled: taken('fractured'), apart: true },
          { id: 'crafted', label: 'Crafted modifier', on: !!r.crafted },
          { id: 'desecrated', label: 'Desecrated modifier', on: !!r.desecrated, disabled: taken('desecrated') },
          { id: 'remove', label: 'Remove modifier', danger: true, apart: true }
        ]
      : [{ id: 'remove', label: 'Remove', danger: true }]
  }
  menu.value = { ...at, index, items }
}
const FLAG_WORDS: Record<ModFlag, string> = { fractured: 'fractured', crafted: 'crafted', desecrated: 'Desecrated' }
function pickMenu(id: string): void {
  const it = item.value
  const index = menu.value?.index
  menu.value = null
  if (!it || index === undefined) return
  if (id === 'save') saveItem()
  else if (id === 'try') tryOnBuild()
  else if (id === 'copy') void navigator.clipboard.writeText(itemText.value).then(() => say('Copied the item text.'))
  else if (id === 'clear') byHand({ ...it, mods: [] }, 'Removed every modifier')
  else if (index === 'enchant') byHand(removeEnchant(it), 'Removed the corruption')
  else if (index === null) return
  else if (typeof index === 'string') {
    const rune = index.slice(5)
    byHand({ ...it, runes: it.runes?.filter((r) => r !== rune) }, `Removed ${RUNE.get(rune)?.name ?? 'the rune'}`)
  }
  else if (id === 'remove') removeMod(index)
  else if (id === 'details' || id === 'values') modDialog.value = { index, view: id }
  else {
    const flag = id as ModFlag
    const after = toggleFlag(it, index, flag)
    byHand(after, `${after.mods[index][flag] ? 'Marked' : 'No longer'} ${FLAG_WORDS[flag]}: ${label(it.mods[index])}`)
  }
}
function changeValues(values: number[]): void {
  const b = bench.value
  const it = item.value
  if (!b || !it || !modDialog.value) return
  const { index } = modDialog.value
  const after = setValues(b, it, index, values)
  if (after.mods[index].values.join() !== it.mods[index].values.join()) byHand(after, `Set to ${label(after.mods[index])}`)
}
function changeTier(mod: PoolMod): void {
  modDialog.value = null
  toggleMod(mod)
}

/* ------------------------------------------------- Well of Souls, Reforge */
/** Choices only a bone gives, said beside them. */
const SPECIAL: Record<string, string> = { desecrated: 'Abyss only', otherworldly: 'Otherworldly' }
const revealing = computed(() => {
  const it = item.value
  if (!it) return null
  const index = it.mods.findIndex((r) => r.unrevealed?.options)
  return index >= 0 ? { index, slot: it.mods[index] } : null
})
function reveal(index: number): void {
  const b = bench.value
  const it = item.value
  if (!b || !it || revealing.value) return
  const echoes: OmenId[] = omens.value.includes('abyssalEchoes') ? ['abyssalEchoes'] : []
  const after = startReveal(b, it, index, echoes, Math.random)
  push({ item: after, used: null, omens: echoes, label: 'Well of Souls', note: 'Three choices for the unrevealed mod' })
  omens.value = omens.value.filter((o) => !echoes.includes(o))
}
function choose(option: number): void {
  const it = item.value
  if (!it || !revealing.value) return
  const after = chooseReveal(it, revealing.value.index, option)
  push({ item: after, used: null, omens: [], label: 'Well of Souls', note: describe(it, after) })
}
function reroll(): void {
  const b = bench.value
  const it = item.value
  if (!b || !it || !revealing.value) return
  push({ item: rerollReveal(b, it, revealing.value.index, Math.random), used: null, omens: [], label: 'Well of Souls', note: 'Rerolled the three choices' })
}
const hasMarks = computed(() => !!item.value?.mods.some((r) => r.mark && r.mark.kind !== 'abyss'))
const reforgeCheck = computed(() => (item.value ? canReforge(item.value) : { ok: false }))
function useReforge(): void {
  const b = bench.value
  const it = item.value
  if (!b || !it || !reforgeCheck.value.ok) return
  const after = reforge(b, it, Math.random)
  push({ item: after, used: null, omens: [], label: 'Reforging Bench', note: describe(it, after) })
}

/* ----------------------------------------------------------- describing */
const MARK_NAME: Record<string, string> = {
  forge: 'a Forgemark',
  greater: 'a Greater Forgemark',
  perfect: 'a Perfect Forgemark',
  upgrade: 'an Upgrading Forgemark',
  blood: 'a Bloodmark',
  abyss: 'the Mark of the Abyssal Lord'
}
function label(r: RolledMod): string {
  const b = bench.value!
  if (r.unrevealed) return `an unrevealed ${r.unrevealed.type.toLowerCase()}`
  if (r.mark) return MARK_NAME[r.mark.kind]
  const m = modOf(b, r)
  return m ? `${modText(m, r.values).join(', ')} (${slotType(b, r).toLowerCase()} tier ${m.tier})` : 'a mod'
}
/** "Added +35 to maximum Life (prefix tier 1)" and the like. */
function describe(before: CraftItem, after: CraftItem): string {
  const key = (r: RolledMod): string => r.id || (r.unrevealed ? `u:${r.unrevealed.type}` : `m:${r.mark?.kind}:${r.mark?.type}`)
  const was = new Map(before.mods.map((r) => [key(r), r]))
  const now = new Map(after.mods.map((r) => [key(r), r]))
  const removed = before.mods.filter((r) => !now.has(key(r)))
  const added = after.mods.filter((r) => !was.has(key(r)))
  const parts: string[] = []
  if (removed.length) parts.push(`removed ${removed.map(label).join('; ')}`)
  if (added.length) parts.push(`added ${added.map(label).join('; ')}`)
  const fractured = after.mods.filter((r) => r.fractured && !r.reforged && was.get(key(r)) && !was.get(key(r))!.fractured)
  if (fractured.length) parts.push(`fractured ${fractured.map(label).join('; ')}`)
  const rerolled = after.mods.some((r) => was.has(key(r)) && was.get(key(r))!.values.join() !== r.values.join())
  if (!removed.length && !added.length && rerolled) parts.push('rerolled the numbers')
  for (const r of after.runes ?? []) if (!before.runes?.includes(r)) parts.push(`socketed ${RUNE.get(r)?.name}`)
  if (after.corrupted && !before.corrupted) {
    if (after.enchant && !before.enchant) parts.push(`corrupted with ${modText(bench.value!.byId.get(after.enchant.id)!, after.enchant.values).join(', ')}`)
    else if ((after.sockets ?? 0) > (before.sockets ?? 0)) parts.push('corrupted with an extra socket')
    else parts.push('corrupted the item')
  }
  if (!parts.length) parts.push('no change')
  const text = parts.join(', ')
  return text.charAt(0).toUpperCase() + text.slice(1)
}

/* ------------------------------------------------------------- the card */
const art = ref<string | null>(null)
watch(base, async (b) => {
  art.value = null
  if (!b) return
  const found = await window.poeasy.build.art([b.name])
  if (base.value === b) art.value = found[b.name] ?? null
})
const counts = computed(() => (bench.value && item.value ? affixCounts(bench.value, item.value) : { prefixes: 0, suffixes: 0 }))
const limit = computed(() => (item.value ? limitsOf(item.value) : { Prefix: 0, Suffix: 0 }))
const wanted = (id: string): boolean => !!bench.value && isHit(bench.value, targets.value, id)

const spent = computed(() => {
  const n = new Map<string, number>(steps.value[0]?.spent ?? [])
  for (const s of steps.value.slice(1, at.value + 1)) {
    if (s.used) n.set(info(s.used).ninja, (n.get(info(s.used).ninja) ?? 0) + 1)
    for (const o of s.omens) n.set(OMENS[o].name, (n.get(OMENS[o].name) ?? 0) + 1)
  }
  let divine = 0
  let unpriced = 0
  for (const [name, k] of n) {
    const p = divineOf(name)
    if (p == null) unpriced += k
    else divine += p * k
  }
  const list = [...n.entries()]
  return { list, divine, unpriced, rows: list.map(([name, count]) => ({ name, count, each: divineOf(name), icon: icon(name) })) }
})
function money(divine: number): string {
  const ex = exaltInDivine.value
  if (divine >= 1 || !ex) return `${divine.toFixed(2)} divine`
  const n = divine / ex
  return `${n.toFixed(n < 1 ? 2 : n < 10 ? 1 : 0)} exalted`
}

/* ------------------------------------------------------------ the mouse */
function onMove(e: PointerEvent): void {
  mouse.x = e.clientX
  mouse.y = e.clientY
  shiftHeld = e.shiftKey
}
function onDown(e: PointerEvent): void {
  shiftHeld = e.shiftKey
}
function onKey(e: KeyboardEvent): void {
  if (!steps.value.length) return
  const typing = e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement
  if (e.key === 'Escape' && held.value) {
    held.value = null
    e.preventDefault()
  } else if (!typing && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    if (e.shiftKey) redo()
    else undo()
    e.preventDefault()
  } else if (!typing && (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
    redo()
    e.preventDefault()
  }
}
function onContext(e: MouseEvent): void {
  if (held.value) {
    held.value = null
    e.preventDefault()
  }
}
// The page stays as it is while another page is open (kept alive until POEasy closes); the mouse
// and keys only belong to it while it is shown, and the currency in hand goes back to the stash.
function listen(): void {
  window.addEventListener('pointermove', onMove, { passive: true })
  window.addEventListener('pointerdown', onDown, { capture: true, passive: true })
  window.addEventListener('keydown', onKey)
}
function stopListening(): void {
  window.removeEventListener('pointermove', onMove)
  window.removeEventListener('pointerdown', onDown, { capture: true })
  window.removeEventListener('keydown', onKey)
}
onActivated(listen)
onDeactivated(() => {
  stopListening()
  menu.value = null
  modDialog.value = null
  held.value = null
})
onBeforeUnmount(() => {
  stopListening()
  clearTimeout(messageTimer)
})

/* ------------------------------------------------- save, try on the build */
const itemText = computed(() => (bench.value && item.value ? itemGameText(bench.value, item.value, craftTitle.value.trim() || 'Crafted Item') : ''))
const savedNow = computed(() => !!itemText.value && keptItems.value.some((c) => c.text === itemText.value))
const keptItem = computed(() => keptItems.value.find((i) => i.id === keptId.value) ?? null)
function draft(): ItemDraft | null {
  const b = bench.value
  const it = item.value
  if (!b || !it || !itemText.value) return null
  return {
    name: (it.rarity === 'rare' && craftTitle.value.trim()) || itemName(b, it),
    base: b.base.name,
    type: b.base.type,
    subType: b.base.subType,
    rarity: it.rarity,
    text: itemText.value,
    // A plain copy: the inventory outlives this page's reactive state.
    craft: JSON.parse(JSON.stringify(it)) as CraftItem,
    spent: spent.value.list
  }
}
function saveItem(): void {
  const d = draft()
  if (!d || savedNow.value) return
  keptId.value = keep(d).id
  say(`Saved ${d.name} to the inventory.`)
}
function saveChanges(): void {
  const d = draft()
  if (!d || !keptItem.value) return
  overwrite(keptItem.value.id, d)
  say(`Saved the changes to ${d.name}.`)
}
function dragItem(e: PointerEvent): void {
  if (held.value) return
  const box = (e.currentTarget as HTMLElement).querySelector('.art')?.getBoundingClientRect()
  beginDrag(e, () => {
    const d = draft()
    if (!d) return null
    const { w, h } = itemSize(d.type, d.subType)
    const inside = box && e.clientX >= box.left && e.clientX <= box.right && e.clientY >= box.top && e.clientY <= box.bottom
    const grab = inside ? { x: ((e.clientX - box.left) / box.width) * w, y: ((e.clientY - box.top) / box.height) * h } : { x: w / 2, y: h / 2 }
    return { draft: d, id: null, grab }
  })
}

/** Takes an item out of the inventory onto the bench (the inventory keeps its copy). */
function carryOn(kept: InventoryItem): void {
  const d = data.value
  if (!d) return
  const b = kept.craft && d.bases.find((x) => x.id === kept.craft!.baseId)
  if (kept.craft && b) {
    const known = makeBench(d, b).byId
    if (kept.craft.mods.every((r) => !r.id || known.has(r.id))) {
      start(b, kept.craft, `${kept.name} from the inventory`, [], kept)
      return
    }
  }
  // Saved before the last Path of Building update, or from an older POEasy: read its text instead.
  const read = parseGameItem(kept.text, d)
  if ('error' in read) loadError.value = read.error
  else start(read.base, read.item, `${kept.name} from the inventory`, read.unmatched, kept)
}
watch(
  [() => props.incoming?.seq, data],
  () => {
    if (!props.incoming || !data.value) return
    carryOn(props.incoming.item)
    emit('took')
  },
  { immediate: true }
)
function tryOnBuild(): void {
  if (itemText.value) emit('tryOnBuild', itemText.value)
}
</script>

<template>
  <div class="craft" :class="{ holding: !!held }" @contextmenu="onContext">
    <header class="head">
      <div>
        <h1>Craft</h1>
        <p class="muted">
          Try crafts without spending anything. Mods, tiers and item levels come from Path of Building; roll weights
          from poe2db.tw where it has them.
        </p>
      </div>
      <div class="row">
        <button class="btn" :aria-expanded="inventoryOpen" @click="inventoryOpen = !inventoryOpen">
          Inventory<span v-if="keptItems.length" class="num muted">{{ keptItems.length }}</span>
        </button>
        <button v-if="steps.length" class="btn" @click="newItemScreen">New item</button>
      </div>
    </header>

    <p v-if="loadError" class="error-text">{{ loadError }}</p>
    <p v-else-if="!data" class="muted">Reading mods from Path of Building…</p>

    <CraftStart v-else-if="!steps.length" :data="data" @start="start" />

    <div v-else-if="bench && item" class="bench">
      <div class="left">
        <div
          class="drop"
          :class="{ ready: !!held && heldCheck?.ok, refuse: !!held && !heldCheck?.ok }"
          tabindex="0"
          aria-label="The item: click to use the currency in hand"
          @click="clickItem"
          @keydown.enter.self="clickItem"
          @pointerdown="dragItem"
          @pointerenter="overItem = true"
          @pointerleave="overItem = false"
        >
          <CraftItemCard
            :bench="bench"
            :item="item"
            :image="art"
            :targeting="targeting"
            :upcoming="preview"
            :wanted="wanted"
            @pick-mod="pickMod"
            @reveal="reveal"
            @menu="openMenu"
          />
        </div>
        <p class="slots">
          <span :class="{ full: counts.prefixes >= limit.Prefix && limit.Prefix > 0 }">Prefixes {{ counts.prefixes }} / {{ limit.Prefix }}</span>
          <span :class="{ full: counts.suffixes >= limit.Suffix && limit.Suffix > 0 }">Suffixes {{ counts.suffixes }} / {{ limit.Suffix }}</span>
        </p>
        <p class="about" role="status">{{ previewNote }}</p>
        <p v-if="message" class="message" role="status">{{ message }}</p>
        <CraftSpending :rows="spent.rows" :total="spent.divine" :unpriced="spent.unpriced" :money="money" />
        <div v-if="leftOff.length" class="left-off">
          <p>POEasy did not recognise these lines, so they are not on the item:</p>
          <ul>
            <li v-for="l in leftOff" :key="l">{{ l }}</li>
          </ul>
          <button class="btn btn-small" @click="leftOff = []">OK</button>
        </div>

        <div v-if="omens.length" class="active-omens" aria-label="Omens switched on">
          <span class="muted small">Omens on:</span>
          <button v-for="o in omens" :key="o" class="omen-chip" :title="`${OMENS[o].does}. Click to switch off.`" @click="toggleOmen(o)">
            <img v-if="icon(OMENS[o].name)" :src="icon(OMENS[o].name)!" alt="" />
            {{ omenShort(o) }} <span aria-hidden="true">×</span>
          </button>
        </div>

        <section v-if="revealing" class="well" aria-label="Well of Souls">
          <h3>Well of Souls</h3>
          <p class="muted small">Pick the {{ revealing.slot.unrevealed!.type.toLowerCase() }} the unrevealed mod becomes.</p>
          <button
            v-for="(opt, i) in revealing.slot.unrevealed!.options"
            :key="i"
            class="choice"
            :class="{ abyss: !!SPECIAL[bench.byId.get(opt.id)?.pool ?? ''] }"
            @click="choose(i)"
          >
            <span v-for="(t, j) in modText(bench.byId.get(opt.id)!, opt.values)" :key="j">{{ t }}</span>
            <small v-if="SPECIAL[bench.byId.get(opt.id)?.pool ?? '']">{{ SPECIAL[bench.byId.get(opt.id)?.pool ?? ''] }}</small>
          </button>
          <button v-if="revealing.slot.unrevealed!.rerolls" class="btn btn-small" @click="reroll">Reroll the choices (Abyssal Echoes)</button>
        </section>

        <section class="keep" aria-label="Save or try the item">
          <input
            v-model="craftTitle"
            class="field"
            type="text"
            maxlength="40"
            :placeholder="item.rarity === 'rare' ? 'Name it (optional)' : itemName(bench, item)"
            :disabled="item.rarity !== 'rare'"
            aria-label="Item name"
          />
          <button v-if="keptItem && !savedNow" class="btn" @click="saveChanges">Save changes</button>
          <button class="btn" :disabled="savedNow" @click="saveItem">{{ savedNow ? 'In the inventory' : keptItem ? 'Save as new' : 'Save to inventory' }}</button>
          <button class="btn btn-primary" @click="tryOnBuild">Try on my build</button>
        </section>

        <section v-if="hasMarks" class="reforge">
          <button class="btn btn-primary" :disabled="!reforgeCheck.ok" @click="useReforge">Use the Reforging Bench</button>
          <p class="muted small">{{ reforgeCheck.ok ? 'Turns every mark into a fractured mod. Once per item.' : reforgeCheck.reason }}</p>
        </section>

        <section class="history" aria-label="History">
          <div class="history-head">
            <h3>History</h3>
            <div class="row">
              <button class="btn btn-small" :disabled="at === 0" title="Ctrl+Z" @click="undo">Undo</button>
              <button class="btn btn-small" :disabled="at >= steps.length - 1" title="Ctrl+Y" @click="redo">Redo</button>
            </div>
          </div>
          <ol>
            <li v-for="(s, i) in steps" :key="i" :class="{ now: i === at, later: i > at }" @click="at = i">
              <img v-if="s.used && icon(info(s.used).ninja)" :src="icon(info(s.used).ninja)!" alt="" />
              <span>
                <strong>{{ s.used ? info(s.used).name : s.label }}</strong>
                <template v-if="s.omens.length"> with {{ s.omens.map(omenShort).join(', ') }}</template>
                <span class="note">{{ s.note }}</span>
              </span>
            </li>
          </ol>
        </section>
      </div>

      <div class="right">
        <CraftStash
          :currencies="stash"
          :held="held"
          :active-omens="omens"
          :icon="icon"
          :price="priceText"
          :check="(id: string) => check(id)"
          @pick="pick"
          @toggle-omen="toggleOmen"
        />

        <section class="lower">
          <div class="lower-tabs" role="tablist">
            <button role="tab" :aria-selected="tab === 'pool'" :class="{ on: tab === 'pool' }" @click="tab = 'pool'">What can roll</button>
            <button role="tab" :aria-selected="tab === 'goal'" :class="{ on: tab === 'goal' }" @click="tab = 'goal'">
              Goal<template v-if="targets.size"> ({{ targets.size }})</template>
            </button>
          </div>
          <CraftPool v-if="tab === 'pool'" v-model:targets="targets" v-model:filter="tagFilter" :bench="bench" :item="item" :focus="focus" :omens="omensFor(focus)" :weight-note="weightNote" @toggle="toggleMod" />
          <CraftGoal v-else v-model="targets" :bench="bench" :item="item" :price="divineOf" :exalt-in-divine="exaltInDivine" @move="useMove" />
        </section>
      </div>
    </div>

    <ContextMenu v-if="menu" :x="menu.x" :y="menu.y" :items="menu.items" label="Edit the item" @pick="pickMenu" @close="menu = null" />
    <ModDialog
      v-if="modDialog && bench && item?.mods[modDialog.index]"
      :key="`${modDialog.index}-${modDialog.view}`"
      :bench="bench"
      :item="item"
      :index="modDialog.index"
      :view="modDialog.view"
      @values="changeValues"
      @tier="changeTier"
      @close="modDialog = null"
    />

    <!-- The currency in hand follows the mouse, as in the game. -->
    <Teleport to="body">
    <div v-if="held && heldInfo" class="in-hand" :style="{ transform: `translate(${mouse.x + 6}px, ${mouse.y + 6}px)` }" aria-hidden="true">
      <img v-if="icon(heldInfo.ninja)" :src="icon(heldInfo.ninja)!" alt="" />
      <span v-else class="ph">{{ heldInfo.name.slice(0, 2) }}</span>
      <span v-if="overItem" class="hint" :class="{ no: !heldCheck?.ok }">{{ heldHint }}</span>
    </div>
    </Teleport>
  </div>
</template>

<style scoped>
.craft {
  display: grid;
  gap: var(--space-5);
  max-width: 1480px;
}
.head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-3);
}
.head p {
  max-width: 78ch;
  margin: var(--space-1) 0 0;
}
.bench {
  display: grid;
  grid-template-columns: minmax(320px, 430px) minmax(0, 1fr);
  gap: var(--space-5);
  align-items: start;
}
.left,
.right {
  display: grid;
  gap: var(--space-4);
  min-width: 0;
}
h3 {
  margin: 0;
  font-size: var(--t-md);
}
.drop {
  border-radius: 2px;
  outline: none;
  transition: box-shadow 0.12s;
}
.drop:focus-visible {
  box-shadow: var(--focus);
}
.holding .drop.ready {
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--brass-hi) 70%, transparent), 0 0 24px color-mix(in srgb, var(--brass) 30%, transparent);
  cursor: pointer;
}
.holding .drop.refuse {
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--warn) 55%, transparent);
  cursor: not-allowed;
}
/* Always there, so nothing below it jumps when a currency is picked up. */
.about {
  min-height: 1.4em;
  margin: 0;
  color: #e9b949;
  font-size: var(--t-xs);
  text-align: center;
}
.slots {
  display: flex;
  justify-content: center;
  gap: var(--space-4);
  margin: calc(var(--space-2) * -1) 0 0;
  color: var(--bone-dim);
  font-size: var(--t-xs);
}
.slots .full {
  color: var(--warn);
}
.message {
  margin: 0;
  padding: var(--space-2) var(--space-3);
  border-left: 3px solid var(--warn);
  background: color-mix(in srgb, var(--warn) 10%, var(--stone-1));
  font-size: var(--t-sm);
}
.left-off {
  display: grid;
  gap: var(--space-1);
  padding: var(--space-2) var(--space-3);
  border-left: 3px solid var(--warn);
  background: color-mix(in srgb, var(--warn) 8%, var(--stone-1));
  font-size: var(--t-xs);
}
.left-off p,
.left-off ul {
  margin: 0;
}
.left-off ul {
  padding-left: var(--space-4);
  color: var(--bone);
}
.left-off .btn {
  justify-self: start;
}
.active-omens {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}
.omen-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px var(--space-2);
  border: 1px solid #b07de0;
  border-radius: 999px;
  background: color-mix(in srgb, #b07de0 16%, transparent);
  color: var(--bone);
  font-size: var(--t-xs);
  cursor: pointer;
}
.omen-chip img {
  width: 18px;
  height: 18px;
}
.well {
  display: grid;
  gap: var(--space-2);
  padding: var(--space-3);
  border: 1px solid #2fbf5b;
  background: color-mix(in srgb, #2fbf5b 7%, #0c0d0e);
}
.well p {
  margin: 0;
}
.choice {
  display: grid;
  gap: 2px;
  padding: var(--space-2) var(--space-3);
  border: 1px solid #2a3a2e;
  background: #101611;
  color: #8888ff;
  text-align: center;
  cursor: pointer;
}
.choice.abyss {
  border-color: #2fbf5b;
}
.choice small {
  color: #6fd790;
  font-size: 10px;
}
.choice:hover,
.choice:focus-visible {
  border-color: var(--brass-hi);
  background: #172018;
  outline: none;
}
.well .btn {
  justify-self: start;
}
.keep {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
.keep .field {
  flex: 1 1 160px;
  min-width: 0;
}
.reforge {
  display: grid;
  gap: var(--space-1);
  padding: var(--space-3);
  border: 1px solid #6b2a22;
  background: color-mix(in srgb, #d0493a 7%, #0c0d0e);
}
.reforge p {
  margin: 0;
}
.reforge .btn {
  justify-self: start;
}
.history-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: var(--space-2);
}
.row {
  display: flex;
  gap: var(--space-2);
}
.btn-small {
  padding: 2px var(--space-2);
  font-size: var(--t-xs);
}
.history ol {
  max-height: 260px;
  margin: 0;
  padding: 0;
  overflow-y: auto;
  border: 1px solid var(--stone-line);
  list-style: none;
}
.history li {
  display: flex;
  gap: var(--space-2);
  align-items: flex-start;
  padding: var(--space-1) var(--space-2);
  border-bottom: 1px solid color-mix(in srgb, var(--stone-line) 55%, transparent);
  font-size: var(--t-xs);
  cursor: pointer;
}
.history li:hover {
  background: var(--stone-2);
}
.history li.now {
  background: var(--stone-1);
  box-shadow: inset 3px 0 0 var(--brass);
}
.history li.later {
  opacity: 0.45;
}
.history img {
  width: 20px;
  height: 20px;
  flex: none;
}
.note {
  display: block;
  color: var(--bone-dim);
}
.small {
  font-size: var(--t-xs);
}
.lower {
  display: grid;
  gap: var(--space-3);
  padding: var(--space-3) var(--space-4) var(--space-4);
  border: 1px solid var(--stone-line);
  background: var(--stone-1);
}
.lower-tabs {
  display: flex;
  gap: var(--space-4);
  border-bottom: 1px solid var(--stone-line);
}
.lower-tabs button {
  padding: var(--space-1) 0 var(--space-2);
  border: 0;
  border-bottom: 2px solid transparent;
  background: none;
  color: var(--bone-dim);
  font-size: var(--t-md);
  cursor: pointer;
}
.lower-tabs button.on {
  border-bottom-color: var(--brass);
  color: var(--bone);
  font-weight: 600;
}
.in-hand {
  position: fixed;
  top: 0;
  left: 0;
  z-index: 50;
  display: flex;
  align-items: flex-start;
  gap: var(--space-2);
  pointer-events: none;
}
.in-hand img,
.in-hand .ph {
  width: 44px;
  height: 44px;
  filter: drop-shadow(0 3px 6px rgba(0, 0, 0, 0.7));
}
.in-hand .ph {
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: #2a1d1a;
  color: #d0796a;
  font-weight: 700;
}
.hint {
  max-width: 260px;
  margin-top: 10px;
  padding: 3px var(--space-2);
  border: 1px solid var(--brass);
  background: rgba(12, 13, 14, 0.94);
  color: var(--bone);
  font-size: var(--t-xs);
}
.hint.no {
  border-color: var(--warn);
  color: var(--warn);
}
@container content (max-width: 900px) {
  .bench {
    grid-template-columns: minmax(0, 1fr);
  }
  .left {
    max-width: 560px;
  }
}
</style>
