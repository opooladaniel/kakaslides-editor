import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { getSlideStartFrame, useEditorStore } from '../store/useEditorStore'
import { PRESET_THEMES } from '../renderer/renderSlide'
import { AspectRatio, Slide, isVideoSrc } from '../types/slide'
import { stripHighlights } from '../utils/textMarkup'
import { animationFramesOf, transitionFramesOf } from '../utils/timeline'
import { Icon } from './Icon'
import { SlideThumb } from './SlideThumb'

const st = useEditorStore.getState
const HANDLE_W = 7
/** A clip narrower than this shows its colour only: its picture would be a sliver nobody can read */
const MIN_THUMB_W = 6

/** Tells a clip when it first comes near the part of the timeline that is on screen */
const waiting = new Map<Element, () => void>()
let watcher: IntersectionObserver | null = null
function whenNear(el: Element, fn: () => void): () => void {
  watcher ??= new IntersectionObserver(
    (entries) => {
      for (const e of entries) if (e.isIntersecting) waiting.get(e.target)?.()
    },
    { scrollMargin: '0px 600px' } as IntersectionObserverInit
  )
  waiting.set(el, fn)
  watcher.observe(el)
  return () => {
    waiting.delete(el)
    watcher?.unobserve(el)
  }
}

interface StripProps {
  slides: Slide[]
  selectedSlideId: string | null
  selectedIds: string[]
  aspect: AspectRatio
  fps: number
  /** Pixels per frame */
  ppf: number
  trackH: number
  onTrim: (e: React.PointerEvent<HTMLDivElement>, index: number) => void
  frameFromClientX: (clientX: number) => number
}

/**
 * The slides on the timeline. Every clip is a component of its own that is redrawn only when that
 * clip changes: with thousands of slides, typing in one or moving the playhead must not redo them all.
 */
export const SlideStrip = memo(function SlideStrip({ slides, selectedSlideId, selectedIds, aspect, fps, ppf, trackH, onTrim, frameFromClientX }: StripProps): JSX.Element {
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const [dropAt, setDropAt] = useState<number | null>(null)
  const dragRef = useRef<number | null>(null)
  const drag = useCallback((from: number | null) => {
    dragRef.current = from
    setDragFrom(from)
    if (from === null) setDropAt(null)
  }, [])
  const xRef = useRef(frameFromClientX)
  xRef.current = frameFromClientX
  const frameAt = useCallback((clientX: number) => xRef.current(clientX), [])

  const selected = new Set(selectedIds)
  const noneSelected = !slides.some((s) => s.id === selectedSlideId)
  return (
    <>
      {slides.map((slide, i) => {
        const isPrimary = slide.id === selectedSlideId
        return (
          <SlideClip
            key={slide.id}
            slide={slide}
            index={i}
            count={slides.length}
            aspect={aspect}
            fps={fps}
            ppf={ppf}
            trackH={trackH}
            isPrimary={isPrimary}
            isSelected={isPrimary || selected.has(slide.id)}
            tabStop={isPrimary || (noneSelected && i === 0)}
            dragged={dragFrom === i}
            dropHere={dropAt === i && dragFrom !== null && dragFrom !== i}
            dragRef={dragRef}
            onDrag={drag}
            onDropAt={setDropAt}
            onTrim={onTrim}
            frameAt={frameAt}
          />
        )
      })}
    </>
  )
})

interface ClipProps {
  slide: Slide
  index: number
  count: number
  aspect: AspectRatio
  fps: number
  ppf: number
  trackH: number
  isPrimary: boolean
  isSelected: boolean
  tabStop: boolean
  dragged: boolean
  dropHere: boolean
  dragRef: React.MutableRefObject<number | null>
  onDrag: (from: number | null) => void
  onDropAt: React.Dispatch<React.SetStateAction<number | null>>
  onTrim: (e: React.PointerEvent<HTMLDivElement>, index: number) => void
  frameAt: (clientX: number) => number
}

const SlideClip = memo(function SlideClip({ slide, index: i, count, aspect, fps, ppf, trackH, isPrimary, isSelected, tabStop, dragged, dropHere, dragRef, onDrag, onDropAt, onTrim, frameAt }: ClipProps): JSX.Element {
  const [overHandle, setOverHandle] = useState(false) // disables HTML5 drag while trimming
  const frames = Math.max(1, slide.durationFrames)
  const width = frames * ppf
  // Pictures are drawn for clips on screen (or about to be); once drawn they stay
  const wide = width >= MIN_THUMB_W
  const [near, setNear] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!wide || near || !ref.current) return
    return whenNear(ref.current, () => setNear(true))
  }, [wide, near])
  const theme = PRESET_THEMES[slide.preset]
  const bg = slide.transparentBg
    ? 'repeating-conic-gradient(#3a3a3a 0% 25%, #262626 0% 50%) 0 0 / 12px 12px'
    : (slide.customBgColor ?? theme.bg)
  const fg = slide.customTextColor ?? theme.text
  const hasBg = Boolean(slide.bgImageSrc)
  const bgIsImage = hasBg && !isVideoSrc(slide.bgImageSrc)
  const trW = i > 0 ? transitionFramesOf(slide) * ppf : 0
  const badges: { icon: 'sparkles' | 'move' | 'film' | 'volume'; title: string }[] = []
  if (slide.animation) badges.push({ icon: 'sparkles', title: `Text: ${slide.animation}` })
  if (slide.camera) badges.push({ icon: 'move', title: `Camera: ${slide.camera}` })
  if (hasBg && !bgIsImage) badges.push({ icon: 'film', title: 'Video background' })
  if (slide.sfx && slide.sfx !== 'none') badges.push({ icon: 'volume', title: `Sound: ${slide.sfx}` })

  return (
    <div
      ref={ref}
      data-slide-clip={i}
      // One stop for the Tab key (the selected slide); Enter on it puts the playhead at its start
      role="option"
      aria-selected={isSelected}
      aria-label={`Slide ${i + 1} of ${count}: ${stripHighlights(slide.text).replace(/\n/g, ' ').slice(0, 80) || 'no text'}, ${(frames / fps).toFixed(1)} seconds`}
      tabIndex={tabStop ? 0 : -1}
      className="slide-clip"
      onKeyDown={(e) => {
        if (e.key !== 'Enter' || e.target !== e.currentTarget) return
        e.preventDefault()
        st().selectSlide(slide.id)
        st().setCurrentFrame(getSlideStartFrame(st().slides, i))
      }}
      draggable={!overHandle}
      onDragStart={(e) => {
        onDrag(i)
        e.dataTransfer.effectAllowed = 'move'
        e.dataTransfer.setData('text/plain', String(i))
      }}
      onDragOver={(e) => {
        if (dragRef.current === null) return
        e.preventDefault()
        onDropAt(i)
      }}
      onDragLeave={() => onDropAt((cur) => (cur === i ? null : cur))}
      onDrop={(e) => {
        e.preventDefault()
        const from = dragRef.current
        if (from !== null && from !== i) {
          const id = st().slides[from].id
          st().moveSlide(from, i)
          st().selectSlide(id)
        }
        onDrag(null)
      }}
      onDragEnd={() => onDrag(null)}
      onClick={(e) => {
        if (e.ctrlKey || e.metaKey) {
          st().toggleSelect(slide.id)
          return
        }
        if (e.shiftKey) {
          st().selectRange(slide.id)
          return
        }
        st().selectSlide(slide.id)
        st().setCurrentFrame(frameAt(e.clientX))
      }}
      title={`#${i + 1}  ${stripHighlights(slide.text).replace(/\n/g, ' ')}  (${frames}f · ${(frames / fps).toFixed(2)}s)${
        slide.transition ? `  · in: ${slide.transition}` : ''
      }${slide.animation ? `  · text: ${slide.animation} ${animationFramesOf(slide)}f` : ''}${
        slide.camera ? `  · camera: ${slide.camera}` : ''
      }`}
      style={{
        position: 'relative',
        flex: 'none',
        width,
        boxSizing: 'border-box',
        background: bg,
        color: hasBg ? '#fff' : fg,
        borderRight: '1px solid var(--bg-0)',
        opacity: dragged ? 0.45 : 1,
        fontSize: 12,
        overflow: 'hidden',
        whiteSpace: 'nowrap',
        cursor: 'grab'
      }}
    >
      {wide && near && <SlideThumb slide={slide} aspect={aspect} height={trackH} />}
      {isSelected && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            boxShadow: isPrimary ? 'inset 0 0 0 2px var(--accent)' : 'inset 0 0 0 2px rgba(255,255,255,0.45)',
            pointerEvents: 'none',
            zIndex: 2
          }}
        />
      )}
      {dropHere && (
        <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, background: 'var(--accent)', zIndex: 3 }} />
      )}
      {trW > 0 && (
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            bottom: 0,
            width: trW,
            background: 'linear-gradient(90deg, rgba(255,255,255,0.4), rgba(255,255,255,0))',
            pointerEvents: 'none',
            zIndex: 1
          }}
        />
      )}
      {badges.length > 0 && width > 16 + badges.length * 14 && (
        <span style={clipBadges}>
          {badges.map((b) => (
            <span key={b.icon} title={b.title} style={{ display: 'inline-flex' }}>
              <Icon name={b.icon} size={11} stroke={2} />
            </span>
          ))}
        </span>
      )}
      {width > 70 && (
        <span style={{ ...clipBadges, left: 'auto', right: HANDLE_W + 2 }}>
          {frames}f
        </span>
      )}
      {slide.thumbnail && (
        <span
          title="YouTube thumbnail: stays at the end and is left out of the exported video"
          data-testid="thumbnail-clip"
          style={{ ...clipBadges, top: 3, bottom: 'auto', background: 'var(--accent)', color: 'var(--accent-ink, #111)', fontWeight: 600 }}
        >
          {width > 80 ? 'Thumbnail, not in the video' : 'Thumbnail'}
        </span>
      )}
      <div
        onPointerDown={(e) => onTrim(e, i)}
        data-trim-handle={i}
        onClick={(e) => e.stopPropagation()}
        onMouseEnter={() => setOverHandle(true)}
        onMouseLeave={() => setOverHandle(false)}
        title="Drag to trim"
        style={{
          position: 'absolute',
          top: 0,
          right: 0,
          bottom: 0,
          width: HANDLE_W,
          cursor: 'ew-resize',
          background: isSelected ? 'rgba(255,255,255,0.55)' : 'rgba(128,128,128,0.28)',
          zIndex: 3
        }}
      />
    </div>
  )
})

/** Small dark pill on a clip (icons for animation/camera/video/sound, frame count) */
const clipBadges: React.CSSProperties = {
  position: 'absolute',
  left: 4,
  bottom: 4,
  zIndex: 2,
  display: 'inline-flex',
  alignItems: 'center',
  gap: 3,
  height: 15,
  padding: '0 4px',
  borderRadius: 3,
  background: 'rgba(0,0,0,0.62)',
  color: '#e8e8e8',
  fontSize: 10,
  pointerEvents: 'none'
}
