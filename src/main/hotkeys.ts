import { globalShortcut } from 'electron'
import type { HotkeyConfig } from '@shared/config'
import type { HotkeyStatus } from '@shared/types'

export type HotkeyActions = Record<keyof HotkeyConfig, () => void>

/**
 * Registers hotkeys only while the game is the active window, so POEasy never steals
 * the same keys from the browser or other apps. Each press runs one action, and sends the game
 * one copy or one chat command at most.
 */
export class Hotkeys {
  private active = false
  private status: HotkeyStatus = { failed: {} }

  constructor(
    private config: HotkeyConfig,
    private readonly actions: HotkeyActions,
    private readonly onStatus: (s: HotkeyStatus) => void
  ) {}

  get state(): HotkeyStatus {
    return this.status
  }

  setConfig(config: HotkeyConfig): void {
    this.config = config
    if (this.active) {
      this.unregister()
      this.register()
    }
  }

  setActive(active: boolean): void {
    if (active === this.active) return
    this.active = active
    if (active) this.register()
    else this.unregister()
  }

  dispose(): void {
    this.unregister()
  }

  private register(): void {
    const failed: HotkeyStatus['failed'] = {}
    for (const key of Object.keys(this.actions) as (keyof HotkeyConfig)[]) {
      const accel = this.config[key]
      try {
        if (!globalShortcut.register(accel, this.actions[key])) {
          failed[key] = `${accel} is already used by another program.`
        }
      } catch {
        failed[key] = `${accel} is not a valid key combination.`
      }
    }
    this.status = { failed }
    this.onStatus(this.status)
  }

  private unregister(): void {
    globalShortcut.unregisterAll()
  }
}
