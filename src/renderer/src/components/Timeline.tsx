import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { NumberInput } from './fields'
import { useEditorStore, getTotalFrames, getSlideAtFrame } from '../store/useEditorStore'
import { Icon } from './Icon'
import { markersToChapters } from '../utils/markers'
import { MARKER_COLORS } from '../store/useEditorStore'
import { bpmGridFrames, detectBeats, estimateTempo, snapFrameToBeat, WaveformData } from '../utils/audioWaveform'
import { MAX_MUSIC_CLIP_FRAMES, clipBeatsOnTimeline, clipFileTime, crossfadeOverlap, fitClipToFile, mergeBeats, musicClipEnd, musicClipName, musicEndFrame, songTempo } from '../utils/musicClips'
import { analyzeMusic } from '../utils/musicAnalysis'
import { MusicLane } from './MusicLane'
import { VoiceLane } from './VoiceLane'
import { LayerLane } from './LayerLane'
import { VoiceAnalysis, analyzeVoice } from '../utils/speech'
import { SlideStrip } from './SlideStrip'
import { ContextMenu, MenuEntry } from './ContextMenu'
import { copySelectedClip, cutSelectedClip, duplicateSelectedClip, heldClipKind, pasteClip } from '../utils/clipActions'
import { IconName } from './Icon'
import { isTypingTarget } from '../hooks/useShortcuts'
import { copySelectedSlides, cutSelectedSlides, heldSlideCount, pasteSlides, selectSlides, selectedSlides, trimSlideAtPlayhead } from '../utils/slideActions'

const RULER_H = 22
const TRACK_H = 56
/** The slide strip grows with the timeline panel up to this height */
const TRACK_MAX = 220
const SNAP_FRAMES = 3
const RULER_STEPS_SEC = [0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60, 120, 300, 600]
/** Width of the column of track headers at the left of the timeline */
const HEADER_W = 92

/** The panels a track header can open */
export type LanePanel = 'add' | 'music' | 'voice' | 'captions'
/** What each lane is called at its left edge, and what a click on its name opens */
const LANES: Record<string, { label: string; icon: IconName; panel?: LanePanel; mute?: 'music' | 'voice'; hint: string }> = {
  layers: { label: 'Layers', icon: 'layers', panel: 'add', hint: 'Text, pictures and effects over the slides. Click to open Add.' },
  slides: { label: 'Slides', icon: 'film', hint: 'The slides, in order. Drag one to move it, drag its right edge to trim it.' },
  music: { label: 'Music', icon: 'music', panel: 'music', mute: 'music', hint: 'Songs. Click to open the Music panel.' },
  voice: { label: 'Voice', icon: 'mic', panel: 'voice', mute: 'voice', hint: 'The voiceover. Click to open the Voice panel.' },
  captions: { label: 'Captions', icon: 'captions', panel: 'captions', hint: 'Captions. Click to open the Captions panel.' }
}

function formatTime(sec: number): string {
  if (sec < 60) {
    const txt = Number.isInteger(sec) ? String(sec) : sec.toFixed(2).replace(/0+$/, '').replace(/\.$/, '')
    return `${txt}s`
  }
  const m = Math.floor(sec / 60)
  return `${m}:${String(Math.floor(sec - m * 60)).padStart(2, '0')}`
}

export function Timeline({ onOpenPanel }: { onOpenPanel?: (panel: LanePanel) => void } = {}): JSX.Element {
  const scrollRef = useRef<HTMLDivElement>(null)
  // The slide strip takes the room the panel has spare; thumbnails are drawn at its real height
  const stripRef = useRef<HTMLDivElement>(null)
  const [trackH, setTrackH] = useState(TRACK_H)
  useEffect(() => {
    const el = stripRef.current
    if (!el) return
    const ro = new ResizeObserver(() => {
      const h = Math.round(el.getBoundingClientRect().height)
      if (h > 0) setTrackH((cur) => (Math.abs(cur - h) >= 4 ? h : cur))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const innerRef = useRef<HTMLDivElement>(null)

  const slides = useEditorStore((s) => s.slides)
  const currentFrame = useEditorStore((s) => s.currentFrame)
  const selectedSlideId = useEditorStore((s) => s.selectedSlideId)
  const fps = useEditorStore((s) => s.fps)
  const aspect = useEditorStore((s) => s.aspect)
  const musicClips = useEditorStore((s) => s.musicClips)
  const selectedMusicId = useEditorStore((s) => s.selectedMusicId)
  const voiceSrc = useEditorStore((s) => s.voiceSrc)
  const voiceOffsetSec = useEditorStore((s) => s.voiceOffsetSec)
  const captions = useEditorStore((s) => s.captions)
  const markers = useEditorStore((s) => s.markers)
  const beatSensitivity = useEditorStore((s) => s.beatSensitivity)
  const bpm = useEditorStore((s) => s.bpm)
  const bpmOffsetSec = useEditorStore((s) => s.bpmOffsetSec)
  const setBeatSettings = useEditorStore((s) => s.setBeatSettings)
  const [tempoNote, setTempoNote] = useState<string | null>(null)
  const selectedIds = useEditorStore((s) => s.selectedIds)
  const [markerOpen, setMarkerOpen] = useState<string | null>(null)
  const [copied, setCopied] = useState<boolean | 'failed'>(false)
  const markerDrag = useRef<{ id: string; startX: number; startFrame: number; moved: boolean } | null>(null)
  const [voice, setVoice] = useState<VoiceAnalysis | null>(null)

  useEffect(() => {
    setVoice(null)
    if (!voiceSrc) return
    let alive = true
    analyzeVoice(voiceSrc)
      .then((a) => alive && setVoice(a))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [voiceSrc])
  const fitSlidesToBeats = useEditorStore((s) => s.fitSlidesToBeats)

  const setCurrentFrame = useEditorStore((s) => s.setCurrentFrame)
  const selectSlide = useEditorStore((s) => s.selectSlide)
  const updateSlide = useEditorStore((s) => s.updateSlide)
  const splitSlideAtPlayhead = useEditorStore((s) => s.splitSlideAtPlayhead)

  // Waveform, beats and length of every music file on the timeline (by file)
  const [waveforms, setWaveforms] = useState<Map<string, WaveformData>>(() => new Map())
  const [audioError, setAudioError] = useState<string | null>(null)
  const [snapEnabled, setSnapEnabled] = useState(true)
  const [zoom, setZoom] = useState(1) // 1 = whole timeline fits the viewport
  const [viewportW, setViewportW] = useState(800)
  const [beatEvery, setBeatEvery] = useState(1)
  const [beatMenu, setBeatMenu] = useState(false)
  useEffect(() => {
    if (!beatMenu) return
    const close = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('[data-beatmenu]')) setBeatMenu(false)
    }
    window.addEventListener('mousedown', close)
    return () => window.removeEventListener('mousedown', close)
  }, [beatMenu])

  const totalFrames = Math.max(1, getTotalFrames(slides))
  // The clips as they really play: never past the end of their files. While a file's length is not
  // known yet (still being read, or missing), a clip that runs "to the end of the file" is drawn to
  // the end of the video.
  const shownClips = useMemo(
    () =>
      musicClips.map((c) => {
        const fit = fitClipToFile(c, waveforms.get(c.src)?.durationSec, fps)
        return fit.duration >= MAX_MUSIC_CLIP_FRAMES ? { ...fit, duration: Math.max(1, totalFrames - fit.start) } : fit
      }),
    [musicClips, waveforms, fps, totalFrames]
  )
  // Beats of every file, in file frames: a steady BPM grid when one is set, otherwise detected hits
  const fileBeats = useMemo(() => {
    const out = new Map<string, number[]>()
    for (const [src, wf] of waveforms) {
      // With the grid on, each song keeps its own tempo when it has one (two songs rarely share a speed)
      const t = bpm > 0 ? songTempo(musicClips, src, bpm, bpmOffsetSec) : null
      out.set(src, t ? bpmGridFrames(t.bpm, t.offsetSec, wf.durationSec, fps) : detectBeats(wf.energy, fps, beatSensitivity))
    }
    return out
  }, [waveforms, musicClips, bpm, bpmOffsetSec, beatSensitivity, fps])
  // ...and of every clip, in timeline frames (each clip puts its part of the song where it sits)
  const clipBeats = useMemo(() => {
    const out = new Map<string, number[]>()
    for (const c of shownClips) {
      const fb = fileBeats.get(c.src)
      if (fb) out.set(c.id, clipBeatsOnTimeline(c, fb, fps))
    }
    return out
  }, [shownClips, fileBeats, fps])
  const beats = useMemo(() => mergeBeats([...clipBeats.values()]), [clipBeats])
  const hasWaveform = shownClips.some((c) => waveforms.has(c.src))
  /** The clip the tempo tools measure: the one under the playhead, else the selected one, else the first */
  const beatClip = () =>
    shownClips.find((c) => waveforms.has(c.src) && currentFrame >= c.start && currentFrame < musicClipEnd(c)) ??
    shownClips.find((c) => waveforms.has(c.src) && c.id === selectedMusicId) ??
    shownClips.find((c) => waveforms.has(c.src))

  // The songs on the timeline, in order (a song cut into several clips is one song)
  const songs = [...new Set(shownClips.map((c) => c.src))]
  const setSongTempo = useEditorStore((s) => s.setSongTempo)
  /** Stores a song's tempo; the first song's is also the project's, so one-song projects read as before */
  const storeTempo = (src: string, t: { bpm: number; offsetSec: number }) => {
    setSongTempo(src, t)
    if (src === songs[0] || !(bpm > 0)) setBeatSettings({ bpm: t.bpm, bpmOffsetSec: t.offsetSec })
  }
  /** The tempo the grid uses for the song the tools are looking at */
  const beatTempo = (() => {
    const c = beatClip()
    return c && bpm > 0 ? songTempo(musicClips, c.src, bpm, bpmOffsetSec) : null
  })()
  const detectTempo = () => {
    const c = beatClip()
    const wf = waveforms.get(c?.src ?? '')
    if (!c || !wf) return
    const t = estimateTempo(wf.onset)
    if (!t) {
      setTempoNote('No steady beat found')
      return
    }
    setTempoNote(null)
    storeTempo(c.src, { bpm: t.bpm, offsetSec: t.offsetSec })
  }
  /** Turning the grid on measures every song, each for itself */
  const turnGridOn = () => {
    let found = 0
    const first = beatClip()?.src
    for (const src of [...(first ? [first] : []), ...songs.filter((x) => x !== first)]) {
      const wf = waveforms.get(src)
      const t = wf ? estimateTempo(wf.onset) : null
      if (!t) continue
      found++
      setSongTempo(src, { bpm: t.bpm, offsetSec: t.offsetSec })
      if (found === 1 || src === songs[0]) setBeatSettings({ bpm: t.bpm, bpmOffsetSec: t.offsetSec })
    }
    setTempoNote(found ? null : 'No steady beat found')
  }
  const beatOnPlayhead = () => {
    const c = beatClip()
    if (!c || !beatTempo) return
    // The song's second under the playhead; before the clip starts, the grid beat that lines up with it
    let t = clipFileTime(c, currentFrame, fps)
    const period = 60 / beatTempo.bpm
    if (t < 0) t += Math.ceil(-t / period) * period
    storeTempo(c.src, { bpm: beatTempo.bpm, offsetSec: t })
  }
  const audioFrames = musicEndFrame(shownClips)
  // Show the whole song / narration even when the slides are shorter, so you can see where the beats go
  const voiceFrames = voice ? Math.round((voice.durationSec + voiceOffsetSec) * fps) : 0
  const captionFrames = captions.length ? Math.round((captions[captions.length - 1].end + voiceOffsetSec) * fps) : 0
  const viewFrames = Math.max(totalFrames, audioFrames, voiceFrames, captionFrames)
  const fitPpf = Math.max(0.0001, (viewportW - 2) / viewFrames)
  const ppf = fitPpf * zoom // pixels per frame
  const trackW = viewFrames * ppf

  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const update = () => setViewportW(el.clientWidth)
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const musicKey = useMemo(() => [...new Set(musicClips.map((c) => c.src))].sort().join('\n'), [musicClips])
  useEffect(() => {
    const srcs = musicKey ? musicKey.split('\n') : []
    setAudioError(null)
    // Forget files that are no longer on the timeline
    setWaveforms((cur) => ([...cur.keys()].every((k) => srcs.includes(k)) ? cur : new Map([...cur].filter(([k]) => srcs.includes(k)))))
    let cancelled = false
    for (const src of srcs) {
      analyzeMusic(src, fps)
        .then((data) => {
          if (!cancelled) setWaveforms((cur) => (cur.get(src) === data ? cur : new Map(cur).set(src, data)))
        })
        .catch((err) => {
          if (cancelled) return
          setWaveforms((cur) => (cur.has(src) ? new Map([...cur].filter(([k]) => k !== src)) : cur))
          setAudioError(`${musicClipName({ src })} could not be read (${err instanceof Error ? err.message : 'unknown error'}). Check that the file still exists, or delete the clip and add the song again.`)
        })
    }
    return () => {
      cancelled = true
    }
  }, [musicKey, fps])

  // Keep the playhead visible while playing / stepping when zoomed in
  useEffect(() => {
    const el = scrollRef.current
    if (!el || zoom <= 1.01) return
    const x = currentFrame * ppf
    const margin = 40
    if (x < el.scrollLeft + margin) el.scrollLeft = Math.max(0, x - margin)
    else if (x > el.scrollLeft + el.clientWidth - margin) el.scrollLeft = x - el.clientWidth + margin
  }, [currentFrame, ppf, zoom])

  const slideStarts = useMemo(() => {
    const starts: number[] = []
    let cursor = 0
    for (const s of slides) {
      starts.push(cursor)
      cursor += Math.max(1, s.durationFrames)
    }
    return starts
  }, [slides])

  // Trims snap to markers always, and to the music's beats when the magnet is on
  const snapPoints = useMemo(
    () => [...(snapEnabled ? beats : []), ...markers.map((m) => m.frame)].sort((a, b) => a - b),
    [snapEnabled, beats, markers]
  )
  const maybeSnap = useCallback(
    (frame: number): number => (snapPoints.length ? snapFrameToBeat(frame, snapPoints, SNAP_FRAMES) : frame),
    [snapPoints]
  )

  const frameFromClientX = useCallback(
    (clientX: number): number => {
      const rect = innerRef.current?.getBoundingClientRect()
      if (!rect) return 0
      return Math.floor((clientX - rect.left) / ppf)
    },
    [ppf]
  )

  /* ----- scrubbing (ruler + waveform) ----- */
  const scrubbing = useRef(false)

  const scrubTo = (clientX: number) => {
    const frame = maybeSnap(frameFromClientX(clientX))
    setCurrentFrame(frame)
    const info = getSlideAtFrame(useEditorStore.getState().slides, frame)
    // Moving the playhead keeps a selected music clip selected (you move it to say where to split)
    const music = useEditorStore.getState().selectedMusicId
    if (info) selectSlide(info.slide.id)
    if (music) useEditorStore.setState({ selectedMusicId: music })
  }

  const onScrubDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return // the right button opens a menu
    scrubbing.current = true
    e.currentTarget.setPointerCapture(e.pointerId)
    scrubTo(e.clientX)
  }
  const onScrubMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (scrubbing.current) scrubTo(e.clientX)
  }
  const onScrubUp = (e: React.PointerEvent<HTMLDivElement>) => {
    scrubbing.current = false
    e.currentTarget.releasePointerCapture(e.pointerId)
  }

  /* ----- trimming a slide by its right edge ----- */
  const onHandleDown = (e: React.PointerEvent<HTMLDivElement>, index: number) => {
    e.preventDefault()
    e.stopPropagation()
    const slide = slides[index]
    const startX = e.clientX
    const startDur = Math.max(1, slide.durationFrames)
    const slideStart = slideStarts[index]
    const target = e.currentTarget
    target.setPointerCapture(e.pointerId)
    selectSlide(slide.id)
    const gesture = `g:trim:${slide.id}:${Date.now()}`

    const onMove = (ev: PointerEvent) => {
      let newDur = Math.max(1, startDur + Math.round((ev.clientX - startX) / ppf))
      newDur = Math.max(1, maybeSnap(slideStart + newDur) - slideStart)
      if (newDur !== useEditorStore.getState().slides[index]?.durationFrames) {
        updateSlide(slide.id, { durationFrames: newDur }, gesture)
      }
    }
    const onUp = (ev: PointerEvent) => {
      target.releasePointerCapture(ev.pointerId)
      target.removeEventListener('pointermove', onMove)
      target.removeEventListener('pointerup', onUp)
      target.removeEventListener('pointercancel', onUp)
    }
    target.addEventListener('pointermove', onMove)
    target.addEventListener('pointerup', onUp)
    target.addEventListener('pointercancel', onUp)
  }

  const handleSnapSlideToNextBeat = () => {
    if (!beats.length || !selectedSlideId) return
    const idx = slides.findIndex((s) => s.id === selectedSlideId)
    if (idx === -1) return
    const start = slideStarts[idx]
    const nextBeat = beats.find((b) => b > start)
    if (nextBeat !== undefined) updateSlide(selectedSlideId, { durationFrames: nextBeat - start })
  }

  const handleCutToBeats = (every = beatEvery) => {
    if (!beats.length) return
    const idx = Math.max(0, slides.findIndex((s) => s.id === selectedSlideId))
    fitSlidesToBeats(beats, idx, every)
  }

  /* ----- ruler ticks ----- */
  const ticks = useMemo(() => {
    const stepSec = RULER_STEPS_SEC.find((s) => Math.round(s * fps) * ppf >= 70) ?? 600
    const stepFrames = Math.max(1, Math.round(stepSec * fps))
    const out: { frame: number; label: string }[] = []
    for (let f = 0; f <= viewFrames; f += stepFrames) out.push({ frame: f, label: formatTime(f / fps) })
    return out
  }, [fps, ppf, viewFrames])

  const playheadX = currentFrame * ppf

  /* ----- track headers: one per lane at the left edge, kept level with the lanes ----- */
  const [laneBoxes, setLaneBoxes] = useState<{ id: string; top: number; height: number }[]>([])
  const [scrollTop, setScrollTop] = useState(0)
  const musicMuted = useEditorStore((s) => s.musicMuted)
  const voiceMuted = useEditorStore((s) => s.voiceMuted)
  const muted = { music: musicMuted, voice: voiceMuted }
  const hasMusicLane = shownClips.length > 0
  const hasVoiceLane = Boolean(voice)
  const hasCaptionLane = captions.length > 0
  useLayoutEffect(() => {
    const inner = innerRef.current
    if (!inner) return
    const measure = (): void => {
      const next: { id: string; top: number; height: number }[] = []
      for (const el of inner.querySelectorAll<HTMLElement>('[data-lane]')) {
        let top = 0
        for (let n: HTMLElement | null = el; n && n !== inner; n = n.offsetParent as HTMLElement | null) top += n.offsetTop
        if (el.offsetHeight > 0) next.push({ id: el.dataset.lane ?? '', top, height: el.offsetHeight })
      }
      setLaneBoxes((cur) => (JSON.stringify(cur) === JSON.stringify(next) ? cur : next))
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(inner)
    for (const el of inner.querySelectorAll('[data-lane]')) ro.observe(el)
    return () => ro.disconnect()
  }, [hasMusicLane, hasVoiceLane, hasCaptionLane, Boolean(voiceSrc)])

  /* ----- dragging across empty timeline selects the slides under the band ----- */
  const [band, setBand] = useState<{ left: number; width: number; count: number } | null>(null)
  const marquee = useRef<{ x0: number; keep: string[]; moved: boolean } | null>(null)
  const onMarqueeDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).dataset.marquee === undefined) return
    const s = useEditorStore.getState()
    const more = e.shiftKey || e.ctrlKey || e.metaKey
    marquee.current = {
      x0: e.clientX - e.currentTarget.getBoundingClientRect().left,
      keep: more ? (s.selectedIds.length ? s.selectedIds : s.selectedSlideId ? [s.selectedSlideId] : []) : [],
      moved: false
    }
    try {
      e.currentTarget.setPointerCapture(e.pointerId)
    } catch {
      /* a pointer made by a test has nothing to capture */
    }
  }
  const onMarqueeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const m = marquee.current
    if (!m) return
    const x = e.clientX - e.currentTarget.getBoundingClientRect().left
    if (!m.moved && Math.abs(x - m.x0) < 4) return
    m.moved = true
    const left = Math.max(0, Math.min(m.x0, x))
    const right = Math.max(m.x0, x)
    const hit = slides.filter((s, i) => slideStarts[i] * ppf < right && (slideStarts[i] + Math.max(1, s.durationFrames)) * ppf > left).map((s) => s.id)
    selectSlides([...m.keep, ...hit])
    setBand({ left, width: right - left, count: hit.length })
  }
  const onMarqueeUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const m = marquee.current
    if (!m) return
    marquee.current = null
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId)
    // A plain click on empty timeline lets go of a selection of several slides
    if (!m.moved && !m.keep.length) selectSlides([])
    setBand(null)
  }

  /* ----- right-click on a slide ----- */
  const [menu, setMenu] = useState<{ x: number; y: number; items: MenuEntry[] } | null>(null)
  const closeMenu = useCallback(() => setMenu(null), [])
  /** Right-click anywhere on the timeline: the menu is for whatever is under the mouse */
  const onTimelineMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement
    if (target.closest('input, textarea, select')) return
    e.preventDefault()
    const s = useEditorStore.getState()
    const open = (items: MenuEntry[]): void => setMenu({ x: e.clientX, y: e.clientY, items })
    const slideEl = target.closest<HTMLElement>('[data-slide-clip]')
    const slide = slideEl ? slides[Number(slideEl.dataset.slideClip)] : undefined
    if (slide) {
      // Right-clicking outside the selection moves the selection there, as in a file manager
      if (!(s.selectedIds.length ? s.selectedIds.includes(slide.id) : s.selectedSlideId === slide.id)) s.selectSlide(slide.id)
      return open(slideMenu())
    }
    const layerId = target.closest<HTMLElement>('[data-layer-clip]')?.dataset.layerClip
    if (layerId && s.layers.some((l) => l.id === layerId)) {
      s.selectLayer(layerId)
      return open(layerMenu(layerId))
    }
    const clipId = target.closest<HTMLElement>('[data-music-clip]')?.dataset.musicClip
    if (clipId && s.musicClips.some((c) => c.id === clipId)) {
      s.selectMusicClip(clipId)
      return open(musicMenu(clipId))
    }
    const markerId = target.closest<HTMLElement>('[data-marker]')?.dataset.marker
    const marker = markers.find((m) => m.id === markerId)
    if (marker) return open(markerMenu(marker.id, marker.frame))
    open(emptyMenu(frameFromClientX(e.clientX)))
  }
  const pasteEntry = (at?: number): MenuEntry => {
    const kind = heldClipKind()
    const n = heldSlideCount()
    return kind
      ? { label: kind === 'layer' ? 'Paste the layer at the playhead' : 'Paste the music clip at the playhead', keys: 'Ctrl+V', testId: 'menu-paste', onPick: () => void pasteClip(at) }
      : { label: n > 1 ? `Paste ${n} slides after` : 'Paste after', keys: 'Ctrl+V', disabled: n === 0, testId: 'menu-paste', onPick: () => void pasteSlides() }
  }
  const layerMenu = (id: string): MenuEntry[] => {
    const s = useEditorStore.getState()
    return [
      { label: 'Copy', keys: 'Ctrl+C', testId: 'menu-copy', onPick: () => void copySelectedClip() },
      { label: 'Cut', keys: 'Ctrl+X', testId: 'menu-cut', onPick: () => void cutSelectedClip() },
      pasteEntry(),
      { label: 'Duplicate', keys: 'Ctrl+D', testId: 'menu-duplicate', onPick: () => s.duplicateLayer(id) },
      'line',
      { label: 'Bring forward', testId: 'menu-forward', onPick: () => s.moveLayerZ(id, 1) },
      { label: 'Send backward', testId: 'menu-backward', onPick: () => s.moveLayerZ(id, -1) },
      'line',
      { label: 'Delete', keys: 'Delete', danger: true, testId: 'menu-delete', onPick: () => s.deleteLayer(id) }
    ]
  }
  const musicMenu = (id: string): MenuEntry[] => {
    const s = useEditorStore.getState()
    const clip = s.musicClips.find((c) => c.id === id)
    const inside = Boolean(clip && s.currentFrame > clip.start && s.currentFrame < musicClipEnd(clip))
    return [
      { label: 'Split at the playhead', keys: 'S', disabled: !inside, testId: 'menu-split', onPick: () => void s.splitMusicClipAtPlayhead(id) },
      { label: 'Crossfade with the clips it overlaps', testId: 'menu-crossfade', onPick: () => void s.crossfadeMusicClip(id) },
      'line',
      { label: 'Copy', keys: 'Ctrl+C', testId: 'menu-copy', onPick: () => void copySelectedClip() },
      { label: 'Cut', keys: 'Ctrl+X', testId: 'menu-cut', onPick: () => void cutSelectedClip() },
      pasteEntry(),
      { label: 'Duplicate', keys: 'Ctrl+D', testId: 'menu-duplicate', onPick: () => void duplicateSelectedClip() },
      'line',
      { label: 'Delete', keys: 'Delete', danger: true, testId: 'menu-delete', onPick: () => s.deleteMusicClip(id) }
    ]
  }
  const markerMenu = (id: string, frame: number): MenuEntry[] => [
    { label: 'Go to this marker', testId: 'menu-goto', onPick: () => setCurrentFrame(frame) },
    { label: 'Rename or recolour…', testId: 'menu-edit-marker', onPick: () => (setCurrentFrame(frame), setMarkerOpen(id)) },
    'line',
    { label: 'Delete the marker', danger: true, testId: 'menu-delete', onPick: () => useEditorStore.getState().deleteMarker(id) }
  ]
  const emptyMenu = (frame: number): MenuEntry[] => {
    const s = useEditorStore.getState()
    const after = s.slides.filter((_, i) => slideStarts[i] >= s.currentFrame).map((x) => x.id)
    return [
      pasteEntry(),
      { label: 'Add a marker here', keys: 'M', testId: 'menu-add-marker', onPick: () => void s.addMarker(frame) },
      { label: 'Move the playhead here', testId: 'menu-playhead', onPick: () => setCurrentFrame(frame) },
      'line',
      { label: 'Select every slide', keys: 'Ctrl+A', testId: 'menu-select-all', onPick: () => selectSlides(s.slides.map((x) => x.id)) },
      { label: 'Select the slides after the playhead', disabled: after.length === 0, testId: 'menu-select-after', onPick: () => selectSlides(after) },
      'line',
      { label: 'Fit the whole video', keys: '0', testId: 'menu-fit', onPick: () => setZoom(1) }
    ]
  }
  /** Double-click a slide to type its words: the Text tab opens with the cursor in the text */
  const onSlideDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-slide-clip]')
    const slide = el ? slides[Number(el.dataset.slideClip)] : undefined
    if (!slide) return
    useEditorStore.getState().selectSlide(slide.id)
    window.setTimeout(() => window.dispatchEvent(new CustomEvent('kaka:edit-slide-text')), 60)
  }
  const slideMenu = (): MenuEntry[] => {
    const s = useEditorStore.getState()
    const n = selectedSlides().length
    const many = n > 1 ? ` ${n} slides` : ''
    return [
      { label: 'Split at the playhead', keys: 'S', disabled: n !== 1, testId: 'menu-split', onPick: () => s.splitSlideAtPlayhead() },
      { label: 'Trim the start to the playhead', keys: 'Q', disabled: n !== 1, onPick: () => void trimSlideAtPlayhead('before') },
      { label: 'Trim the end to the playhead', keys: 'W', disabled: n !== 1, onPick: () => void trimSlideAtPlayhead('after') },
      'line',
      { label: `Copy${many}`, keys: 'Ctrl+C', testId: 'menu-copy', onPick: () => void copySelectedSlides() },
      { label: `Cut${many}`, keys: 'Ctrl+X', disabled: n >= s.slides.length, testId: 'menu-cut', onPick: () => void cutSelectedSlides() },
      pasteEntry(),
      { label: 'Duplicate', keys: 'Ctrl+D', disabled: n !== 1, testId: 'menu-duplicate', onPick: () => s.duplicateSlide() },
      'line',
      { label: 'Select every slide', keys: 'Ctrl+A', onPick: () => selectSlides(s.slides.map((x) => x.id)) },
      { label: `Delete${many}`, keys: 'Delete', danger: true, disabled: n >= s.slides.length, testId: 'menu-delete', onPick: () => s.deleteSlides(selectedSlides().map((x) => x.id)) }
    ]
  }

  /* ----- keys for the timeline's own view: zoom and the beat magnet ----- */
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.ctrlKey || e.metaKey || e.altKey || isTypingTarget(e.target, e.code)) return
      if (e.key === '=' || e.key === '+') setZoom((z) => Math.min(40, z * 1.5))
      else if (e.key === '-' || e.key === '_') setZoom((z) => Math.max(1, z / 1.5))
      else if (e.key === '0') setZoom(1)
      else if (e.key === 'n' || e.key === 'N') setSnapEnabled((v) => !v)
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // The lanes are redrawn only when what they show changes, not each time the playhead moves, so
  // the functions they are given stay the same from one render to the next
  const trimRef = useRef(onHandleDown)
  trimRef.current = onHandleDown
  const onTrim = useCallback((e: React.PointerEvent<HTMLDivElement>, index: number) => trimRef.current(e, index), [])
  const seekSec = useCallback((sec: number) => setCurrentFrame(Math.round(sec * fps)), [setCurrentFrame, fps])

  return (
    <div style={{ padding: '6px 12px 12px', color: 'var(--text)', userSelect: 'none', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      <div style={{ display: 'flex', gap: 2, alignItems: 'center', marginBottom: 6, minHeight: 32 }}>
        <button onClick={splitSlideAtPlayhead} className="icon-btn" title="Split the slide at the playhead (S)" aria-label="Split">
          <Icon name="scissors" size={15} />
        </button>
        <button
          onClick={() => useEditorStore.getState().duplicateSlide()}
          className="icon-btn"
          title="Duplicate the selected slide (Ctrl+D)"
          aria-label="Duplicate"
          disabled={!selectedSlideId}
        >
          <Icon name="copy" size={15} />
        </button>
        <button
          onClick={() => selectedSlideId && useEditorStore.getState().deleteSlide(selectedSlideId)}
          className="icon-btn"
          title="Delete the selected slides (Delete)"
          aria-label="Delete"
          disabled={!selectedSlideId || slides.length <= 1}
        >
          <Icon name="trash" size={15} />
        </button>
        <div style={{ width: 1, height: 16, background: 'var(--line-2)', margin: '0 8px' }} />
        <button
          onClick={() => {
            const id = useEditorStore.getState().addMarker()
            setMarkerOpen(id)
          }}
          className="icon-btn"
          title="Add a marker at the playhead (M) · jump between markers with [ and ]"
          aria-label="Add marker"
          data-testid="add-marker"
        >
          <Icon name="flag" size={15} />
        </button>
        {markers.length > 0 && (
          <button
            className="btn btn-ghost btn-sm"
            title="Copy the markers as YouTube chapters (timestamps for the description). YouTube needs at least 3 chapters, 10 s apart."
            onClick={() => {
              window.appApi
                .copyText(markersToChapters(markers, fps))
                .then(() => setCopied(true))
                .catch(() => setCopied('failed'))
                .finally(() => window.setTimeout(() => setCopied(false), 1500))
            }}
            data-testid="copy-chapters"
          >
            <Icon name="list" size={13} />
            {copied === 'failed' ? 'Copy failed' : copied ? 'Copied' : 'Copy chapters'}
          </button>
        )}
        {hasWaveform && (
          <>
            <div style={{ width: 1, height: 16, background: 'var(--line-2)', margin: '0 8px' }} />
            <button
              onClick={() => setSnapEnabled(!snapEnabled)}
              className={`icon-btn${snapEnabled ? ' is-on' : ''}`}
              title={snapEnabled ? 'Snap trims to the beats: on (N)' : 'Snap trims to the beats: off (N)'}
              aria-label="Snap to beats"
              aria-pressed={snapEnabled}
            >
              <Icon name="magnet" size={15} />
            </button>
            <div style={{ position: 'relative' }} data-beatmenu>
              <button onClick={() => setBeatMenu((o) => !o)} className="btn btn-ghost btn-sm" title="Cut slides on the music's beats">
                Beats
                <Icon name="chevron-down" size={12} />
              </button>
              {beatMenu && (
                <div style={beatPopover} data-testid="beat-menu">
                  <div style={{ padding: '6px 10px 4px', display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <label className="check" style={{ fontSize: 12 }}>
                      <input
                        type="checkbox"
                        checked={bpm > 0}
                        data-testid="bpm-grid"
                        onChange={(e) => {
                          if (e.target.checked) turnGridOn()
                          else setBeatSettings({ bpm: 0 })
                        }}
                      />
                      Steady BPM grid
                    </label>
                    {bpm > 0 ? (
                      <>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <NumberInput
                            className="num"
                            min={30}
                            max={300}
                            step={0.1}
                            value={beatTempo?.bpm ?? bpm}
                            data-testid="bpm-value"
                            onCommit={(v) => {
                              const c = beatClip()
                              if (c) storeTempo(c.src, { bpm: v, offsetSec: beatTempo?.offsetSec ?? bpmOffsetSec })
                              else setBeatSettings({ bpm: v })
                            }}
                            style={{ width: 70 }}
                            aria-label="Beats per minute"
                          />
                          <span style={{ fontSize: 12, color: 'var(--text-2)' }}>BPM</span>
                          <div style={{ flex: 1 }} />
                          <button className="btn btn-sm" onClick={detectTempo} title="Measure the tempo from the music">
                            Detect
                          </button>
                        </div>
                        {songs.length > 1 && beatClip() && (
                          <span className="hint" data-testid="bpm-song" style={{ margin: 0 }}>
                            Tempo of {musicClipName(beatClip()!)} (the song under the playhead). Each song keeps its own.
                          </span>
                        )}
                        <button
                          className="btn btn-sm"
                          onClick={beatOnPlayhead}
                          title="Move the grid so a beat falls exactly on the playhead"
                          data-testid="bpm-align"
                        >
                          Put a beat on the playhead
                        </button>
                      </>
                    ) : (
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-3)' }}>
                          <span>Fewer beats</span>
                          <span>{beats.length} found</span>
                          <span>More</span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={1}
                          step={0.05}
                          value={beatSensitivity}
                          onChange={(e) => setBeatSettings({ beatSensitivity: Number(e.target.value) })}
                          style={{ width: '100%' }}
                          aria-label="Beat sensitivity"
                          data-testid="beat-sensitivity"
                        />
                      </div>
                    )}
                    {tempoNote && <span style={{ fontSize: 11, color: 'var(--warn)' }}>{tempoNote}</span>}
                  </div>
                  <div style={{ height: 1, background: 'var(--line-2)', margin: '4px 2px' }} />
                  <button
                    className="menu-item"
                    style={beatItem}
                    onClick={() => {
                      setBeatMenu(false)
                      handleSnapSlideToNextBeat()
                    }}
                    title="Make the selected slide end on the next beat"
                  >
                    End this slide on the next beat
                  </button>
                  <div style={{ height: 1, background: 'var(--line-2)', margin: '4px 2px' }} />
                  <span style={{ fontSize: 11, color: 'var(--text-3)', padding: '2px 10px 4px' }}>Re-time this slide and every slide after it</span>
                  {[1, 2, 4, 8].map((n) => (
                    <button
                      key={n}
                      className="menu-item"
                      style={{ ...beatItem, fontWeight: beatEvery === n ? 600 : 400 }}
                      onClick={() => {
                        setBeatMenu(false)
                        setBeatEvery(n)
                        handleCutToBeats(n)
                      }}
                    >
                      Cut on every {n === 1 ? 'beat' : `${n}th beat`.replace('2th', '2nd')}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </>
        )}
        {audioError && (
          <span style={{ fontSize: 11, color: 'var(--danger)', marginLeft: 8 }} title={audioError} data-testid="music-error">
            A song could not be read
          </span>
        )}
        <div style={{ flex: 1 }} />
        <span style={{ fontSize: 11, color: 'var(--text-3)', marginRight: 12, whiteSpace: 'nowrap', display: 'flex', gap: 12 }}>
          <span>
            {slides.length} slide{slides.length === 1 ? '' : 's'}
          </span>
          <span>
            Frame {currentFrame + 1} of {totalFrames}
          </span>
        </span>
        <button className="icon-btn" onClick={() => setZoom((z) => Math.max(1, z / 1.5))} title="Zoom out (-)" aria-label="Zoom out">
          <Icon name="zoom-out" size={15} />
        </button>
        <input
          type="range"
          min={0}
          max={100}
          value={Math.round((Math.log(zoom) / Math.log(40)) * 100)}
          onChange={(e) => setZoom(Math.pow(40, Number(e.target.value) / 100))}
          style={{ width: 96 }}
          aria-label="Timeline zoom"
          title="Zoom. Press 0 to fit the whole video."
          onDoubleClick={() => setZoom(1)}
        />
        <button className="icon-btn" onClick={() => setZoom((z) => Math.min(40, z * 1.5))} title="Zoom in (=)" aria-label="Zoom in">
          <Icon name="zoom-in" size={15} />
        </button>
      </div>

      {(() => {
        const m = markers.find((x) => x.id === markerOpen)
        if (!m) return null
        return (
          <div style={markerBar} data-testid="marker-bar">
            <Icon name="flag" size={13} />
            <input
              type="text"
              value={m.label}
              autoFocus
              onChange={(e) => useEditorStore.getState().updateMarker(m.id, { label: e.target.value.slice(0, 80) })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === 'Escape') setMarkerOpen(null)
              }}
              aria-label="Marker name"
              style={{ width: 220, height: 24 }}
            />
            <span style={{ fontSize: 11, color: 'var(--text-3)' }}>{(m.frame / fps).toFixed(2)} s</span>
            <div style={{ display: 'flex', gap: 4 }}>
              {MARKER_COLORS.map((c) => (
                <button
                  key={c}
                  onClick={() => useEditorStore.getState().updateMarker(m.id, { color: c })}
                  aria-label={`Marker colour ${c}`}
                  style={{
                    width: 16,
                    height: 16,
                    borderRadius: 8,
                    border: 'none',
                    background: c,
                    cursor: 'pointer',
                    boxShadow: m.color === c ? '0 0 0 2px var(--bg-1), 0 0 0 3px var(--text)' : 'none'
                  }}
                />
              ))}
            </div>
            <span style={{ flex: 1 }} />
            <button
              className="btn btn-sm btn-danger"
              onClick={() => {
                useEditorStore.getState().deleteMarker(m.id)
                setMarkerOpen(null)
              }}
            >
              Delete marker
            </button>
            <button className="icon-btn" style={{ width: 24, height: 24 }} onClick={() => setMarkerOpen(null)} aria-label="Close">
              <Icon name="x" size={12} />
            </button>
          </div>
        )
      })()}

      {(() => {
        const c = shownClips.find((x) => x.id === selectedMusicId)
        if (!c) return null
        const canSplit = currentFrame > c.start && currentFrame < musicClipEnd(c)
        const canCrossfade = shownClips.some((o) => crossfadeOverlap(c, o))
        const st = useEditorStore.getState
        return (
          <div style={markerBar} data-testid="music-bar">
            <Icon name="music" size={13} />
            <span style={{ fontSize: 12, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 260 }} title={musicClipName(c)}>
              {musicClipName(c)}
            </span>
            <span style={{ fontSize: 11, color: 'var(--text-3)', whiteSpace: 'nowrap' }}>
              {formatTime(Math.round((c.start / fps) * 10) / 10)} to {formatTime(Math.round((musicClipEnd(c) / fps) * 10) / 10)}
            </span>
            <button
              className="btn btn-sm"
              onClick={() => st().splitMusicClipAtPlayhead(c.id)}
              disabled={!canSplit}
              title={canSplit ? 'Cut this clip in two at the playhead (S)' : 'Move the playhead inside this clip, then split it there'}
              data-testid="music-split"
            >
              <Icon name="scissors" size={13} />
              Split at playhead
            </button>
            <button
              className={`btn btn-sm${canCrossfade ? ' btn-primary' : ''}`}
              onClick={() => st().crossfadeMusicClip(c.id)}
              disabled={!canCrossfade}
              title={
                canCrossfade
                  ? 'Blend this clip into the one it overlaps: the earlier song fades out while the later one fades in'
                  : 'Drag this clip so it overlaps the end of the clip before it (or the start of the one after it), then crossfade'
              }
              data-testid="music-crossfade"
            >
              <Icon name="shuffle" size={13} />
              Crossfade
            </button>
            <span style={{ flex: 1 }} />
            <button className="btn btn-sm btn-danger" onClick={() => st().deleteMusicClip(c.id)} title="Remove this clip from the timeline (Delete)" data-testid="music-delete">
              Delete clip
            </button>
            <button className="icon-btn" style={{ width: 24, height: 24 }} onClick={() => st().selectMusicClip(null)} aria-label="Close" title="Deselect the clip">
              <Icon name="x" size={12} />
            </button>
          </div>
        )
      })()}

      <div style={{ display: 'flex', flex: 1, minHeight: 0 }}>
      {/* Track headers: what each lane is, with a speaker to silence it while you edit */}
      <div data-testid="track-headers" style={{ width: HEADER_W, flex: 'none', position: 'relative', overflow: 'hidden', background: 'var(--bg-1)', borderRadius: '4px 0 0 4px' }}>
        <div style={{ position: 'absolute', left: 0, right: 0, top: 1 - scrollTop }}>
          {laneBoxes.map((b) => {
            const lane = LANES[b.id]
            if (!lane) return null
            const off = lane.mute ? muted[lane.mute] : false
            return (
              <div
                key={b.id}
                data-track-header={b.id}
                style={{ position: 'absolute', left: 0, right: 0, top: b.top, height: b.height, display: 'flex', alignItems: 'center', gap: 2, padding: '0 4px 0 6px', boxSizing: 'border-box', borderBottom: '1px solid var(--bg-0)' }}
              >
                <button
                  className="track-head"
                  onClick={lane.panel && onOpenPanel ? () => onOpenPanel(lane.panel as LanePanel) : undefined}
                  disabled={!lane.panel || !onOpenPanel}
                  title={lane.hint}
                  style={{ color: off ? 'var(--text-3)' : undefined }}
                >
                  <Icon name={lane.icon} size={13} />
                  {b.height >= 14 && <span>{lane.label}</span>}
                </button>
                {lane.mute && b.height >= 20 && !(b.id === 'music' ? !hasMusicLane : !voiceSrc) && (
                  <button
                    className={`icon-btn${off ? ' is-on' : ''}`}
                    style={{ width: 20, height: 20, marginLeft: 'auto' }}
                    onClick={() => useEditorStore.getState().toggleLaneMute(lane.mute as 'music' | 'voice')}
                    aria-pressed={off}
                    aria-label={off ? `Unmute the ${lane.label.toLowerCase()}` : `Mute the ${lane.label.toLowerCase()}`}
                    title={off ? `The ${lane.label.toLowerCase()} is off: silent here and left out of exports. Click to switch it back on.` : `Switch the ${lane.label.toLowerCase()} off: silent here and left out of exports. Saved with the project.`}
                    data-testid={`mute-${lane.mute}`}
                  >
                    <Icon name={off ? 'volume-off' : 'volume'} size={13} />
                  </button>
                )}
              </div>
            )
          })}
        </div>
      </div>
      <div
        ref={scrollRef}
        onScroll={(e) => setScrollTop(e.currentTarget.scrollTop)}
        style={{
          overflowX: zoom > 1.01 ? 'auto' : 'hidden',
          overflowY: 'auto',
          flex: 1,
          minWidth: 0,
          minHeight: 0,
          background: 'var(--bg-0)',
          borderRadius: '0 4px 4px 0',
          border: '1px solid var(--line)'
        }}
      >
        <div
          ref={innerRef}
          data-marquee
          onContextMenu={onTimelineMenu}
          onPointerDown={onMarqueeDown}
          onPointerMove={onMarqueeMove}
          onPointerUp={onMarqueeUp}
          onPointerCancel={onMarqueeUp}
          style={{ position: 'relative', width: trackW, minHeight: '100%', display: 'flex', flexDirection: 'column' }}
        >
          {/* Ruler: click/drag to scrub */}
          <div
            onPointerDown={onScrubDown}
            onPointerMove={onScrubMove}
            onPointerUp={onScrubUp}
            data-ruler
            style={{
              position: 'relative',
              height: RULER_H,
              background: 'var(--bg-1)',
              cursor: 'col-resize',
              overflow: 'hidden'
            }}
          >
            {viewFrames > totalFrames && (
              <div
                style={{
                  position: 'absolute',
                  left: totalFrames * ppf,
                  right: 0,
                  top: 0,
                  bottom: 0,
                  background: 'repeating-linear-gradient(135deg, rgba(var(--tint), 0.07) 0 6px, transparent 6px 12px)',
                  borderLeft: '1px solid var(--text-3)',
                  pointerEvents: 'none',
                  zIndex: 1
                }}
                data-testid="past-video-end"
              >
                <span
                  style={{ position: 'absolute', left: 0, bottom: 0, fontSize: 9.5, lineHeight: '11px', padding: '0 4px', background: 'var(--bg-1)', color: 'var(--text-2)', whiteSpace: 'nowrap' }}
                >
                  End of the video
                </span>
              </div>
            )}
            <Ticks ticks={ticks} ppf={ppf} />
            {markers.map((m) => (
              <div
                key={m.id}
                data-marker={m.id}
                title={`${m.label} at ${(m.frame / fps).toFixed(2)} s. Drag to move, click to edit.`}
                onPointerDown={(e) => {
                  e.stopPropagation()
                  if (e.button !== 0) return // the right button opens a menu
                  e.currentTarget.setPointerCapture(e.pointerId)
                  markerDrag.current = { id: m.id, startX: e.clientX, startFrame: m.frame, moved: false }
                }}
                onPointerMove={(e) => {
                  const d = markerDrag.current
                  if (!d || d.id !== m.id) return
                  const dx = e.clientX - d.startX
                  if (!d.moved && Math.abs(dx) < 3) return
                  d.moved = true
                  const f = Math.max(0, Math.round(d.startFrame + dx / ppf))
                  if (f !== m.frame) useEditorStore.getState().updateMarker(m.id, { frame: f }, `g:marker-drag:${m.id}`)
                }}
                onPointerUp={(e) => {
                  e.stopPropagation()
                  const d = markerDrag.current
                  markerDrag.current = null
                  if (d && !d.moved) {
                    setCurrentFrame(m.frame)
                    setMarkerOpen((cur) => (cur === m.id ? null : m.id))
                  }
                }}
                style={{
                  position: 'absolute',
                  left: m.frame * ppf,
                  top: 0,
                  height: RULER_H,
                  display: 'flex',
                  alignItems: 'flex-start',
                  cursor: 'grab',
                  zIndex: 2,
                  touchAction: 'none'
                }}
              >
                <svg width="10" height="12" viewBox="0 0 10 12" style={{ display: 'block', marginLeft: -1 }}>
                  <path d="M0 0h10v7l-5 5-5-5z" fill={m.color} />
                </svg>
                {ppf * 20 > 40 && (
                  <span
                    style={{
                      fontSize: 10,
                      color: m.color,
                      marginLeft: 2,
                      padding: '0 4px',
                      borderRadius: 3,
                      background: 'var(--bg-1)',
                      whiteSpace: 'nowrap',
                      lineHeight: '14px',
                      pointerEvents: 'none'
                    }}
                  >
                    {m.label}
                  </span>
                )}
              </div>
            ))}
          </div>

          {/* Text / image layers */}
          <LayerLane ppf={ppf} frameFromClientX={frameFromClientX} />

          {/* Slide strip */}
          <div
            ref={stripRef}
            data-lane="slides"
            data-marquee
            onDoubleClick={onSlideDoubleClick}
            role="listbox"
            aria-label="Slides, in order. Page Up and Page Down move between them; Alt+Left and Alt+Right move the selected slide; Alt+Shift+Left and Right make it shorter or longer."
            aria-multiselectable="true"
            aria-orientation="horizontal"
            style={{ display: 'flex', flex: '1 0 auto', minHeight: TRACK_H, maxHeight: TRACK_MAX, height: TRACK_H, position: 'relative' }}
          >
            <SlideStrip slides={slides} selectedSlideId={selectedSlideId} selectedIds={selectedIds} aspect={aspect} fps={fps} ppf={ppf} trackH={trackH} onTrim={onTrim} frameFromClientX={frameFromClientX} />
          </div>

          {/* Music clips; the empty part of the lane scrubs */}
          {shownClips.length > 0 && (
            <div
              onPointerDown={onScrubDown}
              onPointerMove={onScrubMove}
              onPointerUp={onScrubUp}
              style={{ cursor: 'col-resize' }}
            >
              <MusicLane clips={shownClips} waveforms={waveforms} beats={clipBeats} ppf={ppf} fps={fps} frameFromClientX={frameFromClientX} />
            </div>
          )}

          {shownClips.length === 0 && (
            <EmptyLane lane="music" text="No music yet. Drop a song on this row, or click to choose one." onClick={() => onOpenPanel?.('music')} />
          )}

          {!voiceSrc && (
            <EmptyLane lane="voice" text="No voiceover yet. Drop a recording on this row, or click to choose one." onClick={() => onOpenPanel?.('voice')} />
          )}

          {(voice || captions.length > 0) && (
            <div onPointerDown={onScrubDown} onPointerMove={onScrubMove} onPointerUp={onScrubUp} style={{ cursor: 'col-resize' }}>
              <VoiceLane
                analysis={voice}
                captions={captions}
                viewFrames={viewFrames}
                fps={fps}
                widthPx={trackW}
                offsetSec={voiceOffsetSec}
                onSeekSec={seekSec}
              />
            </div>
          )}

          {/* Marker lines */}
          {markers.map((m) => (
            <div
              key={`line-${m.id}`}
              style={{
                position: 'absolute',
                top: RULER_H,
                bottom: 0,
                left: m.frame * ppf,
                width: 0,
                borderLeft: `1px dashed ${m.color}`,
                opacity: 0.55,
                pointerEvents: 'none'
              }}
            />
          ))}

          {/* The band a drag across empty timeline draws: every slide under it is selected */}
          {band && (
            <div
              data-testid="select-band"
              style={{ position: 'absolute', top: RULER_H, bottom: 0, left: band.left, width: band.width, background: 'rgba(var(--tint), 0.1)', boxShadow: 'inset 1px 0 0 var(--accent), inset -1px 0 0 var(--accent)', pointerEvents: 'none', zIndex: 4 }}
            >
              {band.width > 56 && (
                <span style={{ position: 'absolute', left: 4, top: 4, padding: '1px 6px', borderRadius: 3, background: 'var(--accent)', color: 'var(--on-accent)', fontSize: 10, whiteSpace: 'nowrap' }}>
                  {band.count} slide{band.count === 1 ? '' : 's'}
                </span>
              )}
            </div>
          )}

          {/* Playhead */}
          <div
            style={{
              position: 'absolute',
              top: 0,
              bottom: 0,
              left: 0,
              // A transform moves it without laying out the whole timeline again
              transform: `translateX(${playheadX}px)`,
              width: 1.5,
              marginLeft: -0.75,
              background: 'var(--now)',
              pointerEvents: 'none',
              zIndex: 5
            }}
          >
            <svg width="11" height="8" viewBox="0 0 11 8" style={{ position: 'absolute', left: -4.75, top: 0, display: 'block' }}>
              <path d="M0 0h11v3l-5.5 5L0 3z" fill="var(--now)" />
            </svg>
          </div>
        </div>
      </div>
      </div>
      {menu && <ContextMenu x={menu.x} y={menu.y} items={menu.items} onClose={closeMenu} />}
    </div>
  )
}

/** Times on the ruler */
/**
 * The row a lane has before anything is on it, so the timeline always shows the same lanes and
 * there is somewhere to drop a file. `data-drop` tells the window's drop handler what a file
 * dropped here is for.
 */
function EmptyLane({ lane, text, onClick }: { lane: 'music' | 'voice'; text: string; onClick: () => void }): JSX.Element {
  return (
    <div
      data-lane={lane}
      data-drop={lane}
      data-testid={`empty-lane-${lane}`}
      role="button"
      tabIndex={0}
      onClick={onClick}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onClick()
        }
      }}
      onPointerDown={(e) => e.stopPropagation()}
      className="empty-lane"
    >
      {text}
    </div>
  )
}

const Ticks = memo(function Ticks({ ticks, ppf }: { ticks: { frame: number; label: string }[]; ppf: number }): JSX.Element {
  return (
    <>
      {ticks.map((t) => (
        <div
          key={t.frame}
          style={{
            position: 'absolute',
            left: t.frame * ppf,
            top: 0,
            bottom: 0,
            pointerEvents: 'none'
          }}
        >
          <span style={{ position: 'absolute', left: 4, top: 3, fontSize: 10, lineHeight: '12px', color: 'var(--text-3)', whiteSpace: 'nowrap' }}>
            {t.label}
          </span>
          <span style={{ position: 'absolute', left: 0, bottom: 0, width: 1, height: 6, background: 'var(--line-2)' }} />
        </div>
      ))}
    </>
  )
})

const markerBar: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 10,
  padding: '4px 8px',
  marginBottom: 6,
  borderRadius: 'var(--radius-lg)',
  background: 'var(--bg-2)',
  color: 'var(--text-2)'
}

const beatPopover: React.CSSProperties = {
  position: 'absolute',
  right: 0,
  bottom: 'calc(100% + 6px)',
  zIndex: 30,
  width: 270,
  display: 'flex',
  flexDirection: 'column',
  padding: 4,
  background: 'var(--bg-2)',
  border: '1px solid var(--line-2)',
  borderRadius: 'var(--radius-lg)',
  boxShadow: '0 10px 28px rgb(0 0 0 / calc(0.5 * var(--shadow-k)))'
}

const beatItem: React.CSSProperties = {
  padding: '7px 10px',
  background: 'transparent',
  color: 'var(--text)',
  border: 'none',
  borderRadius: 4,
  cursor: 'pointer',
  textAlign: 'left',
  fontSize: 12
}
