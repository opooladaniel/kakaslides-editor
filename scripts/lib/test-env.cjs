/*
 * Shared by the automated tests and tools that boot the real app. Require it first:
 *   const { onConsole } = require('./lib/test-env.cjs')
 *
 * 1. The test window may be behind other windows (someone is using the computer). Chromium
 *    stops drawing and ticking a covered window, which freezes preview playback: turn that off.
 * 2. KAKA_TEST_QUIET=1 keeps test windows off-screen and out of the taskbar, so a test run
 *    doesn't get in the way.
 * 3. onConsole() reads the window's console with either form of Electron's 'console-message'
 *    event (separate arguments before Electron 35, one event object after).
 */
const { app } = require('electron')
const fs = require('fs')
const os = require('os')
const path = require('path')

// 4. The app's own settings file (last export settings, start screen, recent projects) is a
//    fresh one for each run, so a test never reads or changes a person's settings. The start
//    screen is off in it unless the test asks for it (KAKA_KEEP_START=1).
if (!process.env.KAKA_SETTINGS_DIR) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kakaslides-test-settings-'))
  if (!process.env.KAKA_KEEP_START) fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ showStart: false }))
  process.env.KAKA_SETTINGS_DIR = dir
  process.on('exit', () => {
    try {
      fs.rmSync(dir, { recursive: true, force: true })
    } catch {
      /* in use: the system clears its temp folder */
    }
  })
}

app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')
app.commandLine.appendSwitch('disable-renderer-backgrounding')
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
app.commandLine.appendSwitch('disable-background-timer-throttling')

app.on('browser-window-created', (_e, win) => {
  try {
    win.webContents.setBackgroundThrottling(false)
  } catch {
    /* window already gone */
  }
  if (!process.env.KAKA_TEST_QUIET) return
  win.setSkipTaskbar(true)
  win.on('show', () => win.setPosition(-5000, 0))
  win.setPosition(-5000, 0)
})

const LEVELS = { verbose: 0, debug: 0, info: 1, log: 1, warning: 2, error: 3 }

/** fn(level 0..3, message, line, sourceFile) for every console line of the window */
function onConsole(webContents, fn) {
  // One declared argument: Electron warns when a listener asks for the old separate arguments
  webContents.on('console-message', (ev, ...old) => {
    if (ev && typeof ev.message === 'string') {
      const lv = typeof ev.level === 'number' ? ev.level : (LEVELS[ev.level] ?? 1)
      fn(lv, ev.message, ev.lineNumber, ev.sourceId)
    } else fn(old[0], old[1], old[2], old[3])
  })
}

module.exports = { onConsole }
