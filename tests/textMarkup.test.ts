import { test } from 'node:test'
import assert from 'node:assert/strict'
import { flagsForDrawnChars, parseHighlights, stripHighlights } from '../src/renderer/src/utils/textMarkup'

test('starred words are highlighted and the stars removed', () => {
  const h = parseHighlights('The MC *finally* snaps')
  assert.equal(h.clean, 'The MC finally snaps')
  assert.equal(h.any, true)
  assert.deepEqual(
    h.flags.map((f, i) => (f ? h.clean[i] : '')).join(''),
    'finally'
  )
  assert.equal(stripHighlights('*嘘* だ'), '嘘 だ')
  // a lone star or one across a line break is left alone
  assert.deepEqual(parseHighlights('5 * 3 = 15').clean, '5 * 3 = 15')
  assert.equal(parseHighlights('a *b\nc* d').any, false)
})

test('flags follow the drawn characters even after wrapping drops spaces', () => {
  const h = parseHighlights('one *two* three')
  // wrapped as "one two" / "three": the drawn characters have no spaces at the break
  const drawn = Array.from('one two') .concat(Array.from('three'))
  const flags = flagsForDrawnChars(drawn, h)
  assert.equal(drawn.filter((_, i) => flags[i]).join(''), 'two')
})
