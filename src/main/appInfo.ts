import { app, ipcMain, net, shell } from 'electron'
import { readFileSync } from 'fs'
import path from 'path'
import { isNewerVersion } from '../shared/version'

/**
 * The About box and the update check.
 *
 * Updates: the app only looks when it has been given an address to look at: "kakaslides.updateFeed"
 * in package.json, an https address of a small JSON file such as
 *   { "version": "2.14.0", "url": "https://example.com/kakaslides/download", "notes": "What is new, in a line" }
 * Without it nothing is contacted. Nothing is downloaded or installed by the app itself: it tells
 * the person a newer version exists and opens the download page in their browser.
 */
function updateFeed(): string | null {
  const test = process.env['KAKA_UPDATE_FEED'] // used by automated tests only (a local address)
  if (test) return test
  try {
    const pkg = JSON.parse(readFileSync(path.join(app.getAppPath(), 'package.json'), 'utf-8')) as { kakaslides?: { updateFeed?: unknown } }
    const url = pkg.kakaslides?.updateFeed
    return typeof url === 'string' && /^https:\/\//i.test(url) ? url : null
  } catch {
    return null
  }
}

export interface UpdateAnswer {
  /** False when this build has no address to check */
  configured: boolean
  current: string
  latest?: string
  newer?: boolean
  /** The page to get it from */
  url?: string
  notes?: string
  error?: string
}

async function checkUpdate(): Promise<UpdateAnswer> {
  const current = app.getVersion()
  const feed = updateFeed()
  if (!feed) return { configured: false, current }
  try {
    const res = await net.fetch(feed, { signal: AbortSignal.timeout(8000), cache: 'no-store' })
    if (!res.ok) return { configured: true, current, error: `The update address answered ${res.status}.` }
    const text = await res.text()
    if (text.length > 20000) return { configured: true, current, error: 'The update address did not answer with a version.' }
    const data = JSON.parse(text) as { version?: unknown; url?: unknown; notes?: unknown }
    const latest = typeof data.version === 'string' ? data.version.trim().slice(0, 40) : ''
    if (!latest) return { configured: true, current, error: 'The update address did not answer with a version.' }
    return {
      configured: true,
      current,
      latest,
      newer: isNewerVersion(latest, current),
      url: typeof data.url === 'string' && /^https:\/\//i.test(data.url) ? data.url.slice(0, 500) : undefined,
      notes: typeof data.notes === 'string' ? data.notes.slice(0, 300) : undefined
    }
  } catch (err) {
    return { configured: true, current, error: `Could not reach the update address (${err instanceof Error ? err.message : String(err)}).` }
  }
}

export function registerAppInfoHandlers(): void {
  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    platform: process.platform,
    updates: updateFeed() !== null
  }))
  ipcMain.handle('app:checkUpdate', () => checkUpdate())
  /** Opens a web page in the person's browser (https only) */
  ipcMain.on('app:openExternal', (_event, url: unknown) => {
    if (typeof url === 'string' && /^https:\/\/[^\s]+$/i.test(url) && url.length < 600) void shell.openExternal(url)
  })
}
