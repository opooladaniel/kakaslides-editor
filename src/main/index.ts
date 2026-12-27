import { app, BrowserWindow, clipboard, dialog, ipcMain, Menu, protocol, shell } from 'electron'
import { isAbsolute, join } from 'path'
import { existsSync, statSync } from 'fs'
import { registerMediaProtocol, registerProjectHandlers } from './projectIo'
import { registerFfmpegHandlers } from './ffmpeg'
import { registerTranscribeHandlers } from './transcribe'
import { initCrashLog } from './crashLog'
import { registerLibraryHandlers } from './userLibrary'
import { registerRecentHandlers, registerSettingsHandlers } from './settings'
import { registerAppInfoHandlers } from './appInfo'
import { registerMediaToolHandlers } from './mediaTools'
import { currentTheme, registerThemeHandlers, themeArgument } from './theme'
import { themeWindowBg } from '../shared/theme'

// Errors and native crashes go to a log file on this computer (see crashLog.ts)
initCrashLog()

// Must run before app.whenReady().
// `corsEnabled` is required so images loaded with crossOrigin="anonymous" don't taint the
// canvas (which would make toBlob()/toDataURL() throw during export) and so fetch() works
// for audio decoding. `stream` + `supportFetchAPI` give <audio> range-request seeking.
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true
    }
  }
])

// Renderer reports whether the project has unsaved edits so closing the window can warn.
const dirtyWindows = new WeakMap<Electron.WebContents, boolean>()
/** Windows with an export running: shown on the taskbar, and asked about before closing */
const exportingWindows = new WeakMap<Electron.WebContents, boolean>()

function createWindow(): void {
  const mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    // A 1366×768 laptop at 125% scaling is only 614 high: the window must still fit on it
    minHeight: 600,
    backgroundColor: themeWindowBg(currentTheme()),
    // Window and taskbar icon. Found from this file (out/main), so it is the same picture in the
    // installed app, in `npm run dev` and when a test script starts the app.
    icon: join(__dirname, '../../resources/icon.png'),
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      additionalArguments: [themeArgument()],
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow.show()
  })

  mainWindow.on('close', (event) => {
    if (exportingWindows.get(mainWindow.webContents)) {
      const stop = dialog.showMessageBoxSync(mainWindow, {
        type: 'warning',
        buttons: ['Keep exporting', 'Stop and close'],
        defaultId: 0,
        cancelId: 0,
        title: 'Export in progress',
        message: 'A video is still exporting.',
        detail: 'If you close now, the export stops and its file is left unfinished.'
      })
      if (stop === 0) {
        event.preventDefault()
        return
      }
    }
    if (!dirtyWindows.get(mainWindow.webContents)) return
    const choice = dialog.showMessageBoxSync(mainWindow, {
      type: 'warning',
      buttons: ['Keep editing', 'Discard changes'],
      defaultId: 0,
      cancelId: 0,
      title: 'Unsaved changes',
      message: 'This project has unsaved changes.',
      detail: 'If you close now, those changes will be lost.'
    })
    if (choice === 0) event.preventDefault()
  })

  // Never let the renderer navigate away or spawn windows; open external links in the browser.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  mainWindow.webContents.on('will-navigate', (event, url) => {
    const dev = process.env['ELECTRON_RENDERER_URL']
    if (!dev || !url.startsWith(dev)) event.preventDefault()
  })

  // A project passed on the command line (or "Open with" / dragged onto the app) opens on start
  const startProject = projectArg(process.argv)
  if (startProject) {
    mainWindow.webContents.once('did-finish-load', () => {
      mainWindow.webContents.send('project:open-request', startProject)
    })
  }

  if (process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

/** The first argument that is an existing project file (.json), if any. */
function projectArg(argv: string[]): string | null {
  for (const a of argv.slice(1)) {
    if (/\.json$/i.test(a) && isAbsolute(a) && existsSync(a)) return a
  }
  return null
}

// The installed app runs as one window: opening a project while it is running sends it there
if (app.isPackaged && !app.requestSingleInstanceLock()) app.quit()
app.on('second-instance', (_event, argv) => {
  const win = BrowserWindow.getAllWindows()[0]
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.focus()
  const file = projectArg(argv)
  if (file) win.webContents.send('project:open-request', file)
})

ipcMain.handle('clipboard:writeText', async (_event, text: unknown) => {
  // A promise since Electron 44; awaiting also works on older versions
  await clipboard.writeText(String(text ?? '').slice(0, 1_000_000))
})

ipcMain.on('app:setDirty', (event, dirty: boolean) => {
  dirtyWindows.set(event.sender, Boolean(dirty))
})

/**
 * The renderer reports its export: progress goes on the taskbar button (so it can be watched from
 * another program), and the button flashes when the export ends while the window is in the background.
 */
ipcMain.on('app:exportState', (event, state: { active?: unknown; fraction?: unknown; ended?: unknown } | null) => {
  const active = Boolean(state?.active)
  exportingWindows.set(event.sender, active)
  const win = BrowserWindow.fromWebContents(event.sender)
  if (!win || win.isDestroyed()) return
  const f = typeof state?.fraction === 'number' && Number.isFinite(state.fraction) ? Math.max(0, Math.min(1, state.fraction)) : null
  // 2 = "busy, no percentage yet" on Windows; -1 removes the bar
  win.setProgressBar(active ? (f ?? 2) : -1)
  if (!active && state?.ended && !win.isFocused() && !process.env.KAKA_TEST_QUIET) {
    win.flashFrame(true)
    win.once('focus', () => !win.isDestroyed() && win.flashFrame(false))
  }
})

/** "Show in folder" for a file the app has just written */
ipcMain.on('app:showInFolder', (_event, target: unknown) => {
  if (typeof target !== 'string' || !isAbsolute(target) || target.length > 4096) return
  if (!existsSync(target)) return
  if (statSync(target).isDirectory()) void shell.openPath(target)
  else shell.showItemInFolder(target)
})

// Windows groups taskbar buttons and picks their icon by this id; it is the same id the installer
// gives the Start menu and desktop shortcuts, so a pinned shortcut and the running app are one button.
if (process.platform === 'win32') app.setAppUserModelId('com.kakaslides.editor')

app.whenReady().then(() => {
  // In the packaged app, drop the default menu: its hidden shortcuts (Ctrl+R reload, DevTools)
  // could reload the editor mid-export or skip the unsaved-changes prompt.
  if (app.isPackaged) Menu.setApplicationMenu(null)
  registerMediaProtocol()
  registerProjectHandlers()
  registerFfmpegHandlers()
  registerTranscribeHandlers()
  registerLibraryHandlers()
  registerSettingsHandlers()
  registerRecentHandlers()
  registerAppInfoHandlers()
  registerMediaToolHandlers()
  registerThemeHandlers()

  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
