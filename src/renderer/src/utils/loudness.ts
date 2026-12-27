/**
 * Loudness the way broadcasters and YouTube measure it (ITU-R BS.1770 / EBU R 128): the signal is
 * filtered to match how hearing weighs pitch ("K-weighting"), averaged over 0.4 s blocks, and the
 * quiet blocks (pauses, silence) are left out, so the figure is "how loud it is while something is
 * sounding". The unit is LUFS; one LU is one dB. YouTube plays everything at about -14 LUFS.
 */

/** YouTube's playback level: louder uploads are turned down to it, quieter ones are left quiet */
export const YOUTUBE_LUFS = -14
/** How far under the voice narration usually keeps its music, in dB */
export const MUSIC_UNDER_VOICE_DB = 20
/**
 * Closer than this and the music fights the words. Not a textbook figure: on the first real video
 * made with the app the music sat 15 dB under the voice and was heard as too loud.
 */
export const MUSIC_TOO_CLOSE_DB = 17

interface Biquad {
  b0: number
  b1: number
  b2: number
  a1: number
  a2: number
}

/** The two filters of K-weighting for a sample rate: a shelf above ~1.7 kHz, then a high-pass at 38 Hz */
function kFilters(sampleRate: number): [Biquad, Biquad] {
  const shelf = (() => {
    const K = Math.tan((Math.PI * 1681.974450955533) / sampleRate)
    const Q = 0.7071752369554196
    const Vh = 10 ** (3.999843853973347 / 20)
    const Vb = Vh ** 0.4996667741545416
    const a0 = 1 + K / Q + K * K
    return { b0: (Vh + (Vb * K) / Q + K * K) / a0, b1: (2 * (K * K - Vh)) / a0, b2: (Vh - (Vb * K) / Q + K * K) / a0, a1: (2 * (K * K - 1)) / a0, a2: (1 - K / Q + K * K) / a0 }
  })()
  const high = (() => {
    const K = Math.tan((Math.PI * 38.13547087602444) / sampleRate)
    const Q = 0.5003270373238773
    const a0 = 1 + K / Q + K * K
    return { b0: 1, b1: -2, b2: 1, a1: (2 * (K * K - 1)) / a0, a2: (1 - K / Q + K * K) / a0 }
  })()
  return [shelf, high]
}

/**
 * Sum of squares of the K-weighted signal for each 0.1 s step of samples [from, to), all channels
 * added. `warm` samples before `from` are run through the filters first so they have settled.
 */
function stepEnergies(channels: Float32Array[], sampleRate: number, from: number, to: number, out: number[]): void {
  const [f1, f2] = kFilters(sampleRate)
  const step = Math.round(sampleRate / 10)
  const steps = Math.floor((to - from) / step)
  if (steps <= 0) return
  const sums = new Float64Array(steps)
  const warm = Math.min(from, Math.round(sampleRate * 0.25))
  for (const ch of channels) {
    let x1 = 0
    let x2 = 0
    let y1 = 0
    let y2 = 0
    let u1 = 0
    let u2 = 0
    let v1 = 0
    let v2 = 0
    const end = from + steps * step
    for (let i = from - warm; i < end; i++) {
      const x = ch[i]
      const y = f1.b0 * x + f1.b1 * x1 + f1.b2 * x2 - f1.a1 * y1 - f1.a2 * y2
      x2 = x1
      x1 = x
      y2 = y1
      y1 = y
      const v = f2.b0 * y + f2.b1 * u1 + f2.b2 * u2 - f2.a1 * v1 - f2.a2 * v2
      u2 = u1
      u1 = y
      v2 = v1
      v1 = v
      if (i >= from) sums[((i - from) / step) | 0] += v * v
    }
  }
  // Blocks never straddle two windows: mark the end of this one
  for (let k = 0; k < steps; k++) out.push(sums[k])
  out.push(-1)
}

/** Gated loudness from the 0.1 s step energies (-1 marks a break between analysed windows) */
function gated(steps: number[], sampleRate: number): number {
  const blockSamples = Math.round(sampleRate / 10) * 4
  const z: number[] = []
  for (let i = 0; i + 3 < steps.length; i++) {
    const a = steps[i]
    const b = steps[i + 1]
    const c = steps[i + 2]
    const d = steps[i + 3]
    if (a < 0 || b < 0 || c < 0 || d < 0) continue
    z.push((a + b + c + d) / blockSamples)
  }
  const lufs = (ms: number): number => -0.691 + 10 * Math.log10(ms)
  const loud = z.filter((v) => v > 0 && lufs(v) > -70)
  if (!loud.length) return -Infinity
  const gate = lufs(loud.reduce((n, v) => n + v, 0) / loud.length) - 10
  const kept = loud.filter((v) => lufs(v) > gate)
  if (!kept.length) return -Infinity
  return lufs(kept.reduce((n, v) => n + v, 0) / kept.length)
}

export interface LoudnessOptions {
  /**
   * Analyse at most this many seconds, as 3-second windows spread evenly over the whole sound.
   * Plenty to judge a level, and a 12-minute voiceover is measured in a blink instead of seconds.
   */
  maxSeconds?: number
}

/** Integrated loudness in LUFS (-Infinity for silence). Channels are what the speakers get: a mono voice is two equal channels. */
export function integratedLufs(channels: Float32Array[], sampleRate: number, opts: LoudnessOptions = {}): number {
  const length = Math.min(...channels.map((c) => c.length))
  if (!channels.length || !(length > 0) || !(sampleRate > 0)) return -Infinity
  const steps: number[] = []
  const total = length / sampleRate
  if (opts.maxSeconds && total > opts.maxSeconds * 1.5) {
    const winSec = 3
    const count = Math.max(1, Math.floor(opts.maxSeconds / winSec))
    const win = Math.round(winSec * sampleRate)
    for (let k = 0; k < count; k++) {
      const start = Math.floor(((k + 0.5) / count) * length - win / 2)
      const from = Math.max(0, Math.min(length - win, start))
      stepEnergies(channels, sampleRate, from, from + win, steps)
    }
  } else stepEnergies(channels, sampleRate, 0, length, steps)
  return gated(steps, sampleRate)
}

/** Where integratedLufs listens in a sound of `total` seconds: `maxSeconds` in 3-second windows spread evenly over it */
export function listeningWindows(total: number, maxSeconds: number): { start: number; dur: number }[] {
  const dur = 3
  const count = Math.max(1, Math.floor(maxSeconds / dur))
  return Array.from({ length: count }, (_, k) => ({ start: Math.max(0, Math.min(total - dur, ((k + 0.5) / count) * total - dur / 2)), dur }))
}

/** Integrated loudness of a sound of which only some windows are at hand. `leadSec`: sound before each window, for the filters to settle */
export function lufsOfWindows(windows: { channels: Float32Array[]; leadSec: number }[], sampleRate: number): number {
  const steps: number[] = []
  for (const w of windows) stepEnergies(w.channels, sampleRate, Math.round(w.leadSec * sampleRate), Math.min(...w.channels.map((c) => c.length)), steps)
  return gated(steps, sampleRate)
}

/** The highest sample, in dB below full scale (0 = touching the ceiling) */
export function peakDb(channels: Float32Array[]): number {
  let peak = 0
  for (const ch of channels)
    for (let i = 0; i < ch.length; i++) {
      const a = ch[i] < 0 ? -ch[i] : ch[i]
      if (a > peak) peak = a
    }
  return peak > 0 ? 20 * Math.log10(peak) : -Infinity
}

export interface Levelled {
  /** Loudness before */
  from: number
  /** Loudness after */
  to: number
  /** The change applied, in dB */
  gainDb: number
  /** True when the peaks kept it from reaching the target (it is as loud as it can go without clipping) */
  held: boolean
}

/**
 * Brings a finished mix to `target` LUFS by turning the whole thing up or down (in place). Nothing
 * is squashed: when turning it up would push the peaks past -1 dB, it stops there instead.
 */
export function levelTo(channels: Float32Array[], sampleRate: number, target: number = YOUTUBE_LUFS): Levelled | null {
  // A long mix is judged from three minutes spread over it (within a fraction of a dB of the full figure)
  const from = integratedLufs(channels, sampleRate, { maxSeconds: 180 })
  if (!Number.isFinite(from)) return null
  let gainDb = target - from
  const room = -1 - peakDb(channels)
  const held = gainDb > room
  if (held) gainDb = room
  gainDb = Math.max(-40, Math.min(30, gainDb))
  const g = 10 ** (gainDb / 20)
  if (Math.abs(gainDb) > 0.05) for (const ch of channels) for (let i = 0; i < ch.length; i++) ch[i] *= g
  return { from, to: from + gainDb, gainDb, held }
}

/** How far the music sits under the voice while the voice speaks, in dB (positive = under) */
export function musicUnderVoiceDb(voiceLufs: number, musicLufsAtFull: number, bgmVolume: number, duck: boolean, duckAmount: number): number | null {
  if (!Number.isFinite(voiceLufs) || !Number.isFinite(musicLufsAtFull) || !(bgmVolume > 0)) return null
  const ducked = duck ? Math.max(0.001, Math.min(1, duckAmount)) : 1
  return voiceLufs - (musicLufsAtFull + 20 * Math.log10(bgmVolume * ducked))
}

/** The "All music" volume (0..1) that puts the music `gapDb` under the voice while it speaks */
export function musicVolumeFor(voiceLufs: number, musicLufsAtFull: number, duck: boolean, duckAmount: number, gapDb: number = MUSIC_UNDER_VOICE_DB): number | null {
  if (!Number.isFinite(voiceLufs) || !Number.isFinite(musicLufsAtFull)) return null
  const ducked = duck ? Math.max(0.001, Math.min(1, duckAmount)) : 1
  const v = 10 ** ((voiceLufs - gapDb - musicLufsAtFull) / 20) / ducked
  // The slider moves in whole per cents; never silent, never above full
  return Math.max(0.01, Math.min(1, Math.round(v * 100) / 100))
}
