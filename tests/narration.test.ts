import { test } from 'node:test'
import assert from 'node:assert/strict'
import { CaptionCue } from '../src/renderer/src/utils/captions'
import {
  fitSlidesToNarration,
  segmentNarration,
  slidesFromSegments,
  tokenize
} from '../src/renderer/src/utils/narrationSync'
import { Slide } from '../src/renderer/src/types/slide'
import { getSlideStartFrame, getTotalFrames } from '../src/renderer/src/utils/timeline'

/** A cue whose words are spread evenly between start and end */
function cue(id: string, start: number, end: number, text: string): CaptionCue {
  const ws = text.split(' ')
  const d = (end - start) / ws.length
  return { id, start, end, text, words: ws.map((w, i) => ({ text: w, start: start + i * d, end: start + (i + 1) * d - 0.02 })) }
}

// The transcription of tests/fixtures/speech.wav, as Whisper grouped it (the recording is a stock text-to-speech voice)
const CUES: CaptionCue[] = [
  cue('a', 0.14, 2.44, 'The main character finally snaps.'),
  cue('b', 2.68, 4.36, 'The whole sect trembles,'),
  cue('c', 4.6, 6.36, 'and nobody saw it coming.'),
  cue('d', 6.92, 8.56, 'Chapter 12 begins tonight.')
]

const slide = (id: string, durationFrames: number, text: string, extra: Partial<Slide> = {}): Slide => ({
  id,
  preset: 'black',
  durationFrames,
  text,
  ...extra
})

test('splits narration per line, per sentence and per pause', () => {
  assert.deepEqual(
    segmentNarration(CUES, 0, { split: 'line', minSec: 0 }).map((s) => s.text),
    ['The main character finally snaps.', 'The whole sect trembles,', 'and nobody saw it coming.', 'Chapter 12 begins tonight.']
  )
  const sentences = segmentNarration(CUES, 0, { split: 'sentence' })
  assert.deepEqual(sentences.map((s) => s.text), [
    'The main character finally snaps.',
    'The whole sect trembles, and nobody saw it coming.',
    'Chapter 12 begins tonight.'
  ])
  assert.equal(sentences[1].start, 2.68)
  assert.ok(Math.abs(sentences[1].end - 6.34) < 1e-9)
  // Only the half-second pause before "Chapter" is long enough
  assert.deepEqual(segmentNarration(CUES, 0, { split: 'pause', pauseSec: 0.5 }).map((s) => s.text.split(' ')[0]), ['The', 'Chapter'])
})

test('short pieces merge into the closest neighbour, long ones break at line ends', () => {
  const merged = segmentNarration(CUES, 0, { split: 'line', minSec: 2 })
  assert.deepEqual(merged.map((s) => s.text), [
    'The main character finally snaps.',
    'The whole sect trembles, and nobody saw it coming.',
    'Chapter 12 begins tonight.'
  ])
  // A sentence that never ends still breaks once it gets too long
  const run: CaptionCue[] = Array.from({ length: 6 }, (_, i) => cue(`r${i}`, i * 3, i * 3 + 2.9, 'and then and then'))
  const segs = segmentNarration(run, 0, { split: 'sentence', maxSec: 6 })
  assert.ok(segs.length >= 2 && segs.every((s) => s.end - s.start <= 9))
})

test('the voiceover offset moves the pieces on the timeline, and words before 0 are dropped', () => {
  const later = segmentNarration(CUES, 10, { split: 'sentence' })
  assert.equal(later[0].start, 10.14)
  const early = segmentNarration(CUES, -2.6, { split: 'sentence' })
  assert.equal(early[0].text, 'The whole sect trembles, and nobody saw it coming.')
})

test('new slides are cut just before each piece starts and end after the last word', () => {
  const segs = segmentNarration(CUES, 0, { split: 'sentence' })
  const base = slide('base', 30, 'Old', { subtext: 'x', sfx: 'snap', font: 'impact', animation: 'typewriter', layout: 'cols-2', panels: [{ text: 'p' }] })
  const out = slidesFromSegments(segs, base, { fps: 30, showText: true })
  assert.equal(out.length, 3)
  assert.equal(getSlideStartFrame(out, 0), 0)
  assert.equal(getSlideStartFrame(out, 1), Math.round(2.56 * 30))
  assert.equal(getSlideStartFrame(out, 2), Math.round(6.8 * 30))
  assert.equal(getTotalFrames(out), Math.round((8.54 + 0.6) * 30))
  assert.equal(out[1].text, 'The whole sect trembles, and nobody saw it coming.')
  // The look is kept, the words and the sound are not
  assert.equal(out[0].font, 'impact')
  assert.equal(out[0].animation, 'typewriter')
  assert.equal(out[0].sfx, 'none')
  assert.equal(out[0].subtext, undefined)
  assert.equal(out[0].panels, undefined)
  assert.equal(out[0].layout, 'single')
  assert.notEqual(out[0].id, out[1].id)
  // Blank slides, and a background clip that keeps playing underneath
  const blank = slidesFromSegments(segs, slide('v', 30, '', { bgImageSrc: 'media://local/C%3A/clip.mp4', bgVideoStart: 5 }), {
    fps: 30,
    showText: false
  })
  assert.deepEqual(blank.map((s) => s.text), ['', '', ''])
  assert.equal(blank[0].bgVideoStart, 5)
  assert.ok(Math.abs((blank[1].bgVideoStart ?? 0) - (5 + 77 / 30)) < 1e-9)
})

test('fitting: a slide whose words are spoken starts on them, flashes keep their length', () => {
  const slides = [
    slide('title', 60, 'The main character'),
    slide('flash', 4, '嘘', { preset: 'red' }),
    slide('mid', 90, 'Betrayal'),
    slide('ch', 60, 'Chapter 12')
  ]
  const r = fitSlidesToNarration(slides, CUES, 0, { fps: 30 })!
  assert.ok(r)
  assert.equal(r.matched, 1) // "Chapter 12"; the title is slide 1, which always starts at 0
  assert.equal(r.slides[1].durationFrames, 4)
  assert.equal(getSlideStartFrame(r.slides, 3), Math.round((6.92 - 0.12) * 30))
  assert.equal(getTotalFrames(r.slides), Math.round((8.54 + 0.6) * 30))
  // The flash + "Betrayal" start on a sentence end, not in the middle of a sentence
  assert.equal(getSlideStartFrame(r.slides, 1), Math.round(2.56 * 30))
  assert.equal(r.snapped, 1)
  assert.deepEqual(r.slides.map((s) => s.id), ['title', 'flash', 'mid', 'ch'])
})

test('fitting without text matching snaps every cut to a pause and keeps slides in order', () => {
  const slides = [slide('a', 30, ''), slide('b', 30, ''), slide('c', 30, '')]
  const r = fitSlidesToNarration(slides, CUES, 0, { fps: 30, matchText: false })!
  assert.equal(r.matched, 0)
  assert.equal(r.cuts, 2)
  assert.equal(r.snapped, 2)
  const cutsAt = [1, 2].map((i) => getSlideStartFrame(r.slides, i))
  const pauses = [2.56, 4.48, 6.8].map((t) => Math.round(t * 30))
  for (const c of cutsAt) assert.ok(pauses.includes(c), `cut at frame ${c} is not on a pause`)
  assert.ok(r.slides.every((s) => s.durationFrames > 0))
})

test('fitting from the selected slide leaves the earlier slides alone', () => {
  const slides = [slide('intro', 45, 'INTRO'), slide('x', 30, ''), slide('y', 30, 'nobody saw it coming')]
  const r = fitSlidesToNarration(slides, CUES, 1.5, { fps: 30, fromIndex: 1 })!
  assert.equal(r.slides[0], slides[0])
  assert.equal(getSlideStartFrame(r.slides, 1), 45)
  assert.equal(r.matched, 1)
  assert.equal(getSlideStartFrame(r.slides, 2), Math.round((4.6 + 1.5 + 1.76 / 5 - 0.12) * 30))
})

test('more slides than pauses still fit, with every slide at least a few frames long', () => {
  const slides = Array.from({ length: 40 }, (_, i) => slide(`s${i}`, 20, ''))
  const r = fitSlidesToNarration(slides, CUES, 0, { fps: 30 })!
  assert.equal(r.slides.length, 40)
  assert.ok(r.slides.every((s) => s.durationFrames >= 7))
  // 40 slides need at least 40 × 0.25 s, more than the 9 s of narration, so the end moves out
  assert.equal(getTotalFrames(r.slides), 300)
})

test('tokenize lower-cases words and splits CJK into characters', () => {
  assert.deepEqual(tokenize("The MC's “Sect”, 12!"), ['the', 'mcs', 'sect', '12'])
  assert.deepEqual(tokenize('真実だ ok'), ['真', '実', 'だ', 'ok'])
})
