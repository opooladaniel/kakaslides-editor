import { test } from 'node:test'
import assert from 'node:assert/strict'
import { integratedLufs, levelTo, musicUnderVoiceDb, musicVolumeFor, peakDb, listeningWindows, lufsOfWindows } from '../src/renderer/src/utils/loudness'

const SR = 48000
const sine = (hz: number, amp: number, sec: number): Float32Array => {
  const a = new Float32Array(Math.round(sec * SR))
  for (let i = 0; i < a.length; i++) a[i] = amp * Math.sin((2 * Math.PI * hz * i) / SR)
  return a
}
const near = (got: number, want: number, tol: number, what: string): void => assert.ok(Math.abs(got - want) <= tol, `${what}: got ${got.toFixed(2)}, want ${want}`)

test('loudness: the standard check tones read what BS.1770 says they must', () => {
  // A full-scale 997 Hz sine in one channel is -3.01 LUFS; in both channels 0.0 LUFS
  near(integratedLufs([sine(997, 1, 5)], SR), -3.01, 0.1, 'one channel')
  near(integratedLufs([sine(997, 1, 5), sine(997, 1, 5)], SR), 0, 0.1, 'two channels')
  // 20 dB down reads 20 lower
  near(integratedLufs([sine(997, 0.1, 5), sine(997, 0.1, 5)], SR), -20, 0.1, '-20 dB')
  assert.equal(integratedLufs([new Float32Array(SR * 2)], SR), -Infinity, 'silence has no loudness')
})

test('loudness: pauses do not pull the figure down (gating)', () => {
  const talk = sine(997, 0.1, 6)
  const withPauses = new Float32Array(SR * 20)
  withPauses.set(talk, 0)
  withPauses.set(talk, SR * 12)
  near(integratedLufs([withPauses, withPauses], SR), -20, 0.3, 'speech with long silences')
})

test('loudness: a long sound is judged from windows spread over it', () => {
  const long = sine(440, 0.2, 200)
  const full = integratedLufs([long, long], SR)
  const quick = integratedLufs([long, long], SR, { maxSeconds: 30 })
  near(quick, full, 0.2, 'sampled against full')
})

test('levelTo brings a mix to -14 LUFS, and stops at the peaks instead of clipping', () => {
  const quiet = [sine(997, 0.05, 5), sine(997, 0.05, 5)]
  const r = levelTo(quiet, SR, -14)
  assert.ok(r && !r.held)
  near(integratedLufs(quiet, SR), -14, 0.1, 'after levelling')
  const loud = [sine(997, 0.9, 5), sine(997, 0.9, 5)]
  levelTo(loud, SR, -14)
  near(integratedLufs(loud, SR), -14, 0.1, 'turned down')
  // A mix with one tall peak cannot be turned up to the target: it is held at -1 dB peak
  const peaky = [sine(997, 0.01, 5), sine(997, 0.01, 5)]
  peaky[0][1000] = 0.8
  const h = levelTo(peaky, SR, -14)
  assert.ok(h && h.held, 'held by the peak')
  near(peakDb(peaky), -1, 0.05, 'peak after levelling')
  assert.equal(levelTo([new Float32Array(SR)], SR), null, 'silence is left alone')
})

test('music under the voice: the gap, and the volume that gives 20 dB', () => {
  // Voice at -18, music at -16 when the slider is at 100%
  near(musicUnderVoiceDb(-18, -16, 1, false, 0.3) as number, -2, 0.01, 'music louder than the voice')
  near(musicUnderVoiceDb(-18, -16, 0.3, true, 0.3) as number, 18.9, 0.1, 'slider 30% and ducked to 30%')
  const v = musicVolumeFor(-18, -16, false, 0.3) as number
  near(v, 0.08, 0.006, 'volume for 20 dB under, no ducking')
  near(musicUnderVoiceDb(-18, -16, v, false, 0.3) as number, 20, 0.5, 'and it gives about 20')
  // With ducking to 30% the slider can sit higher for the same gap
  near(musicVolumeFor(-18, -16, true, 0.3) as number, 0.26, 0.011, 'with ducking')
  assert.equal(musicVolumeFor(-18, -60, false, 1), 1, 'quiet music is never pushed past full')
  assert.equal(musicVolumeFor(-Infinity, -16, false, 1), null)
})

test('listening to windows cut out of a long sound gives the same figure as having all of it', () => {
  const rate = 48000
  const seconds = 400
  const ch = new Float32Array(rate * seconds)
  let seed = 5
  for (let i = 0; i < ch.length; i++) {
    seed = (seed * 16807) % 2147483647
    const t = i / rate
    // Loud and quiet stretches, with pauses
    const level = t % 5 < 1 ? 0 : 0.05 + 0.3 * Math.abs(Math.sin(t * 0.05))
    ch[i] = level * (Math.sin(i * 0.03) * 0.6 + (seed / 2147483647 - 0.5) * 0.8)
  }
  const whole = integratedLufs([ch, ch], rate, { maxSeconds: 60 })
  const lead = 0.5
  const windows = listeningWindows(seconds, 60).map((w) => {
    const cut = ch.slice(Math.round((w.start - lead) * rate), Math.round((w.start + w.dur) * rate))
    return { channels: [cut, cut], leadSec: lead }
  })
  assert.equal(windows.length, 20)
  assert.ok(Math.abs(lufsOfWindows(windows, rate) - whole) < 0.02)
})
