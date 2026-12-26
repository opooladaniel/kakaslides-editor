import { ipcMain, WebContents } from 'electron'
import { spawn, ChildProcess } from 'child_process'

/*
 * The frames of a background clip, one after another, for exports.
 *
 * An export needs every frame of a clip in order. Asking a <video> element for them means a seek
 * per frame, and every seek decodes again from the last key frame, up to ten seconds back. Here
 * FFmpeg decodes the clip once and each decoded frame is handed over as it is asked for.
 *
 * Only plain clips are taken (8-bit 4:2:0, square pixels, starting at zero, no transparency, no
 * HDR); for anything else the answer is null and the exporter seeks, as it always did.
 */

export interface ClipInfo {
  width: number
  height: number
  /** As the file says it, or null when it does not */
  matrix: 'bt709' | 'smpte170m' | 'bt470bg' | null
}

const PLAIN_COLOUR = new Set(['tv', 'progressive', 'unknown', 'bt709', 'smpte170m', 'bt470bg', 'bt470m'])
const MATRIX: Record<string, ClipInfo['matrix']> = { bt709: 'bt709', smpte170m: 'smpte170m', bt470bg: 'bt470bg' }

/** Reads FFmpeg's description of a file; null when the clip is not a plain one */
export function parseClip(text: string): ClipInfo | null {
  const input = text.split(/\nOutput #0|\nStream mapping/)[0]
  if (!/Duration: [\d:.]+, start: 0\.000000/.test(input)) return null
  if (/alpha_mode\s*:\s*1|DOVI|Mastering Display|Content Light/i.test(input)) return null
  const video = input.split('\n').filter((l) => /Stream #0:\d+.*: Video: /.test(l))
  if (video.length !== 1 || /, start \d/.test(video[0])) return null
  const m = /, yuv420p(?:\(([^)]*)\))?, (\d+)x(\d+)(?: \[SAR (\d+):(\d+)|,|$)/.exec(video[0].replace(/, SAR (\d+:\d+) DAR/, ' [SAR $1 DAR'))
  if (!m) return null
  const width = Number(m[2])
  const height = Number(m[3])
  if (m[4] !== undefined && m[4] !== m[5]) return null
  if (!(width >= 16 && height >= 16 && width <= 8192 && height <= 8192) || width % 2 || height % 2) return null
  // "tv, bt709, progressive", or matrix/primaries/transfer when they differ
  const parts = (m[1] ?? '').split(/,\s*/).filter(Boolean)
  const colour = parts.find((p) => p !== 'tv' && p !== 'progressive')
  if (parts.some((p) => p.split('/').some((x) => !PLAIN_COLOUR.has(x)))) return null
  // A phone held upright: FFmpeg turns the frames, so they come out the other way round
  const turn = /displaymatrix: rotation of (-?[\d.]+) degrees/.exec(input)
  if (/displaymatrix/.test(input) && (!turn || Number(turn[1]) % 90 !== 0)) return null
  const upright = turn !== null && Number(turn[1]) % 180 !== 0
  return { width: upright ? height : width, height: upright ? width : height, matrix: MATRIX[colour?.split('/')[0] ?? ''] ?? null }
}

/** Seconds decoded before the wanted moment, to have the frame that is on screen at that moment */
const LEAD_SEC = 1
/** WebM keeps times in whole milliseconds: a frame may be written down up to half of one late */
export const SLACK_SEC = 0.0006

/** FFmpeg arguments that write the picture on screen at startSec, startSec + 1/fps, startSec + 2/fps… */
export function frameArgs(file: string, startSec: number, fps: number): string[] {
  const from = Math.max(0, startSec - LEAD_SEC)
  const skip = (startSec - from + SLACK_SEC).toFixed(9)
  return [
    '-hide_banner', '-nostats',
    ...(from > 0 ? ['-ss', from.toFixed(9)] : []),
    '-i', file,
    '-map', '0:v:0', '-an', '-sn', '-dn',
    // A frame counts from the first moment asked for at or after its own time, like a player shows it
    '-vf', `setpts=PTS-${skip}/TB,fps=fps=${fps}:round=up:start_time=0`,
    '-pix_fmt', 'yuv420p', '-f', 'rawvideo', 'pipe:1'
  ]
}

class ClipReader {
  readonly info: Promise<ClipInfo | null>
  private readonly proc: ChildProcess
  private parts: Buffer[] = []
  private have = 0
  private frameBytes = 0
  private ended = false
  private wake: (() => void) | null = null
  /** One frame at a time, in the order they were asked for */
  private queue: Promise<unknown> = Promise.resolve()

  constructor(ffmpeg: string, file: string, startSec: number, fps: number) {
    this.proc = spawn(ffmpeg, frameArgs(file, startSec, fps), { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
    const out = this.proc.stdout!
    const say = this.proc.stderr!
    let text = ''
    this.info = new Promise((resolve) => {
      const decide = (): void => resolve(parseClip(text))
      say.on('data', (d: Buffer) => {
        if (text.length > 100_000) return
        text += d.toString()
        if (/\nOutput #0/.test(text)) decide()
      })
      this.proc.on('error', () => resolve(null))
      this.proc.on('close', decide)
    })
    const end = (): void => {
      this.ended = true
      this.wake?.()
    }
    out.on('data', (d: Buffer) => {
      this.parts.push(d)
      this.have += d.length
      // Two frames ahead is enough; FFmpeg waits when nobody reads
      if (this.have >= Math.max(1, this.frameBytes) * 2) out.pause()
      this.wake?.()
    })
    out.on('end', end)
    this.proc.on('error', end)
  }

  /** The next frame (planar 4:2:0), or null after the last one */
  next(): Promise<Uint8Array | null> {
    const job = this.queue.then(() => this.take())
    this.queue = job.catch(() => {})
    return job
  }

  private async take(): Promise<Uint8Array | null> {
    const info = await this.info
    if (!info) return null
    this.frameBytes = (info.width * info.height * 3) / 2
    while (this.have < this.frameBytes) {
      if (this.ended) return null
      this.proc.stdout!.resume()
      await new Promise<void>((r) => (this.wake = r))
      this.wake = null
    }
    const frame = new Uint8Array(this.frameBytes)
    let at = 0
    while (at < frame.length) {
      const p = this.parts[0]
      const n = Math.min(p.length, frame.length - at)
      frame.set(n === p.length ? p : p.subarray(0, n), at)
      at += n
      if (n === p.length) this.parts.shift()
      else this.parts[0] = p.subarray(n)
    }
    this.have -= frame.length
    if (this.have < this.frameBytes * 2 && !this.ended) this.proc.stdout!.resume()
    return frame
  }

  close(): void {
    this.ended = true
    this.parts = []
    this.have = 0
    this.wake?.()
    this.proc.kill('SIGKILL')
  }
}

/** Clips open at once; a transition between two clips needs two */
const MAX_OPEN = 4

export function registerVideoFrameHandlers(ffmpeg: () => string, localFile: (src: unknown) => string): void {
  const open = new Map<number, { owner: WebContents; reader: ClipReader }>()
  let nextId = 1
  const close = (id: number): void => {
    open.get(id)?.reader.close()
    open.delete(id)
  }

  ipcMain.handle('clip:open', async (event, req: { src: string; startSec: number; fps: number }) => {
    const file = localFile(req?.src)
    const startSec = Number(req.startSec)
    const fps = Math.round(Number(req.fps))
    if (!(startSec >= 0 && startSec < 1e6) || !(fps >= 1 && fps <= 120)) throw new Error('Bad request.')
    const owner = event.sender
    const mine = [...open].filter(([, o]) => o.owner === owner).map(([id]) => id)
    if (mine.length >= MAX_OPEN) close(mine[0])
    const id = nextId++
    const reader = new ClipReader(ffmpeg(), file, startSec, fps)
    if (!mine.length) {
      // The window closed, crashed or was reloaded: nobody will ask for more
      const gone = (): void => {
        for (const [k, o] of open) if (o.owner === owner) close(k)
      }
      owner.once('destroyed', gone)
      owner.once('render-process-gone', gone)
    }
    open.set(id, { owner, reader })
    const info = await reader.info
    if (!info) close(id)
    return info ? { id, ...info } : null
  })
  ipcMain.handle('clip:next', (event, id: unknown) => {
    const o = open.get(Number(id))
    return o && o.owner === event.sender ? o.reader.next() : null
  })
  ipcMain.on('clip:close', (event, id: unknown) => {
    if (open.get(Number(id))?.owner === event.sender) close(Number(id))
  })
}
