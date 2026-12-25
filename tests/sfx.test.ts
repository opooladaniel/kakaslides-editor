import { test } from 'node:test'
import assert from 'node:assert/strict'
import { sfxEvents } from '../src/renderer/src/utils/sfxEngine'
import { bpmGridFrames, detectBeats, estimateTempo } from '../src/renderer/src/utils/audioWaveform'
import { normalizeSlides, SFX_TYPES, Slide } from '../src/renderer/src/types/slide'
import { SFX_SAMPLES } from '../src/renderer/src/utils/sfxSamples'

const slide = (id: string, frames: number, extra: Partial<Slide> = {}): Slide => ({ id, preset: 'black', durationFrames: frames, text: id, ...extra })

test('every built-in sound ships as a recording', () => {
  for (const t of SFX_TYPES) {
    if (t === 'none' || t === 'custom' || t === 'typing') continue
    assert.ok(SFX_SAMPLES[t] && SFX_SAMPLES[t].startsWith('T2dnUw'), `${t} is an Ogg file`)
  }
  for (let i = 0; i < 8; i++) assert.ok(SFX_SAMPLES[`key${i}`], `typewriter key ${i}`)
})

test('projects with the old synthesised sounds load with the closest recording', () => {
  const slides = normalizeSlides(
    ['snap', 'thud', 'flick', 'boom', 'glitch', 'riser', 'hit', 'shutter', 'ding'].map((sfx, i) => ({ id: `s${i}`, preset: 'black', durationFrames: 10, text: '', sfx }))
  )
  assert.deepEqual(slides.map((s) => s.sfx), ['clapper', 'drum', 'page', 'drum', 'burst', 'whoosh', 'drum', 'shutter', 'ding'])
})

test('sound events follow slide starts, per-slide offsets and the whoosh lead-in', () => {
  const slides = [
    slide('a', 30, { sfx: 'shutter' }),
    slide('b', 30),
    slide('c', 30, { sfx: 'drum', sfxOffset: 0.25 }),
    slide('d', 30, { sfx: 'whoosh' }),
    slide('e', 30, { sfx: 'custom' }), // no file picked: silent
    slide('f', 30, { sfx: 'shutter', sfxOffset: -0.5 })
  ]
  const ev = sfxEvents(slides, 30)
  assert.deepEqual(
    ev.map((e) => [e.slide.id, Number(e.timeSec.toFixed(3))]),
    [
      ['a', 0],
      ['c', 2.25],
      ['d', 2.73], // 3 s minus the whoosh's 0.27 s lead, so its rush lands on the cut
      ['f', 4.5]
    ]
  )
})

test('slide sound fields are validated', () => {
  const [s] = normalizeSlides([
    { id: 'x', preset: 'black', durationFrames: 10, text: '', sfx: 'custom', sfxSrc: 'media://local/C%3A/a.wav', sfxGain: 9, sfxOffset: -10 }
  ])
  assert.equal(s.sfx, 'custom')
  assert.equal(s.sfxSrc, 'media://local/C%3A/a.wav')
  assert.equal(s.sfxGain, 2)
  assert.equal(s.sfxOffset, -3)
  const [r] = normalizeSlides([{ id: 'y', preset: 'black', durationFrames: 10, text: '', sfx: 'custom', sfxSrc: 'https://evil.example/x.wav', sfxGain: 1, sfxOffset: 0 }])
  assert.equal(r.sfxSrc, undefined, 'no web URLs')
  assert.equal(r.sfxGain, undefined, 'default volume is not stored')
  assert.equal(r.sfxOffset, undefined)
})

test('beat sensitivity: more sensitive finds at least as many beats', () => {
  // loud hits every 15 frames, quieter ones in between
  const energy = new Float32Array(600).fill(0.02)
  for (let f = 0; f < 600; f++) {
    if (f % 15 === 5) energy[f] = 1
    else if (f % 15 === 12) energy[f] = 0.3
  }
  const few = detectBeats(energy, 30, 0)
  const mid = detectBeats(energy, 30, 0.5)
  const many = detectBeats(energy, 30, 1)
  assert.ok(few.length <= mid.length && mid.length <= many.length, `${few.length} ${mid.length} ${many.length}`)
  assert.ok(few.length >= 40 && few.length <= 41, `least sensitive keeps only the loud hits (${few.length})`)
  assert.ok(many.length >= 79, `most sensitive also finds the quiet ones (${many.length})`)
})

test('tempo estimate finds 128 BPM and its phase', () => {
  const rate = 100
  const onset = new Float32Array(rate * 30)
  let seed = 3
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647)
  for (let i = 0; i < onset.length; i++) onset[i] = rnd() * 0.05
  const period = 60 / 128
  for (let t = 0.37; t < 30; t += period) {
    const i = t * rate
    const a = Math.floor(i)
    onset[a] += (1 - (i - a))
    onset[a + 1] += i - a
  }
  const est = estimateTempo(onset, rate)
  assert.ok(est)
  assert.ok(Math.abs(est.bpm - 128) < 0.15, `bpm ${est.bpm}`)
  const phaseErr = Math.abs(((est.offsetSec - 0.37 + period / 2) % period + period) % period - period / 2)
  assert.ok(phaseErr < 0.02, `phase off by ${phaseErr}`)
  assert.equal(estimateTempo(new Float32Array(100)), null, 'too short')
})

test('BPM grid covers the song from its phase', () => {
  const g = bpmGridFrames(120, 1.25, 4, 30)
  // beats at 0.25, 0.75, ... 3.75 s
  assert.deepEqual(g, [8, 23, 38, 53, 68, 83, 98, 113])
  assert.deepEqual(bpmGridFrames(0, 0, 10, 30), [])
})
