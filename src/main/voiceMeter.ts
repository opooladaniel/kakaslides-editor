/** Loudness windows this long (the editor finds speech from them, see renderer/src/utils/speech.ts) */
export const WINDOW_SEC = 0.02

/**
 * Measures a recording while it is being decoded: the loudness of every 20 ms and the peaks for
 * the waveform. Nothing else is kept, so an hour of audio takes a few hundred kilobytes instead of
 * the gigabyte its samples take.
 */
export class VoiceMeter {
  private rms: number[] = []
  private peaks: number[] = []
  private frames = 0
  private sum = 0
  private peak = 0
  private readonly win: number
  private nextPeak: number
  /** Bytes of a sample that was cut in two between chunks */
  private rest: Buffer = Buffer.alloc(0)

  constructor(
    private readonly sampleRate: number,
    private readonly peaksPerSecond: number
  ) {
    this.win = Math.round(sampleRate * WINDOW_SEC)
    this.nextPeak = this.peakEnd(0)
  }

  private peakEnd(i: number): number {
    return Math.floor(((i + 1) * this.sampleRate) / this.peaksPerSecond)
  }

  /** Interleaved stereo 32-bit float samples, cut anywhere */
  push(chunk: Buffer): void {
    const all = this.rest.length ? Buffer.concat([this.rest, chunk]) : chunk
    const n = Math.floor(all.length / 8)
    this.rest = Buffer.from(all.subarray(n * 8))
    // Float32Array has to start on a multiple of 4
    const s = all.byteOffset % 4 ? new Float32Array(Uint8Array.from(all.subarray(0, n * 8)).buffer) : new Float32Array(all.buffer, all.byteOffset, n * 2)
    let { frames, sum, peak } = this
    let nextWin = (this.rms.length + 1) * this.win
    for (let i = 0; i < n * 2; i += 2) {
      const l = s[i]
      const r = s[i + 1]
      const m = (l + r) / 2
      sum += m * m
      const a = Math.max(l < 0 ? -l : l, r < 0 ? -r : r)
      if (a > peak) peak = a
      frames++
      if (frames === nextWin) {
        this.rms.push(Math.sqrt(sum / this.win))
        sum = 0
        nextWin += this.win
      }
      if (frames === this.nextPeak) {
        this.peaks.push(peak)
        peak = 0
        this.nextPeak = this.peakEnd(this.peaks.length)
      }
    }
    this.frames = frames
    this.sum = sum
    this.peak = peak
  }

  /** `gain`: what the samples have to be multiplied by to be at the file's own level */
  done(gain = 1): { durationSec: number; rms: Float32Array; peaks: Float32Array } {
    if (this.peak > 0) this.peaks.push(this.peak)
    return { durationSec: this.frames / this.sampleRate, rms: Float32Array.from(this.rms, (v) => v * gain), peaks: Float32Array.from(this.peaks, (v) => v * gain) }
  }
}
