/** Samples per second everything is measured at */
export const MUSIC_RATE = 44100
/** Onset strengths per second (ONSET_RATE in renderer/src/utils/audioWaveform.ts) */
const ONSETS_PER_SEC = 100

export interface MusicMeasure {
  durationSec: number
  /** Loudest sample of every 1/peaksPerSecond s */
  peaks: Float32Array
  /** Loudness of every video frame */
  energy: Float32Array
  /** Rise in loudness from one 1/100 s to the next */
  onset: Float32Array
}

/** Numbers appended one at a time, kept compactly */
class List {
  private a = new Float32Array(4096)
  length = 0
  push(v: number): void {
    if (this.length === this.a.length) {
      const b = new Float32Array(this.a.length * 2)
      b.set(this.a)
      this.a = b
    }
    this.a[this.length++] = v
  }
  done(gain: number): Float32Array {
    const out = this.a.slice(0, this.length)
    if (gain !== 1) for (let i = 0; i < out.length; i++) out[i] *= gain
    return out
  }
}

/**
 * Measures a song while it is being decoded: what the timeline draws and what beats and tempo are
 * found from. The samples themselves (over a gigabyte for an hour) are not kept.
 */
export class MusicMeter {
  private readonly peaks = new List()
  private readonly energy = new List()
  private readonly onset = new List()
  private n = 0
  private peak = 0
  private frameSum = 0
  private frameStart = 0
  private hopSum = 0
  private lastRms = 0
  private nextPeak: number
  private nextFrame: number
  private readonly hop = Math.round(MUSIC_RATE / ONSETS_PER_SEC)
  /** Bytes of a sample that was cut in two between chunks */
  private rest: Buffer = Buffer.alloc(0)

  constructor(
    private readonly fps: number,
    private readonly peaksPerSecond: number
  ) {
    this.nextPeak = this.end(0, peaksPerSecond)
    this.nextFrame = this.end(0, fps)
  }

  /** The sample at which piece `i` ends when a second has `perSecond` pieces */
  private end(i: number, perSecond: number): number {
    return Math.floor(((i + 1) * MUSIC_RATE) / perSecond)
  }

  /** Interleaved stereo 32-bit float samples, cut anywhere */
  push(chunk: Buffer): void {
    const all = this.rest.length ? Buffer.concat([this.rest, chunk]) : chunk
    const count = Math.floor(all.length / 8)
    this.rest = Buffer.from(all.subarray(count * 8))
    // Float32Array has to start on a multiple of 4
    const s = all.byteOffset % 4 ? new Float32Array(Uint8Array.from(all.subarray(0, count * 8)).buffer) : new Float32Array(all.buffer, all.byteOffset, count * 2)
    let { n, peak, frameSum, hopSum } = this
    let nextHop = (this.onset.length + 1) * this.hop
    for (let i = 0; i < count * 2; i += 2) {
      const v = (s[i] + s[i + 1]) * 0.5
      const a = v < 0 ? -v : v
      if (a > peak) peak = a
      const sq = v * v
      frameSum += sq
      hopSum += sq
      n++
      if (n === this.nextPeak) {
        this.peaks.push(peak)
        peak = 0
        this.nextPeak = this.end(this.peaks.length, this.peaksPerSecond)
      }
      if (n === this.nextFrame) {
        this.energy.push(Math.sqrt(frameSum / (n - this.frameStart)))
        frameSum = 0
        this.frameStart = n
        this.nextFrame = this.end(this.energy.length, this.fps)
      }
      if (n === nextHop) {
        const rms = Math.sqrt(hopSum / this.hop)
        this.onset.push(Math.max(0, rms - this.lastRms))
        this.lastRms = rms
        hopSum = 0
        nextHop += this.hop
      }
    }
    this.n = n
    this.peak = peak
    this.frameSum = frameSum
    this.hopSum = hopSum
  }

  /** `gain`: what the samples have to be multiplied by to be at the file's own level */
  done(gain = 1): MusicMeasure {
    if (this.peak > 0) this.peaks.push(this.peak)
    return { durationSec: this.n / MUSIC_RATE, peaks: this.peaks.done(gain), energy: this.energy.done(gain), onset: this.onset.done(gain) }
  }
}
