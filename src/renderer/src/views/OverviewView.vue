<script setup lang="ts">
import { computed, onBeforeUnmount, ref } from 'vue'
import { timeAgo } from '@shared/format'
import type { AppState } from '@shared/types'

const props = defineProps<{ state: AppState }>()
defineEmits<{ go: [page: 'prices' | 'build' | 'settings'] }>()

// Re-render "x min ago" once a minute.
const now = ref(Date.now())
const tick = setInterval(() => (now.value = Date.now()), 30_000)
onBeforeUnmount(() => clearInterval(tick))

const game = computed(() => {
  const g = props.state.game
  if (!g.running)
    return {
      tone: 'idle',
      title: 'Waiting for Path of Exile 2',
      detail: 'Start the game in Windowed Fullscreen. POEasy finds it on its own.'
    }
  if (!g.bounds)
    return { tone: 'idle', title: 'Game minimized', detail: 'Bring the game back to see overlays.' }
  const size = `${Math.round(g.bounds.width)} × ${Math.round(g.bounds.height)}`
  return g.foreground
    ? { tone: 'live', title: 'In game', detail: `Overlay attached to the ${size} game picture.` }
    : { tone: 'found', title: 'Game found', detail: `${size}. Hotkeys work while the game is the active window.` }
})

const p = computed(() => props.state.prices)
const rate = computed(() =>
  p.value.exaltedPerDivine ? Math.round(p.value.exaltedPerDivine * 10) / 10 : null
)
const hotkeys = computed(() => [
  { key: 'priceCheck' as const, label: 'Price check the item under the mouse', combo: props.state.config.hotkeys.priceCheck },
  { key: 'hideout' as const, label: 'Go to your hideout', combo: props.state.config.hotkeys.hideout },
  { key: 'openApp' as const, label: 'Open POEasy', combo: props.state.config.hotkeys.openApp },
  { key: 'overlayCheck' as const, label: 'Check overlay position', combo: props.state.config.hotkeys.overlayCheck }
])

const panelLine = computed(() => {
  const s = props.state.panel
  switch (s.status) {
    case 'off':
      return 'Panel prices are off.'
    case 'waiting':
      return 'Panel prices start when the game is the active window.'
    case 'reading':
      return s.found
        ? `Panel prices: ${s.found} ${s.found === 1 ? 'item' : 'items'} priced on screen.`
        : 'Panel prices: open a Ritual favours window or an Expedition vendor to see prices.'
    default:
      return `Panel prices are not working: ${s.message ?? 'unknown error'}`
  }
})
const panelBroken = computed(() => ['error', 'unavailable'].includes(props.state.panel.status))

const buildLine = computed(() => {
  const b = props.state.build
  switch (b.status) {
    case 'none':
      return { text: 'No build chosen. Pick one to see how items change your damage and defences.', link: 'Choose a build', bad: false }
    case 'starting':
    case 'loading':
      return { text: `Opening ${b.source?.name ?? 'your build'} in Path of Building…`, link: 'Build', bad: false }
    case 'ready':
      return { text: `Comparing items against ${b.source?.name}.`, link: 'Build', bad: false }
    default:
      return { text: `Build compare is not working: ${b.message ?? 'unknown error'}`, link: 'Fix', bad: true }
  }
})

const refreshing = computed(() => p.value.status === 'loading')
const checkOverlay = (): Promise<void> => window.poeasy.runOverlayCheck()
const refreshPrices = (): Promise<void> => window.poeasy.refreshPrices()
const clipboardNote = ref('')
async function checkClipboard(): Promise<void> {
  const ok = await window.poeasy.checkClipboardItem()
  clipboardNote.value = ok ? '' : 'The clipboard has no item. Copy one with Ctrl+C in game or from a trade site first.'
}
</script>

<template>
  <div class="overview">
    <section class="game" :class="`tone-${game.tone}`" aria-live="polite">
      <div class="frame" aria-hidden="true">
        <span class="corner tl" /><span class="corner tr" /><span class="corner bl" /><span class="corner br" />
        <span class="pulse" />
      </div>
      <div class="game-text">
        <h1>{{ game.title }}</h1>
        <p class="muted">{{ game.detail }}</p>
        <button class="btn" @click="checkOverlay">Check overlay position</button>
      </div>
    </section>

    <section class="market">
      <div class="market-head">
        <h2>Prices</h2>
        <button class="btn" :disabled="refreshing" @click="refreshPrices">
          {{ refreshing ? 'Refreshing…' : 'Refresh prices' }}
        </button>
      </div>

      <div class="rate" v-if="rate">
        <img v-if="p.currencyIcons.divine" :src="p.currencyIcons.divine" alt="" />
        <span class="rate-one num">1</span>
        <span class="rate-eq">=</span>
        <img v-if="p.currencyIcons.exalted" :src="p.currencyIcons.exalted" alt="" />
        <span class="rate-value num">{{ rate }}</span>
        <span class="muted">exalted per divine</span>
      </div>

      <p class="muted" v-if="!p.itemCount && p.status !== 'error'">Loading {{ p.league }} prices from poe.ninja…</p>
      <p class="muted" v-else-if="p.itemCount">
        <span class="num">{{ p.itemCount.toLocaleString('en-US') }}</span> items in {{ p.league }}, updated
        {{ p.fetchedAt ? timeAgo(p.fetchedAt, now) : 'never' }}.
        <a href="#" class="link" @click.prevent="$emit('go', 'prices')">Look up a price</a>
      </p>
      <p v-if="p.error" class="error-text">{{ p.error }}</p>
      <p :class="panelBroken ? 'error-text' : 'muted'">
        {{ panelLine }}
        <a href="#" class="link" @click.prevent="$emit('go', 'settings')">Settings</a>
      </p>
    </section>

    <section class="keys">
      <h2>Hotkeys</h2>
      <p class="muted">These work while Path of Exile 2 is the active window.</p>
      <ul>
        <li v-for="h in hotkeys" :key="h.key">
          <kbd>{{ h.combo }}</kbd>
          <span>{{ h.label }}</span>
          <span v-if="state.hotkeys.failed[h.key]" class="error-text">{{ state.hotkeys.failed[h.key] }}</span>
        </li>
      </ul>
      <div class="key-actions">
        <a href="#" class="link" @click.prevent="$emit('go', 'settings')">Change hotkeys</a>
        <button class="btn" @click="checkClipboard">Price check copied item</button>
      </div>
      <p v-if="clipboardNote" class="muted">{{ clipboardNote }}</p>
      <p :class="buildLine.bad ? 'error-text' : 'muted'">
        {{ buildLine.text }}
        <a href="#" class="link" @click.prevent="$emit('go', 'build')">{{ buildLine.link }}</a>
      </p>
    </section>
  </div>
</template>

<style scoped>
.overview {
  display: grid;
  gap: var(--space-6);
  max-width: 720px;
}
.game {
  display: grid;
  grid-template-columns: 200px 1fr;
  gap: var(--space-5);
  align-items: center;
}
.frame {
  position: relative;
  aspect-ratio: 16 / 9;
  background:
    radial-gradient(circle at 50% 60%, rgb(201 164 92 / 0.1), transparent 60%),
    var(--stone-1);
  border: 1px solid var(--stone-line);
}
.corner {
  position: absolute;
  width: 18px;
  height: 18px;
  border: 0 solid var(--stone-line);
  transition: border-color 200ms;
}
.tl { top: -1px; left: -1px; border-top-width: 2px; border-left-width: 2px; }
.tr { top: -1px; right: -1px; border-top-width: 2px; border-right-width: 2px; }
.bl { bottom: -1px; left: -1px; border-bottom-width: 2px; border-left-width: 2px; }
.br { bottom: -1px; right: -1px; border-bottom-width: 2px; border-right-width: 2px; }
.tone-found .corner {
  border-color: var(--brass);
}
.tone-live .corner {
  border-color: var(--ok);
}
.pulse {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 10px;
  height: 10px;
  margin: -5px;
  border-radius: 50%;
  background: var(--stone-line);
}
.tone-found .pulse {
  background: var(--brass);
}
.tone-live .pulse {
  background: var(--ok);
  animation: pulse 2s ease-out infinite;
}
@keyframes pulse {
  0% { box-shadow: 0 0 0 0 rgb(123 192 138 / 0.5); }
  100% { box-shadow: 0 0 0 14px rgb(123 192 138 / 0); }
}
.game-text {
  display: grid;
  gap: var(--space-2);
  justify-items: start;
}
.game-text p {
  margin: 0 0 var(--space-2);
  max-width: 46ch;
}
.market,
.keys {
  display: grid;
  gap: var(--space-3);
  padding-top: var(--space-5);
  border-top: 1px solid var(--stone-line);
}
.market p,
.keys p {
  margin: 0;
}
.market-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.rate {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.rate img {
  width: 28px;
  height: 28px;
}
.rate-one,
.rate-value {
  font-size: var(--t-xl);
  font-weight: 700;
  line-height: 1;
}
.rate-eq {
  font-size: var(--t-lg);
  color: var(--bone-dim);
}
.rate .muted {
  margin-left: var(--space-1);
}
.keys ul {
  display: grid;
  gap: var(--space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}
.keys li {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}
.keys kbd {
  min-width: 96px;
  text-align: center;
}
.key-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
@container content (max-width: 560px) {
  .game {
    grid-template-columns: minmax(0, 1fr);
  }
  .frame {
    max-width: 240px;
  }
  .keys li,
  .key-actions,
  .market-head {
    flex-wrap: wrap;
  }
}
</style>
