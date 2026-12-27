import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { isFullFrameFx } from '../renderer/motionFx'
import { useEditorStore, getSlideAtFrame } from '../store/useEditorStore'
import { layerBox, LayerBox, mediaSourcesKey, preloadLayerAssets, preloadSlideAssets, preloadSlideFonts, renderFrame } from '../renderer/renderSlide'
import { layersAt, OverlayLayer, transformAt } from '../types/layer'
import { pauseAllVideos } from '../renderer/videoPool'
import { frameSize } from '../types/slide'

const PREVIEW_SHORT_SIDE = 720

export function PreviewCanvas(): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const renderToken = useRef(0)
  const slides = useEditorStore((s) => s.slides)
  const currentFrame = useEditorStore((s) => s.currentFrame)
  const fps = useEditorStore((s) => s.fps)
  const aspect = useEditorStore((s) => s.aspect)
  const isPlaying = useEditorStore((s) => s.isPlaying)
  const captions = useEditorStore((s) => s.captions)
  const captionStyle = useEditorStore((s) => s.captionStyle)
  const voiceOffsetSec = useEditorStore((s) => s.voiceOffsetSec)
  const layers = useEditorStore((s) => s.layers)
  const selectedLayerId = useEditorStore((s) => s.selectedLayerId)
  const selectLayer = useEditorStore((s) => s.selectLayer)
  const [assetTick, setAssetTick] = useState(0)
  const { width, height } = frameSize(aspect, PREVIEW_SHORT_SIDE)
  const boxRef = useRef<HTMLDivElement>(null)
  const [box, setBox] = useState({ w: 960, h: 540 })

  // Fit the canvas inside the stage whatever its aspect ratio
  useLayoutEffect(() => {
    const el = boxRef.current
    if (!el) return
    const update = () => setBox({ w: el.clientWidth, h: el.clientHeight })
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // Warm images/videos only when the set of files changes (not on every keystroke, which used to
  // re-fetch big slideshows over and over), and fonts whenever the text changes.
  const mediaKey = useMemo(() => mediaSourcesKey(slides), [slides])
  const slidesRef = useRef(slides)
  slidesRef.current = slides
  useEffect(() => {
    void preloadSlideAssets(slidesRef.current)
  }, [mediaKey])
  useEffect(() => {
    void preloadSlideFonts(slides)
  }, [slides])

  useEffect(() => {
    if (!isPlaying) pauseAllVideos()
  }, [isPlaying])

  // Layer fonts / images: re-render once they arrive (handles need the image's real size)
  const layerAssetKey = useMemo(() => layers.map((l) => (l.kind === 'image' ? l.src : `${l.font}:${l.text}`)).join('\n'), [layers])
  useEffect(() => {
    let alive = true
    void preloadLayerAssets(useEditorStore.getState().layers).then(() => alive && setAssetTick((n) => n + 1))
    return () => {
      alive = false
    }
  }, [layerAssetKey])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    // Renders are async (fonts/images/video seeks). Only the most recent request may paint,
    // otherwise a slow earlier frame can overwrite a newer one while scrubbing.
    const token = ++renderToken.current
    void renderFrame(ctx, slides, currentFrame, fps, {
      mode: isPlaying ? 'live' : 'exact',
      hints: !isPlaying,
      captions: captions.length ? { cues: captions, style: captionStyle, offsetSec: voiceOffsetSec } : undefined,
      layers: layers.length ? layers : undefined,
      shouldPaint: () => token === renderToken.current
    }).catch((err) => console.error('Preview render failed', err))
  }, [slides, currentFrame, fps, isPlaying, width, height, captions, captionStyle, voiceOffsetSec, layers, assetTick])

  const scale = Math.max(0.05, Math.min(box.w / width, box.h / height))
  const shownW = Math.floor(width * scale)
  const shownH = Math.floor(height * scale)

  /** Click on the picture: pick the top-most layer under the pointer (or drop the layer selection) */
  const onCanvasPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (isPlaying) return
    const rect = e.currentTarget.getBoundingClientRect()
    const px = ((e.clientX - rect.left) / rect.width) * width
    const py = ((e.clientY - rect.top) / rect.height) * height
    // Full-frame motion graphics (embers, stars…) would catch every click: pick those on the timeline
    const hit = [...layersAt(layers, currentFrame)].filter((l) => !(l.kind === 'motion' && isFullFrameFx(l.fx))).reverse().find((l) => {
      const b = layerBox(l, currentFrame, width, height)
      return b ? insideBox(b, px, py) : false
    })
    if (hit) {
      selectLayer(hit.id)
      e.preventDefault()
    } else if (selectedLayerId) selectLayer(null)
    else {
      // An empty scene slide says "pick or drop an image": clicking it picks one
      const st = useEditorStore.getState()
      const at = getSlideAtFrame(st.slides, st.currentFrame)
      if (at && at.slide.preset === 'scene' && !at.slide.bgImageSrc && !at.slide.transparentBg) {
        const id = at.slide.id
        void window.projectApi.pickImage('scene').then((picked) => {
          if (picked) useEditorStore.getState().updateSlide(id, { bgImageSrc: picked.mediaUrl })
        })
      }
    }
  }

  const selected = selectedLayerId ? layers.find((l) => l.id === selectedLayerId) : undefined
  const selBox = selected && !isPlaying && !(selected.kind === 'motion' && isFullFrameFx(selected.fx)) ? layerBox(selected, currentFrame, width, height) : null
  return (
    <div
      ref={boxRef}
      style={{ width: '100%', height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', minWidth: 0, minHeight: 0 }}
    >
      <div style={{ position: 'relative', width: shownW, height: shownH }}>
      <canvas
        onPointerDown={onCanvasPointerDown}
        data-testid="preview-canvas"
        ref={canvasRef}
        width={width}
        height={height}
        style={{
          width: Math.floor(width * scale),
          height: Math.floor(height * scale),
          // Checkerboard shows through see-through (transparent background) slides
          background: 'repeating-conic-gradient(#2b2b2b 0% 25%, #1d1d1d 0% 50%) 50% / 24px 24px',
          outline: '1px solid #262626',
          borderRadius: 2,
          display: 'block'
        }}
      />
      {selected && selBox && (
        <LayerHandles layer={selected} box={selBox} k={shownW / width} frameW={width} frameH={height} frame={currentFrame} />
      )}
      </div>
    </div>
  )
}

function insideBox(b: LayerBox, px: number, py: number): boolean {
  const a = (-b.rotation * Math.PI) / 180
  const dx = px - b.cx
  const dy = py - b.cy
  const lx = dx * Math.cos(a) - dy * Math.sin(a)
  const ly = dx * Math.sin(a) + dy * Math.cos(a)
  return Math.abs(lx) <= b.w / 2 && Math.abs(ly) <= b.h / 2
}

let dragSeq = 0

/**
 * Box around the selected layer on the preview: drag inside to move, a corner to scale, the knob
 * above to rotate (Shift: no centre snapping / 15° steps). One drag is one undo step, and with
 * keyframes it sets the keyframe at the playhead.
 */
function LayerHandles({
  layer,
  box,
  k,
  frameW,
  frameH,
  frame
}: {
  layer: OverlayLayer
  box: LayerBox
  /** CSS px per canvas px */
  k: number
  frameW: number
  frameH: number
  frame: number
}): JSX.Element {
  const setLayerTransform = useEditorStore((s) => s.setLayerTransform)
  const [guides, setGuides] = useState<{ v: boolean; h: boolean }>({ v: false, h: false })
  const hasKeys = Boolean(layer.keyframes?.length)

  const begin = (e: React.PointerEvent, kind: 'move' | 'scale' | 'rotate') => {
    e.preventDefault()
    e.stopPropagation()
    const el = e.currentTarget as HTMLElement
    try {
      el.setPointerCapture(e.pointerId)
    } catch {
      /* pointer already released */
    }
    const start = transformAt(layer, frame - layer.start)
    const key = `g:layer-drag:${layer.id}:${++dragSeq}`
    const parent = el.closest('[data-layer-stage]') as HTMLElement
    const rect = parent.getBoundingClientRect()
    const cxCss = rect.left + box.cx * k
    const cyCss = rect.top + box.cy * k
    const x0 = e.clientX
    const y0 = e.clientY
    const dist0 = Math.max(4, Math.hypot(x0 - cxCss, y0 - cyCss))
    const ang0 = Math.atan2(y0 - cyCss, x0 - cxCss)
    const move = (ev: PointerEvent) => {
      if (kind === 'move') {
        let x = start.x + (ev.clientX - x0) / k / frameW
        let y = start.y + (ev.clientY - y0) / k / frameH
        const snap = !ev.shiftKey
        const v = snap && Math.abs(x - 0.5) < 0.012
        const h = snap && Math.abs(y - 0.5) < 0.012
        if (v) x = 0.5
        if (h) y = 0.5
        setGuides({ v, h })
        setLayerTransform(layer.id, { x: round4(x), y: round4(y) }, key)
      } else if (kind === 'scale') {
        const d = Math.hypot(ev.clientX - cxCss, ev.clientY - cyCss)
        setLayerTransform(layer.id, { scale: round4(Math.max(0.02, start.scale * (d / dist0))) }, key)
      } else {
        let deg = start.rotation + ((Math.atan2(ev.clientY - cyCss, ev.clientX - cxCss) - ang0) * 180) / Math.PI
        if (ev.shiftKey) deg = Math.round(deg / 15) * 15
        setLayerTransform(layer.id, { rotation: Math.round(deg * 10) / 10 }, key)
      }
    }
    const up = () => {
      setGuides({ v: false, h: false })
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
  }

  const w = box.w * k
  const h = box.h * k
  const handle = (pos: React.CSSProperties, cursor: string) => (
    <div
      onPointerDown={(e) => begin(e, 'scale')}
      style={{ position: 'absolute', width: 8, height: 8, background: '#fff', border: '1px solid #161616', borderRadius: 1, cursor, ...pos }}
    />
  )
  return (
    <div data-layer-stage style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }}>
      {guides.v && <div style={{ position: 'absolute', left: '50%', top: 0, bottom: 0, width: 1, background: 'rgba(255,255,255,0.55)' }} />}
      {guides.h && <div style={{ position: 'absolute', top: '50%', left: 0, right: 0, height: 1, background: 'rgba(255,255,255,0.55)' }} />}
      <div
        data-testid="layer-box"
        onPointerDown={(e) => begin(e, 'move')}
        style={{
          position: 'absolute',
          left: box.cx * k - w / 2,
          top: box.cy * k - h / 2,
          width: w,
          height: h,
          transform: box.rotation ? `rotate(${box.rotation}deg)` : undefined,
          outline: `1px ${hasKeys ? 'dashed' : 'solid'} var(--on-slide)`,
          outlineOffset: 2,
          cursor: 'move',
          pointerEvents: 'auto'
        }}
        title={hasKeys ? 'Drag to move (sets a keyframe at the playhead)' : 'Drag to move. Hold Shift for no snapping.'}
      >
        {handle({ left: -6, top: -6 }, 'nwse-resize')}
        {handle({ right: -6, top: -6 }, 'nesw-resize')}
        {handle({ left: -6, bottom: -6 }, 'nesw-resize')}
        {handle({ right: -6, bottom: -6 }, 'nwse-resize')}
        <div style={{ position: 'absolute', left: '50%', top: -26, width: 1, height: 18, background: 'var(--on-slide)' }} />
        <div
          data-testid="layer-rotate"
          onPointerDown={(e) => begin(e, 'rotate')}
          title="Drag to rotate. Hold Shift for 15° steps."
          style={{
            position: 'absolute',
            left: 'calc(50% - 6px)',
            top: -36,
            width: 10,
            height: 10,
            borderRadius: '50%',
            background: '#fff',
            border: '1px solid #161616',
            cursor: 'grab'
          }}
        />
      </div>
    </div>
  )
}

const round4 = (v: number) => Math.round(v * 10000) / 10000
