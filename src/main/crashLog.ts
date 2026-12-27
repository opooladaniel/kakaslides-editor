import { app, BrowserWindow, crashReporter, dialog, ipcMain, shell } from 'electron'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { withoutHome } from '../shared/logScrub'

/*
 * The error log.
 *
 * When something breaks in normal use there is usually nobody watching a console. This keeps a
 * small file with every error, what the app was doing, and the last things the user did (which
 * button, which shortcut; never what they typed), so a problem can be reported and reproduced.
 * Nothing is sent anywhere: the file stays on this computer until the user chooses to share it.
 *
 *   <userData>/logs/kakaslides-errors.jsonl   one JSON object per line, newest last
 *   <userData>/logs/kakaslides-errors.old.jsonl   the previous file, once the first passes 512 KB
 *   Electron's crashDumps folder   native crash dumps (the window or the GPU process dying)
 */

const MAX_BYTES = 512 * 1024
const MAX_CRUMBS = 60
const crumbs: { t: string; what: string }[] = []
let started = false
let recentErrors = 0

function logDir(): string {
  return process.env['KAKA_LOG_DIR'] || path.join(app.getPath('userData'), 'logs')
}
export function logFilePath(): string {
  return path.join(logDir(), 'kakaslides-errors.jsonl')
}

/** Appends one entry. Never throws: logging must not be the thing that breaks. */
export function logProblem(kind: string, message: string, extra: Record<string, unknown> = {}): void {
  try {
    const file = logFilePath()
    fs.mkdirSync(path.dirname(file), { recursive: true })
    try {
      if (fs.statSync(file).size > MAX_BYTES) fs.renameSync(file, file.replace(/\.jsonl$/, '.old.jsonl'))
    } catch {
      /* no file yet */
    }
    const entry = {
      time: new Date().toISOString(),
      kind,
      message: String(message).slice(0, 4000),
      ...extra,
      app: app.getVersion(),
      electron: process.versions.electron,
      os: `${process.platform} ${process.getSystemVersion?.() ?? ''}`.trim(),
      lastActions: crumbs.slice(-40)
    }
    // Messages and stack traces carry file paths: the home folder goes in as "~", so the account name stays here
    fs.appendFileSync(file, withoutHome(JSON.stringify(entry), os.homedir()) + '\n')
  } catch {
    /* disk full, read-only profile…: nothing useful to do */
  }
}

/** Automated runs (tests, the chaos test) must never wait on a dialog */
function automated(): boolean {
  return ['KAKA_QUIET_CRASH', 'KAKA_EXPORT_PATH', 'KAKA_EXPORT_DIR', 'KAKA_QUEUE_DIR'].some((k) => process.env[k])
}

function clip(v: unknown, n: number): string {
  return String(v ?? '').slice(0, n)
}

/** Call once, before the app is ready. */
export function initCrashLog(): void {
  if (started) return
  started = true
  // Keep native crash dumps on this computer (never uploaded)
  try {
    crashReporter.start({ uploadToServer: false, productName: 'Kakaslides', submitURL: '' })
  } catch {
    /* already started (tests) */
  }

  process.on('uncaughtException', (err) => {
    logProblem('main-error', err?.message ?? String(err), { stack: clip(err?.stack, 6000) })
  })
  process.on('unhandledRejection', (reason) => {
    const err = reason as Error
    logProblem('main-rejection', err?.message ?? String(reason), { stack: clip(err?.stack, 6000) })
  })

  app.on('child-process-gone', (_e, details) => {
    if (details.reason === 'clean-exit') return
    logProblem('process-gone', `${details.type} process: ${details.reason}`, { exitCode: details.exitCode, name: details.name })
  })

  app.on('render-process-gone', (_e, contents, details) => {
    if (details.reason === 'clean-exit') return
    logProblem('window-crashed', details.reason, { exitCode: details.exitCode, dumps: app.getPath('crashDumps') })
    const win = BrowserWindow.fromWebContents(contents)
    if (!win || win.isDestroyed() || automated()) return
    void dialog
      .showMessageBox(win, {
        type: 'error',
        title: 'Kakaslides',
        message: 'The editor stopped unexpectedly.',
        detail:
          'Your work is saved automatically every few seconds. Reopen the editor and choose "Restore it" to carry on.\n\nA note about what happened was added to the error log.',
        buttons: ['Reopen the editor', 'Show the error log', 'Quit'],
        defaultId: 0,
        cancelId: 0
      })
      .then(({ response }) => {
        if (response === 2) return app.quit()
        if (response === 1) shell.showItemInFolder(logFilePath())
        if (!win.isDestroyed()) win.webContents.reload()
      })
  })

  app.on('browser-window-created', (_e, win) => {
    win.on('unresponsive', () => logProblem('window-frozen', 'The window stopped responding'))
    win.on('responsive', () => logProblem('window-recovered', 'The window is responding again'))
  })

  // What the user just did, sent as it happens so it survives the window dying
  ipcMain.on('log:crumbs', (_e, list: unknown) => {
    if (!Array.isArray(list)) return
    for (const what of list.slice(0, 50)) crumbs.push({ t: new Date().toISOString().slice(11, 23), what: clip(what, 160) })
    if (crumbs.length > MAX_CRUMBS) crumbs.splice(0, crumbs.length - MAX_CRUMBS)
  })

  // Errors caught in the window (script errors, failed promises, a React crash, a failed export)
  ipcMain.on('log:error', (_e, payload: { kind?: unknown; message?: unknown; stack?: unknown; where?: unknown } | undefined) => {
    // A broken loop must not fill the disk
    if (++recentErrors > 200) return
    setTimeout(() => recentErrors--, 60_000)
    logProblem(`window-${clip(payload?.kind, 30) || 'error'}`, clip(payload?.message, 4000), {
      stack: clip(payload?.stack, 6000) || undefined,
      where: clip(payload?.where, 300) || undefined
    })
  })

  // "Reload the editor" on the error screen (the page may not navigate by itself)
  ipcMain.on('app:reload', (e) => {
    crumbs.push({ t: new Date().toISOString().slice(11, 23), what: 'reload the editor' })
    e.sender.reload()
  })

  ipcMain.handle('log:show', () => {
    const file = logFilePath()
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true })
      if (!fs.existsSync(file)) fs.writeFileSync(file, '')
    } catch {
      /* fall through: showItemInFolder copes with a missing file */
    }
    shell.showItemInFolder(file)
    return file
  })

  ipcMain.handle('log:summary', () => {
    try {
      const lines = fs.readFileSync(logFilePath(), 'utf8').trim().split('\n').filter(Boolean)
      const last = lines.length ? (JSON.parse(lines[lines.length - 1]) as { time: string; kind: string; message: string }) : null
      return { path: logFilePath(), count: lines.length, last: last ? { time: last.time, kind: last.kind, message: last.message } : null }
    } catch {
      return { path: logFilePath(), count: 0, last: null }
    }
  })
}
