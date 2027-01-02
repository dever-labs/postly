import { app, BrowserWindow, Menu, nativeImage, ipcMain, dialog, screen } from 'electron'
import { join } from 'path'
import { pathToFileURL } from 'url'
import { platform } from 'process'
import { initDatabase, preloadSqlJs, flushPersist, quarantineUnreadableDatabase } from './database'
import { registerAllIpcHandlers, attachWindowEvents } from './ipc'
import { setUpdaterWindow, initUpdater, checkForUpdates, applyFeedUrl, getEnterpriseConfig } from './services/updater'
import { getGeneralSettings } from './ipc/settings-utils'
import { SECURE_WEB_PREFERENCES, lockDownWindow } from './security'
import { focusMainWindow, queueDeepLink, registerDeepLinkHandlers, registerProtocolClient } from './deep-links'
import { MIN_SIZE, readWindowState, rememberWindowState } from './services/window-state'
import { findDeepLinkInArgv } from './services/deep-link'

const userDataOverride = process.env['POSTLY_USER_DATA_DIR']
if (userDataOverride) {
  app.setPath('userData', userDataOverride)
}

// One Postly per user-data dir: a second launch (e.g. the OS handing us a
// postly:// link on Windows/Linux) forwards its argv here and exits.
const hasSingleInstanceLock = app.requestSingleInstanceLock()
let mainWindow: BrowserWindow | null = null
if (!hasSingleInstanceLock) {
  app.quit()
} else {
  registerProtocolClient()
  app.on('second-instance', (_event, argv) => {
    focusMainWindow()
    queueDeepLink(findDeepLinkInArgv(argv))
  })
  // macOS delivers links as events, possibly before 'ready'.
  app.on('open-url', (event, url) => {
    event.preventDefault()
    queueDeepLink(url)
  })
  queueDeepLink(findDeepLinkInArgv(process.argv))
}

function createWindow(): BrowserWindow {
  // Use ICO on Windows for proper multi-resolution title bar / taskbar icon
  const iconFile = platform === 'win32' ? 'icon.ico' : 'icon.png'
  const icon = nativeImage.createFromPath(join(__dirname, '../../resources', iconFile))

  const stateFile = join(app.getPath('userData'), 'window-state.json')
  const state = readWindowState(stateFile, [screen.getPrimaryDisplay(), ...screen.getAllDisplays()].map((d) => d.workArea))

  const win = new BrowserWindow({
    ...state.bounds,
    minWidth: MIN_SIZE.width,
    minHeight: MIN_SIZE.height,
    backgroundColor: '#030712',
    titleBarStyle: platform === 'darwin' ? 'hiddenInset' : 'hidden',
    icon,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'), // eng-disable PRELOAD_JS_CHECK
      ...SECURE_WEB_PREFERENCES,
      contextIsolation: true,
      sandbox: true,
      disableBlinkFeatures: 'Auxclick'
    }
  })

  if (state.maximized) win.maximize()
  rememberWindowState(win, stateFile)

  const appUrl = app.isPackaged
    ? pathToFileURL(join(__dirname, '../renderer/index.html')).href
    : (process.env['ELECTRON_RENDERER_URL'] ?? 'http://localhost:5173')
  lockDownWindow(win, appUrl)

  if (!app.isPackaged) {
    win.loadURL(appUrl)
    // Skip DevTools when running E2E tests — they create a second BrowserWindow
    // that interferes with Playwright's firstWindow() detection.
    if (!process.env['PLAYWRIGHT']) {
      win.webContents.openDevTools()
    }
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }

  return win
}

void preloadSqlJs().catch(() => {})

app.whenReady().then(async () => {
  if (!hasSingleInstanceLock) return
  // macOS needs the menu for quitting, hiding, and copy and paste in text fields
  Menu.setApplicationMenu(platform === 'darwin' ? Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'windowMenu' }]) : null)

  // Register a readiness gate BEFORE window creation so the renderer can call
  // waitForReady() as soon as it boots. The promise resolves once initDatabase()
  // completes, allowing data-loading IPC calls to proceed safely.
  let dbResolve!: () => void
  const dbReadyPromise = new Promise<void>((resolve) => { dbResolve = resolve })
  ipcMain.handle('postly:ready', () => dbReadyPromise.then(() => ({ data: true })))

  registerAllIpcHandlers()
  registerDeepLinkHandlers(() => (mainWindow && !mainWindow.isDestroyed() ? mainWindow : BrowserWindow.getAllWindows()[0] ?? null))
  const win = createWindow()
  mainWindow = win
  attachWindowEvents(win)

  // Cheap: lets dev-mode "check now" emit events. electron-updater itself is
  // loaded after startup (see below) so it stays off the critical path.
  setUpdaterWindow(win)

  // Initialise the database — the window is already open while this runs.
  try {
    await initDatabase()
  } catch (err) {
    const { response } = await dialog.showMessageBox(win, {
      type: 'error',
      title: 'Postly cannot open its database',
      message: 'The Postly database could not be read.',
      detail:
        `${err instanceof Error ? err.message : String(err)}\n\n` +
        'This usually means the OS keychain entry that protects it is unavailable or the file is damaged. ' +
        'Quit and retry once the keychain is unlocked, or start fresh — the old files are kept next to the new ones (postly.db.unreadable-*).',
      buttons: ['Quit', 'Start fresh'],
      defaultId: 0,
      cancelId: 0
    })
    if (response === 0) {
      app.exit(1)
      return
    }
    try {
      quarantineUnreadableDatabase()
      await initDatabase()
    } catch (retryErr) {
      dialog.showErrorBox('Postly cannot start', `Could not create a new database: ${retryErr instanceof Error ? retryErr.message : String(retryErr)}`)
      app.exit(1)
      return
    }
  }
  dbResolve()

  if (app.isPackaged) {
    // Update checks are a background concern: wait until the UI has rendered,
    // then yield a few seconds so they never compete with startup work.
    const startUpdateCheck = (): void => {
      setTimeout(() => {
        initUpdater(win)
        const generalSettings = getGeneralSettings()
        if (generalSettings.autoUpdate) {
          // Enterprise bundled config takes precedence over user setting.
          // Neither affects the default GitHub Releases channel used by normal builds.
          const enterprise = getEnterpriseConfig()
          const effectiveUrl = enterprise.updateUrl ?? generalSettings.updateFeedUrl
          applyFeedUrl(effectiveUrl)
          checkForUpdates()
        }
      }, 3000)
    }
    if (win.webContents.isLoading()) win.webContents.once('did-finish-load', startUpdateCheck)
    else startUpdateCheck()
  }
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      const w = createWindow()
      mainWindow = w
      attachWindowEvents(w)
    }
  })
})

app.on('before-quit', flushPersist)

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
