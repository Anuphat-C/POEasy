import { globalShortcut } from 'electron'
import type { HotkeyConfig } from '@shared/config'
import type { HotkeyStatus } from '@shared/types'

export type HotkeyActions = Record<keyof HotkeyConfig, () => void>

/**
 * Registers hotkeys only while the game is the active window (and the Open POEasy key while
 * POEasy's own window is), so POEasy never steals the same keys from the browser or other apps. Each press runs one action, and sends the game
 * one copy or one chat command at most.
 */
export class Hotkeys {
  private active = false
  private appActive = false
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
    this.apply()
  }

  setActive(active: boolean): void {
    if (active === this.active) return
    this.active = active
    this.apply()
  }

  /** POEasy's window is in front: only the key that hides it again is needed. */
  setAppActive(active: boolean): void {
    if (active === this.appActive) return
    this.appActive = active
    this.apply()
  }

  private apply(): void {
    this.unregister()
    if (this.active) this.register(Object.keys(this.actions) as (keyof HotkeyConfig)[])
    else if (this.appActive) this.register(['openApp'])
  }

  dispose(): void {
    this.unregister()
  }

  private register(keys: (keyof HotkeyConfig)[]): void {
    // Keys not tried now keep what was found last time.
    const failed: HotkeyStatus['failed'] = { ...this.status.failed }
    for (const key of keys) {
      delete failed[key]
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
