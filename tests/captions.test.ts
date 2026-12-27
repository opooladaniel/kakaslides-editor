import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  captionAt,
  normalizeCaptions,
  normalizeCaptionStyle,
  parseSubtitles,
  serializeSrt,
  shiftCaptions,
  wordsOf
} from '../src/renderer/src/utils/captions'

const SRT = `1
00:00:01,000 --> 00:00:03,500
The MC finally snaps,
and the sect trembles.

2
00:00:04,000 --> 00:00:05,000
<i>Three</i> &amp; four.

3
00:01:02,250 --> 00:01:04,000
Later line`

test('parses SRT with multi-line cues, tags and entities', () => {
  const cues = parseSubtitles(SRT)
  assert.equal(cues.length, 3)
  assert.equal(cues[0].start, 1)
  assert.equal(cues[0].end, 3.5)
  assert.equal(cues[0].text, 'The MC finally snaps,\nand the sect trembles.')
  assert.equal(cues[1].text, 'Three & four.')
  assert.equal(cues[2].start, 62.25)
})

test('parses WebVTT including word timestamps, and drops repeated rolling lines', () => {
  const vtt = `WEBVTT
Kind: captions

00:00:00.500 --> 00:00:02.000 align:start position:0%
Hello<00:00:01.000><c> brave</c><00:00:01.500><c> world</c>

00:00:02.000 --> 00:00:03.000
plain cue

00:00:02.000 --> 00:00:03.000
plain cue`
  const cues = parseSubtitles(vtt)
  assert.equal(cues.length, 2)
  assert.deepEqual(
    cues[0].words?.map((w) => [w.text, w.start, w.end]),
    [
      ['Hello', 0.5, 1],
      ['brave', 1, 1.5],
      ['world', 1.5, 2]
    ]
  )
  assert.equal(cues[0].text, 'Hello brave world')
})

test('estimated word timings fill the cue in order', () => {
  const [cue] = parseSubtitles(SRT)
  const words = wordsOf(cue)
  assert.equal(words.length, 8)
  assert.equal(words[0].start, 1)
  assert.ok(Math.abs(words[words.length - 1].end - 3.5) < 1e-9)
  for (let i = 1; i < words.length; i++) assert.ok(words[i].start >= words[i - 1].start)
  // the word after a comma waits a little longer than a same-length word without one
  assert.ok(words[3].end - words[3].start > words[2].end - words[2].start)
})

test('captionAt finds the cue and spoken word, and nothing in gaps', () => {
  const cues = parseSubtitles(SRT)
  assert.equal(captionAt(cues, 0.5), null)
  const a = captionAt(cues, 1.01)
  assert.equal(a?.cue.text.startsWith('The MC'), true)
  assert.equal(a?.wordIndex, 0)
  assert.equal(captionAt(cues, 3.6), null)
  assert.equal(captionAt(cues, 3.49)?.wordIndex, 7)
  assert.equal(captionAt(cues, 63)?.cue.text, 'Later line')
  assert.equal(captionAt([], 1), null)
})

test('SRT round trip and shifting', () => {
  const cues = parseSubtitles(SRT)
  const again = parseSubtitles(serializeSrt(cues))
  assert.deepEqual(
    again.map((c) => [c.start, c.end, c.text]),
    cues.map((c) => [c.start, c.end, c.text])
  )
  const shifted = shiftCaptions(cues, -2)
  assert.equal(shifted.length, 3)
  assert.equal(shifted[0].start, 0) // clamped
  assert.equal(shifted[0].end, 1.5)
  assert.equal(shiftCaptions(cues, -10).length, 1) // the first two fall off the start
})

test('validators clean untrusted project data', () => {
  const cues = normalizeCaptions([
    { id: 'a', start: 2, end: 1, text: 'x' },
    { start: 'nope', end: 3, text: 'bad' },
    { id: 'a', start: 0, end: 1, text: 'dup id', words: [{ text: 'dup', start: 0, end: 0.5 }, { bogus: 1 }] }
  ])
  assert.equal(cues.length, 2)
  assert.equal(cues[0].text, 'dup id') // sorted by start
  assert.notEqual(cues[0].id, 'a')
  assert.equal(cues[0].words?.length, 1)
  assert.ok(cues[1].end > cues[1].start)
  const style = normalizeCaptionStyle({ mode: 'karaoke', size: 99, color: 'red', font: 'pixel', maxWords: 0 })
  assert.equal(style.size, 3)
  assert.equal(style.color, '#FFFFFF')
  assert.equal(style.font, 'pixel')
  assert.equal(style.maxWords, 1)
})

import { detectSpeech, duckGainAt, scheduleDucking } from '../src/renderer/src/utils/speech'

test('speech detection finds talking, bridges short pauses, ignores noise', () => {
  const sr = 8000
  const sig = new Float32Array(sr * 6)
  let seed = 7
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5) * 0.004
  for (let i = 0; i < sig.length; i++) {
    const t = i / sr
    // speech 1.0–2.0 s, a 0.2 s breath, 2.2–3.0 s; then silence; speech 4.5–5.0 s
    const talking = (t >= 1 && t < 2) || (t >= 2.2 && t < 3) || (t >= 4.5 && t < 5)
    sig[i] = noise() + (talking ? 0.3 * Math.sin(2 * Math.PI * 220 * t) : 0)
  }
  const r = detectSpeech([sig], sr)
  assert.equal(r.length, 2)
  assert.ok(Math.abs(r[0].start - 0.92) < 0.05, `start ${r[0].start}`)
  assert.ok(Math.abs(r[0].end - 3.25) < 0.05, `end ${r[0].end}`)
  assert.ok(Math.abs(r[1].start - 4.42) < 0.05)
  assert.equal(detectSpeech([new Float32Array(sr)], sr).length, 0) // pure silence
})

test('ducking curve: full volume away from speech, ducked during it, smooth ramps', () => {
  const regions = [{ start: 2, end: 4 }]
  assert.equal(duckGainAt(regions, 0, 0.3), 1)
  assert.ok(Math.abs(duckGainAt(regions, 3, 0.3) - 0.3) < 1e-9)
  const mid = duckGainAt(regions, 1.94, 0.3)
  assert.ok(mid < 1 && mid > 0.3)
  assert.equal(duckGainAt(regions, 5, 0.3), 1)

  const calls: [string, number, number][] = []
  const param = {
    setValueAtTime: (v: number, t: number) => calls.push(['set', v, t]),
    linearRampToValueAtTime: (v: number, t: number) => calls.push(['ramp', v, t])
  } as unknown as AudioParam
  // voice starts 1 s into the timeline; output starts at timeline 0
  scheduleDucking(param, regions, 0.25, (t) => t + 1, 10)
  assert.deepEqual(calls[0], ['set', 1, 0])
  assert.ok(calls.some(([k, v, t]) => k === 'ramp' && v === 0.25 && Math.abs(t - 3) < 1e-9))
  assert.ok(calls.some(([k, v, t]) => k === 'ramp' && v === 1 && Math.abs(t - 5.35) < 1e-9))
})

/** A stand-in AudioParam that plays its events back the way Web Audio does: sorted by time, a ramp runs from the event before it. */
function fakeParam() {
  const events: { kind: 'set' | 'ramp'; v: number; t: number }[] = []
  const add = (kind: 'set' | 'ramp') => (v: number, t: number) => {
    let i = events.length
    while (i > 0 && events[i - 1].t > t) i--
    events.splice(i, 0, { kind, v, t })
  }
  const valueAt = (t: number): number => {
    let v = 1
    for (let i = 0; i < events.length; i++) {
      const e = events[i]
      if (e.t <= t) {
        v = e.v
        continue
      }
      if (e.kind === 'ramp' && i > 0) {
        const p = events[i - 1]
        return p.v + ((e.v - p.v) * (t - p.t)) / (e.t - p.t)
      }
      return v
    }
    return v
  }
  return { param: { setValueAtTime: add('set'), linearRampToValueAtTime: add('ramp') } as unknown as AudioParam, valueAt, events }
}

test('ducking in the export follows the same curve as the preview, also when stretches of speech are close together', () => {
  const duck = 0.3
  for (const gap of [0.05, 0.1, 0.17, 0.25, 0.33, 0.4, 0.47, 0.6, 1.5]) {
    const regions = [
      { start: 1, end: 3 },
      { start: 3 + gap, end: 6 },
      { start: 6 + gap * 2, end: 7.5 + gap * 2 }
    ]
    const { param, valueAt, events } = fakeParam()
    scheduleDucking(param, regions, duck, (t) => t, 12)
    // No event is written out of order (the old code relied on that and got it wrong)
    for (let i = 1; i < events.length; i++) assert.ok(events[i].t >= events[i - 1].t, `gap ${gap}: events out of order`)
    for (let t = 0; t <= 11.5; t += 0.01) {
      const want = duckGainAt(regions, t, duck)
      assert.ok(Math.abs(valueAt(t) - want) < 1e-6, `gap ${gap} at ${t.toFixed(2)} s: export ${valueAt(t)}, preview ${want}`)
    }
    // The music stays down under the second stretch of speech
    assert.ok(Math.abs(valueAt(4.5) - duck) < 1e-9, `gap ${gap}: music at ${valueAt(4.5)} under speech`)
  }
  // Speech that starts before the output does: ducked from the first sample
  const early = fakeParam()
  scheduleDucking(early.param, [{ start: 0, end: 2 }], duck, (t) => t - 1, 5)
  assert.ok(Math.abs(early.valueAt(0) - duck) < 1e-9)
  assert.ok(Math.abs(early.valueAt(0.5) - duck) < 1e-9)
  assert.ok(Math.abs(early.valueAt(3) - 1) < 1e-9)
})

import { captionView } from '../src/renderer/src/renderer/renderSlide'
import { DEFAULT_CAPTION_STYLE } from '../src/renderer/src/utils/captions'

test('a word-by-word caption is never drawn oversized before its first word starts', () => {
  // A cue that starts a second before its first word (imported subtitles, or after fixing captions from a script)
  const cues = parseSubtitles('WEBVTT\n\n00:00:01.000 --> 00:00:04.000\n<00:00:02.000>Late <00:00:03.000>start\n')
  assert.equal(cues[0].start, 1)
  assert.equal(cues[0].words?.[0].start, 2)
  const input = { cues, style: { ...DEFAULT_CAPTION_STYLE, enabled: true, mode: 'word' as const }, offsetSec: 0 }
  for (let frame = 30; frame < 120; frame++) {
    const view = captionView(input, frame, 30)
    assert.ok(view, `a caption shows at frame ${frame}`)
    assert.ok(view.pop >= 0 && view.pop <= 1, `pop ${view.pop} at frame ${frame}`)
  }
})

import { wordsToCues } from '../src/renderer/src/utils/captions'

test('wordsToCues splits on sentences, pauses and length, keeping word timings', () => {
  // Real Whisper output for tests/fixtures/speech.wav (whisper-base)
  const raw = 'The@0.14-0.40 main@0.40-0.92 character@0.92-1.46 finally@1.46-1.96 snaps.@1.96-2.44 The@2.68-2.94 whole@2.94-3.32 sect@3.32-3.76 trembles,@3.76-4.36 and@4.60-4.94 nobody@4.94-5.30 saw@5.30-5.50 it@5.50-5.86 coming.@5.86-6.22 Chapter@6.92-7.28 12@7.28-7.76 begins@7.76-8.14 to@8.14-8.44 hide.@8.44-8.56'
  const words = raw.split(' ').map((tok) => {
    const [text, times] = tok.split('@')
    const [a, b] = times.split('-').map(Number)
    return { text, start: a, end: b }
  })
  const cues = wordsToCues(words)
  assert.deepEqual(cues.map((c) => c.text), [
    'The main character finally snaps.',
    'The whole sect trembles,', // long line breaks at the comma, not before the last word
    'and nobody saw it coming.',
    'Chapter 12 begins to hide.'
  ])
  assert.equal(cues[0].start, 0.14)
  assert.equal(cues[0].end, 2.44)
  assert.equal(cues[0].words?.length, 5)
  // Japanese words join without spaces
  const ja = wordsToCues([
    { text: '真実', start: 0, end: 0.5 },
    { text: 'は', start: 0.5, end: 0.6 },
    { text: '嘘', start: 0.6, end: 1 }
  ])
  assert.equal(ja[0].text, '真実は嘘')
})
