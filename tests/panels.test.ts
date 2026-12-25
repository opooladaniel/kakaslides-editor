import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Slide, normalizeSlides, panelTexts, setPanelText, splitPanelCount, swapPanels } from '../src/renderer/src/types/slide'

const base = (extra: Partial<Slide>): Slide => ({ id: 's', preset: 'black', durationFrames: 30, text: 'One', ...extra })

test('split layouts report how many panels they show', () => {
  assert.equal(splitPanelCount(undefined), 1)
  assert.equal(splitPanelCount('single'), 1)
  assert.equal(splitPanelCount('paragraph'), 1)
  assert.equal(splitPanelCount('cols-2'), 2)
  assert.equal(splitPanelCount('rows-2'), 2)
  assert.equal(splitPanelCount('cols-3'), 3)
  assert.equal(splitPanelCount('rows-3'), 3)
})

test('panelTexts gives every panel as one list, first panel included', () => {
  const s = base({ layout: 'cols-3', aboveText: 'a1', belowText: 'b1', panels: [{ text: 'Two', top: 'a2' }] })
  assert.deepEqual(panelTexts(s), [
    { text: 'One', top: 'a1', bottom: 'b1' },
    { text: 'Two', top: 'a2' },
    { text: '' }
  ])
})

test('editing any panel goes to the right place in the slide', () => {
  let s = base({ layout: 'cols-3' })
  s = { ...s, ...setPanelText(s, 3, 0, { text: 'Left', top: 'above left' }) }
  s = { ...s, ...setPanelText(s, 3, 2, { text: 'Right', bottom: 'below right' }) }
  assert.equal(s.text, 'Left')
  assert.equal(s.aboveText, 'above left')
  assert.equal(s.belowText, undefined)
  assert.deepEqual(s.panels, [{ text: '' }, { text: 'Right', bottom: 'below right' }])
  // Clearing a small line removes the key instead of storing ''
  s = { ...s, ...setPanelText(s, 3, 2, { bottom: undefined }) }
  assert.deepEqual(s.panels, [{ text: '' }, { text: 'Right' }])
  // Emptying the last panels leaves no empty entries behind
  s = { ...s, ...setPanelText(s, 3, 2, { text: '' }) }
  assert.equal(s.panels, undefined)
})

test('swapping panels moves the whole panel, including the first one', () => {
  let s = base({ layout: 'rows-3', text: 'A', aboveText: 'aA', panels: [{ text: 'B', bottom: 'bB' }, { text: 'C' }] })
  s = { ...s, ...swapPanels(s, 3, 0, 1) }
  assert.deepEqual(panelTexts(s), [{ text: 'B', top: undefined, bottom: 'bB' }, { text: 'A', top: 'aA' }, { text: 'C' }])
  assert.equal(s.aboveText, undefined)
  s = { ...s, ...swapPanels(s, 3, 1, 2) }
  assert.deepEqual(panelTexts(s).map((p) => p.text), ['B', 'C', 'A'])
  assert.deepEqual(swapPanels(s, 3, 0, 0), {})
  assert.deepEqual(swapPanels(s, 3, 0, 5), {})
})

test('a third panel is kept while the slide shows two, and comes back with three', () => {
  let s = base({ layout: 'cols-3', text: 'A', panels: [{ text: 'B' }, { text: 'C' }] })
  s = { ...s, layout: 'cols-2' }
  assert.deepEqual(panelTexts(s).map((p) => p.text), ['A', 'B'])
  s = { ...s, ...setPanelText(s, 2, 1, { text: 'B2' }) }
  s = { ...s, ...swapPanels(s, 2, 0, 1) }
  s = { ...s, layout: 'cols-3' }
  assert.deepEqual(panelTexts(s).map((p) => p.text), ['B2', 'A', 'C'])
})

test('a project file may list every panel under "blocks"', () => {
  const [s] = normalizeSlides([
    {
      id: 'x',
      preset: 'black',
      durationFrames: 30,
      layout: 'cols-3',
      text: 'ignored when blocks are given',
      aboveText: 'also ignored',
      blocks: [{ title: 'Power', above: 'Lv. 99' }, { text: 'Speed', top: 'fast', bottom: 'fastest' }, 'Wits']
    }
  ])
  assert.equal(s.text, 'Power')
  assert.equal(s.aboveText, 'Lv. 99')
  assert.equal(s.belowText, undefined)
  assert.deepEqual(s.panels, [{ text: 'Speed', top: 'fast', bottom: 'fastest' }, { text: 'Wits' }])
  assert.equal((s as unknown as Record<string, unknown>).blocks, undefined)
  // The stored form reads back unchanged
  assert.deepEqual(normalizeSlides([s])[0], s)
})
