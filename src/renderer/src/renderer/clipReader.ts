import { clipTime, seekVideoExact } from './videoPool'

/*
 * Background clips in exports: frames in order from FFmpeg (src/main/videoFrames.ts) instead of a
 * seek per frame. The first two frames of every stretch still come from the <video> element, and
 * FFmpeg takes over only after its picture of the second one turned out the same. If anything is
 * unusual, the export goes on seeking.
 */

type Picture = HTMLVideoElement | VideoFrame

interface Open {
  id: number
  width: number
  height: number
  space: VideoColorSpaceInit
  /** Frames asked for and not used yet */
  ahead: Promise<Uint8Array | null>[]
  shown: VideoFrame | null
}

/** One slide going through its clip */
interface Run {
  /** Clip time of the last frame handed out */
  at: number
  reader: Open | null
}

/** Clip pictures read in order and by seeking, for the export statistics */
export const clipStats = { read: 0, seeks: 0 }

const runs = new Map<string, Run>()
/** Clips that have to be read the old way */
const unusual = new Set<string>()
const AHEAD = 2
/** Tries at matching a clip before it counts as unusual */
const TRIES = 3
const misses = new Map<string, number>()

/**
 * The browser cuts a seek time down to whole microseconds, which can land just before a frame that
 * starts exactly there and show the one before it. Half a millisecond later is safely inside it.
 */
const seek = (src: string, t: number): Promise<HTMLVideoElement | null> => {
  clipStats.seeks++
  return seekVideoExact(src, t + 0.0005, 'export')
}

/** The colour maths of a clip. A clip that does not say is SD or HD: the browser's own picture decides. */
function coloursOf(matrix: string | null): VideoColorSpaceInit[] {
  return (matrix ? [matrix] : ['bt709', 'smpte170m']).map((m) => ({
    matrix: m as VideoMatrixCoefficients,
    primaries: m as VideoColorPrimaries,
    transfer: m === 'bt709' ? 'bt709' : 'smpte170m',
    fullRange: false
  }))
}

function close(run: Run): void {
  const r = run.reader
  if (!r) return
  run.reader = null
  window.videoApi.closeClip?.(r.id)
  r.shown?.close()
}

/** Ends every open clip (the export is over) */
export function closeClips(): void {
  for (const r of runs.values()) close(r)
  runs.clear()
  unusual.clear()
  misses.clear()
}

const picture = (r: Open, data: Uint8Array, colorSpace: VideoColorSpaceInit): VideoFrame =>
  new VideoFrame(data as Uint8Array<ArrayBuffer>, { format: 'I420', codedWidth: r.width, codedHeight: r.height, timestamp: 0, colorSpace })

async function advance(r: Open): Promise<VideoFrame | null> {
  while (r.ahead.length < AHEAD) r.ahead.push(window.videoApi.nextClipFrame!(r.id))
  const data = await r.ahead.shift()!
  r.ahead.push(window.videoApi.nextClipFrame!(r.id))
  // After the clip's last frame, that frame stays (the caller starts over when the clip loops)
  if (!data) return r.shown
  const frame = picture(r, data, r.space)
  r.shown?.close()
  r.shown = frame
  return frame
}

const CHECK_W = 64
const CHECK_H = 36
function small(p: Picture): Uint8ClampedArray {
  const c = document.createElement('canvas')
  c.width = CHECK_W
  c.height = CHECK_H
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.imageSmoothingQuality = 'low'
  g.drawImage(p, 0, 0, CHECK_W, CHECK_H)
  return g.getImageData(0, 0, CHECK_W, CHECK_H).data
}

/** The same picture, but for rounding? */
function alike(a: Picture, b: Picture): boolean {
  const x = small(a)
  const y = small(b)
  let sum = 0
  let worst = 0
  for (let i = 0; i < x.length; i++) {
    const d = Math.abs(x[i] - y[i])
    sum += d
    if (d > worst) worst = d
  }
  return sum / x.length < 1 && worst <= 12
}

/** Opens the clip at `t` and keeps it only if its first picture is the one the browser shows */
async function takeOver(src: string, t: number, fps: number, seen: HTMLVideoElement): Promise<Open | null> {
  const opened = await window.videoApi.openClip!(src, t, fps).catch(() => null)
  if (!opened) return null
  const r: Open = { id: opened.id, width: opened.width, height: opened.height, space: {}, ahead: [], shown: null }
  try {
    const data = await window.videoApi.nextClipFrame!(r.id)
    if (data && seen.videoWidth === r.width && seen.videoHeight === r.height)
      for (const space of coloursOf(opened.matrix)) {
        const frame = picture(r, data, space)
        const same = alike(frame, seen)
        frame.close()
        if (same) return Object.assign(r, { space })
      }
  } catch {
    /* not this clip */
  }
  close({ at: t, reader: r })
  return null
}

/** The picture of clip `src` at `t` for an export that goes through `who` (a slide) frame by frame */
export async function clipFrame(src: string, who: string, t: number, fps: number): Promise<Picture | null> {
  if (!window.videoApi?.openClip || unusual.has(src) || typeof VideoFrame === 'undefined') return seek(src, t)
  const key = `${who}\u0000${src}`
  const run = runs.get(key)
  const time = clipTime(src, t)
  if (time === null || !run) {
    if (time !== null) {
      // A slide that is over needs its clip no more; two at most play at once
      if (runs.size >= 3) {
        const [k, old] = runs.entries().next().value as [string, Run]
        close(old)
        runs.delete(k)
      }
      runs.set(key, { at: time, reader: null })
    }
    return seek(src, t)
  }
  const next = Math.abs(time - run.at - 1 / fps) < 1e-4
  run.at = time
  if (!next) {
    // Jumped (the clip starts over, or a range begins elsewhere): seek, then go on from there
    close(run)
    return seek(src, t)
  }
  if (run.reader) {
    const frame = await advance(run.reader).catch(() => null)
    if (frame) {
      clipStats.read++
      return frame
    }
    close(run)
    unusual.add(src)
    return seek(src, t)
  }
  const seen = await seek(src, t)
  if (!seen) return null
  run.reader = await takeOver(src, time, fps, seen)
  if (!run.reader) {
    const n = (misses.get(src) ?? 0) + 1
    misses.set(src, n)
    if (n >= TRIES) unusual.add(src)
  }
  return seen
}
