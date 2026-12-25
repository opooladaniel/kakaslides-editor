import { test } from 'node:test'
import assert from 'node:assert/strict'
import { matchCaptionsToScript, scriptWords } from '../src/renderer/src/utils/scriptMatch'
import { CaptionCue, wordsToCues } from '../src/renderer/src/utils/captions'

/** Fake transcription: each word 0.3 s, a 1 s pause after "|" */
function heard(text: string): CaptionCue[] {
  let t = 0
  const words = []
  for (const w of text.split(/\s+/)) {
    if (w === '|') {
      t += 1
      continue
    }
    words.push({ text: w, start: t, end: t + 0.28 })
    t += 0.3
  }
  return wordsToCues(words)
}
const texts = (cues: CaptionCue[]) => cues.map((c) => c.text)

test('names the recogniser misheard are replaced by the script, on the same timings', () => {
  const cues = heard('When you think of ruin, you think of Chin Row Wen. | He is the cruelest villain in Ora Zhia Leni.')
  const script = 'When you think of ruin, you think of Qin Rowen.\n\nHe is the cruelest villain in Oro Zia Len E.'
  const r = matchCaptionsToScript(cues, script)
  assert.equal(r.problem, undefined)
  // The caption lines stay where they were; only the words inside them change
  assert.equal(texts(r.cues).join(' '), 'When you think of ruin, you think of Qin Rowen. He is the cruelest villain in Oro Zia Len E.')
  assert.deepEqual(r.cues.map((c) => [c.id, c.start]), cues.map((c) => [c.id, c.start]))
  const before = cues.flatMap((c) => c.words!)
  const after = r.cues.flatMap((c) => c.words!)
  // "Qin Rowen." takes the time of "Chin Row Wen."
  const first = after.find((w) => w.text === 'Qin')!
  const last = after.find((w) => w.text === 'Rowen.')!
  assert.ok(Math.abs(first.start - before.find((w) => w.text === 'Chin')!.start) < 1e-9)
  assert.ok(Math.abs(last.end - before.find((w) => w.text === 'Wen.')!.end) < 1e-9)
  // Word times never go backwards
  for (const c of r.cues) for (let i = 1; i < c.words!.length; i++) assert.ok(c.words![i].start >= c.words![i - 1].start - 1e-9)
  assert.ok(r.changedCues >= 2)
  assert.ok(r.examples.some((e) => e.from === 'Chin Row Wen.' && e.to === 'Qin Rowen.'))
  assert.ok(r.coverage > 0.6)
})

test('punctuation and capitals come from the script without counting as changed words', () => {
  const cues = heard('i refuse to die here he said')
  const r = matchCaptionsToScript(cues, '"I refuse to die here," he said.')
  assert.deepEqual(texts(r.cues), ['"I refuse to die here," he said.'])
  assert.equal(r.changedWords, 0)
  assert.equal(r.changedCues, 1)
  assert.deepEqual(r.examples, [])
})

test('what was heard but is not in the script stays; script passages never spoken are not added', () => {
  const cues = heard('Welcome back to the channel. | The sect fell in a single night. | Like and subscribe.')
  const script = [
    '# Chapter 1',
    'The sect fell in a single night.',
    'This whole paragraph was cut from the recording and must not appear in any caption at all, ever.'
  ].join('\n')
  // More than half of this speech is ad-lib: not the script for this voiceover, nothing changes
  const r = matchCaptionsToScript(cues, script)
  assert.ok(r.problem)
  assert.equal(r.cues, cues)

  // An ad-libbed intro against a heading is not a mishearing: it stays as heard
  const cues3 = heard('Welcome back to the channel. | The sect fell in a single night and nobody in the valley heard a sound.')
  const r3 = matchCaptionsToScript(cues3, '# Chapter 1\nThe sect fell in a single night, and nobody in the valley heard a sound.')
  assert.equal(r3.problem, undefined)
  assert.equal(texts(r3.cues).join(' '), 'Welcome back to the channel. The sect fell in a single night, and nobody in the valley heard a sound.')

  const cues2 = heard('The sect fell in a single night. | Nobody saw chin row wen leave. | Thanks for watching.')
  const script2 = 'The sect fell in a single night.\nThis whole paragraph was cut from the recording and must not appear in any caption at all, ever.\nNobody saw Qin Rowen leave.'
  const r2 = matchCaptionsToScript(cues2, script2)
  assert.equal(r2.problem, undefined)
  assert.deepEqual(texts(r2.cues), ['The sect fell in a single night.', 'Nobody saw Qin Rowen leave.', 'Thanks for watching.'])
})

test('a small word the recogniser dropped is put back', () => {
  const cues = heard('He walked into hall and smiled.')
  const r = matchCaptionsToScript(cues, 'He walked into the hall and smiled.')
  assert.deepEqual(texts(r.cues), ['He walked into the hall and smiled.'])
  const ws = r.cues[0].words!
  for (let i = 1; i < ws.length; i++) assert.ok(ws[i].start >= ws[i - 1].end - 1e-9)
})

test('a different text is refused, and so are empty inputs', () => {
  const cues = heard('The quick brown fox jumps over the lazy dog again and again.')
  assert.match(matchCaptionsToScript(cues, 'Completely unrelated words about cooking pasta with tomato sauce tonight.').problem ?? '', /doesn't look like the script/)
  assert.match(matchCaptionsToScript([], 'Some script text here.').problem ?? '', /no captions/)
  assert.match(matchCaptionsToScript(cues, '  ').problem ?? '', /Paste the script/)
})

test('captions without word timings (an imported .srt) work too', () => {
  const cues: CaptionCue[] = [
    { id: 'a', start: 0, end: 3, text: 'the heart demon of chin row wen' },
    { id: 'b', start: 3.5, end: 6, text: 'was never truly sealed' }
  ]
  const r = matchCaptionsToScript(cues, 'The Heart Demon of Qin Rowen was never truly sealed.')
  assert.deepEqual(texts(r.cues), ['The Heart Demon of Qin Rowen', 'was never truly sealed.'])
  assert.equal(r.cues[0].start, 0)
  assert.equal(r.cues[1].start, 3.5)
})

test('script words: markdown and loose punctuation are cleaned up', () => {
  assert.deepEqual(scriptWords('## Part 1\nHe *never* — not once — looked back ...').map((w) => w.text), ['Part', '1', 'He', 'never —', 'not', 'once —', 'looked', 'back...'])
})

test('a long narration lines up in reasonable time', () => {
  const vocab = 'sect elder sword heaven demon heart qi realm core spirit jade mountain river cloud thunder flame shadow blood moon star'.split(' ')
  const words: string[] = []
  let seed = 7
  for (let i = 0; i < 12000; i++) {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff
    words.push(vocab[seed % vocab.length] + (i % 11 === 10 ? '.' : ''))
  }
  const script = words.join(' ')
  const said = words.map((w, i) => (i % 97 === 50 ? 'mumble' : w)).join(' ')
  const cues = heard(said)
  const t0 = Date.now()
  const r = matchCaptionsToScript(cues, script)
  assert.equal(r.problem, undefined)
  assert.ok(Date.now() - t0 < 15000, `took ${Date.now() - t0} ms`)
  assert.equal(r.cues.map((c) => c.text).join(' '), script)
})
