import { ipcMain, dialog, BrowserWindow, protocol } from 'electron'
import { createReadStream } from 'fs'
import { Readable } from 'stream'
import fs from 'fs/promises'
import path from 'path'
import { createHash } from 'crypto'
import { dataDir, noteRecent } from './settings'

/*
 * Project file versions:
 *   1  media stored as media:// URLs
 *   2  media stored as portable paths (relative to the project file when inside its folder)
 *   3  music is a list of clips (`musicClips`, each with its file in `src`) instead of one file in
 *      `audioPath` + `bgmStartSec`. Older files still open: their one file is handed to the editor
 *      as `audioMediaUrl`, which turns it into a single clip that sounds the same.
 */
export const PROJECT_VERSION = 3

export interface ProjectFileData {
  version: number
  fps: number
  /** Versions 1 and 2 only: the one music file */
  audioPath?: string | null
  /** Version 3: music clips; `src` is the file */
  musicClips?: unknown[]
  sfxEnabled?: boolean
  sfxVolume?: number
  bgmVolume?: number
  aspect?: string
  bgmStartSec?: number
  bgmFadeOut?: boolean
  voicePath?: string | null
  voiceVolume?: number
  voiceOffsetSec?: number
  duckMusic?: boolean
  duckAmount?: number
  captions?: unknown[]
  captionStyle?: unknown
  markers?: unknown[]
  layers?: unknown[]
  slides: unknown[]
}

const IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp']
const VIDEO_EXTS = ['mp4', 'webm', 'mov', 'm4v', 'mkv']
const AUDIO_EXTS = ['mp3', 'wav', 'ogg', 'm4a', 'flac']

const MEDIA_PREFIX = 'media://local?path='

/** Only these file types may be served through media:// (images + audio). */
const ALLOWED_MEDIA_EXT = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.avif',
  '.bmp',
  '.mp4',
  '.webm',
  '.mov',
  '.m4v',
  '.mkv',
  '.mp3',
  '.wav',
  '.ogg',
  '.m4a',
  '.flac'
])

/** Converts a local disk path into a renderer-safe media:// URL */
function toMediaUrl(filePath: string): string {
  // Same spelling as the renderer's pathToMediaUrl: Windows drive paths with backslashes
  const p = /^[A-Za-z]:[\\/]/.test(filePath) ? filePath.replace(/\//g, '\\') : filePath
  return `${MEDIA_PREFIX}${encodeURIComponent(p)}`
}

function fromMediaUrl(url: string): string | null {
  if (!url.startsWith(MEDIA_PREFIX)) return null
  try {
    return decodeURIComponent(url.slice(MEDIA_PREFIX.length))
  } catch {
    return null
  }
}

const MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.avif': 'image/avif',
  '.bmp': 'image/bmp',
  '.mp4': 'video/mp4',
  '.m4v': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.mkv': 'video/x-matroska',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.flac': 'audio/flac'
}

function streamBody(filePath: string, start?: number, end?: number): BodyInit {
  const node = createReadStream(filePath, start === undefined ? undefined : { start, end })
  return Readable.toWeb(node) as unknown as BodyInit
}

/**
 * Registers the custom media:// protocol so <canvas>, <audio> and <video> can load local files
 * without disabling webSecurity. Call inside app.whenReady().
 *
 * Serves byte ranges itself (206 + Content-Range + Accept-Ranges). Chromium refuses to seek
 * media whose server doesn't advertise ranges, which used to make the music restart from 0:00
 * whenever playback started mid-timeline, and froze background videos on one frame.
 */
/** Dialog titles that say what the picture is for */
const PICK_TITLES: Record<string, string> = {
  scene: 'Choose the picture or clip for this scene',
  character: 'Choose the character picture (a PNG with a see-through background works best)',
  logo: 'Choose your logo'
}

export function registerMediaProtocol(): void {
  protocol.handle('media', async (request) => {
    const url = new URL(request.url)
    const filePath = url.searchParams.get('path')
    if (!filePath) return new Response('Missing path', { status: 400 })

    const ext = path.extname(filePath).toLowerCase()
    if (!path.isAbsolute(filePath) || !ALLOWED_MEDIA_EXT.has(ext)) {
      return new Response('Forbidden', { status: 403 })
    }

    let size: number
    try {
      const stat = await fs.stat(filePath)
      if (!stat.isFile()) return new Response('Not found', { status: 404 })
      size = stat.size
    } catch {
      return new Response('Not found', { status: 404 })
    }

    const headers = new Headers({
      'Content-Type': MIME[ext] ?? 'application/octet-stream',
      'Accept-Ranges': 'bytes',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges',
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'Cache-Control': 'no-cache'
    })
    const isHead = request.method === 'HEAD'

    const range = request.headers.get('range')
    const m = range ? /^bytes=(\d*)-(\d*)$/.exec(range.trim()) : null
    if (m && (m[1] !== '' || m[2] !== '')) {
      let start: number
      let end: number
      if (m[1] === '') {
        // suffix range: last N bytes
        start = Math.max(0, size - Number(m[2]))
        end = size - 1
      } else {
        start = Number(m[1])
        end = m[2] === '' ? size - 1 : Math.min(Number(m[2]), size - 1)
      }
      if (size === 0 || start >= size || start > end) {
        headers.set('Content-Range', `bytes */${size}`)
        return new Response(null, { status: 416, headers })
      }
      headers.set('Content-Range', `bytes ${start}-${end}/${size}`)
      headers.set('Content-Length', String(end - start + 1))
      return new Response(isHead ? null : streamBody(filePath, start, end), { status: 206, headers })
    }

    headers.set('Content-Length', String(size))
    return new Response(isHead || size === 0 ? null : streamBody(filePath), { status: 200, headers })
  })
}

/** Path relative to the project folder when the file lives inside it, otherwise absolute. */
function portablePath(abs: string, projectDir: string): string {
  const rel = path.relative(projectDir, abs)
  const inside = rel && !rel.startsWith('..') && !path.isAbsolute(rel)
  return (inside ? rel : abs).replace(/\\/g, '/')
}

const MEDIA_KEYS = ['bgImageSrc', 'overlaySrc', 'sfxSrc'] as const

/** Applies `map` to the images inside a slide's character card and tier list (returns copies). */
function mapContentSrcs(slide: Record<string, unknown>, map: (src: string) => string): void {
  const profile = slide.profile
  if (profile && typeof profile === 'object') {
    const p = { ...(profile as Record<string, unknown>) }
    if (typeof p.portraitSrc === 'string' && p.portraitSrc) p.portraitSrc = map(p.portraitSrc)
    slide.profile = p
  }
  const tiers = slide.tiers
  if (tiers && typeof tiers === 'object') {
    const t = { ...(tiers as Record<string, unknown>) }
    const items = (list: unknown) =>
      Array.isArray(list)
        ? list.map((it) => {
            if (!it || typeof it !== 'object') return it
            const o = { ...(it as Record<string, unknown>) }
            if (typeof o.src === 'string' && o.src) o.src = map(o.src)
            return o
          })
        : list
    if (Array.isArray(t.rows))
      t.rows = t.rows.map((r) => (r && typeof r === 'object' ? { ...(r as Record<string, unknown>), items: items((r as Record<string, unknown>).items) } : r))
    t.unranked = items(t.unranked)
    slide.tiers = t
  }
}

/** Rewrites slide media URLs to portable paths (relative to the project file when possible). */
function slidesForDisk(slides: unknown[], projectDir: string): unknown[] {
  return slides.map((s) => {
    if (!s || typeof s !== 'object') return s
    const slide = { ...(s as Record<string, unknown>) }
    for (const key of MEDIA_KEYS) {
      const src = slide[key]
      if (typeof src !== 'string') continue
      const abs = fromMediaUrl(src)
      if (abs) slide[key] = portablePath(abs, projectDir)
    }
    mapContentSrcs(slide, (src) => {
      const abs = fromMediaUrl(src)
      return abs ? portablePath(abs, projectDir) : src
    })
    return slide
  })
}

/** Resolves slide media references from disk back into media URLs. */
function slidesFromDisk(slides: unknown[], projectDir: string): unknown[] {
  return slides.map((s) => {
    if (!s || typeof s !== 'object') return s
    const slide = { ...(s as Record<string, unknown>) }
    for (const key of MEDIA_KEYS) {
      const src = slide[key]
      if (typeof src === 'string' && src && !/^(media:|https?:|data:|blob:)/i.test(src)) {
        const abs = path.resolve(projectDir, src)
        slide[key] = toMediaUrl(abs)
      }
    }
    mapContentSrcs(slide, (src) =>
      /^(media:|https?:|data:|blob:)/i.test(src) ? src : toMediaUrl(path.resolve(projectDir, src))
    )
    return slide
  })
}

/** Overlay layers (and music clips) keep their file in `src`: same portable-path treatment as slide media */
function layersForDisk(layers: unknown, projectDir: string): unknown {
  if (!Array.isArray(layers)) return layers
  return layers.map((l) => {
    if (!l || typeof l !== 'object') return l
    const o = { ...(l as Record<string, unknown>) }
    const abs = typeof o.src === 'string' ? fromMediaUrl(o.src) : null
    if (abs) o.src = portablePath(abs, projectDir)
    return o
  })
}

function layersFromDisk(layers: unknown, projectDir: string): unknown {
  if (!Array.isArray(layers)) return layers
  return layers.map((l) => {
    if (!l || typeof l !== 'object') return l
    const o = { ...(l as Record<string, unknown>) }
    if (typeof o.src === 'string' && o.src && !/^(media:|https?:|data:|blob:)/i.test(o.src))
      o.src = toMediaUrl(path.resolve(projectDir, o.src))
    return o
  })
}

/** Music clips as written to the project file: each clip's file becomes a portable path */
export function musicClipsForDisk(clips: unknown, projectDir: string): unknown {
  return layersForDisk(clips, projectDir)
}

/** Music clips as read from the project file: each clip's path becomes a media:// URL again */
export function musicClipsFromDisk(clips: unknown, projectDir: string): unknown {
  return layersFromDisk(clips, projectDir)
}

async function exists(p: string): Promise<boolean> {
  try {
    await fs.access(p)
    return true
  } catch {
    return false
  }
}

/* ---------- backups of saved projects ---------- */

const MAX_BACKUPS = 20
const BACKUP_GAP_MS = 5 * 60 * 1000

/** The folder with the earlier versions of one project (by its place on disk, so two "story" projects never mix) */
export function backupDir(projectPath: string): string {
  const name = path.basename(projectPath).replace(/\.kaka\.json$|\.json$/i, '').replace(/[^\p{L}\p{N} ._-]+/gu, '_').slice(0, 60) || 'project'
  const id = createHash('sha1').update(path.resolve(projectPath).toLowerCase()).digest('hex').slice(0, 8)
  return path.join(dataDir(), 'backups', `${name}-${id}`)
}

async function listBackups(dir: string): Promise<{ file: string; mtimeMs: number }[]> {
  try {
    const names = (await fs.readdir(dir)).filter((n) => n.toLowerCase().endsWith('.json'))
    const out = await Promise.all(names.map(async (n) => ({ file: path.join(dir, n), mtimeMs: (await fs.stat(path.join(dir, n))).mtimeMs })))
    return out.sort((a, b) => b.mtimeMs - a.mtimeMs)
  } catch {
    return []
  }
}

/**
 * Before a save replaces a project file, the version on disk is copied aside: named by when that
 * version was saved, at most one every five minutes, the newest twenty kept. A save can then
 * always be taken back (File → Open an earlier version).
 */
async function keepBackup(targetPath: string): Promise<void> {
  try {
    const st = await fs.stat(targetPath).catch(() => null)
    if (!st?.isFile() || st.size === 0) return
    const dir = backupDir(targetPath)
    const have = await listBackups(dir)
    if (have[0] && Date.now() - have[0].mtimeMs < BACKUP_GAP_MS) return
    await fs.mkdir(dir, { recursive: true })
    const d = new Date(st.mtimeMs)
    const two = (n: number): string => String(n).padStart(2, '0')
    const stamp = `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}.${two(d.getMinutes())}.${two(d.getSeconds())}`
    await fs.copyFile(targetPath, path.join(dir, `${stamp}.kaka.json`))
    for (const old of (await listBackups(dir)).slice(MAX_BACKUPS)) await fs.rm(old.file, { force: true })
  } catch {
    /* a backup that cannot be written must never stop the save itself */
  }
}

/**
 * Reads a project file. `projectDir` is where its relative paths start from and `filePath` what
 * the editor will save to: for an earlier version from the backup folder both are the original
 * project's, not the backup's.
 */
async function readProjectFile(readFrom: string, filePath: string = readFrom): Promise<Record<string, unknown>> {
  const projectDir = path.dirname(filePath)

  let data: ProjectFileData
  try {
    data = JSON.parse(await fs.readFile(readFrom, 'utf-8')) as ProjectFileData
  } catch (err) {
    throw new Error(`Could not read project: ${err instanceof Error ? err.message : String(err)}`)
  }
  if (!data || typeof data !== 'object' || !Array.isArray(data.slides)) {
    throw new Error('This file is not a Kakaslides project (no slides array).')
  }

  // v1 stored media:// URLs directly; v2 stores portable paths. slidesFromDisk leaves media:// alone.
  const slides = slidesFromDisk(data.slides, projectDir)
  const layers = layersFromDisk(data.layers, projectDir)
  const musicClips = musicClipsFromDisk(data.musicClips, projectDir)

  // Resolve the audio path (relative to the project dir if not absolute) and report missing files.
  let audioPath = data.audioPath
  if (audioPath) audioPath = path.resolve(projectDir, audioPath) // also turns C:/x into C:\x on Windows

  let voicePath = typeof data.voicePath === 'string' && data.voicePath ? data.voicePath : null
  if (voicePath) voicePath = path.resolve(projectDir, voicePath)

  const missing: string[] = []
  if (audioPath && !(await exists(audioPath))) missing.push(audioPath)
  if (voicePath && !(await exists(voicePath))) missing.push(voicePath)
  for (const s of slides as Array<Record<string, unknown>>) {
    for (const key of MEDIA_KEYS) {
      const abs = typeof s?.[key] === 'string' ? fromMediaUrl(s[key] as string) : null
      if (abs && !(await exists(abs))) missing.push(abs)
    }
  }
  if (Array.isArray(layers))
    for (const l of layers as Array<Record<string, unknown>>) {
      const abs = typeof l?.src === 'string' ? fromMediaUrl(l.src) : null
      if (abs && !(await exists(abs))) missing.push(abs)
    }
  if (Array.isArray(musicClips))
    for (const c of musicClips as Array<Record<string, unknown>>) {
      const abs = typeof c?.src === 'string' ? fromMediaUrl(c.src) : null
      if (abs && !(await exists(abs))) missing.push(abs)
    }

  return {
    filePath,
    data: {
      ...data,
      slides,
      ...(layers !== undefined ? { layers: layers as unknown[] } : {}),
      ...(musicClips !== undefined ? { musicClips: musicClips as unknown[] } : {}),
      audioPath: audioPath ?? null,
      voicePath
    },
    audioMediaUrl: audioPath ? toMediaUrl(audioPath) : null,
    voiceMediaUrl: voicePath ? toMediaUrl(voicePath) : null,
    missingFiles: Array.from(new Set(missing))
  }
}

export function registerProjectHandlers(): void {
  ipcMain.handle(
    'project:save',
    async (
      event,
      { data, existingPath }: { data: ProjectFileData; existingPath?: string | null }
    ) => {
      const win = BrowserWindow.fromWebContents(event.sender)
      if (!win) return null

      // Only overwrite an existing .json project; anything else goes through the save dialog
      let targetPath =
        typeof existingPath === 'string' &&
        path.isAbsolute(existingPath) &&
        path.extname(existingPath).toLowerCase() === '.json'
          ? existingPath
          : null

      if (!targetPath) {
        const { canceled, filePath } = await dialog.showSaveDialog(win, {
          title: 'Save Kakaslides Project',
          defaultPath: 'project.kaka.json',
          filters: [{ name: 'Kakaslides Project', extensions: ['json'] }]
        })
        if (canceled || !filePath) return null
        targetPath = filePath
      }

      const projectDir = path.dirname(targetPath)
      if (!data || typeof data !== 'object' || !Array.isArray(data.slides))
        throw new Error('Nothing to save.')
      const payload: ProjectFileData = {
        ...data,
        version: PROJECT_VERSION,
        ...(data.audioPath ? { audioPath: portablePath(data.audioPath, projectDir) } : {}),
        ...(data.musicClips !== undefined ? { musicClips: musicClipsForDisk(data.musicClips, projectDir) as unknown[] } : {}),
        voicePath: typeof data.voicePath === 'string' && data.voicePath ? portablePath(data.voicePath, projectDir) : null,
        slides: slidesForDisk(data.slides, projectDir),
        ...(data.layers !== undefined ? { layers: layersForDisk(data.layers, projectDir) as unknown[] } : {})
      }

      // Write atomically so a crash mid-save can't corrupt an existing project.
      const tmpPath = `${targetPath}.tmp`
      await fs.writeFile(tmpPath, JSON.stringify(payload, null, 2), 'utf-8')
      await keepBackup(targetPath)
      await fs.rename(tmpPath, targetPath)
      void noteRecent(targetPath)
      return targetPath
    }
  )

  ipcMain.handle('project:load', async (event, requestedPath?: string | null) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return null

    let filePath: string
    if (typeof requestedPath === 'string' && requestedPath) {
      // A project file dropped onto the window
      if (!path.isAbsolute(requestedPath) || path.extname(requestedPath).toLowerCase() !== '.json')
        throw new Error('Only .json project files can be opened.')
      filePath = requestedPath
    } else {
      const { canceled, filePaths } = await dialog.showOpenDialog(win, {
        title: 'Open Kakaslides Project',
        properties: ['openFile'],
        filters: [{ name: 'Kakaslides Project', extensions: ['json'] }]
      })
      if (canceled || filePaths.length === 0) return null
      filePath = filePaths[0]
    }
    const loaded = await readProjectFile(filePath)
    void noteRecent(filePath)
    return loaded
  })

  /** "Open an earlier version": pick one of the copies kept before each save, opened in place of the project */
  ipcMain.handle('project:loadBackup', async (event, projectPath: unknown) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win || typeof projectPath !== 'string' || !path.isAbsolute(projectPath)) return null
    const dir = backupDir(projectPath)
    const have = await listBackups(dir)
    if (!have.length) return { none: true }
    let chosen: string | undefined
    if (process.env['KAKA_PICK_BACKUP'] === 'oldest') chosen = have[have.length - 1].file // used by automated tests only
    else {
      const res = await dialog.showOpenDialog(win, {
        title: 'Open an earlier version (named by when it was saved)',
        defaultPath: dir,
        properties: ['openFile'],
        filters: [{ name: 'Kakaslides Project', extensions: ['json'] }]
      })
      chosen = res.canceled ? undefined : res.filePaths[0]
    }
    if (!chosen) return null
    // Only files from this project's own backup folder are opened "as" the project
    if (path.resolve(path.dirname(chosen)).toLowerCase() !== path.resolve(dir).toLowerCase()) throw new Error('Choose one of the versions in the folder that opened.')
    const loaded = await readProjectFile(chosen, projectPath)
    return { ...loaded, backupName: path.basename(chosen).replace(/\.kaka\.json$/i, '') }
  })

  ipcMain.handle('media:pickImage', async (event, purpose?: unknown) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return null

    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: PICK_TITLES[String(purpose)] ?? 'Choose a picture or video clip',
      properties: ['openFile'],
      filters: [
        { name: 'Images & Video', extensions: [...IMAGE_EXTS, ...VIDEO_EXTS] },
        { name: 'Images', extensions: IMAGE_EXTS },
        { name: 'Video', extensions: VIDEO_EXTS }
      ]
    })
    if (canceled || filePaths.length === 0) return null

    const filePath = filePaths[0]
    return { filePath, mediaUrl: toMediaUrl(filePath) }
  })

  ipcMain.handle('media:pickImages', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return []

    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: 'Choose Images or Videos for a Slideshow',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Images & Video', extensions: [...IMAGE_EXTS, ...VIDEO_EXTS] }]
    })
    if (canceled) return []
    return filePaths.map((filePath) => ({ filePath, mediaUrl: toMediaUrl(filePath) }))
  })

  ipcMain.handle('captions:pick', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return null
    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: 'Import Captions',
      properties: ['openFile'],
      filters: [{ name: 'Subtitles', extensions: ['srt', 'vtt'] }]
    })
    if (canceled || filePaths.length === 0) return null
    const stat = await fs.stat(filePaths[0])
    if (stat.size > 20 * 1024 * 1024) throw new Error('That subtitle file is too large (over 20 MB).')
    return { filePath: filePaths[0], text: await fs.readFile(filePaths[0], 'utf-8') }
  })

  ipcMain.handle('captions:save', async (event, payload: { text: string; suggestedName?: string }) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win || typeof payload?.text !== 'string') return null
    const name = (payload.suggestedName || 'captions').replace(/[\\/:*?"<>|]+/g, '_')
    const { canceled, filePath } = await dialog.showSaveDialog(win, {
      title: 'Export Captions (.srt)',
      defaultPath: name.toLowerCase().endsWith('.srt') ? name : `${name}.srt`,
      filters: [{ name: 'SubRip subtitles', extensions: ['srt'] }]
    })
    if (canceled || !filePath) return null
    await fs.writeFile(filePath, payload.text, 'utf-8')
    return filePath
  })

  ipcMain.handle('media:pickAudio', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return null

    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: 'Select Audio Track',
      properties: ['openFile'],
      filters: [{ name: 'Audio', extensions: AUDIO_EXTS }]
    })
    if (canceled || filePaths.length === 0) return null

    const filePath = filePaths[0]
    return { filePath, mediaUrl: toMediaUrl(filePath) }
  })

  // Music: several songs at once (they become clips one after another)
  ipcMain.handle('media:pickAudios', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return []

    const { canceled, filePaths } = await dialog.showOpenDialog(win, {
      title: 'Add Music (pick one or more songs)',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Audio', extensions: AUDIO_EXTS }]
    })
    if (canceled) return []
    return filePaths.map((filePath) => ({ filePath, mediaUrl: toMediaUrl(filePath) }))
  })
}
