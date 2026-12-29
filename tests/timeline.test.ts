import { test } from 'node:test'
import assert from 'node:assert/strict'
import { useEditorStore } from '../src/renderer/src/store/useEditorStore'
import { getSlideAtFrame, transitionFramesOf, animationFramesOf } from '../src/renderer/src/utils/timeline'
import { frameSize, isVideoSrc, Slide } from '../src/renderer/src/types/slide'
import { pathToMediaUrl } from '../src/renderer/src/utils/mediaUrl'
import { buildTemplate, buildTemplateLayers, TEMPLATES } from '../src/renderer/src/utils/templates'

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

test('fps retime keeps layers and markers at the same moments as the slides', () => {
  useEditorStore.setState({ fps: 30 })
  const st = useEditorStore.getState
  st().setSlides(mk(2).map((s) => ({ ...s, durationFrames: 120 })), { resetHistory: true })
  st().setLayers([{ id: 'title', kind: 'text', text: 'Hello', x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, start: 60, duration: 61, fadeIn: 10, fadeOut: 5, keyframes: [{ frame: 0, x: 0.2, y: 0.5, scale: 1, rotation: 0, opacity: 1 }, { frame: 30, x: 0.8, y: 0.5, scale: 1, rotation: 0, opacity: 1 }] }], { resetHistory: true })
  st().setMarkers([{ id: 'm', frame: 90, label: 'Twist', color: '#e0503c' }], { resetHistory: true })
  st().setFps(60, true)
  assert.equal(st().slides[0].durationFrames, 240)
  const [layer] = st().layers
  assert.deepEqual([layer.start, layer.duration, layer.fadeIn, layer.fadeOut], [120, 122, 20, 10])
  assert.deepEqual(layer.keyframes?.map((k) => k.frame), [0, 60])
  assert.equal(st().markers[0].frame, 180)
  // One undo puts all of it back
  st().undo()
  assert.equal(st().fps, 30)
  assert.deepEqual([st().layers[0].start, st().layers[0].duration, st().markers[0].frame], [60, 61, 90])
})

test('an fps change that keeps the frame counts is an undo step of its own', () => {
  useEditorStore.setState({ fps: 30 })
  const st = useEditorStore.getState
  st().setSlides(mk(2), { resetHistory: true })
  st().updateSlide(st().slides[0].id, { text: 'edited' })
  st().setFps(24)
  st().undo()
  assert.equal(st().fps, 30)
  assert.equal(st().slides[0].text, 'edited') // the edit before it is still there
})

test('selecting several slides lets go of a selected layer, so Delete acts on the slides', () => {
  const st = useEditorStore.getState
  st().setSlides(mk(4), { resetHistory: true })
  const layer = { id: 'title', kind: 'text' as const, text: 'Hello', x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, start: 0, duration: 30 }
  const [s0, s1, s2] = st().slides.map((s) => s.id)
  st().selectSlide(s0)
  st().addLayer(layer)
  assert.equal(st().selectedLayerId, 'title')
  st().selectSlide(s0)
  st().selectLayer('title')
  st().toggleSelect(s1) // Ctrl-click
  assert.equal(st().selectedLayerId, null)
  st().selectLayer('title')
  st().selectSlide(s0)
  st().selectLayer('title')
  useEditorStore.setState({ selectedSlideId: s0 })
  st().selectRange(s2) // Shift-click
  assert.equal(st().selectedLayerId, null)
  assert.deepEqual(st().selectedIds, [s0, s1, s2])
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

test('a template can bring a motion graphic that sits over its slide, added in the same undo step', () => {
  const built = buildTemplate('sect', 30)
  const layers = buildTemplateLayers('sect', built, 100)
  assert.equal(layers.length, 1)
  assert.equal(layers[0].fx, 'emblem')
  assert.equal(layers[0].start, 100)
  assert.equal(layers[0].duration, built[0].durationFrames)
  assert.equal(layers[0].y, 0.46)
  assert.deepEqual(buildTemplateLayers('chapter', buildTemplate('chapter', 30), 0), [], 'most templates are slides only')
  for (const t of TEMPLATES) for (const m of t.motion ?? []) assert.ok(m.slide < t.slides.length, `${t.id} lays its graphic over a slide it has`)

  useEditorStore.setState({ fps: 30, layers: [] })
  useEditorStore.getState().setSlides(mk(3, 20), { resetHistory: true })
  useEditorStore.getState().selectSlide('s1')
  const journey = buildTemplate('journey', 30)
  useEditorStore.getState().insertSlides(journey, (first) => buildTemplateLayers('journey', journey, first))
  let st = useEditorStore.getState()
  assert.equal(st.slides.length, 4)
  assert.equal(st.slides[2].id, journey[0].id, 'it goes in after the selected slide')
  assert.equal(st.layers.length, 1)
  assert.equal(st.layers[0].start, 40, 'the map starts where its slide starts')
  assert.equal(st.layers[0].duration, journey[0].durationFrames)
  st.undo()
  st = useEditorStore.getState()
  assert.equal(st.slides.length, 3)
  assert.equal(st.layers.length, 0, 'one undo takes the slide and its graphic away together')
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
