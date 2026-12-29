import { useEffect, useRef, useState } from 'react'
import { videoEndFrame } from '../utils/timeline'
import { useEditorStore, getSlideAtFrame, getSlideStartFrame } from '../store/useEditorStore'
import { Icon } from './Icon'

/** m:ss.cc for the player clock */
function clock(sec: number): string {
  const s = Math.max(0, sec)
  const m = Math.floor(s / 60)
  return `${m}:${(s - m * 60).toFixed(2).padStart(5, '0')}`
}

/**
 * Transport under the preview, like the player bar in CapCut / Resolve's viewer:
 * clock · previous slide · frame back · play · frame forward · next slide · length · loop · fullscreen.
 */
export function PlayerBar({ onFullscreen }: { onFullscreen: () => void }): JSX.Element {
  const isPlaying = useEditorStore((s) => s.isPlaying)
  const currentFrame = useEditorStore((s) => s.currentFrame)
  const fps = useEditorStore((s) => s.fps)
  const loop = useEditorStore((s) => s.loop)
  const rate = useEditorStore((s) => (s.isPlaying ? s.playbackRate : 1))
  // The video's length: a thumbnail slide at the end is not part of it
  const total = useEditorStore((s) => videoEndFrame(s.slides))
  const onThumbnail = useEditorStore((s) => s.currentFrame >= videoEndFrame(s.slides) && s.slides.some((x) => x.thumbnail))
  const slideInfo = useEditorStore((s) => {
    const a = getSlideAtFrame(s.slides, s.currentFrame)
    return a ? `${a.index + 1} of ${s.slides.length}` : 'none'
  })
  const st = useEditorStore.getState

  // In a small window (or with wide panels) the bar gets narrow: drop the least needed parts
  // before anything overlaps. The slide number goes first, then the video's length, then Loop.
  const barRef = useRef<HTMLDivElement>(null)
  const [barW, setBarW] = useState(9999)
  useEffect(() => {
    const el = barRef.current
    if (!el) return
    const ro = new ResizeObserver(() => setBarW(el.clientWidth))
    ro.observe(el)
    setBarW(el.clientWidth)
    return () => ro.disconnect()
  }, [])
  const showSlide = barW >= 520
  const showTotal = barW >= 400
  const showLoop = barW >= 340 // Shift+L still works

  const jumpSlide = (dir: -1 | 1) => {
    const s = st()
    const a = getSlideAtFrame(s.slides, s.currentFrame)
    if (!a) return
    // "Back" from inside a slide goes to its start first, like most players
    let idx = dir < 0 && s.currentFrame > a.startFrame ? a.index : a.index + dir
    idx = Math.max(0, Math.min(s.slides.length - 1, idx))
    s.setIsPlaying(false)
    s.setCurrentFrame(getSlideStartFrame(s.slides, idx))
    s.selectSlide(s.slides[idx].id)
  }

  return (
    <div ref={barRef} style={showTotal ? styles.bar : { ...styles.bar, gridTemplateColumns: 'auto 1fr auto', padding: '0 10px' }} data-testid="player-bar">
      <div style={styles.side}>
        <span style={styles.clock} title={showTotal ? undefined : `Length of the video: ${clock(total / fps)}`}>
          {clock(currentFrame / fps)}
          {showTotal && (
            <span style={{ color: 'var(--text-3)' }} title={onThumbnail ? 'The playhead is on the thumbnail slide, which is not part of the video' : 'Length of the video'}>
              {' '}
              / {clock(total / fps)}
              {onThumbnail ? ' + thumbnail' : ''}
            </span>
          )}
        </span>
      </div>
      <div style={styles.center}>
        <button className="icon-btn" onClick={() => jumpSlide(-1)} title="Previous slide (↑ or Page Up)" aria-label="Previous slide">
          <Icon name="skip-back" size={15} />
        </button>
        <button className="icon-btn" onClick={() => st().stepFrame(-1)} title="Back one frame (←)" aria-label="Back one frame">
          <Icon name="chevron-left" size={17} />
        </button>
        <button
          className="icon-btn icon-btn-lg"
          onClick={() => st().togglePlay()}
          title="Play / pause (Space). J, K and L shuttle back, stop and forward (press again for 2×, 4×, 8×)."
          aria-label={isPlaying ? 'Pause' : 'Play'}
          data-testid="play"
          style={styles.play}
        >
          <Icon name={isPlaying ? 'pause' : 'play'} size={16} stroke={2} />
        </button>
        <button className="icon-btn" onClick={() => st().stepFrame(1)} title="Forward one frame (→)" aria-label="Forward one frame">
          <Icon name="chevron-right" size={17} />
        </button>
        <button className="icon-btn" onClick={() => jumpSlide(1)} title="Next slide (↓ or Page Down)" aria-label="Next slide">
          <Icon name="skip-forward" size={15} />
        </button>
      </div>
      <div style={{ ...styles.side, justifyContent: 'flex-end' }}>
        {rate !== 1 && (
          <span style={styles.rate} title="Shuttle speed (J / K / L)" data-testid="shuttle-rate">
            {rate < 0 ? '◀ ' : ''}
            {Math.abs(rate)}×
          </span>
        )}
        {showSlide && (
          <span style={styles.meta} title="Slide under the playhead">
            Slide {slideInfo}
          </span>
        )}
        {showLoop && (
          <button
            className={`icon-btn${loop ? ' is-on' : ''}`}
            onClick={() => st().setLoop(!loop)}
            title="Loop playback (Shift+L)"
            aria-label="Loop"
            aria-pressed={loop}
          >
            <Icon name="repeat" size={15} />
          </button>
        )}
        <button className="icon-btn" onClick={onFullscreen} title="Fullscreen preview (F)" aria-label="Fullscreen">
          <Icon name="maximize" size={15} />
        </button>
      </div>
    </div>
  )
}

const styles: Record<string, React.CSSProperties> = {
  bar: {
    display: 'grid',
    gridTemplateColumns: '1fr auto 1fr',
    alignItems: 'center',
    gap: 8,
    height: 44,
    padding: '0 14px',
    flex: 'none'
  },
  side: { display: 'flex', alignItems: 'center', gap: 4, minWidth: 0, overflow: 'hidden' },
  center: { display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4 },
  clock: { fontSize: 13, color: 'var(--text)', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', letterSpacing: 0.2 },
  meta: { fontSize: 11, color: 'var(--text-3)', marginRight: 6, whiteSpace: 'nowrap' },
  rate: {
    fontSize: 11,
    color: 'var(--text)',
    background: 'var(--bg-3)',
    borderRadius: 3,
    padding: '2px 6px',
    marginRight: 6
  },
  play: { background: 'var(--text)', color: 'var(--bg-0)', borderRadius: 17, margin: '0 4px' }
}
