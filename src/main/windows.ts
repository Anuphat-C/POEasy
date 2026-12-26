import { release } from 'node:os'
import { join } from 'node:path'
import { BrowserWindow, screen, shell } from 'electron'
import type { Rect } from '@shared/types'
import { PRICE_CHECK_WIDTH } from './panelPlace'

const preload = join(__dirname, '../preload/index.js')

function load(win: BrowserWindow, page: 'index' | 'overlay' | 'pricecheck'): void {
  const devUrl = process.env.ELECTRON_RENDERER_URL
  if (devUrl) void win.loadURL(`${devUrl}/${page}.html`)
  else void win.loadFile(join(__dirname, `../renderer/${page}.html`))
}

export function createMainWindow(iconPath: string): BrowserWindow {
  // Room for the Build page's gear and item side by side, but never bigger than the screen.
  const area = screen.getPrimaryDisplay().workAreaSize
  const win = new BrowserWindow({
    width: Math.min(1180, area.width - 40),
    height: Math.min(780, area.height - 40),
    minWidth: 520,
    minHeight: 480,
    show: false,
    title: 'POEasy',
    icon: iconPath,
    // POEasy lives in the system tray only.
    skipTaskbar: true,
    backgroundColor: '#172024',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#172024', symbolColor: '#9aa6a3', height: 40 },
    webPreferences: { preload, sandbox: true, contextIsolation: true }
  })
  win.setMenuBarVisibility(false)
  // Windows gives a window its taskbar button back each time it is shown again.
  for (const shown of ['show', 'restore'] as const) win.on(shown as 'show', () => win.setSkipTaskbar(true))
  // Without a taskbar button, a minimized window would be a stub in the corner of the desktop.
  win.on('minimize', () => win.hide())
  // Links open in the user's browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url)
    return { action: 'deny' }
  })
  load(win, 'index')
  return win
}

/**
 * A transparent, click-through window laid exactly over the game's picture.
 * It never takes focus, so the game keeps every key press and click.
 */
export function createOverlayWindow(): BrowserWindow {
  const win = new BrowserWindow({
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    webPreferences: { preload, sandbox: true, contextIsolation: true, backgroundThrottling: false }
  })
  win.setAlwaysOnTop(true, 'screen-saver')
  win.setIgnoreMouseEvents(true)
  win.setVisibleOnAllWorkspaces(true)
  // Keep the tags out of screen copies, POEasy's own included: otherwise the next read of a Ritual
  // grid sees a tag over the picture, loses the match and the tag blinks. Windows 10 2004 (build
  // 19041) and later leave the window out; older versions would copy it as black, so not there.
  if (process.platform === 'win32' && Number(release().split('.')[2] ?? 0) >= 19041) win.setContentProtection(true)
  load(win, 'overlay')
  return win
}

/** The price check panel: a focused, frameless window beside the item the player checked. */
export function createPriceCheckWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: PRICE_CHECK_WIDTH,
    height: 700,
    show: false,
    frame: false,
    resizable: false,
    skipTaskbar: true,
    backgroundColor: '#172024',
    // Drawn while hidden too, so it opens with the item already on it.
    webPreferences: { preload, sandbox: true, contextIsolation: true, backgroundThrottling: false }
  })
  win.setAlwaysOnTop(true, 'pop-up-menu')
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  load(win, 'pricecheck')
  return win
}

export function placeOverlay(win: BrowserWindow, bounds: Rect): void {
  const b = win.getBounds()
  if (b.x !== bounds.x || b.y !== bounds.y || b.width !== bounds.width || b.height !== bounds.height) {
    win.setBounds(bounds)
  }
}
