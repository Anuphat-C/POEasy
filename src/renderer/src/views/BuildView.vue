<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { type BuildSummary, type LocalBuild, dpsStatFor } from '@shared/build'
import { timeAgo } from '@shared/format'
import type { AppState } from '@shared/types'

const props = defineProps<{ state: AppState }>()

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

const rarityClass = (r: string): string => `r-${r.toLowerCase() === 'relic' ? 'unique' : r.toLowerCase()}`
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

        <p class="muted how">
          Press <kbd>{{ hotkey }}</kbd> on gear in game. The price check shows what it would change in this build,
          worked out by Path of Building {{ b.pobVersion }}.
        </p>

        <details class="gear">
          <summary>Equipped in this build ({{ summary.equipped.length }} items)</summary>
          <ul>
            <li v-for="e in summary.equipped" :key="e.slot">
              <span class="slot">{{ e.label }}</span>
              <span :class="rarityClass(e.item.rarity)">{{ e.item.title ?? e.item.name }}</span>
            </li>
          </ul>
        </details>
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
  max-width: 760px;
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
.gear summary {
  cursor: pointer;
  color: var(--bone-dim);
}
.gear ul {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 2px var(--space-5);
  margin: var(--space-2) 0 0;
  padding: 0;
  list-style: none;
}
.gear li {
  display: flex;
  gap: var(--space-2);
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.slot {
  flex: none;
  width: 86px;
  color: var(--bone-dim);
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
</style>
