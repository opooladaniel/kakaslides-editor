import { test } from 'node:test'
import assert from 'node:assert/strict'
import { soundLabel } from '../src/renderer/src/utils/exportSound'

const all = { voice: true, music: true, sfx: true }

test('export sound label: nothing to say when everything the project has is in', () => {
  assert.equal(soundLabel(all, all), '')
  // Unticking a sound the project does not have changes nothing
  assert.equal(soundLabel({ voice: true, music: false, sfx: true }, { voice: true, music: false, sfx: true }), '')
})

test('export sound label: names what is left out', () => {
  assert.equal(soundLabel({ voice: true, music: false, sfx: true }, all), 'no music')
  assert.equal(soundLabel({ voice: true, music: true, sfx: false }, all), 'no sound effects')
  assert.equal(soundLabel({ voice: false, music: true, sfx: true }, all), 'no voice')
  assert.equal(soundLabel({ voice: true, music: false, sfx: false }, all), 'voice only')
  assert.equal(soundLabel({ voice: false, music: true, sfx: false }, all), 'music only')
  assert.equal(soundLabel({ voice: false, music: false, sfx: false }, all), 'no sound')
})

test('export sound label: with two sounds in the project, one left out is named, not "only"', () => {
  const has = { voice: true, music: true, sfx: false }
  assert.equal(soundLabel({ voice: true, music: false, sfx: true }, has), 'no music')
  assert.equal(soundLabel({ voice: false, music: false, sfx: true }, has), 'no sound')
})
