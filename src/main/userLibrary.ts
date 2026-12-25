import { app, BrowserWindow, dialog, ipcMain } from 'electron'
import fs from 'fs/promises'
import path from 'path'
import { createHash } from 'crypto'

/*
 * The user's library (their own templates, saved looks and brand kit) on disk: one JSON file in the
 * app's data folder. This side only moves bytes safely: it reads and writes the file (atomically),
 * keeps a damaged file aside instead of deleting it, and runs the Export / Import dialogs. What is
 * inside the file is checked in the renderer (utils/userLibrary.ts: normalizeLibrary), which treats
 * every value as untrusted, exactly like slides from a project file.
 */

const FILE_NAME = 'library.json'
const BACKUP_NAME = 'library.backup.json'
const LIBRARY_KIND = 'kakaslides-library'
const EXPORT_EXT = 'kakalib'
/** Far more than any real library (text only; pictures are referenced, not stored) */
const MAX_BYTES = 50 * 1024 * 1024
const MEDIA_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.bmp', '.mp4', '.webm', '.mov', '.m4v', '.mkv', '.mp3', '.wav', '.ogg', '.m4a', '.flac'])

/** Folder that holds the library. KAKA_LIBRARY_DIR is used by automated tests only, so they never touch the real one. */
function libraryDir(): string {
  const test = process.env['KAKA_LIBRARY_DIR']
  return test && path.isAbsolute(test) ? test : app.getPath('userData')
}
const libraryPath = (): string => path.join(libraryDir(), FILE_NAME)

const isPlainObject = (v: unknown): v is Record<string, unknown> => Boolean(v) && typeof v === 'object' && !Array.isArray(v)
const errText = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** Parses library JSON and checks it is a library at all (the details are checked in the renderer) */
function parseLibrary(text: string): Record<string, unknown> {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('it is not valid JSON')
  }
  if (!isPlainObject(data) || data.kind !== LIBRARY_KIND) throw new Error('it is not a Kakaslides library file')
  return data
}

/* ---------- pictures inside an exported library file ---------- */

const EMBED_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.bmp', '.mp3', '.wav', '.ogg', '.m4a', '.flac', '.mp4', '.m4v', '.mov', '.webm'])
const EMBED_FILE_MAX = 20 * 1024 * 1024
const EMBED_TOTAL_MAX = 30 * 1024 * 1024

/** Every text in `data` that is the full path of a media file */
function mediaPathsIn(data: unknown): string[] {
  const out = new Set<string>()
  const walk = (v: unknown): void => {
    if (typeof v === 'string') {
      if (v.length < 2048 && path.isAbsolute(v) && EMBED_EXT.has(path.extname(v).toLowerCase())) out.add(v)
    } else if (Array.isArray(v)) v.forEach(walk)
    else if (isPlainObject(v)) Object.values(v).forEach(walk)
  }
  walk(data)
  return [...out]
}

function replaceTexts(data: unknown, map: Map<string, string>): unknown {
  if (typeof data === 'string') return map.get(data) ?? data
  if (Array.isArray(data)) return data.map((x) => replaceTexts(x, map))
  if (isPlainObject(data)) return Object.fromEntries(Object.entries(data).map(([k, v]) => [k, replaceTexts(v, map)]))
  return data
}

/**
 * The library with its pictures (logo, backgrounds, portraits) packed into the file, so it works
 * on another computer. Files over 20 MB, or past 30 MB in all, stay outside (video, mostly).
 */
async function withEmbedded(data: Record<string, unknown>): Promise<{ data: Record<string, unknown>; embedded: number; left: number }> {
  const embedded: Record<string, { name: string; data: string }> = {}
  let total = 0
  let left = 0
  for (const p of mediaPathsIn(data)) {
    try {
      const st = await fs.stat(p)
      if (!st.isFile()) continue // missing on this computer too: nothing to pack
      if (st.size > EMBED_FILE_MAX || total + st.size > EMBED_TOTAL_MAX) {
        left++
        continue
      }
      embedded[p] = { name: path.basename(p), data: (await fs.readFile(p)).toString('base64') }
      total += st.size
    } catch {
      /* not there: it travels as a path, as before */
    }
  }
  const n = Object.keys(embedded).length
  return { data: n ? { ...data, embedded } : data, embedded: n, left }
}

/**
 * The other direction: files packed into an imported library are written to this computer (next
 * to the library, named by their content so the same picture is never stored twice) and the
 * library is pointed at them. A file that is already where the library says is used as it is.
 */
async function unpackEmbedded(data: Record<string, unknown>): Promise<Record<string, unknown>> {
  const packed = data.embedded
  if (!isPlainObject(packed)) return data
  const { embedded: _drop, ...rest } = data
  void _drop
  const dir = path.join(libraryDir(), 'library-media')
  const map = new Map<string, string>()
  let total = 0
  for (const [original, entry] of Object.entries(packed)) {
    if (!isPlainObject(entry) || typeof entry.data !== 'string' || typeof entry.name !== 'string') continue
    const ext = path.extname(entry.name).toLowerCase()
    if (!EMBED_EXT.has(ext) || entry.data.length > EMBED_FILE_MAX * 1.4) continue
    if (
      await fs
        .stat(original)
        .then((st) => st.isFile())
        .catch(() => false)
    )
      continue // same computer (or same paths): keep using the original
    const bytes = Buffer.from(entry.data, 'base64')
    total += bytes.length
    if (!bytes.length || bytes.length > EMBED_FILE_MAX || total > EMBED_TOTAL_MAX * 1.2) continue
    const stem = path.basename(entry.name, path.extname(entry.name)).replace(/[^\p{L}\p{N} ._-]+/gu, '_').slice(0, 60) || 'file'
    const dest = path.join(dir, `${stem}-${createHash('sha1').update(bytes).digest('hex').slice(0, 10)}${ext}`)
    try {
      await fs.mkdir(dir, { recursive: true })
      await fs.writeFile(dest, bytes, { flag: 'wx' }).catch((err: NodeJS.ErrnoException) => {
        if (err.code !== 'EEXIST') throw err // already unpacked once: the same content, the same name
      })
      map.set(original, dest)
    } catch {
      /* could not be written: it stays a path, and shows up as a missing file */
    }
  }
  return map.size ? (replaceTexts(rest, map) as Record<string, unknown>) : rest
}

/** Moves an unreadable library out of the way (never deletes it). Returns the new file name, or null if it could not be moved. */
async function setAside(file: string): Promise<string | null> {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-')
  const target = path.join(path.dirname(file), `library.damaged-${stamp}.json`)
  try {
    await fs.rename(file, target)
    return path.basename(target)
  } catch {
    return null
  }
}

// One write at a time, in the order they were asked for
let writeChain: Promise<unknown> = Promise.resolve()
// The file as it was when the app started is copied once before the first change of this session
let backedUp = false
// False when the existing file could neither be read nor moved aside: then it is never overwritten
let canSave = true

async function writeLibrary(data: Record<string, unknown>): Promise<void> {
  const file = libraryPath()
  const text = JSON.stringify(data, null, 2)
  if (Buffer.byteLength(text) > MAX_BYTES) throw new Error('Your library is too large to save (over 50 MB). Delete some templates and try again.')
  await fs.mkdir(path.dirname(file), { recursive: true })
  if (!backedUp) {
    backedUp = true
    await fs.copyFile(file, path.join(path.dirname(file), BACKUP_NAME)).catch(() => {
      /* nothing to back up yet */
    })
  }
  // Write next to the file, then swap: a crash mid-write can't leave half a library
  const tmp = `${file}.tmp`
  await fs.writeFile(tmp, text, 'utf-8')
  await fs.rename(tmp, file)
}

export interface LibraryLoadResult {
  /** The parsed file, or null when there is none yet (or it could not be used) */
  data: Record<string, unknown> | null
  /** Plain-words explanation when the file could not be used */
  problem?: string
  /** False when changes can't be saved this session (see `problem`) */
  canSave: boolean
}

export function registerLibraryHandlers(): void {
  ipcMain.handle('library:load', async (): Promise<LibraryLoadResult> => {
    const file = libraryPath()
    let text: string
    try {
      const stat = await fs.stat(file)
      if (stat.size > MAX_BYTES) throw new Error('it is larger than 50 MB')
      text = await fs.readFile(file, 'utf-8')
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') return { data: null, canSave: true }
      return unusable(file, errText(err))
    }
    try {
      return { data: parseLibrary(text), canSave: true }
    } catch (err) {
      return unusable(file, errText(err))
    }
  })

  /** The app starts with an empty library; the bad file is kept under another name */
  async function unusable(file: string, why: string): Promise<LibraryLoadResult> {
    const kept = await setAside(file)
    if (kept) {
      return {
        data: null,
        canSave: true,
        problem: `Your saved templates, looks and brand kit could not be read (${why}), so the app started with an empty library. The old file was kept as ${kept} in ${path.dirname(file)}.`
      }
    }
    canSave = false
    return {
      data: null,
      canSave: false,
      problem: `Your saved templates, looks and brand kit could not be read (${why}), and the file could not be moved aside. Nothing will be saved to the library until ${file} is fixed or removed.`
    }
  }

  ipcMain.handle('library:save', async (_event, data: unknown): Promise<boolean> => {
    if (!canSave) throw new Error('The library file on disk could not be read, so it is not being overwritten. Fix or remove it, then restart the app.')
    if (!isPlainObject(data) || data.kind !== LIBRARY_KIND || !Array.isArray(data.templates) || !Array.isArray(data.looks) || !isPlainObject(data.brand))
      throw new Error('Nothing to save.')
    const job = writeChain.then(() => writeLibrary(data))
    writeChain = job.catch(() => {})
    try {
      await job
    } catch (err) {
      throw new Error(`Could not save your library: ${errText(err)}. Check that the disk is not full and that ${libraryDir()} can be written to.`)
    }
    return true
  })

  ipcMain.handle('library:export', async (event, data: unknown): Promise<{ filePath: string; embedded: number; left: number } | null> => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return null
    if (!isPlainObject(data) || data.kind !== LIBRARY_KIND) throw new Error('Nothing to export.')
    const packed = await withEmbedded(data)
    const text = JSON.stringify(packed.data, null, 2)
    if (Buffer.byteLength(text) > MAX_BYTES) throw new Error('Your library is too large to export (over 50 MB).')
    let filePath = process.env['KAKA_LIBRARY_EXPORT_PATH'] // used by automated tests only
    if (!filePath) {
      const picked = await dialog.showSaveDialog(win, {
        title: 'Export your templates, looks and brand kit',
        defaultPath: `kakaslides-library.${EXPORT_EXT}`,
        filters: [{ name: 'Kakaslides library', extensions: [EXPORT_EXT] }]
      })
      if (picked.canceled || !picked.filePath) return null
      filePath = picked.filePath
    }
    if (!path.isAbsolute(filePath)) throw new Error('Choose a place on this computer to save the file.')
    if (path.extname(filePath).toLowerCase() !== `.${EXPORT_EXT}`) filePath += `.${EXPORT_EXT}`
    const tmp = `${filePath}.tmp`
    try {
      await fs.writeFile(tmp, text, 'utf-8')
      await fs.rename(tmp, filePath)
    } catch (err) {
      await fs.unlink(tmp).catch(() => {})
      throw new Error(`Could not write ${path.basename(filePath)}: ${errText(err)}. Choose another folder and try again.`)
    }
    return { filePath, embedded: packed.embedded, left: packed.left }
  })

  ipcMain.handle('library:import', async (event): Promise<{ filePath: string; data: Record<string, unknown> } | null> => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return null
    let filePath = process.env['KAKA_LIBRARY_IMPORT_PATH'] // used by automated tests only
    if (!filePath) {
      const picked = await dialog.showOpenDialog(win, {
        title: 'Import templates, looks and a brand kit',
        properties: ['openFile'],
        filters: [{ name: 'Kakaslides library', extensions: [EXPORT_EXT, 'json'] }]
      })
      if (picked.canceled || picked.filePaths.length === 0) return null
      filePath = picked.filePaths[0]
    }
    const name = path.basename(filePath)
    let text: string
    try {
      const stat = await fs.stat(filePath)
      if (!stat.isFile()) throw new Error('it is not a file')
      if (stat.size > MAX_BYTES) throw new Error('it is larger than 50 MB')
      text = await fs.readFile(filePath, 'utf-8')
    } catch (err) {
      throw new Error(`Could not read ${name}: ${errText(err)}.`)
    }
    try {
      return { filePath, data: await unpackEmbedded(parseLibrary(text)) }
    } catch (err) {
      throw new Error(`${name} could not be imported: ${errText(err)}. Pick a file made with Export in the Brand panel.`)
    }
  })

  /**
   * Copies the library file as it is now to a name that is never overwritten. Asked for when some
   * entries of a hand-edited file could not be used, before the cleaned-up library is written.
   */
  ipcMain.handle('library:keepCopy', async (): Promise<string | null> => {
    const file = libraryPath()
    const name = `library.before-cleanup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`
    try {
      await fs.copyFile(file, path.join(path.dirname(file), name))
      return name
    } catch {
      return null
    }
  })

  /** Which of these media files are not on disk any more (so the app can say which one to pick again) */
  ipcMain.handle('library:missingFiles', async (_event, paths: unknown): Promise<string[]> => {
    if (!Array.isArray(paths)) return []
    const missing: string[] = []
    for (const p of paths.slice(0, 5000)) {
      if (typeof p !== 'string' || !path.isAbsolute(p) || !MEDIA_EXT.has(path.extname(p).toLowerCase())) continue
      try {
        if (!(await fs.stat(p)).isFile()) missing.push(p)
      } catch {
        missing.push(p)
      }
    }
    return missing
  })
}
