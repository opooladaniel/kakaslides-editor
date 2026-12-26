export interface WaveformData {
  durationSec: number
  peaks: number[]
  /** Beats found at the default sensitivity, in music-file frames */
  beatFrames: number[]
  /** Loudness per video frame (for re-detecting beats at another sensitivity) */
  energy: Float32Array
  /** Onset strength at ONSET_RATE per second (for tempo estimation) */
  onset: Float32Array
}

/** Default beat sensitivity (0 = only the biggest hits, 1 = nearly every transient) */
export const DEFAULT_BEAT_SENSITIVITY = 0.5
export const ONSET_RATE = 100

/** Shorter files are decoded in the window: it takes no time, and their waveform is drawn finer */
const MIN_OUTSIDE_SEC = 10

/**
 * Has FFmpeg read the song and measure it as it goes. Decoding an hour of music in this window takes
 * over a gigabyte and stops it for a second. Null when that is not possible (then it is decoded here).
 */
async function measureOutside(url: string, fps: number, peaksPerSecond: number, sensitivity: number): Promise<WaveformData | null> {
  const measure = typeof window !== 'undefined' ? window.videoApi?.measureMusic : undefined
  if (!measure || !url.startsWith('media:')) return null
  try {
    const m = await measure(url, fps, peaksPerSecond)
    if (!m || m.durationSec < MIN_OUTSIDE_SEC) return null
    let max = 0.001
    for (const p of m.peaks) if (p > max) max = p
    return {
      durationSec: m.durationSec,
      peaks: Array.from(m.peaks, (p) => p / max),
      beatFrames: detectBeats(m.energy, fps, sensitivity),
      energy: m.energy,
      onset: m.onset
    }
  } catch {
    return null
  }
}

export async function analyzeAudioTrack(
  audioUrl: string,
  fps: number,
  bucketsPerSecond = 120,
  sensitivity = DEFAULT_BEAT_SENSITIVITY
): Promise<WaveformData> {
  const outside = await measureOutside(audioUrl, fps, bucketsPerSecond, sensitivity)
  if (outside) return outside
  const response = await fetch(audioUrl)
  if (!response.ok) throw new Error(`Could not read audio (HTTP ${response.status})`)
  const arrayBuffer = await response.arrayBuffer()

  // OfflineAudioContext decodes without needing a user gesture or leaving a live context open
  const decoder = new OfflineAudioContext(1, 1, 44100)
  const audioBuffer = await decoder.decodeAudioData(arrayBuffer)

  // Read the channels in place (averaged per sample) instead of allocating a full mono copy,
  // which for an hour of audio would be another ~700 MB.
  const length = audioBuffer.length
  const chans: Float32Array[] = []
  for (let c = 0; c < audioBuffer.numberOfChannels; c++) chans.push(audioBuffer.getChannelData(c))
  const nCh = chans.length
  const sampleAt =
    nCh === 1
      ? (i: number) => chans[0][i]
      : nCh === 2
        ? (i: number) => (chans[0][i] + chans[1][i]) * 0.5
        : (i: number) => {
            let v = 0
            for (let c = 0; c < nCh; c++) v += chans[c][i]
            return v / nCh
          }

  const sampleRate = audioBuffer.sampleRate
  const durationSec = audioBuffer.duration

  // 1. Downsample PCM into visual peaks. Enough buckets that zooming in stays detailed.
  const bucketCount = Math.max(600, Math.min(400_000, Math.round(durationSec * bucketsPerSecond)))
  const peaks: number[] = new Array(bucketCount)
  let maxPeak = 0.001

  for (let i = 0; i < bucketCount; i++) {
    // Exact sample ranges so the last bucket ends on the last sample (no drift)
    const start = Math.floor((i * length) / bucketCount)
    const end = Math.max(start + 1, Math.floor(((i + 1) * length) / bucketCount))
    let peak = 0
    for (let j = start; j < end && j < length; j++) {
      const abs = Math.abs(sampleAt(j))
      if (abs > peak) peak = abs
    }
    peaks[i] = peak
    if (peak > maxPeak) maxPeak = peak
  }
  for (let i = 0; i < bucketCount; i++) peaks[i] /= maxPeak

  // 2. Per-frame RMS energy. Frame boundaries are computed exactly (44.1 kHz / 24 fps is not an
  // integer), otherwise beat markers drift later and later through a long track.
  const totalAudioFrames = Math.floor((length * fps) / sampleRate)
  const energy = new Float32Array(totalAudioFrames)
  let maxEnergy = 1e-6

  for (let f = 0; f < totalAudioFrames; f++) {
    const start = Math.floor((f * sampleRate) / fps)
    const end = Math.min(length, Math.max(start + 1, Math.floor(((f + 1) * sampleRate) / fps)))
    let sumSq = 0
    for (let j = start; j < end; j++) {
      const s = sampleAt(j)
      sumSq += s * s
    }
    energy[f] = Math.sqrt(sumSq / (end - start))
    if (energy[f] > maxEnergy) maxEnergy = energy[f]
  }

  // 3. Onset envelope at a fine, fixed rate (video frames are too coarse to measure tempo)
  const hop = Math.max(1, Math.round(sampleRate / ONSET_RATE))
  const onsetLen = Math.floor(length / hop)
  const onset = new Float32Array(onsetLen)
  let prevRms = 0
  for (let i = 0; i < onsetLen; i++) {
    let sumSq = 0
    const start = i * hop
    for (let j = start; j < start + hop; j++) {
      const v = sampleAt(j)
      sumSq += v * v
    }
    const rms = Math.sqrt(sumSq / hop)
    onset[i] = Math.max(0, rms - prevRms)
    prevRms = rms
  }

  const beatFrames = detectBeats(energy, fps, sensitivity)
  return { durationSec, peaks, beatFrames, energy, onset }
}

/**
 * Transient detector on per-frame loudness (sliding-window mean via prefix sums).
 * `sensitivity` 0..1: higher finds quieter and more frequent hits.
 */
export function detectBeats(energy: Float32Array, fps: number, sensitivity = DEFAULT_BEAT_SENSITIVITY): number[] {
  const s = Math.max(0, Math.min(1, sensitivity))
  const ratio = 2.0 - 1.1 * s // 0.5 -> 1.45, the original fixed threshold
  const n = energy.length
  let maxEnergy = 1e-6
  for (let f = 0; f < n; f++) if (energy[f] > maxEnergy) maxEnergy = energy[f]
  const prefix = new Float64Array(n + 1)
  for (let f = 0; f < n; f++) prefix[f + 1] = prefix[f] + energy[f]

  const beatFrames: number[] = []
  const windowRadius = Math.max(4, Math.round(fps * 0.25))
  const minGapFrames = Math.max(2, Math.round(fps * (0.2 - 0.1 * s)))
  // The absolute floor is relative to the loudest frame, so quiet masters still get beats
  const floor = maxEnergy * (0.2 - 0.16 * s)
  let lastBeat = -minGapFrames

  for (let f = 1; f < n; f++) {
    const from = Math.max(0, f - windowRadius)
    const to = Math.min(n - 1, f + windowRadius)
    const avg = (prefix[to + 1] - prefix[from]) / (to - from + 1)
    const isSpike = energy[f] > avg * ratio && energy[f] > floor && energy[f] >= energy[f - 1]
    if (isSpike && f - lastBeat >= minGapFrames) {
      // Walk to the true local peak so the marker lands on the hit, not the rising edge
      let peakFrame = f
      while (peakFrame + 1 < n && energy[peakFrame + 1] > energy[peakFrame]) peakFrame++
      beatFrames.push(peakFrame)
      lastBeat = peakFrame
      f = peakFrame
    }
  }
  return beatFrames
}

/** Value of `x` at fractional index `i` (linear interpolation, 0 outside) */
function sampleLinear(x: Float32Array, i: number): number {
  const a = Math.floor(i)
  if (a < 0 || a + 1 >= x.length) return 0
  const t = i - a
  return x[a] * (1 - t) + x[a + 1] * t
}

/**
 * Estimates a steady tempo from an onset envelope: autocorrelation for the rough period, then a
 * fine comb search over tempo and phase. Returns null when there is no clear pulse.
 */
export function estimateTempo(onset: Float32Array, rate = ONSET_RATE): { bpm: number; offsetSec: number } | null {
  const n = onset.length
  if (n < rate * 4) return null
  let mean = 0
  for (let i = 0; i < n; i++) mean += onset[i]
  mean /= n
  if (mean <= 0) return null

  // 1. Autocorrelation over 60–200 BPM
  const minLag = Math.floor((rate * 60) / 200)
  const maxLag = Math.ceil((rate * 60) / 60)
  const ac = new Float64Array(maxLag + 2)
  for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
    let sum = 0
    for (let i = 0; i + lag < n; i++) sum += (onset[i] - mean) * (onset[i + lag] - mean)
    ac[lag] = sum / (n - lag)
  }
  let best = minLag
  for (let lag = minLag; lag <= maxLag; lag++) if (ac[lag] > ac[best]) best = lag
  if (ac[best] <= 0) return null
  // Parabolic interpolation for a sub-sample period
  const y0 = ac[best - 1], y1 = ac[best], y2 = ac[best + 1]
  const denom = y0 - 2 * y1 + y2
  const lag = best + (denom !== 0 ? (0.5 * (y0 - y2)) / denom : 0)
  let bpm = (60 * rate) / lag
  while (bpm < 80) bpm *= 2
  while (bpm > 170) bpm /= 2

  // 2. Comb search: which tempo and phase put the most onset energy on the grid
  const score = (b: number, phase: number): number => {
    const period = (60 * rate) / b
    let sum = 0
    for (let t = phase; t < n; t += period) sum += sampleLinear(onset, t)
    return sum
  }
  let bestBpm = bpm
  let bestPhase = 0
  let bestScore = -1
  for (let b = bpm - 2; b <= bpm + 2 + 1e-9; b += 0.05) {
    const period = (60 * rate) / b
    for (let phase = 0; phase < period; phase += 1) {
      const sc = score(b, phase)
      if (sc > bestScore) {
        bestScore = sc
        bestBpm = b
        bestPhase = phase
      }
    }
  }
  // Refine the phase below one onset step
  for (let phase = bestPhase - 1; phase <= bestPhase + 1; phase += 0.1) {
    const sc = score(bestBpm, Math.max(0, phase))
    if (sc > bestScore) {
      bestScore = sc
      bestPhase = Math.max(0, phase)
    }
  }
  return { bpm: Math.round(bestBpm * 100) / 100, offsetSec: bestPhase / rate }
}

/** Beats of a steady grid, in music-file frames, covering 0..durationSec */
export function bpmGridFrames(bpm: number, offsetSec: number, durationSec: number, fps: number): number[] {
  if (!(bpm > 0) || !(durationSec > 0)) return []
  const period = 60 / bpm
  const first = offsetSec - Math.floor(offsetSec / period) * period
  const out: number[] = []
  for (let t = first; t <= durationSec + 1e-9 && out.length < 200_000; t += period) {
    const f = Math.round(t * fps)
    if (out.length === 0 || f > out[out.length - 1]) out.push(f)
  }
  return out
}

export function snapFrameToBeat(
  frame: number,
  beatFrames: number[],
  thresholdFrames = 3
): number {
  let closest = frame
  let minDist = thresholdFrames + 1

  for (const beat of beatFrames) {
    const dist = Math.abs(beat - frame)
    if (dist < minDist) {
      minDist = dist
      closest = beat
    }
    if (beat - frame > thresholdFrames) break // beatFrames is sorted
  }
  return closest
}
