import { test } from 'node:test'
import assert from 'node:assert/strict'
import { shownPerUnit, tidy } from '../src/renderer/src/utils/sliderNumber'

test('a slider knows what units its number is shown in, so the number can be typed', () => {
  assert.equal(shownPerUnit((v) => `${v.toFixed(2)}×`, 0.3, 3), 1) // 1.25× is typed as 1.25
  assert.equal(shownPerUnit((v) => `${Math.round(v * 100)}%`, 0, 1), 100) // 50% is typed as 50
  assert.equal(shownPerUnit((v) => (v ? `${Math.round(v * 100)}%` : 'off'), 0, 0.25), 100) // a word at one end is fine
  assert.equal(shownPerUnit((v) => `${Math.round(v * 100)}%`, -1, 1), 100) // ranges that cross zero
  assert.equal(shownPerUnit((v) => `${Math.round(v)}°`, -180, 180), 1)
  assert.equal(shownPerUnit((v) => `${v}f`, 1, 60), 1)
})

test('a number that does not follow the value in a straight line cannot be typed', () => {
  assert.equal(shownPerUnit((v) => `${(20 * Math.log10(v)).toFixed(1)} dB`, 0.1, 2), null)
  assert.equal(shownPerUnit(() => 'auto', 0, 1), null)
  assert.equal(shownPerUnit((v) => `${Math.round(v * 100)}%`, 0, 0), null)
})

test('what is put in the box to edit has no rounding noise', () => {
  assert.equal(tidy(0.1 + 0.2), '0.3')
  assert.equal(tidy(150), '150')
  assert.equal(tidy(1.25), '1.25')
})
