import { test } from 'node:test'
import assert from 'node:assert/strict'
import { useEditorStore } from '../src/renderer/src/store/useEditorStore'
import { chapterTime, markersToChapters } from '../src/renderer/src/utils/markers'
import { Slide } from '../src/renderer/src/types/slide'

const st = () => useEditorStore.getState()
const slide = (id: string, durationFrames = 30, extra: Partial<Slide> = {}): Slide => ({ id, preset: 'black', durationFrames, text: id, ...extra })

function reset(n = 4) {
  useEditorStore.setState({ fps: 30, isPlaying: false, playbackRate: 1, exporting: false, markers: [], selectedIds: [] })
  st().setSlides(Array.from({ length: n }, (_, i) => slide(`s${i}`)), { resetHistory: true })
  st().selectSlide('s0')
}

test('markers: add at the playhead, rename, move, delete, undo', () => {
  reset()
  st().setCurrentFrame(45)
  const id = st().addMarker()
  assert.deepEqual(st().markers.map((m) => [m.frame, m.label]), [[45, 'Marker 1']])
  assert.equal(st().addMarker(45), id, 'one marker per frame')
  st().addMarker(10, 'Cold open')
  assert.deepEqual(st().markers.map((m) => m.frame), [10, 45], 'kept in order')
  st().updateMarker(id, { label: 'Chapter 2', frame: 5 })
  assert.deepEqual(st().markers.map((m) => m.label), ['Chapter 2', 'Cold open'])
  st().deleteMarker(id)
  assert.equal(st().markers.length, 1)
  st().undo()
  assert.equal(st().markers.length, 2, 'deleting a marker can be undone')
})

test('chapters text for YouTube', () => {
  assert.equal(chapterTime(0), '0:00')
  assert.equal(chapterTime(83.9), '1:23')
  assert.equal(chapterTime(3725), '1:02:05')
  const mk = (frame: number, label: string) => ({ id: label, frame, label, color: '#fff' })
  assert.equal(markersToChapters([mk(30 * 90, 'Chapter 2'), mk(0, 'Chapter 1')], 30), '0:00 Chapter 1\n1:30 Chapter 2')
  // no marker at the start: YouTube needs a 0:00 line
  assert.equal(markersToChapters([mk(300, 'The betrayal')], 30), '0:00 Intro\n0:10 The betrayal')
  // two markers in the same second: keep the first
  assert.equal(markersToChapters([mk(0, 'A'), mk(31, 'B'), mk(40, 'C')], 30), '0:00 A\n0:01 B')
})

test('multi-select: Ctrl adds and removes, Shift selects a run, edits apply as one undo step', () => {
  reset(5)
  st().toggleSelect('s2')
  assert.deepEqual(st().selectedIds, ['s0', 's2'])
  st().toggleSelect('s4')
  assert.deepEqual(st().selectedIds, ['s0', 's2', 's4'])
  st().toggleSelect('s2')
  assert.deepEqual(st().selectedIds, ['s0', 's4'])
  st().selectSlide('s1')
  assert.deepEqual(st().selectedIds, [])
  st().selectRange('s3')
  assert.deepEqual(st().selectedIds, ['s1', 's2', 's3'])
  const before = st().past.length
  st().updateSlides(st().selectedIds, { durationFrames: 12, transition: 'fade' })
  assert.equal(st().past.length, before + 1)
  assert.deepEqual(st().slides.map((s) => s.durationFrames), [30, 12, 12, 12, 30])
  st().undo()
  assert.deepEqual(st().slides.map((s) => s.durationFrames), [30, 30, 30, 30, 30])
  st().selectRange('s3')
  st().deleteSlides(['s1', 's2', 's3'])
  assert.deepEqual(st().slides.map((s) => s.id), ['s0', 's4'])
  assert.equal(st().selectedSlideId, 's4')
  // can't delete every slide
  st().deleteSlides(['s0', 's4'])
  assert.equal(st().slides.length, 2)
})

test('J/K/L: forwards speeds up, backwards, stop', () => {
  reset()
  st().setCurrentFrame(20)
  st().shuttle(1)
  assert.deepEqual([st().isPlaying, st().playbackRate], [true, 1])
  st().shuttle(1)
  st().shuttle(1)
  assert.equal(st().playbackRate, 4)
  st().shuttle(1)
  st().shuttle(1)
  assert.equal(st().playbackRate, 8, 'tops out at 8×')
  st().shuttle(-1)
  assert.equal(st().playbackRate, -1, 'J reverses at normal speed')
  st().shuttle(-1)
  assert.equal(st().playbackRate, -2)
  st().shuttle(0)
  assert.deepEqual([st().isPlaying, st().playbackRate], [false, 1])
  st().shuttle(1)
  st().togglePlay()
  st().togglePlay()
  assert.equal(st().playbackRate, 1, 'Space plays at normal speed')
})
