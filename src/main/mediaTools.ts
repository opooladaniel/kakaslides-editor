import { BrowserWindow, dialog, ipcMain } from 'electron'
import fs from 'fs/promises'
import path from 'path'

/**
 * Help with a project's pictures, clips and sounds as files on disk: which of them are missing,
 * finding them again after a folder moved, and copying them all next to the project.
 */
const MEDIA_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.bmp', '.mp4', '.m4v', '.mov', '.webm', '.mkv', '.mp3', '.wav', '.ogg', '.m4a', '.flac'])
const GROUPS: { name: string; extensions: string[] }[] = [
  { name: 'Pictures', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp'] },
  { name: 'Video', extensions: ['mp4', 'm4v', 'mov', 'webm', 'mkv'] },
  { name: 'Sound', extensions: ['mp3', 'wav', 'ogg', 'm4a', 'flac'] }
]
const MAX_PATHS = 5000

const isMediaPath = (p: unknown): p is string => typeof p === 'string' && p.length < 4096 && path.isAbsolute(p) && MEDIA_EXT.has(path.extname(p).toLowerCase())

async function isFile(p: string): Promise<boolean> {
  try {
    return (await fs.stat(p)).isFile()
  } catch {
    return false
  }
}

/** Every file under `dir` whose name is one of `wanted` (lower case), nearest folders first */
async function findByName(dir: string, wanted: Set<string>): Promise<Map<string, string>> {
  const found = new Map<string, string>()
  let seen = 0
  let level = [dir]
  for (let depth = 0; depth < 7 && level.length && found.size < wanted.size; depth++) {
    const next: string[] = []
    for (const d of level) {
      let entries: import('fs').Dirent[]
      try {
        entries = await fs.readdir(d, { withFileTypes: true })
      } catch {
        continue // a folder we may not read
      }
      for (const e of entries) {
        if (++seen > 60000) return found
        const full = path.join(d, e.name)
        if (e.isDirectory()) {
          if (!e.name.startsWith('.') && e.name !== 'node_modules') next.push(full)
        } else if (e.isFile()) {
          const key = e.name.toLowerCase()
          if (wanted.has(key) && !found.has(key)) found.set(key, full)
        }
      }
    }
    level = next
  }
  return found
}

/** A name that is free in `dir`: "song.mp3", then "song (2).mp3"… */
async function freeName(dir: string, name: string, taken: Set<string>): Promise<string> {
  const ext = path.extname(name)
  const stem = name.slice(0, name.length - ext.length)
  for (let n = 1; n < 1000; n++) {
    const candidate = n === 1 ? name : `${stem} (${n})${ext}`
    if (taken.has(candidate.toLowerCase())) continue
    if (!(await isFile(path.join(dir, candidate)))) return candidate
  }
  return `${stem}-${Date.now()}${ext}`
}

async function sameFile(a: string, b: string): Promise<boolean> {
  try {
    const [x, y] = await Promise.all([fs.stat(a), fs.stat(b)])
    return x.size === y.size && Math.abs(x.mtimeMs - y.mtimeMs) < 2000
  } catch {
    return false
  }
}

export function registerMediaToolHandlers(): void {
  /** Which of these files are there? */
  ipcMain.handle('media:check', async (_event, paths: unknown) => {
    const list = (Array.isArray(paths) ? paths : []).filter(isMediaPath).slice(0, MAX_PATHS)
    const out: Record<string, boolean> = {}
    await Promise.all(list.map(async (p) => void (out[p] = await isFile(p))))
    return out
  })

  /** "They are all in this folder now": pick a folder, find the files in it (and its sub-folders) by name */
  ipcMain.handle('media:findInFolder', async (event, names: unknown) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return null
    const wanted = new Set((Array.isArray(names) ? names : []).filter((n): n is string => typeof n === 'string' && n.length > 0 && n.length < 512).map((n) => n.toLowerCase()))
    if (!wanted.size) return null
    let dir = process.env['KAKA_FIND_DIR'] // used by automated tests only
    if (!dir) {
      const res = await dialog.showOpenDialog(win, { title: 'Choose the folder that has the missing files', properties: ['openDirectory'] })
      if (res.canceled || !res.filePaths[0]) return null
      dir = res.filePaths[0]
    }
    const found = await findByName(dir, wanted)
    return { dir, found: Object.fromEntries(found) }
  })

  /** Pick the file that replaces one missing file */
  ipcMain.handle('media:pickReplacement', async (event, name: unknown) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return null
    const wantedName = typeof name === 'string' ? name.slice(0, 200) : ''
    const testFile = process.env['KAKA_PICK_FILE'] // used by automated tests only
    if (testFile) return isMediaPath(testFile) && (await isFile(testFile)) ? testFile : null
    const ext = path.extname(wantedName).toLowerCase().slice(1)
    const group = GROUPS.find((g) => g.extensions.includes(ext))
    const res = await dialog.showOpenDialog(win, {
      title: wantedName ? `Find “${wantedName}”` : 'Find the file',
      properties: ['openFile'],
      filters: group ? [group, ...GROUPS.filter((g) => g !== group)] : GROUPS
    })
    const picked = res.canceled ? undefined : res.filePaths[0]
    return picked && isMediaPath(picked) ? picked : null
  })

  /**
   * "Collect files": copies every file the project uses into a "media" folder next to the project
   * file, so the project folder can be moved, backed up or handed to someone as one piece. Files
   * already inside the project's folder are left where they are.
   */
  ipcMain.handle('project:collect', async (_event, projectPath: unknown, paths: unknown) => {
    if (typeof projectPath !== 'string' || !path.isAbsolute(projectPath) || !/\.json$/i.test(projectPath) || !(await isFile(projectPath)))
      throw new Error('Save the project first: its files are collected next to it.')
    const projectDir = path.dirname(projectPath)
    const mediaDir = path.join(projectDir, 'media')
    const list = Array.from(new Set((Array.isArray(paths) ? paths : []).filter(isMediaPath))).slice(0, MAX_PATHS)
    const moved: Record<string, string> = {}
    const missing: string[] = []
    const taken = new Set<string>()
    let bytes = 0
    for (const src of list) {
      const rel = path.relative(projectDir, src)
      if (rel && !rel.startsWith('..') && !path.isAbsolute(rel)) continue // already in the project's folder
      if (!(await isFile(src))) {
        missing.push(src)
        continue
      }
      await fs.mkdir(mediaDir, { recursive: true })
      const base = path.basename(src)
      // The same file collected before (same name, size and date): use that copy again
      let dest = path.join(mediaDir, base)
      if (!(await sameFile(src, dest))) {
        dest = path.join(mediaDir, await freeName(mediaDir, base, taken))
        await fs.copyFile(src, dest)
        const st = await fs.stat(src)
        await fs.utimes(dest, st.atime, st.mtime).catch(() => {})
        bytes += st.size
      }
      taken.add(path.basename(dest).toLowerCase())
      moved[src] = dest
    }
    return { dir: mediaDir, moved, missing, bytes }
  })
}
