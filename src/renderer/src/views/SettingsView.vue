<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { timeAgo } from '@shared/format'
import { type AppConfig, type HotkeyConfig, STAT_FILL_CHOICES } from '@shared/config'
import { HOTKEY_LABELS, sharedWith } from '@shared/hotkeys'
import type { AppState, ArtDownloadState, LeagueList } from '@shared/types'
import HotkeyInput from '../components/HotkeyInput.vue'

const props = defineProps<{
  state: AppState
  update: (patch: Partial<AppConfig>) => Promise<void>
}>()

const leagueList = ref<LeagueList | null>(null)
const leagues = computed(() => leagueList.value?.leagues ?? [])
let askAgain: number | undefined
/** Asks once more by itself when the site is ready again, as long as this page is open. */
async function loadLeagues(): Promise<void> {
  const list = await window.poeasy.listLeagues()
  if (gone) return
  leagueList.value = list
  if (list.retryAt) askAgain = window.setTimeout(() => void loadLeagues(), Math.max(1000, list.retryAt - Date.now() + 1000))
}
let gone = false
onMounted(loadLeagues)
onBeforeUnmount(() => {
  gone = true
  clearTimeout(askAgain)
})
const leagueProblem = computed(() => {
  const l = leagueList.value
  if (!l?.problem) return ''
  const shown = l.leagues.length ? 'This is the list from last time.' : 'Only your league shows until then; prices keep working.'
  return l.problem === 'busy'
    ? `pathofexile.com got too many requests from your connection and asked to wait. Trying again in ${waitText(l.retryAt)}. ${shown}`
    : `pathofexile.com does not answer. Trying again in ${waitText(l.retryAt)}. ${shown}`
})

const hotkeyRows: (keyof HotkeyConfig)[] = ['priceCheck', 'panelPrices', 'hideout', 'openApp', 'overlayCheck']
/** Why a key does not work, as far as known now. */
function hotkeyProblem(key: keyof HotkeyConfig): string {
  const other = sharedWith(props.state.config, key)
  return other ? `Also set for “${other}”. Choose another key for one of them.` : (props.state.hotkeys.failed[key] ?? '')
}

const u = computed(() => props.state.update)
const updateLine = computed(() => {
  const s = u.value
  switch (s.status) {
    case 'unavailable':
      return s.message ?? 'Updates are not available in this build.'
    case 'checking':
      return 'Checking for a new version…'
    case 'downloading':
      return `Downloading version ${s.version}… ${Math.round(s.percent ?? 0)}%`
    case 'ready':
      return `Version ${s.version} is ready. It installs when you restart POEasy or quit it.`
    case 'up-to-date':
      return `You have the latest version.${s.checkedAt ? ` Checked ${timeAgo(s.checkedAt)}.` : ''}`
    case 'error':
      return s.message ?? 'The update check failed.'
    default:
      return props.state.config.autoUpdate
        ? 'POEasy checks for new versions shortly after it starts, then every 4 hours.'
        : 'Automatic checks are off. Use Check now to look for a new version.'
  }
})
const busy = computed(() => u.value.status === 'checking' || u.value.status === 'downloading')
const checkNow = (): Promise<void> => window.poeasy.checkForUpdates()
const installNow = (): Promise<void> => window.poeasy.installUpdate()

// Base pictures for the Craft page, saved on this computer.
const art = ref<ArtDownloadState | null>(null)
onMounted(async () => {
  art.value = await window.poeasy.art.state()
})
const offArt = window.poeasy.art.onState((s) => (art.value = s))
// Ticks the "carrying on in" countdown.
const now = ref(Date.now())
const tick = window.setInterval(() => (now.value = Date.now()), 1000)
onBeforeUnmount(() => {
  offArt()
  clearInterval(tick)
})
function waitText(at: number | null): string {
  const s = Math.max(1, Math.ceil(((at ?? now.value) - now.value) / 1000))
  return s >= 90 ? `about ${Math.round(s / 60)} min` : `${s} s`
}
const fillExample = computed(() => {
  const p = props.state.config.statFillPercent
  const example = `A mod with +160 to Accuracy Rating is searched from ${Math.floor(160 * (1 - p / 100))}.`
  return p ? `${example} Attack speed and crit chance go down by half as much, and a unique's roll by that part of its range.` : example
})
const megabytes = (bytes: number): string => (bytes / 1_000_000).toFixed(1)
const artLine = computed(() => {
  const s = art.value
  if (!s) return ''
  switch (s.status) {
    case 'running':
      return `Saving pictures… ${s.done} of ${s.total} checked.`
    case 'waiting':
      return `The picture site asked POEasy to slow down. Carrying on in ${waitText(s.resumeAt)}. Pictures saved so far still show.`
    case 'done':
      return `All saved: ${s.found} pictures, ${megabytes(s.bytes)} MB on this computer.`
    case 'failed':
      return s.message ?? 'Could not save the pictures. Try again later.'
    default:
      return 'Pictures of every base, gem, unique and passive are saved shortly after POEasy starts, so pages show them at once.'
  }
})
const artBusy = computed(() => art.value?.status === 'running' || art.value?.status === 'waiting')
const artPercent = computed(() => (art.value?.total ? Math.round((art.value.done / art.value.total) * 100) : 0))
const downloadArt = (): Promise<void> => window.poeasy.art.download()

function setHotkey(key: keyof HotkeyConfig, combo: string): void {
  void props.update({ hotkeys: { ...props.state.config.hotkeys, [key]: combo } })
}
</script>

<template>
  <div class="settings">
    <h1>Settings</h1>

    <section>
      <h2>League</h2>
      <label class="row">
        <span>Prices for</span>
        <select
          class="field"
          :value="state.config.league"
          @change="update({ league: ($event.target as HTMLSelectElement).value })"
        >
          <option v-if="!leagues.some((l) => l.id === state.config.league)" :value="state.config.league">
            {{ state.config.league }}
          </option>
          <option v-for="l in leagues" :key="l.id" :value="l.id">{{ l.text }}</option>
        </select>
      </label>
      <p v-if="leagueProblem" class="muted small">{{ leagueProblem }}</p>
    </section>

    <section>
      <h2>Hotkeys</h2>
      <p class="muted">
        Click a key, then press the new one: F1 to F12 alone, or any key with Ctrl, Alt or Shift. Esc cancels. Keys for searches, commands and the stopwatch are on
        the Tools page.
      </p>
      <div v-for="key in hotkeyRows" :key="key" class="row">
        <span>{{ HOTKEY_LABELS[key] }}</span>
        <HotkeyInput :value="state.config.hotkeys[key]" :label="HOTKEY_LABELS[key]" @change="setHotkey(key, $event)" />
        <span v-if="hotkeyProblem(key)" class="error-text">{{ hotkeyProblem(key) }}</span>
      </div>
    </section>

    <section>
      <h2>Small prices</h2>
      <p class="muted">Items worth less than one divine are shown in this currency.</p>
      <div class="choice" role="radiogroup" aria-label="Currency for small prices">
        <label v-for="c in ['exalted', 'chaos'] as const" :key="c" :class="{ on: state.config.smallCurrency === c }">
          <input
            type="radio"
            name="small"
            :value="c"
            :checked="state.config.smallCurrency === c"
            @change="update({ smallCurrency: c })"
          />
          <img v-if="state.prices.currencyIcons[c]" :src="state.prices.currencyIcons[c]!" alt="" />
          {{ c === 'exalted' ? 'Exalted Orb' : 'Chaos Orb' }}
        </label>
      </div>
    </section>

    <section>
      <h2>Price check</h2>
      <label class="row">
        <span>Search minimums start</span>
        <select
          class="field"
          :value="state.config.statFillPercent"
          @change="update({ statFillPercent: Number(($event.target as HTMLSelectElement).value) })"
        >
          <option v-for="p in STAT_FILL_CHOICES" :key="p" :value="p">{{ p === 0 ? "at the item's own values" : `${p}% below the item's values` }}</option>
        </select>
      </label>
      <p class="muted small">
        {{ fillExample }} Applies to the next price check.
      </p>
    </section>

    <section>
      <h2>Ritual and Expedition prices</h2>
      <p class="muted">
        Open the Ritual favours window or the Expedition rune page and press <kbd>{{ state.config.hotkeys.panelPrices }}</kbd>. The prices go away when you close the
        panel, walk on or click; press again after a reroll or after scrolling. You can choose another key under Hotkeys above.
      </p>
      <p class="muted small">
        Each press reads the left half of the game picture once, the same way a screenshot does. POEasy never reads it on its own, never reads game memory and never
        plays for you.
      </p>
      <p v-if="state.panel.status !== 'ready'" class="error-text">{{ state.panel.message }}</p>
    </section>

    <section>
      <h2>Updates</h2>
      <p class="current">
        Installed version <span class="num">{{ state.version }}</span>
      </p>
      <label class="check">
        <input
          type="checkbox"
          :checked="state.config.autoUpdate"
          :disabled="u.status === 'unavailable'"
          @change="update({ autoUpdate: ($event.target as HTMLInputElement).checked })"
        />
        Download new versions automatically
      </label>
      <p
        class="update-line"
        :class="{ 'error-text': u.status === 'error', muted: u.status !== 'error' }"
        role="status"
      >
        {{ updateLine }}
      </p>
      <div v-if="u.status === 'downloading'" class="bar" aria-hidden="true">
        <span :style="{ width: `${Math.round(u.percent ?? 0)}%` }" />
      </div>
      <div class="actions">
        <button v-if="u.status === 'ready'" class="btn btn-primary" @click="installNow">
          Restart to update
        </button>
        <button v-else class="btn" :disabled="busy || u.status === 'unavailable'" @click="checkNow">
          {{ u.status === 'checking' ? 'Checking…' : 'Check now' }}
        </button>
      </div>
      <p class="muted small">
        Updates never restart POEasy while you play. A downloaded update waits until you restart or quit.
      </p>
    </section>

    <section>
      <h2>Item pictures</h2>
      <p class="update-line" :class="art?.status === 'failed' ? 'error-text' : 'muted'" role="status">
        {{ artLine }}
      </p>
      <div v-if="artBusy" class="bar" aria-hidden="true">
        <span :style="{ width: `${artPercent}%` }" />
      </div>
      <div class="actions">
        <button class="btn" :disabled="artBusy" @click="downloadArt">
          {{ artBusy ? 'Saving…' : art?.status === 'done' ? 'Check for new pictures' : 'Save all pictures now' }}
        </button>
      </div>
      <p class="muted small">
        Pictures follow the current patch: which picture belongs to which item comes from the game files,
        exported by RePoE, with the pictures from RePoE and poe2db. They are saved once on this computer
        (about 20 MB), still show when you are offline, and only what a new patch adds is fetched later.
      </p>
    </section>

    <section>
      <h2>Startup</h2>
      <label class="check">
        <input
          type="checkbox"
          :checked="state.config.startMinimized"
          @change="update({ startMinimized: ($event.target as HTMLInputElement).checked })"
        />
        Start in the tray without opening this window
      </label>
    </section>
  </div>
</template>

<style scoped>
.settings {
  display: grid;
  gap: var(--space-5);
  max-width: 640px;
}
section {
  display: grid;
  gap: var(--space-3);
  padding-top: var(--space-4);
  border-top: 1px solid var(--stone-line);
}
section p {
  margin: 0;
}
.row {
  display: grid;
  grid-template-columns: 240px auto 1fr;
  align-items: center;
  gap: var(--space-3);
}
select.field {
  min-width: min(260px, 100%);
}
@container content (max-width: 560px) {
  .row {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-1);
  }
  .choice {
    flex-wrap: wrap;
  }
}
.choice {
  display: flex;
  gap: var(--space-2);
}
.choice label {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  height: 38px;
  padding: 0 var(--space-4) 0 var(--space-2);
  border: 1px solid var(--stone-line);
  border-radius: var(--r-control);
  cursor: pointer;
}
.choice label.on {
  border-color: var(--brass);
  background: var(--stone-1);
}
.choice label:focus-within {
  box-shadow: var(--focus);
}
.choice input {
  position: absolute;
  opacity: 0;
  pointer-events: none;
}
.choice img {
  width: 24px;
  height: 24px;
}
.check {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  cursor: pointer;
}
.current {
  font-weight: 500;
}
.update-line {
  max-width: 60ch;
}
.bar {
  height: 4px;
  max-width: 320px;
  background: var(--stone-2);
  border-radius: 2px;
  overflow: hidden;
}
.bar span {
  display: block;
  height: 100%;
  background: var(--brass);
  transition: width 200ms;
}
.actions {
  display: flex;
  gap: var(--space-2);
}
.small {
  font-size: var(--t-xs);
}
.check input {
  width: 16px;
  height: 16px;
  accent-color: var(--brass);
}
</style>
