import { memo, useEffect, useRef } from 'react'
import { VoiceAnalysis } from '../utils/speech'
import { CaptionCue } from '../utils/captions'
import { themeValue, useThemeName } from '../utils/theme'

const WAVE_H = 30
const CAP_H = 20
const MAX_CANVAS_WIDTH = 16384

interface Props {
  analysis: VoiceAnalysis | null
  captions: CaptionCue[]
  viewFrames: number
  fps: number
  widthPx: number
  /** Timeline second where the voice file starts */
  offsetSec: number
  onSeekSec: (timelineSec: number) => void
}

/** Voiceover waveform (green, speech regions shaded) plus a lane of caption blocks. */
export const VoiceLane = memo(function VoiceLane({ analysis, captions, viewFrames, fps, widthPx, offsetSec, onSeekSec }: Props): JSX.Element {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const theme = useThemeName()
  const viewSec = viewFrames / fps
  const pxPerSec = widthPx / Math.max(1e-6, viewSec)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas || !analysis) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const width = Math.min(MAX_CANVAS_WIDTH, Math.max(1, Math.round(widthPx)))
    canvas.width = width
    canvas.height = WAVE_H
    ctx.clearRect(0, 0, width, WAVE_H)
    const scale = width / widthPx
    // Speech regions (where the music ducks)
    ctx.fillStyle = `rgba(${themeValue('--tint')}, 0.035)`
    for (const r of analysis.regions) {
      const x0 = (r.start + offsetSec) * pxPerSec * scale
      const x1 = (r.end + offsetSec) * pxPerSec * scale
      if (x1 < 0 || x0 > width) continue
      ctx.fillRect(x0, 0, x1 - x0, WAVE_H)
    }
    ctx.fillStyle = themeValue('--wave-voice')
    const { peaks, peaksPerSecond } = analysis
    for (let x = 0; x < width; x++) {
      const t0 = (x / scale) / pxPerSec - offsetSec
      const t1 = ((x + 1) / scale) / pxPerSec - offsetSec
      if (t1 < 0) continue
      if (t0 > analysis.durationSec) break
      const b0 = Math.max(0, Math.floor(t0 * peaksPerSecond))
      const b1 = Math.min(peaks.length - 1, Math.max(b0, Math.floor(t1 * peaksPerSecond)))
      let amp = 0
      for (let b = b0; b <= b1; b++) amp = Math.max(amp, peaks[b] ?? 0)
      const h = Math.max(1, amp * (WAVE_H - 4))
      ctx.fillRect(x, (WAVE_H - h) / 2, 1, h)
    }
  }, [analysis, widthPx, pxPerSec, offsetSec, theme])

  // Only render caption blocks that are wide enough to see (and within the view)
  const blocks = captions
    .map((c) => ({ c, left: (c.start + offsetSec) * pxPerSec, w: (c.end - c.start) * pxPerSec }))
    .filter((b) => b.left + b.w >= 0 && b.left <= widthPx)

  return (
    <div style={{ position: 'relative', width: widthPx, borderTop: '1px solid var(--bg-1)' }}>
      {analysis && (
        <canvas
          ref={canvasRef}
          data-lane="voice"
          style={{ width: widthPx, height: WAVE_H, display: 'block', background: 'var(--bg-0)', pointerEvents: 'none' }}
        />
      )}
      {captions.length > 0 && (
        <div data-lane="captions" style={{ position: 'relative', height: CAP_H, background: 'var(--bg-0)', overflow: 'hidden' }}>
          {blocks.map(({ c, left, w }) => (
            <div
              key={c.id}
              title={c.text}
              onPointerDown={(e) => {
                e.stopPropagation()
                onSeekSec(c.start + offsetSec)
              }}
              style={{
                position: 'absolute',
                left,
                width: Math.max(2, w - 1),
                top: 2,
                bottom: 2,
                background: 'rgba(var(--tint), 0.07)',
                borderLeft: '1px solid rgba(var(--tint), 0.35)',
                color: 'var(--text-2)',
                fontSize: 10,
                lineHeight: `${CAP_H - 4}px`,
                padding: w > 30 ? '0 3px' : 0,
                overflow: 'hidden',
                whiteSpace: 'nowrap',
                textOverflow: 'ellipsis',
                cursor: 'pointer',
                boxSizing: 'border-box'
              }}
            >
              {w > 14 ? c.text : ''}
            </div>
          ))}
        </div>
      )}
    </div>
  )
})
