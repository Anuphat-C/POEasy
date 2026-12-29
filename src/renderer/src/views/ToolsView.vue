<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { AppConfig, HotkeyConfig } from '@shared/config'
import {
  MAP_MARKS,
  MARK_NAMES,
  MAX_SEARCH,
  type MapMark,
  type SavedCommand,
  type SavedSearch,
  WAYSTONE_SEARCH_ID,
  commandProblem,
  setMark,
  sheetUrl,
  stopwatchText
} from '@shared/tools'
import { sharePercent, xpShare } from '@shared/xp'
import type { AppState } from '@shared/types'
import HotkeyInput from '../components/HotkeyInput.vue'
import TextField from '../components/TextField.vue'

const props = defineProps<{ state: AppState; update: (patch: Partial<AppConfig>) => Promise<void> }>()

const config = computed(() => props.state.config)
const tools = computed(() => props.state.tools)
const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v))

// Lists are changed here first and then saved, so two quick changes never undo each other.
const searches = ref<SavedSearch[]>(copy(config.value.searches))
const commands = ref<SavedCommand[]>(copy(config.value.commands))
watch(() => JSON.stringify(config.value.searches), (v) => (searches.value = JSON.parse(v)))
watch(() => JSON.stringify(config.value.commands), (v) => (commands.value = JSON.parse(v)))
const saveSearches = (): Promise<void> => props.update({ searches: copy(searches.value) })
const saveCommands = (): Promise<void> => props.update({ commands: copy(commands.value) })

function addSearch(): void {
  searches.value.push({ id: crypto.randomUUID(), name: '', text: '', hotkey: null })
  void saveSearches()
}
function addCommand(): void {
  commands.value.push({ id: crypto.randomUUID(), text: '', hotkey: null })
  void saveCommands()
}
function change<T extends { id: string }>(list: T[], id: string, patch: Partial<T>): void {
  const entry = list.find((e) => e.id === id)
  if (entry) Object.assign(entry, patch)
}
function changeSearch(id: string, patch: Partial<SavedSearch>): void {
  change(searches.value, id, patch)
  void saveSearches()
}
function changeCommand(id: string, patch: Partial<SavedCommand>): void {
  change(commands.value, id, patch)
  void saveCommands()
}
function removeSearch(id: string): void {
  searches.value = searches.value.filter((s) => s.id !== id)
  void saveSearches()
}
function removeCommand(id: string): void {
  commands.value = commands.value.filter((c) => c.id !== id)
  void saveCommands()
}
const searchNote = ref('')
async function runSearch(id: string): Promise<void> {
  searchNote.value = (await window.poeasy.tools.runSearch(id)) ? '' : 'Start the game and open your stash or a vendor first.'
}
const waystoneKey = computed(() => ({ id: WAYSTONE_SEARCH_ID, hotkey: config.value.waystoneSearch.hotkey }))
/** Two of the player's keys that are the same: only the first would work. */
const taken = computed(() => {
  const seen = new Set(Object.values(config.value.hotkeys).map((k) => k.toLowerCase()))
  const twice = new Set<string>()
  for (const e of [waystoneKey.value, ...searches.value, ...commands.value]) {
    if (!e.hotkey) continue
    if (seen.has(e.hotkey.toLowerCase())) twice.add(e.id)
    seen.add(e.hotkey.toLowerCase())
  }
  return twice
})
const keyProblem = (e: { id: string; hotkey: string | null }): string =>
  taken.value.has(e.id) ? `${e.hotkey} already does something else in POEasy.` : e.hotkey ? (props.state.hotkeys.own[e.id] ?? '') : ''

function setHotkey(key: keyof HotkeyConfig, combo: string): void {
  void props.update({ hotkeys: { ...config.value.hotkeys, [key]: combo } })
}

// ----- experience -----
const log = computed(() => tools.value.gameLog)
const character = computed(() => log.value.characters.find((c) => c.name === config.value.xpCharacter) ?? log.value.characters[0] ?? null)
const xpLine = computed(() => {
  switch (log.value.status) {
    case 'missing':
      return 'The game log was not found. Pick Client.txt in the logs folder of the game.'
    case 'error':
      return `Could not read the game log: ${log.value.message}`
    case 'reading':
      if (!character.value) return 'No level-up in the log yet. The penalty shows after your next level.'
      return log.value.area
        ? `${character.value.name}, level ${character.value.level}. Last zone: level ${log.value.area.level}, ${sharePercent(xpShare(character.value.level, log.value.area.level))} of its experience.`
        : `${character.value.name}, level ${character.value.level}. Enter a zone to see its penalty.`
    default:
      return ''
  }
})
const logNote = ref('')
const pickLog = async (): Promise<void> => {
  logNote.value = (await window.poeasy.tools.pickGameLog()) ?? ''
}

// ----- stopwatch -----
const now = ref(Date.now())
const tick = setInterval(() => (now.value = Date.now()), 250)
onBeforeUnmount(() => clearInterval(tick))
const spent = computed(() => {
  const t = tools.value.timer
  return t ? t.elapsed + (t.startedAt === null ? 0 : Math.max(0, now.value - t.startedAt)) : 0
})
const timer = (action: 'toggle' | 'reset'): Promise<void> => window.poeasy.tools.timer(action)

// ----- notes and pictures -----
const sheetNote = ref('')
const addSheet = async (): Promise<void> => {
  sheetNote.value = (await window.poeasy.tools.addSheet()) ?? ''
}
const removeSheet = (id: string): Promise<void> => window.poeasy.tools.removeSheet(id)

// ----- waystone mods -----
const marked = computed(() =>
  MAP_MARKS.map((mark) => ({ mark, mods: config.value.mapMods.filter((m) => m.mark === mark).sort((a, b) => a.text.localeCompare(b.text)) })).filter((g) => g.mods.length)
)
const waystones = computed(() => tools.value.waystones)
const changeWaystones = (patch: Partial<AppConfig['waystoneSearch']>): Promise<void> => props.update({ waystoneSearch: { ...config.value.waystoneSearch, ...patch } })
const waystoneNote = ref('')
async function runWaystones(): Promise<void> {
  waystoneNote.value = (await window.poeasy.tools.runSearch(WAYSTONE_SEARCH_ID)) ? '' : 'Start the game and open your stash first.'
}
const newMod = ref('')
const newMark = ref<MapMark>('danger')
const markMod = (text: string, mark: MapMark | null): Promise<void> => props.update({ mapMods: copy(setMark(config.value.mapMods, text, mark)) })
function addMark(): void {
  if (!newMod.value.trim()) return
  void markMod(newMod.value, newMark.value)
  newMod.value = ''
}

// ----- craft log -----
const craftName = ref('')
async function newCraftLog(): Promise<void> {
  await window.poeasy.tools.newCraftLog(craftName.value)
  craftName.value = ''
}
const openCraftLogs = (): Promise<void> => window.poeasy.tools.openCraftLogs()
</script>

<template>
  <div class="tools">
    <header>
      <h1>Tools</h1>
      <p class="muted">Keys on this page work while the game is the active window. Click a key to change it.</p>
    </header>

    <section>
      <h2>Stash searches</h2>
      <p class="muted">With your stash or a vendor open, one key types the text in its search box. It also takes the game's own search patterns.</p>
      <ul v-if="searches.length" class="rows">
        <li v-for="s in searches" :key="s.id" class="entry search">
          <TextField :value="s.name" label="Name of the search" placeholder="Name" :max="60" @change="changeSearch(s.id, { name: $event })" />
          <TextField :value="s.text" label="Text to search for" placeholder="Text, for example: life" :max="MAX_SEARCH" @change="changeSearch(s.id, { text: $event })" />
          <HotkeyInput :value="s.hotkey ?? ''" clearable @change="changeSearch(s.id, { hotkey: $event || null })" />
          <span class="ends">
            <button class="btn" :disabled="!s.text" title="Goes back to the game and searches" @click="runSearch(s.id)">Search</button>
            <button class="btn" :aria-label="`Remove the search ${s.name || s.text}`" @click="removeSearch(s.id)">Remove</button>
          </span>
          <p v-if="keyProblem(s)" class="error-text wide">{{ keyProblem(s) }}</p>
        </li>
      </ul>
      <p v-if="searchNote" class="error-text">{{ searchNote }}</p>
      <div><button class="btn" @click="addSearch">Add a search</button></div>
    </section>

    <section>
      <h2>Chat commands</h2>
      <p class="muted">
        One key sends one command, such as <code>/exit</code> or <code>/kick Name</code>. Start with <code>@last</code> to answer whoever whispered last, or use it as a name:
        <code>/invite @last</code>.
      </p>
      <ul v-if="commands.length" class="rows">
        <li v-for="c in commands" :key="c.id" class="entry command">
          <TextField :value="c.text" label="Command" placeholder="/invite @last" :max="300" @change="changeCommand(c.id, { text: $event })" />
          <HotkeyInput :value="c.hotkey ?? ''" clearable @change="changeCommand(c.id, { hotkey: $event || null })" />
          <span class="ends"><button class="btn" :aria-label="`Remove the command ${c.text}`" @click="removeCommand(c.id)">Remove</button></span>
          <p v-if="c.text && commandProblem(c.text)" class="error-text wide">{{ commandProblem(c.text) }}</p>
          <p v-else-if="keyProblem(c)" class="error-text wide">{{ keyProblem(c) }}</p>
        </li>
      </ul>
      <p v-if="commands.some((c) => c.hotkey && /@last\b/i.test(c.text))" class="muted small">
        For @last, POEasy reads the game's log file and keeps only the name of the last whisper, until it closes.
      </p>
      <div><button class="btn" @click="addCommand">Add a command</button></div>
    </section>

    <section>
      <h2>Waystone mods</h2>
      <p class="muted">Price check a waystone and press its mods to mark them. They are coloured on every waystone you check after that.</p>
      <div v-for="g in marked" :key="g.mark" class="marks" :class="g.mark">
        <h3>{{ MARK_NAMES[g.mark] }}</h3>
        <ul>
          <li v-for="m in g.mods" :key="m.text">
            <span>{{ m.text }}</span>
            <select class="field" :value="m.mark" :aria-label="`Mark for ${m.text}`" @change="markMod(m.text, (($event.target as HTMLSelectElement).value || null) as MapMark | null)">
              <option v-for="k in MAP_MARKS" :key="k" :value="k">{{ MARK_NAMES[k] }}</option>
              <option value="">Remove</option>
            </select>
          </li>
        </ul>
      </div>
      <form class="entry mark" @submit.prevent="addMark">
        <input v-model="newMod" class="field" type="text" maxlength="500" aria-label="Mod to mark" placeholder="Or type a mod as the game writes it" spellcheck="false" />
        <select v-model="newMark" class="field" aria-label="Mark">
          <option v-for="k in MAP_MARKS" :key="k" :value="k">{{ MARK_NAMES[k] }}</option>
        </select>
        <button class="btn" :disabled="!newMod.trim()">Mark it</button>
      </form>

      <h3>Find the ones you can run</h3>
      <p class="muted">With a stash tab open, one key lights up the waystones that have none of the mods you marked dangerous. Unidentified ones stay dark.</p>
      <div class="line">
        <span>Search my waystones</span>
        <HotkeyInput :value="config.waystoneSearch.hotkey ?? ''" clearable @change="changeWaystones({ hotkey: $event || null })" />
        <span class="ends"><button class="btn" :disabled="!waystones.text" title="Goes back to the game and searches" @click="runWaystones">Search</button></span>
      </div>
      <p v-if="keyProblem(waystoneKey)" class="error-text">{{ keyProblem(waystoneKey) }}</p>
      <label class="check">
        <input type="checkbox" :checked="config.waystoneSearch.careful" @change="changeWaystones({ careful: ($event.target as HTMLInputElement).checked })" />
        Leave out the ones with a careful mod too
      </label>
      <label class="check">
        <input type="checkbox" :checked="config.waystoneSearch.good" @change="changeWaystones({ good: ($event.target as HTMLInputElement).checked })" />
        Only the ones with a good mod
      </label>
      <p v-if="waystones.text" class="muted small searched">Searches for <code>{{ waystones.text }}</code></p>
      <p v-else class="muted small">Mark a mod above first.</p>
      <div v-if="waystones.leftOut.length" class="error-text">
        <p>The search cannot take these in, so check for them yourself:</p>
        <ul>
          <li v-for="m in waystones.leftOut" :key="m.text">{{ m.text }} ({{ MARK_NAMES[m.mark].toLowerCase() }})</li>
        </ul>
      </div>
      <p v-if="waystoneNote" class="error-text">{{ waystoneNote }}</p>
    </section>

    <section>
      <h2>Over the game</h2>
      <label class="line">
        <span>Show experience and stopwatch</span>
        <select class="field" :value="config.hudPlace" @change="update({ hudPlace: ($event.target as HTMLSelectElement).value as AppConfig['hudPlace'] })">
          <option value="bottom">at the bottom</option>
          <option value="top">at the top</option>
          <option value="left">on the left</option>
          <option value="right">on the right</option>
        </select>
      </label>

      <h3>Experience penalty</h3>
      <label class="check">
        <input type="checkbox" :checked="config.xpTracker" @change="update({ xpTracker: ($event.target as HTMLInputElement).checked })" />
        Show how much experience the zone gives at your level
      </label>
      <p class="muted small">
        Reads the game's own log file (Client.txt) for level-ups and zones. The file holds your chat too; POEasy skips it, and saves or sends none of it.
      </p>
      <template v-if="config.xpTracker">
        <p role="status" :class="log.status === 'reading' ? 'muted' : 'error-text'">{{ xpLine }}</p>
        <label v-if="log.characters.length > 1" class="line">
          <span>Character</span>
          <select class="field" :value="config.xpCharacter" @change="update({ xpCharacter: ($event.target as HTMLSelectElement).value })">
            <option value="">Last one that levelled up</option>
            <option v-for="c in log.characters" :key="c.name" :value="c.name">{{ c.name }}, level {{ c.level }}</option>
          </select>
        </label>
        <div v-if="log.status !== 'reading' || config.gameLog" class="ends">
          <button class="btn" @click="pickLog">Pick the log file</button>
          <button v-if="config.gameLog" class="btn" @click="update({ gameLog: null })">Find it for me</button>
        </div>
        <p v-if="logNote" class="error-text">{{ logNote }}</p>
      </template>

      <h3>Stopwatch</h3>
      <div class="line">
        <span>Start or stop</span>
        <HotkeyInput :value="config.hotkeys.timer" @change="setHotkey('timer', $event)" />
        <span v-if="state.hotkeys.failed.timer" class="error-text">{{ state.hotkeys.failed.timer }}</span>
      </div>
      <div class="line">
        <span>Reset and hide</span>
        <HotkeyInput :value="config.hotkeys.timerReset" @change="setHotkey('timerReset', $event)" />
        <span v-if="state.hotkeys.failed.timerReset" class="error-text">{{ state.hotkeys.failed.timerReset }}</span>
      </div>
      <div class="ends">
        <b class="clock num">{{ stopwatchText(spent) }}</b>
        <button class="btn" @click="timer('toggle')">{{ tools.timer?.startedAt ? 'Stop' : 'Start' }}</button>
        <button class="btn" :disabled="!tools.timer" @click="timer('reset')">Reset</button>
      </div>

      <h3>Notes and pictures</h3>
      <div class="line">
        <span>Show the next one, then hide</span>
        <HotkeyInput :value="config.hotkeys.reference" @change="setHotkey('reference', $event)" />
        <span v-if="state.hotkeys.failed.reference" class="error-text">{{ state.hotkeys.failed.reference }}</span>
      </div>
      <TextField :value="config.notes" label="Notes" placeholder="Notes to show over the game" multiline :max="20000" @change="update({ notes: $event })" />
      <ul v-if="config.sheets.length" class="sheets">
        <li v-for="s in config.sheets" :key="s.id">
          <img :src="sheetUrl(s)" :alt="s.name" loading="lazy" />
          <span :title="s.name">{{ s.name }}</span>
          <button class="btn" :aria-label="`Remove the picture ${s.name}`" @click="removeSheet(s.id)">Remove</button>
        </li>
      </ul>
      <p v-if="sheetNote" class="error-text">{{ sheetNote }}</p>
      <div><button class="btn" @click="addSheet">Add a picture</button></div>
    </section>

    <section>
      <h2>Craft log</h2>
      <p class="muted">Hover the item after each craft and press the key. Every press adds a row to a CSV file, with the mods that came and went.</p>
      <div class="line">
        <span>Log the hovered item</span>
        <HotkeyInput :value="config.hotkeys.craftLog" @change="setHotkey('craftLog', $event)" />
        <span v-if="state.hotkeys.failed.craftLog" class="error-text">{{ state.hotkeys.failed.craftLog }}</span>
      </div>
      <p class="muted" role="status">
        <template v-if="tools.craftLog.session">Writing to {{ tools.craftLog.session }}.csv, {{ tools.craftLog.rows }} {{ tools.craftLog.rows === 1 ? 'item' : 'items' }} so far.</template>
        <template v-else>The first press starts a new file.</template>
        {{ tools.craftLog.last }}
      </p>
      <form class="entry mark" @submit.prevent="newCraftLog">
        <input v-model="craftName" class="field" type="text" maxlength="80" aria-label="Name for a new file" placeholder="Name, or leave empty for the date" spellcheck="false" />
        <button class="btn">Start a new file</button>
        <button type="button" class="btn" @click="openCraftLogs">Open the folder</button>
      </form>
    </section>
  </div>
</template>

<style scoped>
.tools {
  display: grid;
  gap: var(--space-5);
  max-width: 860px;
}
section {
  display: grid;
  gap: var(--space-3);
  padding-top: var(--space-4);
  border-top: 1px solid var(--stone-line);
}
p,
ul,
h3 {
  margin: 0;
}
p {
  max-width: 72ch;
}
ul {
  padding: 0;
  list-style: none;
}
h3 {
  font-size: var(--t-md);
  font-weight: 600;
}
section > h3:not(:first-child) {
  margin-top: var(--space-2);
}
code {
  padding: 0 4px;
  background: var(--stone-1);
  color: var(--bone);
  font-family: var(--font);
  font-weight: 600;
}
.small {
  font-size: var(--t-xs);
}
.searched code {
  overflow-wrap: anywhere;
  font-weight: 400;
}
.rows {
  display: grid;
  gap: var(--space-2);
}
.entry {
  display: grid;
  align-items: center;
  gap: var(--space-2);
}
.search {
  grid-template-columns: minmax(0, 1fr) minmax(0, 2fr) auto auto;
}
.command {
  grid-template-columns: minmax(0, 1fr) auto auto;
}
.mark {
  grid-template-columns: minmax(0, 1fr) auto auto;
}
.wide {
  grid-column: 1 / -1;
}
.ends {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}
.line {
  display: grid;
  grid-template-columns: 220px auto 1fr;
  align-items: center;
  gap: var(--space-3);
}
.check {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  cursor: pointer;
}
.check input {
  width: 16px;
  height: 16px;
  accent-color: var(--brass);
}
.clock {
  min-width: 90px;
  font-size: var(--t-lg);
}
.danger { --c: var(--bad); }
.warn { --c: var(--warn); }
.good { --c: var(--ok); }
.marks {
  display: grid;
  gap: var(--space-1);
  padding-left: var(--space-3);
  border-left: 3px solid var(--c);
}
.marks h3 {
  color: var(--c);
  font-size: var(--t-sm);
}
.marks li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
  padding: 2px 0;
}
.marks .field {
  flex: none;
  height: 28px;
}
.sheets {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(170px, 1fr));
  gap: var(--space-3);
}
.sheets li {
  display: grid;
  gap: var(--space-1);
}
.sheets img {
  width: 100%;
  height: 110px;
  border: 1px solid var(--stone-line);
  background: var(--stone-1);
  object-fit: contain;
}
.sheets span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sheets .btn {
  justify-self: start;
}
@container content (max-width: 640px) {
  .search,
  .command,
  .mark,
  .line {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-1);
  }
  .entry {
    padding-bottom: var(--space-3);
    border-bottom: 1px solid var(--stone-line);
  }
}
</style>
