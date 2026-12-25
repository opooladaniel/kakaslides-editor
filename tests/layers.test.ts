import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  easeValue,
  fadeAt,
  isLayerAnimating,
  layersStateKey,
  newTextLayer,
  normalizeLayers,
  OverlayLayer,
  packLayerRows,
  retimeLayer,
  transformAt,
  withKeyframe,
  withoutKeyframe,
  withTransformAt
} from '../src/renderer/src/types/layer'
import { useEditorStore } from '../src/renderer/src/store/useEditorStore'

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`)
const base = (extra: Partial<OverlayLayer> = {}): OverlayLayer => ({ ...newTextLayer(10, 100, 'hi'), fadeIn: undefined, fadeOut: undefined, ...extra })

test('normalizeLayers keeps good layers and repairs or drops bad ones', () => {
  const out = normalizeLayers([
    { id: 'a', kind: 'text', start: 5.4, duration: 20, x: 0.2, y: 9, text: 'Hi', size: 5, keyframes: [{ frame: 50, x: 1 }, { frame: 0, x: 0 }, { frame: 0, x: 3 }] },
    { id: 'b', kind: 'image', start: 0, duration: 10 }, // no file
    { id: 'c', kind: 'image', start: 0, duration: 10, src: 'https://x.example/a.png' }, // web
    { id: 'd', kind: 'image', start: 0, duration: 10, src: 'media://local?path=a.png', width: 0.5 },
    { id: 'e', kind: 'video' },
    null
  ])
  assert.deepEqual(out.map((l) => l.id), ['a', 'd'])
  const a = out[0]
  assert.equal(a.start, 5)
  assert.equal(a.y, 3, 'clamped')
  assert.equal(a.size, 1)
  assert.deepEqual(a.keyframes?.map((k) => [k.frame, k.x]), [[0, 0], [19, 1]], 'sorted, clamped into the layer, duplicates dropped')
})

test('keyframes interpolate with easing and hold at the ends', () => {
  const l = base({
    keyframes: [
      { frame: 0, x: 0, y: 0.5, scale: 1, rotation: 0, opacity: 1, ease: 'linear' },
      { frame: 10, x: 1, y: 0.5, scale: 2, rotation: 90, opacity: 0 }
    ]
  })
  near(transformAt(l, 5).x, 0.5)
  near(transformAt(l, 5).scale, 1.5)
  near(transformAt(l, -3).x, 0)
  near(transformAt(l, 50).rotation, 90)
  near(easeValue('ease-in-out', 0.5), 0.5)
  assert.ok(easeValue('ease-in', 0.25) < 0.25 && easeValue('ease-out', 0.25) > 0.25)
  assert.equal(easeValue('hold', 0.99), 0)
  const smooth = { ...l, keyframes: l.keyframes!.map((k, i) => (i === 0 ? { ...k, ease: undefined } : k)) }
  assert.ok(transformAt(smooth, 2).x < 0.2, 'default ease starts slowly')
})

test('fades and animation detection', () => {
  const l = base({ fadeIn: 4, fadeOut: 4 })
  assert.ok(fadeAt(l, 0) < 0.25 && fadeAt(l, 50) === 1 && fadeAt(l, 99) < 0.25)
  assert.ok(isLayerAnimating(l, 10) && !isLayerAnimating(l, 60))
  const moving = base({ keyframes: [{ frame: 0, x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, { frame: 20, x: 1, y: 0, scale: 1, rotation: 0, opacity: 1 }] })
  assert.ok(isLayerAnimating(moving, 15))
  assert.ok(!isLayerAnimating(moving, 40), 'still after the last keyframe')
  assert.equal(layersStateKey([moving], 15), null)
  assert.equal(layersStateKey([moving], 40), layersStateKey([moving], 60), 'settled frames share a key')
  assert.equal(layersStateKey([moving], 5000), '', 'nothing showing')
})

test('auto-key: edits change the layer, or the keyframe at the playhead', () => {
  let l = base()
  l = withTransformAt(l, 30, { x: 0.1 })
  assert.equal(l.x, 0.1)
  assert.equal(l.keyframes, undefined)
  l = withKeyframe(l, 0)
  l = withTransformAt(l, 40, { x: 0.9 })
  assert.deepEqual(l.keyframes?.map((k) => [k.frame, k.x]), [[0, 0.1], [40, 0.9]])
  l = withTransformAt(l, 40, { y: 0.2 })
  assert.equal(l.keyframes?.length, 2, 'same frame edits the same keyframe')
  l = withoutKeyframe(l, 40)
  l = withoutKeyframe(l, 0)
  assert.equal(l.keyframes, undefined)
  assert.equal(l.x, 0.1, 'the last keyframe leaves its values')
})

test('moving keeps keyframes with the clip; trimming the start keeps them in time', () => {
  const l = base({
    start: 100,
    duration: 60,
    keyframes: [
      { frame: 0, x: 0, y: 0, scale: 1, rotation: 0, opacity: 1, ease: 'linear' },
      { frame: 40, x: 1, y: 0, scale: 1, rotation: 0, opacity: 1 }
    ]
  })
  const moved = retimeLayer(l, 130, 60, 'move')
  assert.deepEqual(moved.keyframes?.map((k) => k.frame), [0, 40])
  const trimmed = retimeLayer(l, 120, 40, 'trim-start')
  assert.deepEqual(trimmed.keyframes?.map((k) => k.frame), [0, 20])
  near(trimmed.keyframes![0].x, 0.5, 1e-9) // held the in-between value where the cut is
  near(transformAt(trimmed, 10).x, transformAt(l, 30).x)
  const cut = retimeLayer(l, 100, 20, 'trim-end')
  assert.deepEqual(cut.keyframes?.map((k) => k.frame), [0, 19])
  near(cut.keyframes![1].x, 19 / 40)
})

test('overlapping layers get their own timeline rows', () => {
  const rows = packLayerRows([base({ id: 'a', start: 0, duration: 50 }), base({ id: 'b', start: 20, duration: 50 }), base({ id: 'c', start: 60, duration: 10 })])
  assert.deepEqual([rows.get('a'), rows.get('b'), rows.get('c')], [0, 1, 0])
})

test('store: layers are undoable, and transform edits auto-key at the playhead', () => {
  const st = () => useEditorStore.getState()
  st().setSlides([{ id: 's', preset: 'black', durationFrames: 300, text: 's' }], { resetHistory: true })
  st().setLayers([], { resetHistory: true })
  st().setCurrentFrame(20)
  const l = newTextLayer(10, 100, 'hello')
  st().addLayer(l)
  assert.equal(st().selectedLayerId, l.id)
  st().setLayerTransform(l.id, { x: 0.2 }, 'g:drag1')
  st().setLayerTransform(l.id, { x: 0.3 }, 'g:drag1')
  assert.equal(st().layers[0].x, 0.3)
  st().toggleKeyframe(l.id) // keyframe at local 10
  st().setCurrentFrame(60)
  st().setLayerTransform(l.id, { x: 0.8 })
  assert.deepEqual(st().layers[0].keyframes?.map((k) => [k.frame, k.x]), [[10, 0.3], [50, 0.8]])
  st().undo()
  assert.equal(st().layers[0].keyframes?.length, 1)
  st().undo()
  assert.equal(st().layers[0].keyframes, undefined)
  st().undo() // the whole drag at once
  assert.equal(st().layers[0].x, 0.5)
  st().selectSlide('s')
  assert.equal(st().selectedLayerId, null, 'picking a slide leaves the layer')
  st().deleteLayer(l.id)
  assert.equal(st().layers.length, 0)
  st().undo()
  assert.equal(st().layers.length, 1)
})
