import { test } from 'node:test'
import assert from 'node:assert/strict'
import { VoiceMeter } from '../src/main/voiceMeter'
import { detectSpeech, speechRegions } from '../src/renderer/src/utils/speech'

const RATE = 44100

/** Stereo "speech": bursts of tone over a little noise */
function recording(seconds: number): { l: Float32Array; r: Float32Array; bytes: Buffer } {
  const n = Math.round(seconds * RATE)
  const l = new Float32Array(n)
  const r = new Float32Array(n)
  let seed = 7
  for (let i = 0; i < n; i++) {
    seed = (seed * 16807) % 2147483647
    const talking = (i / RATE) % 3 < 1.8
    const v = (talking ? 0.5 * Math.sin(i * 0.05) : 0) + (seed / 2147483647 - 0.5) * 0.004
    l[i] = v
    r[i] = v * 0.8
  }
  const both = new Float32Array(n * 2)
  for (let i = 0; i < n; i++) {
    both[i * 2] = l[i]
    both[i * 2 + 1] = r[i]
  }
  return { l, r, bytes: Buffer.from(both.buffer) }
}

test('measuring while decoding finds the same speech as having all the samples', () => {
  const { l, r, bytes } = recording(20.5)
  const meter = new VoiceMeter(RATE, 120)
  // Pieces of awkward sizes, as they come out of a pipe
  for (let at = 0, k = 0; at < bytes.length; k++) {
    const size = [65536, 13, 8191, 1, 40000][k % 5]
    meter.push(bytes.subarray(at, at + size))
    at += size
  }
  const out = meter.done()
  assert.ok(Math.abs(out.durationSec - 20.5) < 1e-3)
  const whole = detectSpeech([l, r], RATE)
  assert.ok(whole.length >= 6)
  assert.deepEqual(speechRegions(out.rms, out.durationSec), whole)
  assert.equal(out.peaks.length, 20.5 * 120)
  // Each peak is the loudest sample of its 1/120 s
  for (const b of [0, 5, 100, 400, 2000]) {
    let p = 0
    for (let i = Math.floor((b * RATE) / 120); i < Math.floor(((b + 1) * RATE) / 120); i++) p = Math.max(p, Math.abs(l[i]), Math.abs(r[i]))
    assert.equal(out.peaks[b], p)
  }
})

test('an empty recording measures as nothing', () => {
  const out = new VoiceMeter(RATE, 120).done()
  assert.equal(out.durationSec, 0)
  assert.equal(out.peaks.length, 0)
  assert.deepEqual(speechRegions(out.rms, 0), [])
})
