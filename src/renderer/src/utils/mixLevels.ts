import type { Slide } from '../types/slide'
import { MixOptions, WINDOW_DECODE_MAX_SEC, renderMixedAudio } from './sfxEngine'
import { integratedLufs, listeningWindows, lufsOfWindows } from './loudness'

/** How loud the voiceover and the music are on their own (LUFS), or null when the project has none */
export interface MixLevels {
  voice: number | null
  /** The music with "All music" at 100% and no ducking: the slider and the ducking are sums on top */
  music: number | null
}

const cache = new Map<string, Promise<MixLevels>>()

const channelsOf = (buf: AudioBuffer): Float32Array[] => {
  const out: Float32Array[] = []
  for (let c = 0; c < buf.numberOfChannels; c++) out.push(buf.getChannelData(c))
  return out
}

/** Seconds of the sound that are listened to */
const LISTEN_SEC = 60
/** Sound mixed before each window, so the filters and the limiter have settled when it starts */
const LEAD_SEC = 0.5

/**
 * Loudness of a long mix without mixing all of it: only the windows that are listened to. An hour
 * of voice or music would take over a gigabyte and many seconds, for one minute of listening.
 */
async function lufsOfLongMix(slides: Slide[], fps: number, seconds: number, opts: MixOptions): Promise<number> {
  const windows: { channels: Float32Array[]; leadSec: number }[] = []
  let sampleRate = 48000
  for (const w of listeningWindows(seconds, LISTEN_SEC)) {
    const at = Math.round(w.start * fps)
    const from = Math.max(0, at - Math.ceil(LEAD_SEC * fps))
    const buf = await renderMixedAudio(slides, fps, { ...opts, trueLevel: true, range: { from, to: at + Math.ceil(w.dur * fps) } })
    if (!buf) continue
    sampleRate = buf.sampleRate
    windows.push({ channels: channelsOf(buf), leadSec: (at - from) / fps })
  }
  return lufsOfWindows(windows, sampleRate)
}

/**
 * Measures the voiceover and the music separately, each as it lands in the video (trims, clip
 * volumes and fades included). A long video is judged from a minute of it; the answer is kept until the clips or the voiceover change.
 */
export function measureMixLevels(slides: Slide[], fps: number, audio: Pick<MixOptions, 'musicClips' | 'voice'>): Promise<MixLevels> {
  const frames = slides.reduce((n, s) => n + Math.max(1, s.durationFrames), 0)
  const voice = audio.voice?.src ? audio.voice : null
  const clips = audio.musicClips ?? []
  const key = JSON.stringify({ frames, fps, clips, voice: voice && { src: voice.src, volume: voice.volume, offsetSec: voice.offsetSec } })
  const hit = cache.get(key)
  if (hit) return hit
  const run = (async (): Promise<MixLevels> => {
    const quiet = { sfxEnabled: false, sfxVolume: 0, bgmFadeOut: false }
    const lufs = async (opts: MixOptions): Promise<number | null> => {
      let l: number
      if (frames / fps > WINDOW_DECODE_MAX_SEC) l = await lufsOfLongMix(slides, fps, frames / fps, opts)
      else {
        const buf = await renderMixedAudio(slides, fps, opts)
        if (!buf) return null
        l = integratedLufs(channelsOf(buf), buf.sampleRate, { maxSeconds: LISTEN_SEC })
      }
      return Number.isFinite(l) ? l : null
    }
    // Side by side: each mostly waits for FFmpeg to cut out its next few seconds
    const [v, m] = await Promise.all([
      voice ? lufs({ ...quiet, bgmVolume: 0, musicClips: [], voice: { ...voice, duck: false } }) : null,
      clips.length ? lufs({ ...quiet, bgmVolume: 1, musicClips: clips, voice: null }) : null
    ])
    return { voice: v, music: m }
  })()
  cache.set(key, run)
  run.catch(() => cache.delete(key))
  if (cache.size > 6) cache.delete(cache.keys().next().value as string)
  return run
}
