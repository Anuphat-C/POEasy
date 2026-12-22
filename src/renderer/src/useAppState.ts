import { onBeforeUnmount, ref } from 'vue'
import type { AppConfig } from '@shared/config'
import type { AppState } from '@shared/types'

/** Live app state pushed from the main process, plus a helper to change settings. */
export function useAppState() {
  const state = ref<AppState | null>(null)
  void window.poeasy.getState().then((s) => (state.value = s))
  const off = window.poeasy.onState((s) => (state.value = s))
  onBeforeUnmount(off)

  async function update(patch: Partial<AppConfig>): Promise<void> {
    state.value = await window.poeasy.setConfig(patch)
  }

  return { state, update }
}
