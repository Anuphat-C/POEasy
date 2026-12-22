import { join } from 'node:path'
import { BrowserWindow, shell } from 'electron'
import type { Rect } from '@shared/types'

const preload = join(__dirname, '../preload/index.js')

function load(win: BrowserWindow, page: 'index' | 'overlay'): void {
  const devUrl = process.env.ELECTRON_RENDERER_URL
  if (devUrl) void win.loadURL(`${devUrl}/${page}.html`)
  else void win.loadFile(join(__dirname, `../renderer/${page}.html`))
}

export function createMainWindow(iconPath: string): BrowserWindow {
  const win = new BrowserWindow({
    width: 920,
    height: 640,
    minWidth: 760,
    minHeight: 520,
    show: false,
    title: 'POEasy',
    icon: iconPath,
    backgroundColor: '#172024',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#172024', symbolColor: '#9aa6a3', height: 40 },
    webPreferences: { preload, sandbox: true, contextIsolation: true }
  })
  win.setMenuBarVisibility(false)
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
  load(win, 'overlay')
  return win
}

export function placeOverlay(win: BrowserWindow, bounds: Rect): void {
  const b = win.getBounds()
  if (b.x !== bounds.x || b.y !== bounds.y || b.width !== bounds.width || b.height !== bounds.height) {
    win.setBounds(bounds)
  }
}
