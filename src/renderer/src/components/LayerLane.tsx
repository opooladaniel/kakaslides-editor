import { memo, useMemo, useRef } from 'react'
import { MOTION_PRESETS } from '../types/layer'
import { useEditorStore } from '../store/useEditorStore'
import { OverlayLayer, packLayerRows } from '../types/layer'
import { Icon } from './Icon'

const ROW_H = 22
const EDGE_PX = 6
const SNAP_PX = 7

let dragSeq = 0

/**
 * Timeline lane for text / image layers (above the slides). Layers that overlap in time get their
 * own rows. Drag a clip to move it, its edges to trim it; keyframes show as diamonds.
 */
export const LayerLane = memo(function LayerLane({ ppf, frameFromClientX }: { ppf: number; frameFromClientX: (x: number) => number }): JSX.Element | null {
  const layers = useEditorStore((s) => s.layers)
  const slides = useEditorStore((s) => s.slides)
  const markers = useEditorStore((s) => s.markers)
  const selectedLayerId = useEditorStore((s) => s.selectedLayerId)
  const rows = useMemo(() => packLayerRows(layers), [layers])
  const moved = useRef(false)

  const rowCount = Math.max(1, ...[...rows.values()].map((r) => r + 1))

  /** Slide cuts, markers and the playhead: what clip edges stick to */
  const snapTargets = (): number[] => {
    const out = [useEditorStore.getState().currentFrame]
    let c = 0
    for (const s of slides) {
      out.push(c)
      c += Math.max(1, s.durationFrames)
    }
    out.push(c)
    for (const m of markers) out.push(m.frame)
    return out
  }
  const snap = (f: number, targets: number[], free: boolean): number => {
    if (free) return f
    let best = f
    let bestD = SNAP_PX / ppf
    for (const t of targets) {
      const d = Math.abs(t - f)
      if (d < bestD) {
        bestD = d
        best = t
      }
    }
    return best
  }

  const onDown = (e: React.PointerEvent<HTMLDivElement>, layer: OverlayLayer) => {
    if (e.button !== 0) return
    e.stopPropagation()
    const el = e.currentTarget
    const rect = el.getBoundingClientRect()
    const local = e.clientX - rect.left
    const mode: 'move' | 'trim-start' | 'trim-end' =
      rect.width > EDGE_PX * 3 && local < EDGE_PX ? 'trim-start' : rect.width > EDGE_PX * 3 && local > rect.width - EDGE_PX ? 'trim-end' : 'move'
    try {
      el.setPointerCapture(e.pointerId)
    } catch {
      /* pointer already released */
    }
    const st = useEditorStore.getState()
    st.selectLayer(layer.id)
    const x0 = e.clientX
    const start0 = layer.start
    const end0 = layer.start + layer.duration
    const key = `g:layer-time:${layer.id}:${++dragSeq}`
    const targets = snapTargets()
    moved.current = false
    const move = (ev: PointerEvent) => {
      const df = Math.round((ev.clientX - x0) / ppf)
      if (!moved.current && Math.abs(ev.clientX - x0) < 3) return
      moved.current = true
      const free = ev.shiftKey
      const s = useEditorStore.getState()
      if (mode === 'move') {
        let start = Math.max(0, start0 + df)
        const snappedStart = snap(start, targets, free)
        const snappedEnd = snap(start + layer.duration, targets, free) - layer.duration
        start = snappedStart !== start ? snappedStart : snappedEnd !== start ? Math.max(0, snappedEnd) : start
        s.retimeLayer(layer.id, start, layer.duration, 'move', key)
      } else if (mode === 'trim-start') {
        const start = Math.min(end0 - 1, Math.max(0, snap(start0 + df, targets, free)))
        s.retimeLayer(layer.id, start, end0 - start, 'trim-start', key)
      } else {
        const end = Math.max(start0 + 1, snap(end0 + df, targets, free))
        s.retimeLayer(layer.id, start0, end - start0, 'trim-end', key)
      }
    }
    const up = (ev: PointerEvent) => {
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      if (!moved.current) {
        // A plain click: put the playhead inside the layer so it shows (and its handles) in the preview
        const s = useEditorStore.getState()
        const l = s.layers.find((x) => x.id === layer.id)
        if (!l) return
        const f = frameFromClientX(ev.clientX)
        s.setCurrentFrame(Math.max(l.start, Math.min(l.start + l.duration - 1, f)))
      }
    }
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
  }

  return (
    <div
      data-testid="layer-lane"
      data-lane="layers"
      data-marquee
      style={{ position: 'relative', height: rowCount * ROW_H + 4, background: 'var(--bg-0)', borderBottom: '1px solid var(--bg-1)' }}
    >
      {layers.length === 0 && (
        <span data-marquee style={{ position: 'sticky', left: 8, lineHeight: `${ROW_H + 4}px`, fontSize: 11, color: 'var(--text-3)', whiteSpace: 'nowrap', userSelect: 'none' }}>
          Text, pictures and effects from Add sit on this row. Drag across here to select slides.
        </span>
      )}
      {layers.map((layer) => {
        const row = rows.get(layer.id) ?? 0
        const sel = layer.id === selectedLayerId
        const isText = layer.kind === 'text'
        const w = Math.max(4, layer.duration * ppf)
        const label = isText
          ? (layer.text ?? '').replace(/\s+/g, ' ') || 'Text'
          : layer.kind === 'motion' && layer.fx
            ? MOTION_PRESETS[layer.fx].label
            : layer.role === 'brand-logo'
              ? 'Logo'
              : 'Image'
        return (
          <div
            key={layer.id}
            data-layer-clip={layer.id}
            onPointerDown={(e) => onDown(e, layer)}
            title={`${isText ? 'Text' : layer.kind === 'motion' ? 'Motion' : 'Image'} layer, ${layer.duration} frames${layer.keyframes ? `, ${layer.keyframes.length} keyframes` : ''}.\nDrag to move, drag the edges to trim (Shift: no snapping).`}
            style={{
              position: 'absolute',
              left: layer.start * ppf,
              top: 2 + row * ROW_H,
              width: w,
              height: ROW_H - 3,
              boxSizing: 'border-box',
              borderRadius: 3,
              background: sel ? 'var(--clip-layer-on)' : 'var(--clip-layer)',
              boxShadow: sel ? 'inset 0 0 0 1.5px var(--accent)' : 'inset 0 0 0 1px rgba(var(--tint), 0.06)',
              color: 'var(--text)',
              fontSize: 11,
              lineHeight: `${ROW_H - 5}px`,
              padding: '0 6px',
              overflow: 'hidden',
              whiteSpace: 'nowrap',
              textOverflow: 'ellipsis',
              cursor: 'grab',
              userSelect: 'none'
            }}
          >
            <span style={{ color: 'var(--text-3)', marginRight: 5, display: 'inline-flex', verticalAlign: -2 }}>
              <Icon name={isText ? 'type' : layer.kind === 'motion' ? 'sparkles' : 'image'} size={12} />
            </span>
            {label}
            {/* trim edges */}
            <span style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: EDGE_PX, cursor: 'ew-resize' }} />
            <span style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: EDGE_PX, cursor: 'ew-resize' }} />
            {layer.keyframes?.map((k) => <KeyframeDot key={k.frame} layerId={layer.id} layerStart={layer.start} frame={k.frame} ppf={ppf} />)}
          </div>
        )
      })}
    </div>
  )
})

/** A keyframe on a layer's clip, lit while the playhead is on it */
function KeyframeDot({ layerId, layerStart, frame, ppf }: { layerId: string; layerStart: number; frame: number; ppf: number }): JSX.Element {
  const here = useEditorStore((s) => s.currentFrame === layerStart + frame)
  return (
    <span
      data-keyframe={frame}
      onPointerDown={(e) => {
        e.stopPropagation()
        const s = useEditorStore.getState()
        s.selectLayer(layerId)
        s.setCurrentFrame(layerStart + frame)
      }}
      title={`Keyframe at frame ${layerStart + frame + 1}. Click to go there.`}
      style={{
        position: 'absolute',
        left: frame * ppf - 4,
        top: (ROW_H - 3) / 2 - 5,
        width: 8,
        height: 8,
        transform: 'rotate(45deg)',
        background: here ? 'var(--now)' : 'var(--key)',
        border: '1px solid rgba(0,0,0,0.55)',
        cursor: 'pointer'
      }}
    />
  )
}
