// A stand-in for the game window, for testing panel prices without Path of Exile 2.
// Run: node_modules/electron/dist/electron.exe tools/mock-game
// Then start POEasy with POEASY_TARGET_CLASS=none POEASY_TARGET_TITLE="POEasy Mock Game"
// and POEASY_ASSUME_ACTIVE=1, since a window started from a script is not the active window.
const { app, BrowserWindow } = require('electron')
const { join } = require('node:path')

app.whenReady().then(() => {
  const win = new BrowserWindow({
    width: 1600,
    height: 900,
    useContentSize: true,
    title: 'POEasy Mock Game',
    backgroundColor: '#0d0b09',
    autoHideMenuBar: true
  })
  win.on('page-title-updated', (e) => e.preventDefault())
  // Like a fullscreen game, stay above other windows (POEasy's overlay still draws on top).
  win.setAlwaysOnTop(true)
  win.loadFile(join(__dirname, 'index.html'))
})
app.on('window-all-closed', () => app.quit())
