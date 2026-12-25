import { app, ipcMain } from 'electron'
import fs from 'fs/promises'
import path from 'path'

/**
 * Small things the app remembers between launches on this computer (not part of any project):
 * the last export settings, your own export presets, the interface size, recent projects…
 * One JSON file in the app's data folder. KAKA_SETTINGS_DIR moves it (automated tests use a fresh
 * folder each run, so a test never sees a person's settings and never changes them).
 */
const MAX_BYTES = 256 * 1024
const KEY_RE = /^[a-zA-Z][\w.-]{0,48}$/

/** Where the app keeps what belongs to this computer rather than to a project (settings, backups) */
export function dataDir(): string {
  return process.env['KAKA_SETTINGS_DIR'] || app.getPath('userData')
}

function settingsFile(): string {
  return path.join(dataDir(), 'settings.json')
}

let cache: Record<string, unknown> | null = null
let writing: Promise<void> = Promise.resolve()

export async function readSettings(): Promise<Record<string, unknown>> {
  if (cache) return cache
  try {
    const parsed: unknown = JSON.parse(await fs.readFile(settingsFile(), 'utf-8'))
    cache = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {}
  } catch {
    cache = {} // first run, or an unreadable file: start from the defaults
  }
  return cache
}

export async function writeSetting(key: string, value: unknown): Promise<void> {
  if (!KEY_RE.test(key)) throw new Error('Bad settings key.')
  const all = await readSettings()
  if (value === undefined || value === null) delete all[key]
  else all[key] = value
  const text = JSON.stringify(all, null, 2)
  if (text.length > MAX_BYTES) {
    delete all[key]
    throw new Error('Too much to remember in the settings file.')
  }
  // One write at a time, each to a temp file first, so a crash never leaves half a file
  writing = writing
    .catch(() => {})
    .then(async () => {
      const file = settingsFile()
      await fs.mkdir(path.dirname(file), { recursive: true })
      const tmp = `${file}.${process.pid}.tmp`
      await fs.writeFile(tmp, text, 'utf-8')
      await fs.rename(tmp, file)
    })
  await writing.catch(() => {})
}

export function registerSettingsHandlers(): void {
  ipcMain.handle('settings:get', () => readSettings())
  ipcMain.handle('settings:set', (_event, key: unknown, value: unknown) => writeSetting(String(key), value))
}

/* ---------- recent projects ---------- */

interface Recent {
  path: string
  at: number
}
const MAX_RECENT = 12

function recentList(all: Record<string, unknown>): Recent[] {
  const raw = all['recent']
  if (!Array.isArray(raw)) return []
  return raw.filter((r): r is Recent => !!r && typeof r === 'object' && typeof (r as Recent).path === 'string' && path.isAbsolute((r as Recent).path) && Number.isFinite((r as Recent).at))
}

/** A project was opened or saved: it goes to the top of the recent list */
export async function noteRecent(filePath: string): Promise<void> {
  try {
    const key = (p: string): string => (process.platform === 'win32' ? p.toLowerCase() : p)
    const list = recentList(await readSettings()).filter((r) => key(r.path) !== key(filePath))
    list.unshift({ path: filePath, at: Date.now() })
    await writeSetting('recent', list.slice(0, MAX_RECENT))
  } catch {
    /* the list is a convenience: never fail an open or a save over it */
  }
}

export function registerRecentHandlers(): void {
  /** The recent projects, newest first, each with whether its file is still there */
  ipcMain.handle('project:recent', async () => {
    const list = recentList(await readSettings())
    return Promise.all(
      list.map(async (r) => ({
        path: r.path,
        name: path.basename(r.path).replace(/\.kaka\.json$|\.json$/i, ''),
        folder: path.dirname(r.path),
        at: r.at,
        exists: await fs
          .stat(r.path)
          .then((st) => st.isFile())
          .catch(() => false)
      }))
    )
  })
  ipcMain.handle('project:forgetRecent', async (_event, filePath: unknown) => {
    const list = recentList(await readSettings()).filter((r) => r.path !== filePath)
    await writeSetting('recent', list)
  })
}
