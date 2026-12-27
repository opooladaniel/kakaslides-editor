import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MUSIC_RATE, MusicMeter } from '../src/main/musicMeter'
import { analyzeAudioTrack, detectBeats, estimateTempo } from '../src/renderer/src/utils/audioWaveform'

/** 24.3 s of drum-like hits at 120 beats a minute over a quiet tone, left and right different */
function song(): { l: Float32Array; r: Float32Array; bytes: Buffer } {
  const n = Math.round(24.3 * MUSIC_RATE)
  const both = new Float32Array(n * 2)
  const l = new Float32Array(n)
  const r = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const t = i / MUSIC_RATE
    const hit = Math.exp(-((t + 0.25) % 0.5) * 30)
    l[i] = 0.7 * hit * Math.sin(i * 0.05) + 0.03 * Math.sin(i * 0.02)
    r[i] = 0.5 * hit * Math.sin(i * 0.05) + 0.02 * Math.sin(i * 0.031)
    both[i * 2] = l[i]
    both[i * 2 + 1] = r[i]
  }
  return { l, r, bytes: Buffer.from(both.buffer) }
}

function measure(bytes: Buffer, fps: number) {
  const meter = new MusicMeter(fps, 120)
  // Pieces of awkward sizes, as they come out of a pipe
  for (let at = 0, k = 0; at < bytes.length; k++) {
    const size = [65536, 13, 8191, 1, 40000][k % 5]
    meter.push(bytes.subarray(at, at + size))
    at += size
  }
  return meter.done()
}

const near = (a: ArrayLike<number>, b: ArrayLike<number>, by: number, what: string): void => {
  assert.equal(a.length, b.length, `${what}: how many`)
  for (let i = 0; i < a.length; i++) assert.ok(Math.abs(a[i] - b[i]) <= by, `${what} ${i}: ${a[i]} / ${b[i]}`)
}

test('measuring a song while decoding gives the same beats, tempo and waveform as having all of it', async () => {
  const { l, r, bytes } = song()
  // The old way, with the browser's decoder stood in for
  const g = globalThis as unknown as Record<string, unknown>
  const had = [g.fetch, g.OfflineAudioContext]
  g.fetch = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(0) })
  g.OfflineAudioContext = class {
    async decodeAudioData() {
      return { length: l.length, numberOfChannels: 2, sampleRate: MUSIC_RATE, duration: l.length / MUSIC_RATE, getChannelData: (c: number) => (c ? r : l) }
    }
  }
  try {
    for (const fps of [24, 30, 60]) {
      const old = await analyzeAudioTrack('x', fps)
      const now = measure(bytes, fps)
      assert.ok(Math.abs(now.durationSec - old.durationSec) < 1e-9)
      near(now.energy, old.energy, 1e-6, 'energy')
      near(now.onset, old.onset, 1e-6, 'onset')
      const oldBeats = detectBeats(old.energy, fps)
      assert.deepEqual(detectBeats(now.energy, fps), oldBeats)
      assert.ok(oldBeats.length > 40)
      const max = now.peaks.reduce((a, b) => Math.max(a, b), 0)
      near(now.peaks.map((p) => p / max), old.peaks, 0.05, 'peak')
    }
    assert.equal(Math.round(estimateTempo(measure(bytes, 30).onset)!.bpm), 120)
  } finally {
    ;[g.fetch, g.OfflineAudioContext] = had
  }
})
