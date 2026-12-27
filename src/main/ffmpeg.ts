import { ipcMain, dialog, BrowserWindow, WebContents, powerSaveBlocker } from 'electron'
import { spawn, ChildProcessWithoutNullStreams } from 'child_process'
import fs from 'fs/promises'
import { createWriteStream } from 'fs'
import { finished } from 'stream/promises'
import path from 'path'
import { registerVideoFrameHandlers } from './videoFrames'
import os from 'os'
import ffmpegPath from 'ffmpeg-static'
import { VoiceMeter } from './voiceMeter'
import { FrameRepeater, movArgs } from './repeatPackets'
import { ENCODER_LABELS, HwEncoder, forgetHwEncoder, videoCodecArgs, workingHwEncoders } from './encoders'
import { MUSIC_RATE, MusicMeter } from './musicMeter'
import { estimateExportBytes, formatBytes } from '../shared/exportEstimate'
import { HOLD_CRF, splitHold } from '../shared/holds'
import { StillInserter, frameTimes } from './stillPictures'

/*
 * Streaming export.
 *
 * The renderer draws every frame on a canvas and sends raw RGBA pixels here; we pipe them
 * straight into FFmpeg's stdin. Frames that look identical (a static card held for 2 seconds)
 * cross IPC once and are written `repeat` times, and frames with a `key` are cached so a
 * flash sequence that alternates the same two cards only sends each look once.
 */

export interface ExportBeginRequest {
  fps: number
  width: number
  height: number
  /** x264 quality: lower = better. */
  crf: number
  preset: 'veryfast' | 'fast' | 'medium' | 'slow'
  totalFrames: number
  /** Pre-mixed music + SFX as a 16-bit WAV (small mixes only; prefer audioId) */
  mixedWavBytes?: Uint8Array
  /** Id from audio:begin after the WAV was uploaded with audio:append */
  audioId?: string
  /** Suggested file name for the save dialog */
  suggestedName?: string
  /** 'mp4' (default), 'mov' (ProRes 4444 + alpha), 'webm' (VP9 + alpha) or a looping 'gif' (no audio) */
  format?: 'mp4' | 'gif' | 'mov' | 'webm'
  /** GIF: 15 fps and 128 colours for a much smaller file */
  gifOptimize?: boolean
  /** "Each slide as its own file": a folder picked with export:pickFolder, and the file name (no extension) */
  targetDir?: string
  targetName?: string
  /** How frames arrive: RGBA (default) or yuv420p already converted on the GPU (MP4 only) */
  inputFormat?: 'rgba' | 'yuv420p'
  /** MP4: 'auto' uses a hardware encoder when this computer has a working one; 'software' always uses x264 */
  encoder?: 'auto' | 'software'
  /** Re-run the export that just failed on a hardware encoder, with x264, to the same file */
  retrySoftware?: boolean
  /** The audio mix is still being made: encode the picture now, add the audio in video:finish */
  audioLater?: boolean
  /**
   * Much of the video stands still (MP4): encode each held picture a few times instead of once per
   * frame (see shared/holds.ts). `real` = frames that get encoded, `keys` = which of them start a
   * new key frame.
   */
  holds?: { real: number; keys: number[] }
}

export interface ExportFrameChunk {
  /** Raw RGBA pixels (width*height*4 bytes). Omit to reuse a cached frame by key. */
  data?: Uint8Array
  key?: string
  repeat: number
  /** Cached frames the renderer no longer needs (it tracks the cache budget itself) */
  drop?: string[]
}

const PRESETS = new Set(['veryfast', 'fast', 'medium', 'slow'])

/** Folders the user picked for per-slide exports; the renderer may only write files directly inside these */
const approvedDirs = new Set<string>()

/** A safe file path inside an approved folder, or null */
function approvedTarget(dir: unknown, name: unknown, ext: string): string | null {
  if (typeof dir !== 'string' || typeof name !== 'string') return null
  const resolved = path.resolve(dir)
  if (!approvedDirs.has(resolved)) return null
  const clean = name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, '_').replace(/^\.+/, '').trim().slice(0, 120) || 'slide'
  return path.join(resolved, `${clean}.${ext}`)
}
const FORMATS = {
  mp4: { ext: 'mp4', name: 'MP4 Video' },
  mov: { ext: 'mov', name: 'QuickTime ProRes 4444 (with transparency)' },
  webm: { ext: 'webm', name: 'WebM VP9 (with transparency)' },
  gif: { ext: 'gif', name: 'Animated GIF' }
} as const
const CACHE_BUDGET_BYTES = 512 * 1024 * 1024
/** Files audio:decodeWindow will read */
const DECODABLE_EXT = new Set(['.mp3', '.wav', '.ogg', '.m4a', '.flac', '.aac', '.opus', '.mp4', '.m4v', '.mov', '.webm', '.mkv'])

interface Session {
  owner: WebContents
  proc: ChildProcessWithoutNullStreams
  tempDir: string
  tempOutPath: string
  filePath: string
  frameBytes: number
  fps: number
  framesWritten: number
  cache: Map<string, Buffer>
  cacheBytes: number
  stderr: string
  exited: Promise<number | null>
  exitCode: number | null | undefined
  cancelled: boolean
  /** Removes the listeners attached to the owner window */
  detach?: () => void
  /** Frame batches are written strictly in the order they arrive, even when several are in flight */
  chain: Promise<unknown>
  encoder: HwEncoder | 'libx264' | 'other'
  /** Held pictures: adds the still ones to the encoder's stream and writes it to tempOutPath */
  holds?: { stills: StillInserter; saved: Promise<void> }
  format: keyof typeof FORMATS
  /** The picture is encoded alone; video:finish muxes the audio in */
  audioLater: boolean
  /** .mov: each picture is encoded once and its frame repeated by a second FFmpeg (see repeatPackets.ts) */
  repeat?: { frames: FrameRepeater; mux: ChildProcessWithoutNullStreams; saved: Promise<void> }
  /** Keeps the computer awake while the export runs (powerSaveBlocker id) */
  awake?: number
}

let session: Session | null = null
/** The file an export was going to when its hardware encoder failed, for a software retry */
let failedHw: { owner: WebContents; filePath: string } | null = null

/** Pre-mixed audio uploaded in chunks before an export starts (one IPC message would be too big). */
interface AudioUpload {
  owner: WebContents
  dir: string
  path: string
}
const audioUploads = new Map<string, AudioUpload>()
const AUDIO_CHUNK_MAX = 64 * 1024 * 1024

function ffmpegBinary(): string {
  if (!ffmpegPath) throw new Error('FFmpeg binary was not found (ffmpeg-static failed to install).')
  // In packaged builds the binary lives in app.asar.unpacked
  return ffmpegPath.replace('app.asar', 'app.asar.unpacked')
}

async function cleanup(s: Session): Promise<void> {
  if (session === s) session = null
  if (s.awake !== undefined) {
    if (powerSaveBlocker.isStarted(s.awake)) powerSaveBlocker.stop(s.awake)
    s.awake = undefined
    // Back to normal: a hidden window may slow its timers down again
    if (!s.owner.isDestroyed()) s.owner.setBackgroundThrottling(true)
  }
  s.detach?.()
  s.detach = undefined
  s.cache.clear()
  await fs.rm(s.tempDir, { recursive: true, force: true }).catch(() => {})
}

/** Stops FFmpeg and deletes the temp files of a session that will never be finished. */
async function abortSession(s: Session): Promise<void> {
  s.cancelled = true
  s.proc.kill('SIGKILL')
  s.repeat?.mux.kill('SIGKILL')
  await Promise.race([s.exited, new Promise((r) => setTimeout(r, 3000))])
  await cleanup(s)
}

/** Hands an uploaded file over to another feature (e.g. transcription). The caller deletes `dir`. */
export function takeAudioUpload(id: string, owner: WebContents): { path: string; dir: string } | null {
  const up = audioUploads.get(String(id))
  if (!up || up.owner !== owner) return null
  audioUploads.delete(String(id))
  return { path: up.path, dir: up.dir }
}

async function dropAudioUploads(owner?: WebContents): Promise<void> {
  for (const [id, up] of audioUploads) {
    if (owner && up.owner !== owner) continue
    audioUploads.delete(id)
    await fs.rm(up.dir, { recursive: true, force: true }).catch(() => {})
  }
}

const DISK_FULL_RE = /No space left on device|ENOSPC|not enough space on the disk/i

/** FFmpeg's own words for a full disk, turned into something a person can act on */
function diskFullError(where: string): Error {
  return new Error(`The disk is full: there was not enough room in ${where} to finish the file. Free some space or export to another drive.`)
}

/**
 * Where an export is built: a folder next to the file it will become. The finished file is then
 * moved into place in one step, so nothing is written twice and a big export needs its size once,
 * on the drive the user picked (not on the system drive). Falls back to the system's temp folder
 * when the destination folder cannot hold a sub-folder.
 */
const WORK_PREFIX = '.kakaslides-exporting-'
async function makeWorkDir(filePath: string): Promise<string> {
  const dir = path.dirname(filePath)
  try {
    // Left behind by a crash or a power cut: clear what is older than half a day
    for (const name of await fs.readdir(dir)) {
      if (!name.startsWith(WORK_PREFIX)) continue
      const st = await fs.stat(path.join(dir, name)).catch(() => null)
      if (st?.isDirectory() && Date.now() - st.mtimeMs > 12 * 3600 * 1000) await fs.rm(path.join(dir, name), { recursive: true, force: true }).catch(() => {})
    }
    return await fs.mkdtemp(path.join(dir, WORK_PREFIX))
  } catch {
    return fs.mkdtemp(path.join(os.tmpdir(), 'kakaslides-'))
  }
}

/**
 * Refuses an export that clearly cannot fit. The size is an estimate on the large side, so only a
 * big shortfall stops the export (ProRes is predictable: there the estimate itself is the limit).
 */
async function checkFreeSpace(dir: string, need: number, exact: boolean): Promise<void> {
  let free: number
  try {
    const st = await fs.statfs(dir)
    free = Number(st.bavail) * Number(st.bsize)
  } catch {
    return // cannot tell (network share, old system): let the export try
  }
  if (!(free >= 0) || free >= need * (exact ? 1 : 0.3)) return
  throw new Error(
    `Not enough free space in ${dir}: this export can take up to about ${formatBytes(need)} and ${formatBytes(free)} is free. Free some space, or export to another drive or at a smaller size.`
  )
}

/** Puts the finished file where the user asked, replacing an older one of the same name */
async function moveIntoPlace(from: string, to: string): Promise<void> {
  try {
    await fs.rename(from, to)
  } catch {
    try {
      await fs.copyFile(from, to)
    } catch (err) {
      const code = (err as NodeJS.ErrnoException)?.code
      if (code === 'EBUSY' || code === 'EPERM' || code === 'EACCES')
        throw new Error(`Could not write ${path.basename(to)}: it is open in another program, or the folder does not allow writing. Close the file and export again.`)
      if (code === 'ENOSPC') throw diskFullError(path.dirname(to))
      throw err
    }
  }
}

function ffmpegFailure(s: Session): Error {
  if (DISK_FULL_RE.test(s.stderr)) return diskFullError(path.dirname(s.filePath))
  const msg = `FFmpeg stopped unexpectedly (exit ${s.exitCode}):\n${s.stderr.trim().slice(-1500)}`
  if (s.encoder !== 'libx264' && s.encoder !== 'other' && !s.cancelled) {
    // A hardware encoder gave up (driver problem, too many sessions...). Don't use it again this
    // session, and let the renderer redo the export with x264 to the same file.
    forgetHwEncoder(s.encoder)
    failedHw = { owner: s.owner, filePath: s.filePath }
    return new Error(`HW_ENCODER_FAILED ${s.encoder}: ${msg}`)
  }
  return new Error(msg)
}

/** The held pictures did not work out: the window exports again the ordinary way, to the same file */
function holdsFailure(s: Session, err: unknown): Error {
  if (s.cancelled) return new Error('EXPORT_CANCELLED')
  if ((err as NodeJS.ErrnoException)?.code === 'ENOSPC') return diskFullError(path.dirname(s.filePath))
  failedHw = { owner: s.owner, filePath: s.filePath }
  return new Error(`HOLDS_FAILED: ${err instanceof Error ? err.message : String(err)}`)
}

function writeChunk(s: Session, buf: Buffer): Promise<void> {
  return new Promise((resolve, reject) => {
    if (s.cancelled) return reject(new Error('EXPORT_CANCELLED'))
    if (s.exitCode !== undefined) return reject(ffmpegFailure(s))
    const ok = s.proc.stdin.write(buf, (err) => {
      if (err && !ok) reject(s.cancelled ? new Error('EXPORT_CANCELLED') : ffmpegFailure(s))
    })
    if (ok) resolve()
    else {
      const onDrain = () => {
        s.proc.stdin.off('close', onClose)
        resolve()
      }
      const onClose = () => {
        s.proc.stdin.off('drain', onDrain)
        reject(s.cancelled ? new Error('EXPORT_CANCELLED') : ffmpegFailure(s))
      }
      s.proc.stdin.once('drain', onDrain)
      s.proc.stdin.once('close', onClose)
    }
  })
}

/** Runs a short FFmpeg job (muxing) for a session; cancelling the export kills it */
function runFfmpeg(s: Session, args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegBinary(), ['-y', '-hide_banner', '-loglevel', 'error', ...args], { windowsHide: true })
    let err = ''
    proc.stderr.on('data', (d: Buffer) => (err = (err + d.toString()).slice(-3000)))
    const onCancel = setInterval(() => {
      if (s.cancelled) proc.kill('SIGKILL')
    }, 200)
    proc.on('error', (e) => {
      clearInterval(onCancel)
      reject(e)
    })
    proc.on('close', (code) => {
      clearInterval(onCancel)
      if (s.cancelled) reject(new Error('EXPORT_CANCELLED'))
      else if (code === 0) resolve()
      else if (DISK_FULL_RE.test(err)) reject(diskFullError(path.dirname(s.filePath)))
      else reject(new Error(`FFmpeg could not add the audio (exit ${code}):\n${err.trim()}`))
    })
  })
}

/** How FFmpeg reads the encoded picture back for the finished file */
function pictureInput(s: Session): string[] {
  return s.holds ? ['-f', 'h264', '-framerate', String(s.fps), '-i', s.tempOutPath] : ['-i', s.tempOutPath]
}
function pictureClock(s: Session): string[] {
  return s.holds ? frameTimes(s.fps) : []
}

/** Adds the mixed audio to the encoded picture without re-encoding the picture */
function muxAudio(s: Session, wavPath: string, out: string): Promise<void> {
  const audio =
    s.format === 'mov'
      ? ['-c:a', 'pcm_s16le']
      : s.format === 'webm'
        ? ['-c:a', 'libopus', '-b:a', '160k']
        : ['-c:a', 'aac', '-b:a', '192k']
  return runFfmpeg(s, [
    ...pictureInput(s),
    '-i', wavPath,
    '-map', '0:v:0', '-map', '1:a:0',
    '-c:v', 'copy', ...pictureClock(s), ...audio, '-ar', '48000',
    ...(s.format === 'webm' ? [] : ['-movflags', '+faststart']),
    out
  ])
}

/** Whether FFmpeg says the file it reads has one channel */
/**
 * How many channels the first sound stream of the input has, read from what FFmpeg prints about it.
 * FFmpeg names the layout when the file states one ("mono", "stereo") and only counts otherwise
 * ("1 channels", "2 channels": a plain WAV, depending on the build).
 */
export function inputChannels(info: string): 'mono' | 'stereo' | 'other' {
  const m = /Stream #0:\d[^\n]*Audio:[^\n]*\b(mono|stereo|[12] channels?)\b/.exec(info.split('Output #0')[0])
  if (!m) return 'other'
  return m[1] === 'mono' || m[1].startsWith('1') ? 'mono' : 'stereo'
}

export function isMono(info: string): boolean {
  return inputChannels(info) === 'mono'
}

/**
 * Part of a sound file as interleaved stereo 32-bit float samples.
 *
 * A one-channel file comes out at the level it has in the file. FFmpeg alone would put it on both
 * sides 3 dB down, while a player (and decoding the whole file in the window, which is what a longer
 * export does) gives each side the full level: a short export would be quieter than a long one.
 */
export function decodeAudioWindow(filePath: string, startSec: number, durSec: number, sampleRate: number): Promise<Uint8Array> {
  const from = Math.max(0, startSec || 0)
  const rate = Math.round(sampleRate)
  if (!(durSec > 0 && durSec <= 600) || !(rate >= 8000 && rate <= 192000)) return Promise.reject(new Error('Bad audio window.'))
  return new Promise<Uint8Array>((resolve, reject) => {
    const proc = spawn(ffmpegBinary(), ['-hide_banner', '-nostats', '-ss', String(from), '-t', String(durSec), '-i', filePath, '-vn', '-f', 'f32le', '-ac', '2', '-ar', String(rate), 'pipe:1'], { windowsHide: true })
    const parts: Buffer[] = []
    let err = ''
    let info = ''
    proc.stdout.on('data', (d: Buffer) => parts.push(d))
    proc.stderr.on('data', (d: Buffer) => {
      if (info.length < 20000) info += d.toString()
      err = (err + d.toString()).slice(-2000)
    })
    proc.on('error', reject)
    proc.on('close', (code) => {
      if (code !== 0) return reject(new Error(err.trim().split('\n').pop() || `FFmpeg exit ${code}`))
      const all = Buffer.concat(parts)
      const whole = new Float32Array(Uint8Array.from(all).buffer, 0, Math.floor(all.byteLength / 8) * 2)
      if (isMono(info)) for (let i = 0; i < whole.length; i++) whole[i] *= Math.SQRT2
      resolve(new Uint8Array(whole.buffer, 0, whole.byteLength))
    })
  })
}

/** The local file behind a media:// address, if it is a sound (or video) FFmpeg may read */
function decodablePath(src: unknown): string {
  let filePath: string | null = null
  try {
    const url = new URL(String(src))
    if (url.protocol === 'media:') filePath = url.searchParams.get('path')
  } catch {
    /* not a URL */
  }
  if (!filePath || !path.isAbsolute(filePath) || !DECODABLE_EXT.has(path.extname(filePath).toLowerCase())) throw new Error('This file cannot be decoded here.')
  return filePath
}

/**
 * Decodes a whole sound file and hands its samples over as they come (interleaved stereo 32-bit
 * float). FFmpeg turns one channel into two that are 3 dB quieter, so the caller is told.
 */
function decodeThrough(filePath: string, rate: number, onSamples: (d: Buffer) => void): Promise<{ mono: boolean; stereo: boolean }> {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegBinary(), ['-hide_banner', '-nostats', '-i', filePath, '-vn', '-f', 'f32le', '-ac', '2', '-ar', String(rate), 'pipe:1'], { windowsHide: true })
    let err = ''
    let info = ''
    let got = 0
    proc.stdout.on('data', (d: Buffer) => {
      got += d.length
      onSamples(d)
    })
    proc.stderr.on('data', (d: Buffer) => {
      if (info.length < 20000) info += d.toString()
      err = (err + d.toString()).slice(-2000)
    })
    proc.on('error', reject)
    proc.on('close', (code) => {
      const channels = inputChannels(info)
      // A damaged file can end in an error after most of it was read: use what there is
      if (got > 0) resolve({ mono: channels === 'mono', stereo: channels === 'stereo' })
      else reject(new Error(err.trim().split('\n').pop() || `FFmpeg exit ${code}`))
    })
  })
}

function requireSession(sender: WebContents): Session {
  if (!session || session.owner !== sender) throw new Error('No export is running.')
  return session
}

/** FFmpeg arguments that make these frames key frames */
function forceKeys(frames: number[], fps: number): string[] {
  // Half a frame early, so rounding never picks the next one. A command line has a limit on Windows:
  // for a film of many hours every second or third one has to do.
  const every = Math.ceil(frames.length / 2000)
  const times = frames.filter((_, i) => i % every === 0).map((f) => Math.max(0, (f - 0.5) / fps).toFixed(3))
  return times.length ? ['-force_key_frames', times.join(',')] : []
}

export function registerFfmpegHandlers(): void {
  // Find out which hardware encoders work while the user is still editing, not at the first export
  setTimeout(() => {
    try {
      void workingHwEncoders(ffmpegBinary())
    } catch {
      /* no FFmpeg: the export will report it */
    }
  }, 3000)

  registerVideoFrameHandlers(ffmpegBinary, decodablePath)

  ipcMain.handle('video:begin', async (event, payload: ExportBeginRequest) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return null
    if (session) {
      // The same window starting again means its previous export can't be alive any more
      // (the page was reloaded mid-export); clear it instead of refusing forever.
      if (session.owner === event.sender) await abortSession(session)
      else throw new Error('An export is already running.')
    }

    // Validate untrusted renderer input
    const fps = Math.round(Number(payload?.fps))
    const width = Math.round(Number(payload?.width))
    const height = Math.round(Number(payload?.height))
    const crf = Math.max(0, Math.min(51, Math.round(Number(payload?.crf))))
    const preset = PRESETS.has(payload?.preset) ? payload.preset : 'fast'
    const totalFrames = Math.round(Number(payload?.totalFrames))
    if (!(fps >= 1 && fps <= 120)) throw new Error('Invalid frame rate.')
    if (!(width >= 16 && width <= 7680 && height >= 16 && height <= 7680) || width % 2 || height % 2)
      throw new Error('Invalid export size.')
    if (!(totalFrames >= 1)) throw new Error('Nothing to export.')

    const format = FORMATS[payload.format as keyof typeof FORMATS] ? (payload.format as keyof typeof FORMATS) : 'mp4'
    const gif = format === 'gif'
    const ext = FORMATS[format].ext
    let filePath: string | null | undefined
    if (payload.retrySoftware && failedHw && failedHw.owner === event.sender && failedHw.filePath.toLowerCase().endsWith(`.${ext}`)) {
      filePath = failedHw.filePath
      failedHw = null
    } else if (payload.targetDir !== undefined || payload.targetName !== undefined) {
      filePath = approvedTarget(payload.targetDir, payload.targetName, ext)
      if (!filePath) throw new Error('Pick the folder for the files again.')
    } else {
      filePath = process.env['KAKA_EXPORT_PATH'] // used by automated tests only
      if (filePath) filePath = filePath.replace(/\.(mp4|gif|mov|webm)$/i, `.${ext}`)
    }
    if (!filePath) {
      const name = (payload.suggestedName || 'kakaslides-export').replace(/[\\/:*?"<>|]+/g, '_')
      const res = await dialog.showSaveDialog(win, {
        title: gif ? 'Export GIF' : 'Export Video',
        defaultPath: name.toLowerCase().endsWith(`.${ext}`) ? name : `${name}.${ext}`,
        filters: [{ name: FORMATS[format].name, extensions: [ext] }]
      })
      if (res.canceled || !res.filePath) return null
      filePath = res.filePath
    }

    // Encode into a work folder next to the destination and only move the file into place on
    // success, so a failed or cancelled export never destroys an existing file the user chose to
    // overwrite. With the audio added afterwards the picture exists twice for a moment.
    const audioLater = !gif && !!payload.audioLater && !payload.audioId && !payload.mixedWavBytes
    const estimate = estimateExportBytes({ format, width, height, fps, frames: totalFrames, crf, gifOptimize: !!payload.gifOptimize })
    await checkFreeSpace(path.dirname(filePath), estimate * (audioLater ? 2 : 1), format === 'mov')
    const tempDir = await makeWorkDir(filePath)
    const tempOutPath = path.join(tempDir, audioLater || payload.holds ? `video.${ext}` : `output.${ext}`)

    let audioPath: string | null = null
    const upload = payload.audioId ? audioUploads.get(String(payload.audioId)) : undefined
    if (upload && upload.owner === event.sender) {
      audioUploads.delete(String(payload.audioId))
      if (!gif) {
        audioPath = path.join(tempDir, 'mixed_audio.wav')
        await fs.rename(upload.path, audioPath).catch(async () => {
          await fs.copyFile(upload.path, audioPath!)
        })
      }
      await fs.rm(upload.dir, { recursive: true, force: true }).catch(() => {})
    } else if (!gif && payload.mixedWavBytes && payload.mixedWavBytes.byteLength > 44) {
      audioPath = path.join(tempDir, 'mixed_audio.wav')
      await fs.writeFile(audioPath, Buffer.from(payload.mixedWavBytes))
    }

    // GPU-converted yuv420p frames are 2.7x smaller than RGBA; only MP4 takes them (no alpha)
    const yuvIn = format === 'mp4' && payload.inputFormat === 'yuv420p' && width % 8 === 0 && height % 4 === 0
    let encoder: Session['encoder'] = format === 'mp4' ? 'libx264' : 'other'
    if (format === 'mp4' && payload.encoder !== 'software' && !payload.retrySoftware)
      encoder = (await workingHwEncoders(ffmpegBinary()))[0] ?? 'libx264'
    // Held pictures need x264. When they save most of the work it is faster than a graphics card
    // that has to encode every frame.
    const share = format === 'mp4' && payload.holds && !payload.retrySoftware && !audioPath ? Number(payload.holds.real) / totalFrames : 1
    const keys = (Array.isArray(payload.holds?.keys) ? payload.holds.keys : []).map(Number).filter((k) => Number.isInteger(k) && k >= 0)
    const useHolds = share > 0 && share <= 0.5
    if (useHolds) encoder = 'libx264'

    const repeatFrames = format === 'mov' && !audioPath
    const args = [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'rawvideo',
      '-pix_fmt',
      yuvIn ? 'yuv420p' : 'rgba',
      '-s',
      `${width}x${height}`,
      '-framerate',
      String(fps),
      '-i',
      'pipe:0'
    ]
    if (gif) {
      // Two-pass palette in one graph: per-clip palette + ordered dithering keeps flat colours clean
      const gfps = payload.gifOptimize ? Math.min(fps, 15) : Math.min(fps, 50)
      const colors = payload.gifOptimize ? 128 : 256
      args.push(
        '-vf',
        `fps=${gfps},split[a][b];[a]palettegen=max_colors=${colors}:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`,
        '-loop',
        '0',
        tempOutPath
      )
    } else if (format === 'mov' || format === 'webm') {
      if (audioPath) args.push('-i', audioPath)
      const prores = format === 'mov'
      args.push(
        '-map',
        '0:v:0',
        '-vf',
        `scale=out_color_matrix=bt709:out_range=tv,format=${prores ? 'yuva444p10le' : 'yuva420p'}`,
        ...(prores
          ? [
              '-c:v',
              'prores_ks',
              '-profile:v',
              '4',
              '-pix_fmt',
              'yuva444p10le',
              '-alpha_bits',
              '16',
              '-vendor',
              'apl0',
              // prores_ks doesn't write the colour tags itself; without them editors and players may
              // decode with BT.601 and shift the colours (the signature red turns orange-ish)
              '-bsf:v',
              'prores_metadata=color_primaries=bt709:color_trc=bt709:colorspace=bt709'
            ]
          : [
              '-c:v',
              'libvpx-vp9',
              '-pix_fmt',
              'yuva420p',
              '-b:v',
              '0',
              '-crf',
              String(Math.min(63, crf + 10)),
              '-deadline',
              'good',
              '-cpu-used',
              String({ veryfast: 5, fast: 4, medium: 2, slow: 1 }[preset]),
              '-row-mt',
              '1',
              '-auto-alt-ref',
              '0'
            ]),
        '-r',
        String(fps),
        '-colorspace',
        'bt709',
        '-color_primaries',
        'bt709',
        '-color_trc',
        'bt709',
        '-color_range',
        'tv'
      )
      if (audioPath)
        args.push('-map', '1:a:0', ...(prores ? ['-c:a', 'pcm_s16le'] : ['-c:a', 'libopus', '-b:a', '160k']), '-ar', '48000')
      if (repeatFrames) args.push('-f', 'rawvideo', 'pipe:1')
      else {
        if (prores && !audioLater) args.push('-movflags', '+faststart')
        args.push(tempOutPath)
      }
    } else {
    if (audioPath) args.push('-i', audioPath)
    args.push(
      '-map',
      '0:v:0',
      // Canvas pixels are full-range sRGB. Without an explicit matrix swscale assumes BT.601,
      // which visibly shifts flat colours (the signature red). Convert with BT.709 / limited range.
      // (Frames converted on the GPU already went through exactly this conversion.)
      ...(yuvIn ? [] : ['-vf', 'scale=out_color_matrix=bt709:out_range=tv,format=yuv420p']),
      ...videoCodecArgs(encoder as HwEncoder | 'libx264', useHolds ? Math.max(1, crf + HOLD_CRF) : crf, preset),
      ...(useHolds ? ['-x264-params', 'bframes=0:ref=1:slices=1', ...forceKeys(keys, fps)] : []),
      '-r',
      String(fps),
      '-colorspace',
      'bt709',
      '-color_primaries',
      'bt709',
      '-color_trc',
      'bt709',
      '-color_range',
      'tv'
    )
    if (audioPath) args.push('-map', '1:a:0', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000')
    // The video ends when stdin closes after exactly totalFrames frames; the audio was mixed to
    // the same length. (Don't use -frames:v: it ends the whole output early and truncates audio.)
    if (useHolds) args.push('-f', 'h264', 'pipe:1')
    else {
      if (!audioLater) args.push('-movflags', '+faststart')
      args.push(tempOutPath)
    }
    }

    let proc: ChildProcessWithoutNullStreams
    try {
      proc = spawn(ffmpegBinary(), args, { windowsHide: true })
    } catch (err) {
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {})
      throw new Error(`Could not start FFmpeg: ${err instanceof Error ? err.message : String(err)}`)
    }

    const s: Session = {
      owner: event.sender,
      proc,
      tempDir,
      tempOutPath,
      filePath,
      fps,
      frameBytes: yuvIn ? (width * height * 3) / 2 : width * height * 4,
      framesWritten: 0,
      cache: new Map(),
      cacheBytes: 0,
      stderr: '',
      exitCode: undefined,
      cancelled: false,
      exited: Promise.resolve(null),
      chain: Promise.resolve(),
      encoder,
      format,
      audioLater
    }
    s.exited = new Promise((resolve) => {
      proc.on('error', (err) => {
        s.stderr += `\n${err.message}`
        s.exitCode = -1
        resolve(-1)
      })
      proc.on('close', (code) => {
        s.exitCode = code
        resolve(code)
      })
    })
    if (repeatFrames) {
      const frames = new FrameRepeater(width, height, fps)
      const mux = spawn(ffmpegBinary(), ['-y', '-hide_banner', '-loglevel', 'error', ...movArgs(fps, tempOutPath, !audioLater)], { windowsHide: true })
      mux.stderr.on('data', (d: Buffer) => {
        s.stderr = (s.stderr + d.toString()).slice(-6000)
      })
      const written = new Promise<void>((resolve, reject) => {
        mux.on('error', reject)
        mux.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`FFmpeg could not write the .mov (exit ${code})`))))
      })
      written.catch(() => {})
      const saved = frames
        .run(proc.stdout, mux.stdin)
        .then(() => written)
        .catch((err) => {
          // Neither is of use without the other
          mux.kill('SIGKILL')
          proc.kill('SIGKILL')
          s.stderr = `${s.stderr}\n${err instanceof Error ? err.message : String(err)}`
          throw err
        })
      saved.catch(() => {})
      s.repeat = { frames, mux, saved }
    }
    proc.stderr.on('data', (d: Buffer) => {
      s.stderr = (s.stderr + d.toString()).slice(-6000)
    })
    proc.stdin.on('error', () => {
      /* surfaced through writeChunk / exit code */
    })
    if (useHolds) {
      const stills = new StillInserter()
      const file = createWriteStream(tempOutPath)
      const saved = (async () => {
        try {
          for await (const d of proc.stdout as AsyncIterable<Buffer>)
            if (!file.write(Buffer.concat(stills.push(d)))) await new Promise<void>((ok, bad) => file.once('drain', ok).once('error', bad))
          file.end(Buffer.concat(stills.end()))
          await finished(file)
        } catch (err) {
          file.destroy()
          proc.kill('SIGKILL') // nobody reads the rest
          throw err
        }
      })()
      saved.catch(() => {})
      s.holds = { stills, saved }
    }
    session = s
    // A long export shouldn't stop because the computer went to sleep, or crawl because the
    // window was minimised
    s.awake = powerSaveBlocker.start('prevent-app-suspension')
    event.sender.setBackgroundThrottling(false)

    // If the window closes, crashes or reloads mid-export, don't leave FFmpeg running
    const owner = event.sender
    const onGone = () => {
      if (session === s) void abortSession(s)
    }
    const onNavigate = (details: { isMainFrame: boolean; isSameDocument: boolean }) => {
      if (details.isMainFrame && !details.isSameDocument) onGone()
    }
    owner.once('destroyed', onGone)
    owner.on('render-process-gone', onGone)
    owner.on('did-start-navigation', onNavigate)
    s.detach = () => {
      owner.removeListener('destroyed', onGone)
      owner.removeListener('render-process-gone', onGone)
      owner.removeListener('did-start-navigation', onNavigate)
    }

    return { filePath, encoder, inputFormat: yuvIn ? 'yuv420p' : 'rgba', holds: useHolds }
  })

  ipcMain.handle('video:frames', (event, chunks: ExportFrameChunk[]) => {
    const s = requireSession(event.sender)
    if (!Array.isArray(chunks)) throw new Error('Bad frame payload.')
    // Wait for the batches sent before this one, so frames reach FFmpeg in order
    const run = s.chain.then(() => writeFrames(s, chunks))
    s.chain = run.catch(() => {})
    return run
  })

  // The same, over a MessagePort the window opened once (no per-call IPC overhead for big frames)
  ipcMain.on('video:port', (event) => {
    const port = event.ports[0]
    if (!port) return
    const sender = event.sender
    port.on('message', (msg) => {
      const { id, chunks } = (msg.data ?? {}) as { id?: number; chunks?: ExportFrameChunk[] }
      void (async () => {
        try {
          const s = requireSession(sender)
          if (!Array.isArray(chunks)) throw new Error('Bad frame payload.')
          const run = s.chain.then(() => writeFrames(s, chunks))
          s.chain = run.catch(() => {})
          port.postMessage({ id, res: await run })
        } catch (err) {
          port.postMessage({ id, error: err instanceof Error ? err.message : String(err) })
        }
      })()
    })
    port.start()
    sender.once('destroyed', () => port.close())
  })

  /** A write that fails because the still pictures did not work out says so */
  async function writeHeld(s: Session, buf: Buffer): Promise<void> {
    try {
      await writeChunk(s, buf)
    } catch (err) {
      const why = await Promise.race([s.holds!.saved.then(() => null, (e) => e), new Promise<null>((r) => setTimeout(() => r(null), 1000))])
      throw why ? holdsFailure(s, why) : err
    }
  }

  async function writeFrames(s: Session, chunks: ExportFrameChunk[]): Promise<{ written: number; missing?: string }> {
    for (const chunk of chunks) {
      if (Array.isArray(chunk?.drop))
        for (const k of chunk.drop) {
          const b = s.cache.get(String(k))
          if (b) {
            s.cacheBytes -= b.byteLength
            s.cache.delete(String(k))
          }
        }
      const repeat = Math.max(1, Math.min(1_000_000, Math.round(Number(chunk?.repeat) || 1)))
      let buf: Buffer | undefined
      if (chunk.data) {
        if (chunk.data.byteLength !== s.frameBytes) throw new Error('Frame has the wrong size.')
        buf = Buffer.from(chunk.data.buffer, chunk.data.byteOffset, chunk.data.byteLength)
        if (chunk.key) {
          const copy = Buffer.from(buf) // the IPC buffer may be reused; keep our own copy
          const had = s.cache.get(chunk.key)
          if (had) s.cacheBytes -= had.byteLength
          if (s.cacheBytes + copy.byteLength > CACHE_BUDGET_BYTES) {
            const first = s.cache.keys().next().value
            if (first !== undefined) {
              s.cacheBytes -= s.cache.get(first)!.byteLength
              s.cache.delete(first)
            }
          }
          s.cache.set(chunk.key, copy)
          s.cacheBytes += copy.byteLength
          buf = copy
        }
      } else if (chunk.key) {
        buf = s.cache.get(chunk.key)
        if (!buf) return { missing: chunk.key, written: s.framesWritten }
      }
      if (buf && s.holds) {
        for (const p of splitHold(repeat))
          for (let i = 0; i < p.real; i++) {
            s.holds.stills.expect(i === p.real - 1 ? p.still : 0)
            await writeHeld(s, buf)
          }
        s.framesWritten += repeat
        continue
      }
      if (!buf) throw new Error('Frame chunk has no pixels.')
      if (s.repeat) {
        s.repeat.frames.expect(repeat)
        await writeChunk(s, buf)
        s.framesWritten += repeat
        continue
      }
      for (let i = 0; i < repeat; i++) {
        await writeChunk(s, buf)
        s.framesWritten++
      }
    }
    return { written: s.framesWritten }
  }

  ipcMain.handle('audio:begin', async (event) => {
    await dropAudioUploads(event.sender) // an earlier, abandoned upload from this window
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'kakaslides-audio-'))
    const id = path.basename(dir)
    const up: AudioUpload = { owner: event.sender, dir, path: path.join(dir, 'mix.wav') }
    await fs.writeFile(up.path, Buffer.alloc(0))
    audioUploads.set(id, up)
    event.sender.once('destroyed', () => void dropAudioUploads(up.owner))
    return id
  })

  ipcMain.handle('audio:append', async (event, id: string, chunk: Uint8Array) => {
    const up = audioUploads.get(String(id))
    if (!up || up.owner !== event.sender) throw new Error('Unknown audio upload.')
    if (!(chunk instanceof Uint8Array) || chunk.byteLength > AUDIO_CHUNK_MAX) throw new Error('Bad audio chunk.')
    await fs.appendFile(up.path, Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength))
  })

  // Decodes just part of an audio (or video) file, for exporting a short range of a long
  // voiceover without decoding all of it. Returns interleaved stereo 32-bit float samples.
  ipcMain.handle('audio:decodeWindow', async (_event, req: { src: string; startSec: number; durSec: number; sampleRate: number }) => {
    const filePath = decodablePath(req?.src)
    const stat = await fs.stat(filePath).catch(() => null)
    if (!stat?.isFile()) throw new Error('file not found')
    return decodeAudioWindow(filePath, Number(req.startSec), Number(req.durSec), Number(req.sampleRate))
  })

  // Loudness and peaks of a whole voiceover, worked out while FFmpeg decodes it. Decoding it in the
  // window instead takes over a gigabyte for an hour of speech and stops the editor for seconds.
  ipcMain.handle('audio:measureVoice', async (_event, req: { src: string; peaksPerSecond: number }) => {
    const filePath = decodablePath(req?.src)
    const peaksPerSecond = Math.round(Number(req.peaksPerSecond))
    if (!(peaksPerSecond >= 1 && peaksPerSecond <= 1000)) throw new Error('Bad request.')
    const stat = await fs.stat(filePath).catch(() => null)
    if (!stat?.isFile()) throw new Error('file not found')
    const rate = 44100
    const meter = new VoiceMeter(rate, peaksPerSecond)
    return new Promise((resolve, reject) => {
      const proc = spawn(ffmpegBinary(), ['-hide_banner', '-nostats', '-i', filePath, '-vn', '-f', 'f32le', '-ac', '2', '-ar', String(rate), 'pipe:1'], { windowsHide: true })
      let err = ''
      let info = ''
      proc.stdout.on('data', (d: Buffer) => meter.push(d))
      proc.stderr.on('data', (d: Buffer) => {
        if (info.length < 20000) info += d.toString()
        err = (err + d.toString()).slice(-2000)
      })
      proc.on('error', reject)
      proc.on('close', (code) => {
        // FFmpeg turns one channel into two that are 3 dB quieter; the editor plays them as loud as the one
        const out = meter.done(isMono(info) ? Math.SQRT2 : 1)
        // A damaged file can end in an error after most of it was read: use what there is
        if (out.durationSec > 0) resolve(out)
        else reject(new Error(err.trim().split('\n').pop() || `FFmpeg exit ${code}`))
      })
    })
  })

  // The same for a song: waveform, and what beats and tempo are found from. Null when it has more
  // than two channels (the window decodes those itself).
  ipcMain.handle('audio:measureMusic', async (_event, req: { src: string; fps: number; peaksPerSecond: number }) => {
    const filePath = decodablePath(req?.src)
    const fps = Number(req.fps)
    const peaksPerSecond = Math.round(Number(req.peaksPerSecond))
    if (!(fps >= 1 && fps <= 240) || !(peaksPerSecond >= 1 && peaksPerSecond <= 1000)) throw new Error('Bad request.')
    const stat = await fs.stat(filePath).catch(() => null)
    if (!stat?.isFile()) throw new Error('file not found')
    const meter = new MusicMeter(fps, peaksPerSecond)
    const { mono, stereo } = await decodeThrough(filePath, MUSIC_RATE, (d) => meter.push(d))
    return mono || stereo ? meter.done(mono ? Math.SQRT2 : 1) : null
  })

  ipcMain.handle('video:encoders', async () => {
    const list = await workingHwEncoders(ffmpegBinary())
    return list.map((e) => ENCODER_LABELS[e])
  })

  ipcMain.handle('video:has', (event, key: string) => {
    const s = requireSession(event.sender)
    return s.cache.has(String(key))
  })

  ipcMain.handle('video:finish', async (event, audioId?: string) => {
    const s = requireSession(event.sender)
    try {
      s.proc.stdin.end()
      const code = await s.exited
      if (s.cancelled) throw new Error('EXPORT_CANCELLED')
      if (s.holds) {
        await s.holds.saved.catch((err) => {
          throw holdsFailure(s, err)
        })
        if (process.env['KAKA_TEST_BROKEN_HOLDS'] || s.holds.stills.pictures !== s.framesWritten) // the first is for automated tests only
          throw holdsFailure(s, `${s.holds.stills.pictures} pictures for ${s.framesWritten} frames`)
      }
      if (code !== 0) throw ffmpegFailure(s)
      if (s.repeat) {
        await s.repeat.saved.catch(() => {
          throw s.cancelled ? new Error('EXPORT_CANCELLED') : ffmpegFailure(s)
        })
        if (s.repeat.frames.written !== s.framesWritten) throw new Error(`The video came out with ${s.repeat.frames.written} frames instead of ${s.framesWritten}.`)
      }
      let result = s.tempOutPath
      const upload = s.audioLater && audioId ? takeAudioUpload(String(audioId), event.sender) : null
      if (upload) {
        result = path.join(s.tempDir, `output.${FORMATS[s.format].ext}`)
        await muxAudio(s, upload.path, result).finally(() => fs.rm(upload.dir, { recursive: true, force: true }).catch(() => {}))
      } else if ((s.audioLater || s.holds) && s.format !== 'webm') {
        // No audio after all: still move the index to the front so the file starts playing at once
        result = path.join(s.tempDir, `output.${FORMATS[s.format].ext}`)
        await runFfmpeg(s, [...pictureInput(s), '-c', 'copy', ...pictureClock(s), '-movflags', '+faststart', result])
      }
      await moveIntoPlace(result, s.filePath)
      return s.filePath
    } finally {
      await cleanup(s)
    }
  })

  ipcMain.handle('video:cancel', async (event) => {
    const s = session
    if (!s || s.owner !== event.sender) return
    s.cancelled = true
    s.proc.kill('SIGKILL')
    s.repeat?.mux.kill('SIGKILL')
    await s.exited
    await s.repeat?.saved.catch(() => {})
    await cleanup(s)
  })

  // "Add to queue": choose where a queued export will go now, export it later
  ipcMain.handle('export:pickFile', async (event, req: { format?: string; suggestedName?: string }) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return null
    const format = FORMATS[req?.format as keyof typeof FORMATS] ? (req.format as keyof typeof FORMATS) : 'mp4'
    const ext = FORMATS[format].ext
    let filePath = process.env['KAKA_QUEUE_DIR'] // used by automated tests only
      ? path.join(process.env['KAKA_QUEUE_DIR'], `${(req?.suggestedName || 'export').replace(/[\\/:*?"<>|]+/g, '_')}.${ext}`)
      : undefined
    if (filePath) await fs.mkdir(path.dirname(filePath), { recursive: true })
    else {
      const name = (req?.suggestedName || 'kakaslides-export').replace(/[\\/:*?"<>|]+/g, '_')
      const res = await dialog.showSaveDialog(win, {
        title: 'Add to export queue: save as',
        defaultPath: name.toLowerCase().endsWith(`.${ext}`) ? name : `${name}.${ext}`,
        filters: [{ name: FORMATS[format].name, extensions: [ext] }]
      })
      if (res.canceled || !res.filePath) return null
      filePath = res.filePath
    }
    const dir = path.resolve(path.dirname(filePath))
    approvedDirs.add(dir)
    const base = path.basename(filePath)
    return { dir, name: base.toLowerCase().endsWith(`.${ext}`) ? base.slice(0, -(ext.length + 1)) : base }
  })

  ipcMain.handle('export:pickFolder', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return null
    const testDir = process.env['KAKA_EXPORT_DIR'] // used by automated tests only
    let dir: string | undefined
    if (testDir) {
      await fs.mkdir(testDir, { recursive: true })
      dir = testDir
    } else {
      const res = await dialog.showOpenDialog(win, {
        title: 'Choose a folder for the slide files',
        properties: ['openDirectory', 'createDirectory']
      })
      if (res.canceled || !res.filePaths[0]) return null
      dir = res.filePaths[0]
    }
    approvedDirs.add(path.resolve(dir))
    return dir
  })

  ipcMain.handle('image:savePng', async (event, payload: { bytes: Uint8Array; suggestedName?: string; targetDir?: string; targetName?: string; ext?: string }) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    if (!win) return null
    if (!(payload?.bytes instanceof Uint8Array) || payload.bytes.byteLength < 8) throw new Error('No image data.')
    // A still: PNG (frames, keeps transparency) or JPG (YouTube thumbnails)
    const ext = payload.ext === 'jpg' ? 'jpg' : 'png'
    if (payload.targetDir !== undefined || payload.targetName !== undefined) {
      const target = approvedTarget(payload.targetDir, payload.targetName, ext)
      if (!target) throw new Error('Pick the folder for the files again.')
      await fs.writeFile(target, Buffer.from(payload.bytes))
      return target
    }
    const testPath = process.env['KAKA_EXPORT_PATH'] // used by automated tests only
    if (testPath) {
      const out = testPath.replace(/\.(mp4|gif|mov|webm)$/i, `.${ext}`)
      await fs.writeFile(out, Buffer.from(payload.bytes))
      return out
    }
    const name = (payload.suggestedName || 'kakaslide').replace(/[\\/:*?"<>|]+/g, '_')
    const res = await dialog.showSaveDialog(win, {
      title: ext === 'jpg' ? 'Save YouTube thumbnail' : 'Save Frame as PNG',
      defaultPath: name.toLowerCase().endsWith(`.${ext}`) ? name : `${name}.${ext}`,
      filters: [ext === 'jpg' ? { name: 'JPEG Image', extensions: ['jpg', 'jpeg'] } : { name: 'PNG Image', extensions: ['png'] }]
    })
    if (res.canceled || !res.filePath) return null
    await fs.writeFile(res.filePath, Buffer.from(payload.bytes))
    return res.filePath
  })

}
