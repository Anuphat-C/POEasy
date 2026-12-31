<script setup lang="ts">
import { ref } from 'vue'
import type { InventoryItem } from '@shared/inventory'
import logo from './assets/logo.png'
import ArtProgress from './components/ArtProgress.vue'
import DragGhost from './components/DragGhost.vue'
import InventoryDrawer from './components/InventoryDrawer.vue'
import { inventoryOpen } from './inventory'
import { useAppState } from './useAppState'
import BuildView from './views/BuildView.vue'
import CraftView from './views/CraftView.vue'
import HistoryView from './views/HistoryView.vue'
import OverviewView from './views/OverviewView.vue'
import PricesView from './views/PricesView.vue'
import SettingsView from './views/SettingsView.vue'
import ToolsView from './views/ToolsView.vue'

type Page = 'overview' | 'prices' | 'history' | 'build' | 'craft' | 'tools' | 'settings'
const pages: { id: Page; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'prices', label: 'Prices' },
  { id: 'history', label: 'History' },
  { id: 'build', label: 'Build' },
  { id: 'craft', label: 'Craft' },
  { id: 'tools', label: 'Tools' },
  { id: 'settings', label: 'Settings' }
]
const page = ref<Page>('overview')
/** An item sent from Craft to try on the build; seq makes sending the same item again count. */
const tryOnBuild = ref<{ text: string; seq: number } | null>(null)
function sendToBuild(text: string): void {
  tryOnBuild.value = { text, seq: (tryOnBuild.value?.seq ?? 0) + 1 }
  page.value = 'build'
}
/** Items sent out of the inventory: onto the bench, or onto the build. */
const carryOn = ref<{ item: InventoryItem; seq: number } | null>(null)
const wearing = ref<{ item: InventoryItem; slot: string; seq: number } | null>(null)
let seq = 0
function craftFrom(item: InventoryItem): void {
  carryOn.value = { item, seq: ++seq }
  page.value = 'craft'
}
function wearFrom(item: InventoryItem, slot: string): void {
  wearing.value = { item, slot, seq: ++seq }
  page.value = 'build'
}
const { state, update } = useAppState()
const installUpdate = (): Promise<void> => window.poeasy.installUpdate()
</script>

<template>
  <div class="shell" :class="{ stash: inventoryOpen && (page === 'craft' || page === 'build') }">
    <header class="titlebar">
      <span class="brand"><img :src="logo" alt="" width="22" height="22" />POEasy</span>
      <span v-if="state" class="league">{{ state.config.league }}</span>
      <ArtProgress />
      <button
        v-if="state?.update.status === 'ready'"
        class="update-ready"
        @click="installUpdate"
      >
        Restart to update to {{ state.update.version }}
      </button>
    </header>

    <nav class="rail" aria-label="Sections">
      <button
        v-for="p in pages"
        :key="p.id"
        class="rail-item"
        :class="{ active: page === p.id }"
        :aria-current="page === p.id ? 'page' : undefined"
        @click="page = p.id"
      >
        {{ p.label }}
      </button>
      <span v-if="state" class="version num">v{{ state.version }}</span>
    </nav>

    <main class="content">
      <template v-if="state">
        <OverviewView v-if="page === 'overview'" :state="state" @go="page = $event" />
        <PricesView v-else-if="page === 'prices'" :state="state" />
        <HistoryView v-else-if="page === 'history'" :state="state" />
        <BuildView v-else-if="page === 'build'" :state="state" :incoming="tryOnBuild" :wearing="wearing" @took="tryOnBuild = null" @wore="wearing = null" />
        <ToolsView v-else-if="page === 'tools'" :state="state" :update="update" />
        <SettingsView v-else-if="page === 'settings'" :state="state" :update="update" />
        <!-- Craft keeps its item and history while other pages are open, until POEasy closes. -->
        <KeepAlive>
          <CraftView v-if="page === 'craft'" :incoming="carryOn" @try-on-build="sendToBuild" @took="carryOn = null" />
        </KeepAlive>
      </template>
    </main>

    <InventoryDrawer
      v-if="state && inventoryOpen && (page === 'craft' || page === 'build')"
      class="inventory"
      :has-build="!!state.build.summary"
      @craft="craftFrom"
      @wear="wearFrom"
    />
    <DragGhost />
  </div>
</template>

<style>
body {
  background: var(--stone-0);
  overflow: hidden;
}
</style>

<style scoped>
.shell {
  display: grid;
  grid-template-columns: 176px 1fr;
  grid-template-rows: 40px 1fr;
  height: 100vh;
}
.titlebar {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: 0 var(--space-4);
  -webkit-app-region: drag;
  border-bottom: 1px solid var(--stone-line);
}
.brand {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--t-md);
  font-weight: 700;
  letter-spacing: 0.02em;
  color: var(--brass-hi);
}
.league {
  flex: none;
  color: var(--bone-dim);
  white-space: nowrap;
}
.art-progress + .update-ready {
  margin-left: 0;
}
.update-ready {
  flex: none;
  white-space: nowrap;
  /* Sits left of the window buttons drawn by the title bar overlay. */
  margin-left: auto;
  margin-right: 140px;
  height: 26px;
  padding: 0 var(--space-3);
  border: 1px solid var(--brass);
  border-radius: var(--r-control);
  background: none;
  color: var(--brass-hi);
  font-weight: 600;
  cursor: pointer;
  -webkit-app-region: no-drag;
}
.update-ready:hover {
  background: var(--brass);
  color: var(--brass-ink);
}
.rail {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: var(--space-4) var(--space-2);
  border-right: 1px solid var(--stone-line);
}
.rail-item {
  padding: var(--space-2) var(--space-3);
  border: 0;
  border-left: 3px solid transparent;
  border-radius: 0 var(--r-control) var(--r-control) 0;
  background: none;
  text-align: left;
  font-size: var(--t-md);
  color: var(--bone-dim);
  cursor: pointer;
}
.rail-item:hover {
  background: var(--stone-1);
  color: var(--bone);
}
.rail-item.active {
  border-left-color: var(--brass);
  background: var(--stone-1);
  color: var(--bone);
  font-weight: 600;
}
.version {
  margin-top: auto;
  padding: 0 var(--space-3);
  font-size: var(--t-xs);
  color: var(--bone-dim);
}
/*
  Pages lay themselves out by the space they get (container queries on "content"), not by
  the window, so the rail and the page always agree.
*/
.content {
  container: content / inline-size;
  min-width: 0;
  overflow-y: auto;
  padding: clamp(var(--space-4), 3vw, var(--space-6));
}

/* The inventory stands beside the page on wide windows and over its right side on others. */
.inventory {
  position: fixed;
  top: 40px;
  right: 0;
  bottom: 0;
  z-index: 40;
  width: min(500px, 100vw);
  box-shadow: -12px 0 28px rgb(0 0 0 / 40%);
}
@media (min-width: 1440px) {
  .shell.stash {
    grid-template-columns: 176px minmax(0, 1fr) 500px;
  }
  .inventory {
    position: static;
    box-shadow: none;
  }
}

/* Narrow windows: the rail becomes a tab bar under the title bar. */
@media (max-width: 860px) {
  .shell {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: 40px auto minmax(0, 1fr);
  }
  .rail {
    flex-direction: row;
    align-items: stretch;
    gap: 0;
    padding: 0 var(--space-2);
    overflow-x: auto;
    border-right: 0;
    border-bottom: 1px solid var(--stone-line);
  }
  .rail-item {
    flex: none;
    padding: var(--space-2) var(--space-3);
    border-left: 0;
    border-bottom: 2px solid transparent;
    border-radius: 0;
  }
  .rail-item.active {
    border-bottom-color: var(--brass);
    background: none;
  }
  .version {
    margin: auto 0 auto auto;
  }
}
@media (max-width: 560px) {
  .version,
  .league {
    display: none;
  }
  .update-ready {
    margin-right: 132px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}
</style>
