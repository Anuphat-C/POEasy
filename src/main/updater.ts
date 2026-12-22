import { EventEmitter } from 'node:events'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { app } from 'electron'
import electronUpdater from 'electron-updater'
import type { UpdateState } from '@shared/types'

const { autoUpdater } = electronUpdater

const FIRST_CHECK_MS = 15_000
const CHECK_EVERY_MS = 4 * 60 * 60 * 1000

/**
 * Background updates from the release feed configured in electron-builder.yml.
 *
 * Downloads happen quietly; installing never interrupts a game session. A ready update
 * installs when the user presses "Restart to update" or quits POEasy.
 */
export class Updater extends EventEmitter {
  private current: UpdateState = {
    status: 'idle',
    version: null,
    percent: null,
    checkedAt: null,
    message: null
  }
  private timer: NodeJS.Timeout | null = null
  private enabled = false
  private readonly supported: boolean

  constructor(private readonly prepareQuit: () => void) {
    super()
    // Updates only exist for installed builds that know where releases are published.
    const feed = join(process.resourcesPath, 'app-update.yml')
    this.supported = app.isPackaged && existsSync(feed)
    if (!this.supported) {
      this.patch({
        status: 'unavailable',
        message: app.isPackaged
          ? 'This build has no update source. Download new versions by hand.'
          : 'Updates work in the installed app, not in development builds.'
      })
      return
    }

    autoUpdater.autoDownload = true
    autoUpdater.autoInstallOnAppQuit = true
    autoUpdater.logger = null

    autoUpdater.on('checking-for-update', () => this.patch({ status: 'checking', message: null }))
    autoUpdater.on('update-not-available', () =>
      this.patch({ status: 'up-to-date', checkedAt: Date.now(), version: null, percent: null })
    )
    autoUpdater.on('update-available', (info) =>
      this.patch({ status: 'downloading', version: info.version, percent: 0, checkedAt: Date.now() })
    )
    autoUpdater.on('download-progress', (p) => this.patch({ status: 'downloading', percent: p.percent }))
    autoUpdater.on('update-downloaded', (info) =>
      this.patch({ status: 'ready', version: info.version, percent: 100 })
    )
    autoUpdater.on('error', (err) => {
      // Keep a downloaded update usable even if a later check fails.
      if (this.current.status === 'ready') return
      this.patch({ status: 'error', message: describe(err), checkedAt: Date.now() })
    })
  }

  get state(): UpdateState {
    return this.current
  }

  /** Turns background checks on or off. Manual checks work either way. */
  setEnabled(enabled: boolean): void {
    if (!this.supported || enabled === this.enabled) return
    this.enabled = enabled
    autoUpdater.autoDownload = enabled
    this.clearTimer()
    if (enabled) {
      this.timer = setTimeout(() => this.loop(), FIRST_CHECK_MS)
    }
  }

  async check(): Promise<void> {
    if (!this.supported || this.current.status === 'checking' || this.current.status === 'downloading') return
    if (this.current.status === 'ready') return
    try {
      const result = await autoUpdater.checkForUpdates()
      // With background downloads off, a manual check still fetches the update it finds.
      if (result?.isUpdateAvailable && !autoUpdater.autoDownload) await autoUpdater.downloadUpdate()
    } catch (err) {
      this.patch({ status: 'error', message: describe(err), checkedAt: Date.now() })
    }
  }

  /** Restarts POEasy into the downloaded version. */
  install(): void {
    if (this.current.status !== 'ready') return
    this.prepareQuit()
    // Silent install of the per-user build, then start POEasy again.
    autoUpdater.quitAndInstall(true, true)
  }

  dispose(): void {
    this.clearTimer()
  }

  private loop(): void {
    void this.check()
    this.timer = setTimeout(() => this.loop(), CHECK_EVERY_MS)
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  private patch(p: Partial<UpdateState>): void {
    this.current = { ...this.current, ...p }
    this.emit('change', this.current)
  }
}

function describe(err: unknown): string {
  const text = err instanceof Error ? err.message : String(err)
  if (/ENOTFOUND|ECONNREFUSED|ETIMEDOUT|net::ERR_/i.test(text)) {
    return 'Could not reach the update server. Check your internet connection.'
  }
  if (/No published versions|404/i.test(text)) {
    return 'No version has been released on GitHub yet. POEasy will check again later.'
  }
  return `Update failed: ${text.split('\n')[0]}`
}
