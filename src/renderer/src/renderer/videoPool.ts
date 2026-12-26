/**
 * Background-video management for the canvas renderer.
 *
 * One muted <video> element per source. Two ways to put it on a given time:
 *  - `seekVideoExact` (export / paused preview): seek and wait until that exact frame is decoded.
 *  - `syncVideoLive` (preview while playing): let the element play and only correct big drift,
 *    so playback stays smooth instead of seeking every frame.
 */

/**
 * Export and preview use separate elements ('export' / 'preview'), so playing or scrubbing the
 * preview during an export can never move the exporter's video to the wrong time.
 */
export type VideoPoolName = 'preview' | 'export'

const pool = new Map<string, HTMLVideoElement>()
const failed = new Set<string>()
const keyOf = (src: string, name: VideoPoolName) => `${name}\u0000${src}`

function getVideo(src: string, name: VideoPoolName = 'preview'): HTMLVideoElement {
  const key = keyOf(src, name)
  let v = pool.get(key)
  if (v?.error) {
    // A file that failed earlier (unplugged drive, file restored) gets a fresh element and a retry
    v.removeAttribute('src')
    v.load()
    pool.delete(key)
    failed.delete(src)
    v = undefined
  }
  if (!v) {
    v = document.createElement('video')
    v.crossOrigin = 'anonymous' // media:// sends CORS headers; keeps the export canvas untainted
    v.muted = true
    v.playsInline = true
    v.preload = 'auto'
    v.addEventListener('error', () => failed.add(src))
    v.src = src
    pool.set(key, v)
  }
  return v
}

function waitFor(v: HTMLVideoElement, event: string, timeoutMs: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => {
      cleanup()
      reject(new Error(`Timed out waiting for video ${event}`))
    }, timeoutMs)
    const ok = () => {
      cleanup()
      resolve()
    }
    const bad = () => {
      cleanup()
      reject(new Error('Video could not be decoded'))
    }
    const cleanup = () => {
      window.clearTimeout(timer)
      v.removeEventListener(event, ok)
      v.removeEventListener('error', bad)
    }
    v.addEventListener(event, ok, { once: true })
    v.addEventListener('error', bad, { once: true })
  })
}

async function ensureMetadata(v: HTMLVideoElement): Promise<void> {
  if (v.error) throw new Error('Video could not be decoded')
  if (v.readyState >= 1) return
  await waitFor(v, 'loadedmetadata', 15000)
}

/** Wraps a time into the clip so slides longer than the clip loop it. */
function timeIn(v: HTMLVideoElement, t: number): number {
  const d = v.duration
  if (!Number.isFinite(d) || d <= 0) return Math.max(0, t)
  const frameGuard = 0.001
  if (t < d - frameGuard) return Math.max(0, t)
  return Math.max(0, t % d)
}

/** Where in the clip time `t` falls for an export, or null while the clip has not been opened */
export function clipTime(src: string, t: number): number | null {
  const v = pool.get(keyOf(src, 'export'))
  return v && !v.error && v.readyState >= 1 ? timeIn(v, t) : null
}

export function isVideoFailed(src: string): boolean {
  return failed.has(src)
}

/** Checks that a video can be opened. Resolves to false on failure. */
export async function probeVideo(src: string, name: VideoPoolName = 'export'): Promise<boolean> {
  const v = getVideo(src, name)
  try {
    await ensureMetadata(v)
    return true
  } catch {
    failed.add(src)
    return false
  }
}

export function warmVideo(src: string): void {
  getVideo(src, 'preview')
}

// Serialise seeks per element so overlapping requests (fast scrubbing) don't fight each other.
const seekChains = new Map<string, Promise<unknown>>()

export function seekVideoExact(
  src: string,
  t: number,
  name: VideoPoolName = 'preview'
): Promise<HTMLVideoElement | null> {
  const chainKey = keyOf(src, name)
  const prev = seekChains.get(chainKey) ?? Promise.resolve()
  const job = prev
    .catch(() => undefined)
    .then(async () => {
      const v = getVideo(src, name)
      try {
        await ensureMetadata(v)
      } catch {
        return null
      }
      if (!v.paused) v.pause()
      const target = timeIn(v, t)
      if (Math.abs(v.currentTime - target) < 0.0005 && v.readyState >= 2) return v
      const seeked = waitFor(v, 'seeked', 8000)
      v.currentTime = target
      try {
        await seeked
      } catch {
        return v.readyState >= 2 ? v : null
      }
      if (v.readyState < 2) {
        await waitFor(v, 'canplay', 4000).catch(() => undefined)
      }
      return v
    })
  seekChains.set(chainKey, job)
  return job
}

/** Keeps a video playing near time `t` without seeking every frame. */
export function syncVideoLive(src: string, t: number): HTMLVideoElement | null {
  const v = getVideo(src, 'preview')
  if (v.error) return null
  if (v.readyState < 1) return v
  const target = timeIn(v, t)
  if (v.paused) {
    if (Math.abs(v.currentTime - target) > 0.05) v.currentTime = target
    v.play().catch(() => {})
  } else if (Math.abs(v.currentTime - target) > 0.3) {
    v.currentTime = target
  }
  return v
}

export function pauseVideosExcept(keep: Set<string>, name: VideoPoolName = 'preview'): void {
  for (const [key, v] of pool) {
    const [poolName, src] = key.split('\u0000')
    if (poolName === name && !keep.has(src) && !v.paused) v.pause()
  }
}

export function pauseAllVideos(name: VideoPoolName = 'preview'): void {
  pauseVideosExcept(new Set(), name)
}
