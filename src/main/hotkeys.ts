import { globalShortcut } from 'electron'
import type { HotkeyConfig } from '@shared/config'
import type { HotkeyStatus } from '@shared/types'

export type HotkeyActions = Record<keyof HotkeyConfig, () => void>
/** A key the player gave one of their own searches or commands. */
export interface OwnHotkey {
  id: string
  accel: string
  run: () => void
}

/**
 * Registers hotkeys only while the game is the active window (and the Open POEasy key while
 * POEasy's own window is), so POEasy never steals the same keys from the browser or other apps.
 * Each press runs one action, and sends the game one copy, one search or one chat line at most.
 */
export class Hotkeys {
  private active = false
  private appActive = false
  private status: HotkeyStatus = { failed: {}, own: {} }
  private own: OwnHotkey[] = []

  constructor(
    private config: HotkeyConfig,
    private readonly actions: HotkeyActions,
    private readonly onStatus: (s: HotkeyStatus) => void
  ) {}

  get state(): HotkeyStatus {
    return this.status
  }

  setConfig(config: HotkeyConfig): void {
    // What was wrong with a key says nothing about the one that replaced it.
    const failed = Object.fromEntries(Object.entries(this.status.failed).filter(([k]) => config[k as keyof HotkeyConfig] === this.config[k as keyof HotkeyConfig]))
    this.status = { ...this.status, failed }
    this.config = config
    this.apply()
  }

  /** The player's own keys, used like the others only while the game is in front. */
  setOwn(own: OwnHotkey[]): void {
    // What was wrong with a key says nothing about the one that replaced it.
    const kept = own.filter((o) => this.own.some((was) => was.id === o.id && was.accel === o.accel))
    this.status = { ...this.status, own: Object.fromEntries(kept.flatMap(({ id }) => (this.status.own[id] ? [[id, this.status.own[id]]] : []))) }
    this.own = own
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
      const problem = this.take(this.config[key], this.actions[key])
      if (problem) failed[key] = problem
    }
    let ownFailed = this.status.own
    if (this.active) {
      ownFailed = {}
      for (const { id, accel, run } of this.own) {
        const problem = this.take(accel, run)
        if (problem) ownFailed[id] = problem
      }
    }
    this.status = { failed, own: ownFailed }
    this.onStatus(this.status)
  }

  /** Registers one key; returns why it could not be. */
  private take(accel: string, run: () => void): string | null {
    try {
      if (globalShortcut.isRegistered(accel)) return `${accel} already does something else in POEasy.`
      return globalShortcut.register(accel, run) ? null : `${accel} is already used by another program.`
    } catch {
      return `${accel} is not a valid key combination.`
    }
  }

  private unregister(): void {
    globalShortcut.unregisterAll()
  }
}
