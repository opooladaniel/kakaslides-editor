import { analyzeAudioTrack, WaveformData } from './audioWaveform'
import { MusicClip, fitClipToFile } from './musicClips'

/*
 * Waveform, beats and length of each music file, worked out once per file and frame rate and
 * shared by the timeline, the Audio drawer and "Add music" (decoding a song takes a moment).
 */
const cache = new Map<string, Promise<WaveformData>>()
const MAX_CACHED = 16
/** Length of every file measured so far, in seconds */
const fileSeconds = new Map<string, number>()
let version = 0
const listeners = new Set<() => void>()
const changed = (): void => {
  version++
  for (const l of listeners) l()
}

/** Tells `cb` whenever the length of another file becomes known */
export function subscribeMusicFiles(cb: () => void): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}
export const musicFilesVersion = (): number => version

export function analyzeMusic(src: string, fps: number): Promise<WaveformData> {
  const key = `${fps}|${src}`
  const hit = cache.get(key)
  if (hit) {
    // Most recently used last
    cache.delete(key)
    cache.set(key, hit)
    return hit
  }
  const p = analyzeAudioTrack(src, fps).then((data) => {
    if (fileSeconds.get(src) !== data.durationSec) {
      fileSeconds.set(src, data.durationSec)
      changed()
    }
    return data
  })
  cache.set(key, p)
  // A file that could not be read is tried again next time (it may have been put back)
  p.catch(() => {
    if (cache.get(key) === p) cache.delete(key)
  })
  while (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value as string)
  return p
}

/** Length of a music file in seconds, once it has been measured */
export function musicFileSec(src: string): number | undefined {
  return fileSeconds.get(src)
}

/** For tests and tools: tell the editor how long a file is without decoding it */
export function setMusicFileSec(src: string, sec: number | undefined): void {
  if (sec === undefined) fileSeconds.delete(src)
  else fileSeconds.set(src, sec)
  changed()
}

/** The clip as it really plays, given what is known about its file */
export function fitMusicClip(clip: MusicClip, fps: number): MusicClip {
  return fitClipToFile(clip, fileSeconds.get(clip.src), fps)
}
