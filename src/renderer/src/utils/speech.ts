/*
 * Voiceover analysis: when is someone speaking? Used to duck the music under the voice
 * (in the export mix and in the live preview) and to draw the voice waveform.
 */

export interface SpeechRegion {
  start: number
  end: number
}

export interface VoiceAnalysis {
  durationSec: number
  /** Normalised peaks, `peaksPerSecond` per second of audio */
  peaks: number[]
  peaksPerSecond: number
  regions: SpeechRegion[]
}

const WINDOW_SEC = 0.02

function percentile(sorted: Float32Array, p: number): number {
  if (!sorted.length) return 0
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.floor(p * (sorted.length - 1))))]
}

/**
 * Finds speech from loudness: 20 ms RMS windows above a threshold set between the recording's
 * noise floor and its typical speaking level, so it adapts to quiet or hot recordings.
 * Short pauses are bridged so the music doesn't pump between words.
 */
export function detectSpeech(channels: Float32Array[], sampleRate: number): SpeechRegion[] {
  const length = channels[0]?.length ?? 0
  if (!length) return []
  const win = Math.max(1, Math.round(sampleRate * WINDOW_SEC))
  const n = Math.floor(length / win)
  const rms = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    let sum = 0
    const from = i * win
    for (let j = from; j < from + win; j++) {
      let v = 0
      for (const ch of channels) v += ch[j]
      v /= channels.length
      sum += v * v
    }
    rms[i] = Math.sqrt(sum / win)
  }
  const sorted = Float32Array.from(rms).sort()
  const floor = percentile(sorted, 0.1)
  const speak = percentile(sorted, 0.9)
  const threshold = Math.max(0.004, floor + (speak - floor) * 0.15)

  const raw: SpeechRegion[] = []
  let start = -1
  for (let i = 0; i <= n; i++) {
    const on = i < n && rms[i] > threshold
    if (on && start < 0) start = i
    if (!on && start >= 0) {
      raw.push({ start: start * WINDOW_SEC, end: i * WINDOW_SEC })
      start = -1
    }
  }
  // Bridge gaps shorter than half a second (breaths between words), drop clicks, add padding
  const merged: SpeechRegion[] = []
  for (const r of raw) {
    const last = merged[merged.length - 1]
    if (last && r.start - last.end < 0.5) last.end = r.end
    else merged.push({ ...r })
  }
  const duration = length / sampleRate
  return merged
    .filter((r) => r.end - r.start >= 0.12)
    .map((r) => ({ start: Math.max(0, r.start - 0.08), end: Math.min(duration, r.end + 0.25) }))
}

/** Peaks for drawing a waveform, normalised to 0..1. */
function computePeaks(channels: Float32Array[], sampleRate: number, perSecond: number): number[] {
  const length = channels[0]?.length ?? 0
  const buckets = Math.max(1, Math.round((length / sampleRate) * perSecond))
  const peaks = new Array<number>(buckets)
  let max = 0.001
  for (let b = 0; b < buckets; b++) {
    const from = Math.floor((b * length) / buckets)
    const to = Math.max(from + 1, Math.floor(((b + 1) * length) / buckets))
    let p = 0
    for (let j = from; j < to && j < length; j++) {
      for (const ch of channels) {
        const a = Math.abs(ch[j])
        if (a > p) p = a
      }
    }
    peaks[b] = p
    if (p > max) max = p
  }
  for (let b = 0; b < buckets; b++) peaks[b] /= max
  return peaks
}

const cache = new Map<string, Promise<VoiceAnalysis>>()
const done = new Map<string, VoiceAnalysis>()

/** Decodes and analyses a voice file once per source (cached). */
export function analyzeVoice(src: string): Promise<VoiceAnalysis> {
  const hit = cache.get(src)
  if (hit) return hit
  const job = (async () => {
    const resp = await fetch(src)
    if (!resp.ok) throw new Error(`Could not read the voiceover (HTTP ${resp.status})`)
    const buf = await new OfflineAudioContext(1, 1, 44100).decodeAudioData(await resp.arrayBuffer())
    const channels: Float32Array[] = []
    for (let c = 0; c < buf.numberOfChannels; c++) channels.push(buf.getChannelData(c))
    const peaksPerSecond = 120
    const result: VoiceAnalysis = {
      durationSec: buf.duration,
      peaks: computePeaks(channels, buf.sampleRate, peaksPerSecond),
      peaksPerSecond,
      regions: detectSpeech(channels, buf.sampleRate)
    }
    done.set(src, result)
    return result
  })()
  job.catch(() => cache.delete(src))
  cache.set(src, job)
  return job
}

/** Analysis if it has finished already (for the playback loop, which can't wait). */
export function voiceAnalysisIfReady(src: string | null): VoiceAnalysis | null {
  return src ? (done.get(src) ?? null) : null
}

export const DUCK_ATTACK = 0.12
export const DUCK_RELEASE = 0.35

/** Music gain multiplier at voice time `t` (1 = full, `duck` = fully ducked), with smooth ramps. */
export function duckGainAt(regions: SpeechRegion[], t: number, duck: number): number {
  let g = 1
  for (const r of regions) {
    if (t < r.start - DUCK_ATTACK) break
    if (t > r.end + DUCK_RELEASE) continue
    let k: number
    if (t < r.start) k = 1 - (r.start - t) / DUCK_ATTACK
    else if (t <= r.end) k = 1
    else k = 1 - (t - r.end) / DUCK_RELEASE
    g = Math.min(g, 1 - (1 - duck) * Math.max(0, Math.min(1, k)))
  }
  return g
}

/**
 * Writes the ducking curve onto an AudioParam (offline export mix).
 * `toOutput` maps a voice-file time to the output time.
 */
export function scheduleDucking(
  param: AudioParam,
  regions: SpeechRegion[],
  duck: number,
  toOutput: (voiceT: number) => number,
  outDuration: number
): void {
  param.setValueAtTime(1, 0)
  for (const r of regions) {
    const a = toOutput(r.start)
    const b = toOutput(r.end)
    if (b + DUCK_RELEASE < 0 || a - DUCK_ATTACK > outDuration) continue
    const a0 = Math.max(0, a - DUCK_ATTACK)
    param.setValueAtTime(a0 === 0 && a <= 0 ? duck : 1, a0)
    param.linearRampToValueAtTime(duck, Math.max(a0, a))
    param.setValueAtTime(duck, Math.max(a0, b))
    param.linearRampToValueAtTime(1, Math.max(a0, b) + DUCK_RELEASE)
  }
}
