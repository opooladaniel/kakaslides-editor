import { test } from 'node:test'
import assert from 'node:assert/strict'
import { BUILT_IN_PRESETS, estimateSeconds, matchingPreset, ownPresets, presetFrom, rememberedSettings } from '../src/renderer/src/utils/exportPresets'
import { DEFAULT_EXPORT_SETTINGS } from '../src/renderer/src/utils/exportSlides'

test('export presets: the default settings are the YouTube 1080p preset', () => {
  assert.equal(matchingPreset(BUILT_IN_PRESETS, DEFAULT_EXPORT_SETTINGS, 'project'), 'youtube-1080')
  assert.equal(matchingPreset(BUILT_IN_PRESETS, { ...DEFAULT_EXPORT_SETTINGS, shortSide: 480 }, 'project'), '')
  assert.equal(matchingPreset(BUILT_IN_PRESETS, DEFAULT_EXPORT_SETTINGS, '9:16'), 'shorts')
  // The encoder is not part of a preset
  assert.equal(matchingPreset(BUILT_IN_PRESETS, { ...DEFAULT_EXPORT_SETTINGS, encoder: 'software' }, 'project'), 'youtube-1080')
})

test('export presets: your own presets survive the settings file, bad ones are dropped', () => {
  const mine = presetFrom('  Channel upload  ', { ...DEFAULT_EXPORT_SETTINGS, shortSide: 1440, crf: 16, preset: 'medium' }, 'project')
  assert.equal(mine.name, 'Channel upload')
  const back = ownPresets(JSON.parse(JSON.stringify([mine, { id: 'x', name: 'broken', format: 'exe' }, null, { ...mine }, { ...mine, id: 'youtube-1080' }])))
  assert.equal(back.length, 1, 'bad entry, duplicate id and a built-in id are dropped')
  assert.deepEqual(back[0], mine)
  assert.equal(matchingPreset([...BUILT_IN_PRESETS, ...back], { ...DEFAULT_EXPORT_SETTINGS, shortSide: 1440, crf: 16, preset: 'medium' }, 'project'), mine.id)
  assert.deepEqual(ownPresets('nonsense'), [])
})

test('export settings are remembered, and nonsense falls back to the defaults', () => {
  const kept = rememberedSettings({ format: 'webm', shortSide: 720, crf: 26, preset: 'veryfast', gifOptimize: false, encoder: 'software' }, DEFAULT_EXPORT_SETTINGS)
  assert.deepEqual(kept, { ...DEFAULT_EXPORT_SETTINGS, format: 'webm', shortSide: 720, crf: 26, preset: 'veryfast', gifOptimize: false, encoder: 'software' })
  assert.deepEqual(rememberedSettings({ format: 'exe', shortSide: 720, crf: 26, preset: 'fast' }, DEFAULT_EXPORT_SETTINGS), DEFAULT_EXPORT_SETTINGS)
  assert.deepEqual(rememberedSettings(undefined, DEFAULT_EXPORT_SETTINGS), DEFAULT_EXPORT_SETTINGS)
  assert.deepEqual(rememberedSettings({ format: 'mp4', shortSide: 99999, crf: 20, preset: 'fast' }, DEFAULT_EXPORT_SETTINGS), DEFAULT_EXPORT_SETTINGS)
})

test('time estimate needs a measured speed', () => {
  assert.equal(estimateSeconds(1920 * 1080 * 900, undefined), null)
  assert.equal(estimateSeconds(1920 * 1080 * 900, 0), null)
  assert.equal(Math.round(estimateSeconds(1920 * 1080 * 900, 1920 * 1080 * 150) as number), 6)
})
