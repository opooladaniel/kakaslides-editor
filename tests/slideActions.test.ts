import { test } from 'node:test'
import assert from 'node:assert/strict'
import { useEditorStore } from '../src/renderer/src/store/useEditorStore'
import { Slide } from '../src/renderer/src/types/slide'
import { copySelectedSlides, cutSelectedSlides, pasteSlides, selectSlides, selectToEdge, selectedSlides, stepSlide, trimSlideAtPlayhead } from '../src/renderer/src/utils/slideActions'

const st = () => useEditorStore.getState()
const slide = (id: string, extra: Partial<Slide> = {}): Slide => ({ id, preset: 'black', durationFrames: 30, text: id, ...extra })
const reset = (ids: string[], extra: Record<string, Partial<Slide>> = {}): void => {
  st().setSlides(ids.map((id) => slide(id, extra[id])), { resetHistory: true })
  useEditorStore.setState({ selectedIds: [], selectedSlideId: ids[0], selectedLayerId: null, selectedMusicId: null, currentFrame: 0 })
}
const ids = (): string[] => st().slides.map((s) => s.id)

test('copy and paste: the copies go in after the selected slide, with ids of their own, as one undo step', () => {
  reset(['a', 'b', 'c', 'd'])
  selectSlides(['b', 'c'])
  assert.equal(copySelectedSlides(), 2)
  st().selectSlide('d')
  const past = st().past.length
  assert.equal(pasteSlides(), 2)
  assert.deepEqual(st().slides.map((s) => s.text), ['a', 'b', 'c', 'd', 'b', 'c'])
  assert.equal(new Set(ids()).size, 6)
  assert.equal(st().past.length, past + 1)
  assert.equal(st().selectedIds.length, 2, 'the pasted slides are what is selected')
  st().undo()
  assert.deepEqual(ids(), ['a', 'b', 'c', 'd'])
})

test('a copy of the thumbnail slide is an ordinary slide', () => {
  reset(['a', 't'], { t: { thumbnail: true } })
  st().selectSlide('t')
  copySelectedSlides()
  st().selectSlide('a')
  pasteSlides()
  assert.equal(st().slides.filter((s) => s.thumbnail).length, 1)
})

test('what was copied does not change when the original is edited afterwards', () => {
  reset(['a', 'b'])
  st().selectSlide('a')
  copySelectedSlides()
  st().updateSlide('a', { text: 'changed' })
  st().selectSlide('b')
  pasteSlides()
  assert.equal(st().slides[2].text, 'a')
})

test('cut removes the slides and keeps them for pasting; the last slide of a project stays', () => {
  reset(['a', 'b', 'c'])
  selectSlides(['a', 'b'])
  assert.equal(cutSelectedSlides(), 2)
  assert.deepEqual(ids(), ['c'])
  pasteSlides()
  assert.deepEqual(st().slides.map((s) => s.text), ['c', 'a', 'b'])
  reset(['only'])
  cutSelectedSlides()
  assert.deepEqual(ids(), ['only'])
})

test('trimming to the playhead cuts one side of the slide under it, and does nothing on its first frame', () => {
  reset(['a', 'b', 'c'])
  st().setCurrentFrame(40) // ten frames into b
  assert.equal(trimSlideAtPlayhead('before'), true)
  assert.deepEqual(st().slides.map((s) => s.durationFrames), [30, 20, 30])
  assert.equal(st().currentFrame, 30)
  assert.equal(trimSlideAtPlayhead('before'), false, 'the playhead is now on the first frame of b')
  st().setCurrentFrame(35)
  assert.equal(trimSlideAtPlayhead('after'), true)
  assert.deepEqual(st().slides.map((s) => s.durationFrames), [30, 5, 30])
  assert.equal(st().selectedSlideId, 'b')
})

test('Shift+arrows grow a selection from where it started and shrink it back', () => {
  reset(['a', 'b', 'c', 'd', 'e'])
  st().selectSlide('c')
  stepSlide(1, true)
  stepSlide(1, true)
  assert.deepEqual(selectedSlides().map((s) => s.id), ['c', 'd', 'e'])
  stepSlide(-1, true)
  assert.deepEqual(selectedSlides().map((s) => s.id), ['c', 'd'])
  stepSlide(-1, true)
  stepSlide(-1, true)
  assert.deepEqual(selectedSlides().map((s) => s.id), ['b', 'c'], 'past its start it grows the other way')
  stepSlide(1, false)
  assert.deepEqual(st().selectedIds, [])
  assert.equal(st().selectedSlideId, 'c')
  assert.equal(st().currentFrame, 60)
})

test('selecting to an edge, and selecting nothing', () => {
  reset(['a', 'b', 'c', 'd'])
  st().selectSlide('b')
  selectToEdge('end')
  assert.deepEqual(st().selectedIds, ['b', 'c', 'd'])
  selectToEdge('start')
  assert.deepEqual(st().selectedIds, ['a', 'b'])
  selectSlides([])
  assert.deepEqual(st().selectedIds, [])
  assert.equal(st().selectedSlideId, 'b', 'the slide you were on stays selected')
})
