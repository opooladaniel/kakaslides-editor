import type { Slide } from '../types/slide'
import { MixOptions, renderMixedAudio } from './sfxEngine'
import { integratedLufs } from './loudness'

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

/**
 * Measures the voiceover and the music separately, each as it lands in the video (trims, clip
 * volumes and fades included). Takes a moment for a long video the first time (the files are
 * decoded); the answer is kept until the clips or the voiceover change.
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
    const v = voice ? await renderMixedAudio(slides, fps, { ...quiet, bgmVolume: 0, musicClips: [], voice: { ...voice, duck: false } }) : undefined
    const m = clips.length ? await renderMixedAudio(slides, fps, { ...quiet, bgmVolume: 1, musicClips: clips, voice: null }) : undefined
    const lufs = (buf: AudioBuffer | undefined): number | null => {
      if (!buf) return null
      const l = integratedLufs(channelsOf(buf), buf.sampleRate, { maxSeconds: 60 })
      return Number.isFinite(l) ? l : null
    }
    return { voice: lufs(v), music: lufs(m) }
  })()
  cache.set(key, run)
  run.catch(() => cache.delete(key))
  if (cache.size > 6) cache.delete(cache.keys().next().value as string)
  return run
}
