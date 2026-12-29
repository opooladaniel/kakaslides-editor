import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isLayerAnimating, layersStateKey, MOTION_FX, MOTION_PRESETS, newMotionLayer, normalizeLayers } from '../src/renderer/src/types/layer'

test('every motion preset has a label, group, colour and length', () => {
  assert.ok(MOTION_FX.length >= 20)
  for (const fx of MOTION_FX) {
    const p = MOTION_PRESETS[fx]
    assert.ok(p.label && p.group && p.hint, fx)
    assert.match(p.color, /^#[0-9A-F]{6}$/i, fx)
    assert.ok(p.seconds > 0 && p.size > 0, fx)
  }
})

test('a new motion layer starts from its preset', () => {
  const l = newMotionLayer(30, 90, 'counter')
  assert.equal(l.kind, 'motion')
  assert.equal(l.fx, 'counter')
  assert.equal(l.value, 300)
  assert.equal(l.text, 'years')
  assert.equal(l.size, MOTION_PRESETS.counter.size)
})

test('motion layers survive a save/load round trip and fill in missing values', () => {
  const [l] = normalizeLayers([{ kind: 'motion', fx: 'ladder', start: 0, duration: 60, value: 3 }])
  assert.equal(l.fx, 'ladder')
  assert.equal(l.value, 3)
  assert.equal(l.color, MOTION_PRESETS.ladder.color)
  assert.equal(l.text, MOTION_PRESETS.ladder.text)
  assert.equal(l.amount, MOTION_PRESETS.ladder.amount)
  assert.equal(l.speed, 1)
  const again = normalizeLayers(JSON.parse(JSON.stringify([l])))
  assert.deepEqual(again[0], l)
})

test('unknown effects are dropped; out-of-range values are clamped', () => {
  const out = normalizeLayers([
    { kind: 'motion', fx: 'nope', start: 0, duration: 10 },
    { kind: 'motion', fx: 'embers', start: 0, duration: 10, amount: 9, speed: -2, color: 'red' }
  ])
  assert.equal(out.length, 1)
  assert.equal(out[0].amount, 1)
  assert.equal(out[0].speed, 0.1)
  assert.equal(out[0].color, MOTION_PRESETS.embers.color)
  assert.equal(out[0].value, undefined) // embers has no number
})

test('motion layers always count as animating, so export never reuses a frame', () => {
  const l = newMotionLayer(0, 60, 'stars')
  assert.equal(isLayerAnimating(l, 10), true)
  assert.equal(layersStateKey([l], 10), null)
})

test('nebula is a full-frame space effect with two colours', () => {
  const l = newMotionLayer(0, 90, 'nebula')
  assert.equal(l.fx, 'nebula')
  assert.equal(MOTION_PRESETS.nebula.fullFrame, true)
  assert.equal(MOTION_PRESETS.nebula.group, 'Space')
  assert.ok(MOTION_PRESETS.nebula.color2)
  assert.equal(normalizeLayers([{ kind: 'motion', fx: 'nebula', start: 0, duration: 30 }]).length, 1)
})

test('the cultivation and everyday effects are registered, in their own groups', () => {
  const cultivation = ['tribulation', 'breakthrough', 'formation', 'swords', 'aura', 'crescents', 'core', 'talismans', 'lotus', 'inksplash', 'dragon', 'qi', 'domain', 'emblem', 'route'] as const
  const everyday = ['petals', 'leaves', 'rain', 'snow', 'fireflies', 'lanterns', 'steam', 'sunbeams'] as const
  for (const fx of cultivation) assert.equal(MOTION_PRESETS[fx].group, 'Cultivation', fx)
  for (const fx of everyday) assert.equal(MOTION_PRESETS[fx].group, 'Everyday', fx)
  // weather and things in the air cover the frame; a beam, an array, swords, an aura and steam are placed
  for (const fx of ['tribulation', 'talismans', 'qi', 'petals', 'leaves', 'rain', 'snow', 'fireflies', 'lanterns', 'sunbeams'] as const) assert.equal(MOTION_PRESETS[fx].fullFrame, true, fx)
  for (const fx of ['breakthrough', 'formation', 'swords', 'aura', 'core', 'lotus', 'dragon', 'domain', 'emblem', 'route', 'steam'] as const) assert.ok(!MOTION_PRESETS[fx].fullFrame, fx)
  assert.equal(newMotionLayer(0, 90, 'formation').value, 60) // its tilt
  assert.equal(normalizeLayers(cultivation.map((fx) => ({ kind: 'motion', fx, start: 0, duration: 30 }))).length, 15)
  // the emblem and the map start with words to draw, so a new one is never blank
  assert.equal(newMotionLayer(0, 90, 'emblem').text?.split('\n').length, 2)
  assert.ok((newMotionLayer(0, 90, 'route').text?.split('\n').length ?? 0) >= 2)
})
