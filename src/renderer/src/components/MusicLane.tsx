import { useEffect, useMemo, useRef } from 'react'
import { useEditorStore } from '../store/useEditorStore'
import { WaveformData } from '../utils/audioWaveform'
import { MusicClip, clipFadeGain, musicClipEnd, musicClipName, packMusicRows } from '../utils/musicClips'
import { Icon } from './Icon'
import { themeValue, useThemeName } from '../utils/theme'

const ROW_H = 36
const EDGE_PX = 6
const SNAP_PX = 7
const MAX_CANVAS_WIDTH = 16384

let dragSeq = 0

const clock = (sec: number): string => {
  const m = Math.floor(sec / 60)
  return `${m}:${(sec - m * 60).toFixed(1).padStart(4, '0')}`
}

interface Props {
  /** The clips as they really play (never past the end of their files) */
  clips: MusicClip[]
  /** Waveform of each file, once it has been read */
  waveforms: Map<string, WaveformData>
  /** Beats of each clip, in timeline frames */
  beats: Map<string, number[]>
  ppf: number
  fps: number
  frameFromClientX: (x: number) => number
}

/**
 * Timeline lane for the music. Every clip shows its waveform, file name, beats and fades. Clips that
 * overlap in time get their own rows. Drag a clip to move it, its edges to trim it, click to select.
 */
export function MusicLane({ clips, waveforms, beats, ppf, fps, frameFromClientX }: Props): JSX.Element | null {
  const slides = useEditorStore((s) => s.slides)
  const markers = useEditorStore((s) => s.markers)
  const selectedMusicId = useEditorStore((s) => s.selectedMusicId)
  const rows = useMemo(() => packMusicRows(clips), [clips])
  const moved = useRef(false)

  if (clips.length === 0) return null
  const rowCount = Math.max(1, ...[...rows.values()].map((r) => r + 1))

  /** Slide cuts, markers, the playhead and the other clips' edges: what clip edges stick to */
  const snapTargets = (self: string): number[] => {
    const out = [useEditorStore.getState().currentFrame]
    let c = 0
    for (const s of slides) {
      out.push(c)
      c += Math.max(1, s.durationFrames)
    }
    out.push(c)
    for (const m of markers) out.push(m.frame)
    for (const k of clips) if (k.id !== self) out.push(k.start, musicClipEnd(k))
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

  const onDown = (e: React.PointerEvent<HTMLDivElement>, clip: MusicClip) => {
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
    useEditorStore.getState().selectMusicClip(clip.id)
    const x0 = e.clientX
    const start0 = clip.start
    const end0 = musicClipEnd(clip)
    const key = `g:music-time:${clip.id}:${++dragSeq}`
    const targets = snapTargets(clip.id)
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
        const snappedEnd = snap(start + clip.duration, targets, free) - clip.duration
        start = snappedStart !== start ? snappedStart : snappedEnd !== start ? Math.max(0, snappedEnd) : start
        s.retimeMusicClip(clip.id, start, clip.duration, 'move', key)
      } else if (mode === 'trim-start') {
        const start = Math.min(end0 - 1, Math.max(0, snap(start0 + df, targets, free)))
        s.retimeMusicClip(clip.id, start, end0 - start, 'trim-start', key)
      } else {
        const end = Math.max(start0 + 1, snap(end0 + df, targets, free))
        s.retimeMusicClip(clip.id, start0, end - start0, 'trim-end', key)
      }
    }
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('pointercancel', up)
      if (!moved.current) {
        // A plain click: the playhead goes where you clicked (handy before "Split at playhead")
        const s = useEditorStore.getState()
        const c = s.musicClips.find((x) => x.id === clip.id)
        if (!c) return
        s.setCurrentFrame(Math.max(c.start, Math.min(c.start + clip.duration - 1, frameFromClientX(ev.clientX))))
      }
    }
    // On the window, not the clip: a clip that starts to overlap another moves to its own row, away
    // from under the pointer, and the drag must go on
    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', up)
    window.addEventListener('pointercancel', up)
  }

  return (
    <div data-testid="music-lane" data-lane="music" style={{ position: 'relative', height: rowCount * ROW_H + 2, background: 'var(--bg-0)', borderTop: '1px solid var(--bg-1)' }}>
      {clips.map((clip) => {
        const row = rows.get(clip.id) ?? 0
        const sel = clip.id === selectedMusicId
        const w = Math.max(4, clip.duration * ppf)
        const name = musicClipName(clip)
        return (
          <div
            key={clip.id}
            data-music-clip={clip.id}
            data-music-row={row}
            onPointerDown={(e) => onDown(e, clip)}
            title={`${name}, from ${clock(clip.start / fps)} to ${clock(musicClipEnd(clip) / fps)}.\nDrag to move, drag the edges to trim (Shift: no snapping). Click to select.`}
            style={{
              position: 'absolute',
              left: clip.start * ppf,
              top: 1 + row * ROW_H,
              width: w,
              height: ROW_H - 2,
              boxSizing: 'border-box',
              borderRadius: 3,
              background: sel ? 'var(--clip-music-on)' : 'var(--clip-music)',
              boxShadow: sel ? 'inset 0 0 0 1.5px var(--accent)' : 'inset 0 0 0 1px rgba(var(--tint), 0.08)',
              overflow: 'hidden',
              cursor: 'grab',
              userSelect: 'none',
              touchAction: 'none',
              zIndex: sel ? 2 : 1
            }}
          >
            <ClipWave clip={clip} waveform={waveforms.get(clip.src) ?? null} beats={beats.get(clip.id)} widthPx={w} fps={fps} />
            {w > 46 && (
              <span style={label}>
                <span style={{ display: 'inline-flex', color: 'var(--text-3)' }}>
                  <Icon name="music" size={10} />
                </span>
                {name}
              </span>
            )}
            {/* trim edges */}
            <span style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: EDGE_PX, cursor: 'ew-resize', background: sel ? 'rgba(var(--tint), 0.35)' : 'transparent' }} />
            <span style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: EDGE_PX, cursor: 'ew-resize', background: sel ? 'rgba(var(--tint), 0.35)' : 'transparent' }} />
          </div>
        )
      })}
    </div>
  )
}

/** One clip's picture: the waveform (scaled by the clip's volume and fades), its beats and the fade curves */
function ClipWave({ clip, waveform, beats, widthPx, fps }: { clip: MusicClip; waveform: WaveformData | null; beats?: number[]; widthPx: number; fps: number }): JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  const theme = useThemeName()
  const H = ROW_H - 2
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const width = Math.min(MAX_CANVAS_WIDTH, Math.max(1, Math.round(widthPx)))
    canvas.width = width
    canvas.height = H
    ctx.clearRect(0, 0, width, H)
    const framesPerPx = clip.duration / width
    const levelAt = (x: number) => clip.volume * clipFadeGain(clip, clip.start + Math.min(clip.duration - 1e-6, x * framesPerPx))

    if (waveform && waveform.durationSec > 0) {
      const buckets = waveform.peaks.length
      ctx.fillStyle = themeValue('--wave-music')
      // One column per canvas pixel; take the max of every bucket it covers so peaks never alias away
      for (let x = 0; x < width; x++) {
        const t0 = clip.offsetSec + (x * framesPerPx) / fps
        const t1 = clip.offsetSec + ((x + 1) * framesPerPx) / fps
        if (t0 > waveform.durationSec) break
        const b0 = Math.floor((t0 / waveform.durationSec) * buckets)
        const b1 = Math.max(b0, Math.min(buckets - 1, Math.floor((t1 / waveform.durationSec) * buckets)))
        let amp = 0
        for (let b = b0; b <= b1; b++) amp = Math.max(amp, waveform.peaks[b] ?? 0)
        const barH = Math.max(1, amp * levelAt(x + 0.5) * (H - 4))
        ctx.fillRect(x, (H - barH) / 2, 1, barH)
      }
    }

    if (beats?.length) {
      ctx.fillStyle = `rgba(${themeValue('--tint')}, 0.24)`
      for (const b of beats) ctx.fillRect(Math.round((b - clip.start) / framesPerPx), 0, 1, H)
    }

    // Fades: the part that is faded is shaded, with the level drawn as a line
    const drawFade = (fromPx: number, toPx: number) => {
      if (toPx - fromPx < 1) return
      ctx.beginPath()
      ctx.moveTo(fromPx, 0)
      for (let x = fromPx; x <= toPx; x++) ctx.lineTo(x, H - 1 - clipFadeGain(clip, clip.start + Math.min(clip.duration - 1e-6, x * framesPerPx)) * (H - 2))
      ctx.lineTo(toPx, 0)
      ctx.closePath()
      ctx.fillStyle = themeValue('--fade-shade')
      ctx.fill()
      ctx.beginPath()
      for (let x = fromPx; x <= toPx; x++) {
        const y = H - 1 - clipFadeGain(clip, clip.start + Math.min(clip.duration - 1e-6, x * framesPerPx)) * (H - 2)
        if (x === fromPx) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.strokeStyle = `rgba(${themeValue('--tint')}, 0.7)`
      ctx.lineWidth = 1
      ctx.stroke()
    }
    if (clip.fadeIn > 0) drawFade(0, Math.min(width, Math.round(clip.fadeIn / framesPerPx)))
    if (clip.fadeOut > 0) drawFade(Math.max(0, Math.round((clip.duration - clip.fadeOut) / framesPerPx)), width)
  }, [clip, waveform, beats, widthPx, fps, H, theme])

  return <canvas ref={ref} style={{ position: 'absolute', left: 0, top: 0, width: widthPx, height: H, display: 'block', pointerEvents: 'none' }} />
}

/** Small dark pill with the file name */
const label: React.CSSProperties = {
  position: 'absolute',
  left: EDGE_PX + 2,
  top: 3,
  maxWidth: `calc(100% - ${EDGE_PX * 2 + 4}px)`,
  boxSizing: 'border-box',
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  height: 15,
  padding: '0 4px',
  borderRadius: 3,
  background: 'var(--pill-bg)',
  color: 'var(--pill-text)',
  fontSize: 10,
  whiteSpace: 'nowrap',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  pointerEvents: 'none'
}
