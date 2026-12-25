import { test } from 'node:test'
import assert from 'node:assert/strict'
import { useEditorStore } from '../src/renderer/src/store/useEditorStore'
import { getSlideAtFrame, transitionFramesOf, animationFramesOf } from '../src/renderer/src/utils/timeline'
import { frameSize, isVideoSrc, Slide } from '../src/renderer/src/types/slide'
import { pathToMediaUrl } from '../src/renderer/src/utils/mediaUrl'
import { buildTemplate, TEMPLATES } from '../src/renderer/src/utils/templates'

const mk = (n: number, dur = 10): Slide[] =>
  Array.from({ length: n }, (_, i) => ({ id: `s${i}`, preset: 'black', durationFrames: dur, text: `${i}` }))

test('frame lookup and transition/animation lengths', () => {
  const slides = mk(3)
  assert.equal(getSlideAtFrame(slides, 0)?.index, 0)
  assert.equal(getSlideAtFrame(slides, 10)?.index, 1)
  assert.equal(getSlideAtFrame(slides, 29)?.localFrame, 9)
  assert.equal(getSlideAtFrame(slides, 999)?.index, 2)
  assert.equal(transitionFramesOf({ ...slides[0], transition: 'fade' }), 6)
  assert.equal(transitionFramesOf({ ...slides[0], transition: 'fade', transitionFrames: 50 }), 10) // capped to slide
  assert.equal(transitionFramesOf({ ...slides[0], transition: 'cut' }), 0)
  assert.equal(animationFramesOf({ ...slides[0], animation: 'typewriter' }), 6)
  assert.equal(animationFramesOf(slides[0]), 0)
})

test('fitSlidesToBeats lands every cut on a beat', () => {
  useEditorStore.getState().setSlides(mk(4), { resetHistory: true })
  const changed = useEditorStore.getState().fitSlidesToBeats([7, 15, 26, 40, 55], 0)
  assert.equal(changed, 4)
  assert.deepEqual(useEditorStore.getState().slides.map((s) => s.durationFrames), [7, 8, 11, 14])
  useEditorStore.getState().undo()
  assert.deepEqual(useEditorStore.getState().slides.map((s) => s.durationFrames), [10, 10, 10, 10])
  // every 2nd beat, starting from slide 1 (which starts at frame 10)
  useEditorStore.getState().fitSlidesToBeats([12, 15, 26, 40, 55, 70], 1, 2)
  assert.deepEqual(useEditorStore.getState().slides.map((s) => s.durationFrames), [10, 5, 25, 30])
})

test('trim gestures collapse into a single undo step', () => {
  useEditorStore.getState().setSlides(mk(2), { resetHistory: true })
  const before = useEditorStore.getState().past.length
  for (let d = 11; d < 20; d++) useEditorStore.getState().updateSlide('s0', { durationFrames: d }, 'g:trim:test')
  assert.equal(useEditorStore.getState().past.length, before + 1)
  useEditorStore.getState().undo()
  assert.equal(useEditorStore.getState().slides[0].durationFrames, 10)
})

test('split keeps a background video continuous', () => {
  const s: Slide = { id: 'v', preset: 'scene', durationFrames: 60, text: '', bgImageSrc: pathToMediaUrl('/a/b.mp4'), bgVideoStart: 2, transition: 'fade' }
  useEditorStore.setState({ fps: 30 })
  useEditorStore.getState().setSlides([s], { resetHistory: true })
  useEditorStore.getState().setCurrentFrame(15)
  useEditorStore.getState().splitSlideAtPlayhead()
  const [a, b] = useEditorStore.getState().slides
  assert.equal(a.durationFrames, 15)
  assert.equal(b.durationFrames, 45)
  assert.equal(b.bgVideoStart, 2.5)
  assert.equal(b.transition, undefined)
})

test('fps retime scales motion lengths', () => {
  useEditorStore.setState({ fps: 30 })
  useEditorStore.getState().setSlides([{ ...mk(1)[0], animationFrames: 8, transitionFrames: 4 }], { resetHistory: true })
  useEditorStore.getState().setFps(60, true)
  const s0 = useEditorStore.getState().slides[0]
  assert.deepEqual([s0.durationFrames, s0.animationFrames, s0.transitionFrames], [20, 16, 8])
})

test('helpers: video detection and frame sizes', () => {
  assert.equal(isVideoSrc(pathToMediaUrl('C:\\clips\\My Clip.MP4')), true)
  assert.equal(isVideoSrc(pathToMediaUrl('/x/cover.png')), false)
  assert.deepEqual(frameSize('16:9', 1080), { width: 1920, height: 1080 })
  assert.deepEqual(frameSize('9:16', 1080), { width: 1080, height: 1920 })
  assert.deepEqual(frameSize('1:1', 720), { width: 720, height: 720 })
  assert.deepEqual(frameSize('16:9', 720), { width: 1280, height: 720 })
})

test('every template builds valid slides at any fps', () => {
  for (const t of TEMPLATES) {
    const at60 = buildTemplate(t.id, 60)
    assert.ok(at60.length > 0, t.id)
    for (const s of at60) {
      assert.ok(s.durationFrames >= 1)
      if (s.animationFrames) assert.ok(s.animationFrames <= s.durationFrames, `${t.id} anim fits`)
      if (s.transitionFrames) assert.ok(s.transitionFrames <= s.durationFrames, `${t.id} transition fits`)
    }
  }
})

test('undo after an fps change with keep-timing restores the fps too', () => {
  useEditorStore.setState({ fps: 30 })
  useEditorStore.getState().setSlides(mk(2, 8), { resetHistory: true })
  useEditorStore.getState().setFps(60, true)
  assert.equal(useEditorStore.getState().fps, 60)
  assert.equal(useEditorStore.getState().slides[0].durationFrames, 16)
  useEditorStore.getState().undo()
  assert.equal(useEditorStore.getState().fps, 30)
  assert.equal(useEditorStore.getState().slides[0].durationFrames, 8)
  useEditorStore.getState().redo()
  assert.equal(useEditorStore.getState().fps, 60)
  assert.equal(useEditorStore.getState().slides[0].durationFrames, 16)
})

test('playback cannot start while exporting', () => {
  useEditorStore.setState({ exporting: true, isPlaying: false })
  useEditorStore.getState().togglePlay()
  assert.equal(useEditorStore.getState().isPlaying, false)
  useEditorStore.getState().setIsPlaying(true)
  assert.equal(useEditorStore.getState().isPlaying, false)
  useEditorStore.setState({ exporting: false })
  useEditorStore.getState().togglePlay()
  assert.equal(useEditorStore.getState().isPlaying, true)
  useEditorStore.setState({ isPlaying: false })
})

test('split keeps a background video continuous on any look, not just scene', () => {
  const s: Slide = { id: 'vb', preset: 'black', durationFrames: 60, text: '', bgImageSrc: pathToMediaUrl('/a/b.mp4') }
  useEditorStore.setState({ fps: 30 })
  useEditorStore.getState().setSlides([s], { resetHistory: true })
  useEditorStore.getState().setCurrentFrame(30)
  useEditorStore.getState().splitSlideAtPlayhead()
  assert.equal(useEditorStore.getState().slides[1].bgVideoStart, 1)
})
