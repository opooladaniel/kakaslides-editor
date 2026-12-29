import { create } from 'zustand'
import { AspectRatio, LEGACY_SFX, MAX_SLIDE_FRAMES, Slide, SlidePreset, isVideoSrc } from '../types/slide'
import { getSlideAtFrame, getSlideStartFrame, getTotalFrames, thumbnailsLast } from '../utils/timeline'
import { CaptionCue, CaptionStyle, DEFAULT_CAPTION_STYLE, normalizeCaptions } from '../utils/captions'
import {
  Ease,
  LayerTransform,
  OverlayLayer,
  keyframeAt,
  retimeLayer,
  withKeyframe,
  withoutKeyframe,
  withTransformAt
} from '../types/layer'
import {
  MAX_MUSIC_CLIPS,
  MusicClip,
  RetimeMode,
  crossfadeMusicClip,
  fitClipToFile,
  isValidMusicClip,
  legacyMusicClip,
  normalizeMusicClips,
  rescaleMusicClips,
  retimeMusicClip,
  sanitizeMusicClip,
  sortMusicClips,
  splitMusicClip, SongTempo, withSongTempo } from '../utils/musicClips'
import { musicFileSec } from '../utils/musicAnalysis'

export { getTotalFrames, getSlideStartFrame, getSlideAtFrame } from '../utils/timeline'

/** A named point on the timeline (chapter starts, beats to hit, notes) */
export interface Marker {
  id: string
  frame: number
  label: string
  color: string
}

export const MARKER_COLORS = ['#F2C94C', '#EB5757', '#6FCF97', '#56CCF2', '#BB6BD9'] as const

interface Snapshot {
  markers: Marker[]
  layers: OverlayLayer[]
  slides: Slide[]
  selectedSlideId: string | null
  /** Changing fps with "keep timing" rescales every slide, so undo must restore both together */
  fps: number
  captions: CaptionCue[]
  musicClips: MusicClip[]
}

const HISTORY_LIMIT = 200
const COALESCE_MS = 700

// Consecutive edits to the same fields of the same slide (typing, slider drags) collapse
// into one undo step. Keys starting with "g:" are explicit gestures (a trim drag) and coalesce
// for as long as the gesture lasts, however slowly the user drags.
let lastEditKey = ''
let lastEditAt = 0

export interface EditorState {
  fps: number
  aspect: AspectRatio
  slides: Slide[]
  selectedSlideId: string | null
  currentFrame: number
  isPlaying: boolean
  loop: boolean
  /** True while an export is rendering; playback is blocked so the preview can't disturb it */
  exporting: boolean
  /** Music on the timeline, in timeline order. Clips may overlap (that is how a crossfade is made). */
  musicClips: MusicClip[]
  /** The music clip being edited (Delete, split and the Audio drawer act on it) */
  selectedMusicId: string | null
  sfxEnabled: boolean
  sfxVolume: number
  /** Overall music volume (every clip also has its own) */
  bgmVolume: number
  /** Fade the music out at the very end of the video */
  bgmFadeOut: boolean
  /** Beat detection: 0 = only the biggest hits, 1 = every transient */
  beatSensitivity: number
  /** > 0: use a steady grid at this tempo instead of detected beats */
  bpm: number
  /** Music-file second of one grid beat (the grid's phase) */
  bpmOffsetSec: number

  /* Voiceover track */
  voiceSrc: string | null
  voiceVolume: number
  /** Lanes switched off by the speaker at the left of the timeline: silent in the preview and left out of exports */
  musicMuted: boolean
  voiceMuted: boolean
  /** Timeline second where the voice file starts (negative = skip into the file) */
  voiceOffsetSec: number
  /** Lower the music automatically while the voice is speaking */
  duckMusic: boolean
  /** Music level while ducked (0..1 of its normal volume) */
  duckAmount: number
  /** Captions, timed in voice-file seconds */
  captions: CaptionCue[]
  captionStyle: CaptionStyle

  /** Timeline markers, sorted by frame */
  markers: Marker[]
  /** Text / image layers above the slides; array order = stacking order (last on top) */
  layers: OverlayLayer[]
  /** The layer being edited (the inspector shows it instead of the slide) */
  selectedLayerId: string | null
  /** Slides selected together (Ctrl/Shift-click); includes selectedSlideId when more than one */
  selectedIds: string[]
  /** Shuttle speed from J/K/L: 1 = normal, 2/4/8 faster, negative = backwards */
  playbackRate: number

  past: Snapshot[]
  future: Snapshot[]

  setFps: (fps: number, retime?: boolean) => void
  setAspect: (aspect: AspectRatio) => void
  /** Kept for scripts and tools: the whole music becomes this one file, playing from the start of the video */
  setAudioSrc: (src: string | null) => void
  addMusicClips: (clips: MusicClip[]) => void
  /** Change volume, fades or the offset into the song (position and length go through retimeMusicClip) */
  updateMusicClip: (id: string, patch: Partial<Omit<MusicClip, 'id' | 'src'>>, historyKey?: string) => void
  /** The tempo of one song for the BPM grid, on every clip of it (null: back to the project's tempo) */
  setSongTempo: (src: string, tempo: SongTempo | null) => void
  /** Move a clip or drag one of its edges; never past the ends of its file */
  retimeMusicClip: (id: string, start: number, duration: number, mode: RetimeMode, historyKey?: string) => void
  /** Point a clip at another file (to swap the song, or find a file that was moved); position and settings stay */
  replaceMusicClipFile: (id: string, src: string) => void
  deleteMusicClip: (id: string) => void
  /** Cut the clip (the selected one by default) in two at the playhead. False when the playhead is not inside it. */
  splitMusicClipAtPlayhead: (id?: string) => boolean
  /** Blend the clip into the clips it overlaps (fade out the earlier one, fade in the later one). Returns how many. */
  crossfadeMusicClip: (id?: string) => number
  setMusicClips: (clips: MusicClip[], opts?: { resetHistory?: boolean }) => void
  selectMusicClip: (id: string | null) => void
  setSfxEnabled: (enabled: boolean) => void
  setSfxVolume: (vol: number) => void
  setBgmVolume: (vol: number) => void
  setBgmFadeOut: (on: boolean) => void
  setBeatSettings: (patch: Partial<{ beatSensitivity: number; bpm: number; bpmOffsetSec: number }>) => void
  setLoop: (on: boolean) => void
  setVoiceSrc: (src: string | null) => void
  setVoiceVolume: (v: number) => void
  toggleLaneMute: (lane: 'music' | 'voice') => void
  setVoiceOffsetSec: (sec: number) => void
  setDuckMusic: (on: boolean) => void
  setDuckAmount: (v: number) => void
  setCaptions: (cues: CaptionCue[], opts?: { resetHistory?: boolean }) => void
  updateCaption: (id: string, patch: Partial<CaptionCue>) => void
  deleteCaption: (id: string) => void
  setCaptionStyle: (patch: Partial<CaptionStyle>) => void
  setCurrentFrame: (frame: number) => void
  stepFrame: (delta: number) => void
  setIsPlaying: (playing: boolean) => void
  togglePlay: () => void

  selectSlide: (id: string | null) => void
  /** Replace the whole timeline. `resetHistory` is for opening projects. */
  setSlides: (slides: Slide[], opts?: { resetHistory?: boolean }) => void
  addSlide: (preset?: SlidePreset, patch?: Partial<Slide>) => void
  /** Insert ready-made slides after the selection (templates, dropped media). */
  /** `layersAt`: layers to add in the same undo step, given the frame the new slides start at */
  insertSlides: (slides: Slide[], layersAt?: (firstFrame: number) => OverlayLayer[]) => void
  /** Adds a slide at the very end together with layers over it, as one undo step (the YouTube thumbnail) */
  appendSlideWithLayers: (slide: Slide, layers: OverlayLayer[]) => void
  duplicateSlide: (id?: string) => void
  splitSlideAtPlayhead: () => void
  updateSlide: (id: string, patch: Partial<Slide>, historyKey?: string) => void
  /** Apply the same patch to every slide (e.g. "use this transition everywhere"). */
  updateAllSlides: (patch: Partial<Slide>) => void
  deleteSlide: (id: string) => void
  moveSlide: (fromIndex: number, toIndex: number) => void
  /** Re-time slides from `fromIndex` so each cut lands on successive beats (every `every`th). */
  fitSlidesToBeats: (beatFrames: number[], fromIndex: number, every?: number) => number

  addMarker: (frame?: number, label?: string) => string
  updateMarker: (id: string, patch: Partial<Omit<Marker, 'id'>>, historyKey?: string) => void
  deleteMarker: (id: string) => void
  setMarkers: (markers: Marker[], opts?: { resetHistory?: boolean }) => void

  /** `beneathId`: put the new layer just under that layer instead of on top of everything */
  addLayer: (layer: OverlayLayer, beneathId?: string) => void
  updateLayer: (id: string, patch: Partial<OverlayLayer>, historyKey?: string) => void
  /** Move / trim on the timeline (keyframes follow, see retimeLayer) */
  retimeLayer: (id: string, start: number, duration: number, mode: 'move' | 'trim-start' | 'trim-end', historyKey?: string) => void
  /** Change position/scale/rotation/opacity at the playhead (auto-keys when the layer has keyframes) */
  setLayerTransform: (id: string, patch: Partial<LayerTransform>, historyKey?: string) => void
  /** Add a keyframe at the playhead, or remove the one that is there */
  toggleKeyframe: (id: string) => void
  setKeyframeEase: (id: string, local: number, ease: Ease) => void
  deleteLayer: (id: string) => void
  duplicateLayer: (id: string) => void
  /** +1 brings forward, -1 sends backward */
  moveLayerZ: (id: string, dir: 1 | -1) => void
  setLayers: (layers: OverlayLayer[], opts?: { resetHistory?: boolean }) => void
  selectLayer: (id: string | null) => void
  /** Ctrl/Cmd-click: add or remove a slide from the selection */
  toggleSelect: (id: string) => void
  /** Shift-click: select every slide from the current one to this one */
  selectRange: (id: string) => void
  /** Apply the same change to several slides as one undo step */
  updateSlides: (ids: string[], patch: Partial<Slide> | ((s: Slide) => Partial<Slide>)) => void
  deleteSlides: (ids: string[]) => void
  /** J (-1) / K (0) / L (+1): shuttle backwards, stop, forwards; pressing again speeds up */
  shuttle: (dir: -1 | 0 | 1) => void

  undo: () => void
  redo: () => void
}

/**
 * Extra fields for new blank slides, asked for each time one is added (the brand kit's "Use my brand
 * for new slides" sets this; see store/useLibraryStore.ts). Null result = the plain slide.
 */
let newSlideDefaults: ((preset: SlidePreset) => Partial<Slide> | null) | null = null
export const setNewSlideDefaults = (fn: typeof newSlideDefaults): void => {
  newSlideDefaults = fn
}

export const INITIAL_SLIDES: Slide[] = [
  {
    id: '1',
    preset: 'black',
    durationFrames: 8,
    text: '黒',
    subtext: 'SCENE 01',
    sfx: 'shutter'
  },
  { id: '2', preset: 'red', durationFrames: 4, text: '嘘', vertical: true, sfx: 'shutter' },
  {
    id: '3',
    preset: 'white',
    durationFrames: 45,
    text: 'That is not\nwhat happened.',
    subtext: '00:01',
    sfx: 'page',
    animation: 'typewriter',
    transition: 'flash',
    transitionFrames: 4
  },
  { id: '4', preset: 'black', durationFrames: 5, text: '赤', sfx: 'shutter' },
  { id: '5', preset: 'red', durationFrames: 6, text: '真実', vertical: true, sfx: 'drum', animation: 'punch' },
  {
    id: '6',
    preset: 'black',
    durationFrames: 60,
    text: 'The story begins here.',
    subtext: 'END OF PROLOGUE',
    sfx: 'drum',
    animation: 'spread',
    animationFrames: 24,
    camera: 'zoom-in',
    transition: 'fade',
    transitionFrames: 8,
    vignette: true,
    letterbox: true
  }
]

export const useEditorStore = create<EditorState>((set, get) => {
  /** Records the current slides/selection onto the undo stack. Call BEFORE mutating. */
  const pushHistory = (coalesceKey?: string): Partial<EditorState> => {
    const now = Date.now()
    if (
      coalesceKey &&
      coalesceKey === lastEditKey &&
      (coalesceKey.startsWith('g:') || now - lastEditAt < COALESCE_MS)
    ) {
      lastEditAt = now
      return { future: [] }
    }
    lastEditKey = coalesceKey ?? ''
    lastEditAt = now
    const { slides, selectedSlideId, fps, captions, markers, layers, musicClips, past } = get()
    const next = [...past, { slides, selectedSlideId, fps, captions, markers, layers, musicClips }]
    if (next.length > HISTORY_LIMIT) next.shift()
    return { past: next, future: [] }
  }

  const clampFrame = (frame: number, slides: Slide[]): number =>
    Math.max(0, Math.min(frame, Math.max(0, getTotalFrames(slides) - 1)))

  return {
    fps: 30,
    aspect: '16:9',
    slides: INITIAL_SLIDES,
    selectedSlideId: INITIAL_SLIDES[0].id,
    currentFrame: 0,
    isPlaying: false,
    loop: false,
    exporting: false,
    musicClips: [],
    selectedMusicId: null,
    sfxEnabled: true,
    sfxVolume: 0.7,
    bgmVolume: 0.9,
    bgmFadeOut: true,
    beatSensitivity: 0.5,
    bpm: 0,
    bpmOffsetSec: 0,
    voiceSrc: null,
    voiceVolume: 1,
    musicMuted: false,
    voiceMuted: false,
    voiceOffsetSec: 0,
    duckMusic: true,
    duckAmount: 0.3,
    captions: [],
    captionStyle: DEFAULT_CAPTION_STYLE,
    markers: [],
    layers: [],
    selectedLayerId: null,
    selectedIds: [],
    playbackRate: 1,
    past: [],
    future: [],

    setFps: (fps, retime = false) =>
      set((state) => {
        if (fps === state.fps) return {}
        // Music keeps its length in seconds whatever happens to the frames (see rescaleMusicClips)
        if (!retime) return { ...pushHistory(), fps, musicClips: rescaleMusicClips(state.musicClips, fps / state.fps, false) }
        // Keep real-time durations: 4f @30 -> 8f @60
        const ratio = fps / state.fps
        const scaleOpt = (n: number | undefined) => (n === undefined ? undefined : Math.max(1, Math.round(n * ratio)))
        const slides = state.slides.map((s) => {
          const next: Slide = { ...s, durationFrames: Math.max(1, Math.round(s.durationFrames * ratio)) }
          if (s.animationFrames !== undefined) next.animationFrames = scaleOpt(s.animationFrames)
          if (s.transitionFrames !== undefined) next.transitionFrames = scaleOpt(s.transitionFrames)
          return next
        })
        // Layers and markers are placed in frames too: they move and stretch with the slides they sit over
        const at = (n: number) => Math.max(0, Math.round(n * ratio))
        const layers = state.layers.map((l) => {
          const duration = Math.max(1, Math.round(l.duration * ratio))
          const next: OverlayLayer = { ...l, start: at(l.start), duration }
          if (l.fadeIn !== undefined) next.fadeIn = Math.min(duration, at(l.fadeIn))
          if (l.fadeOut !== undefined) next.fadeOut = Math.min(duration, at(l.fadeOut))
          if (l.keyframes) next.keyframes = l.keyframes.map((k) => ({ ...k, frame: at(k.frame) }))
          return next
        })
        const markers = state.markers.map((m) => ({ ...m, frame: at(m.frame) }))
        return {
          ...pushHistory(),
          fps,
          slides,
          layers,
          markers,
          musicClips: rescaleMusicClips(state.musicClips, ratio, true),
          currentFrame: clampFrame(Math.round(state.currentFrame * ratio), slides)
        }
      }),
    setAspect: (aspect) => set({ aspect }),
    setAudioSrc: (src) =>
      set((state) => {
        if (!src && state.musicClips.length === 0) return {}
        return { ...pushHistory(), musicClips: src ? normalizeMusicClips([legacyMusicClip(src)]) : [], selectedMusicId: null }
      }),

    addMusicClips: (clips) =>
      set((state) => {
        const taken = new Set(state.musicClips.map((c) => c.id))
        const add = normalizeMusicClips(clips)
          .map((c) => (taken.has(c.id) ? { ...c, id: crypto.randomUUID() } : c))
          .slice(0, Math.max(0, MAX_MUSIC_CLIPS - state.musicClips.length))
        if (!add.length) return {}
        return {
          ...pushHistory(),
          musicClips: sortMusicClips([...state.musicClips, ...add]),
          selectedMusicId: add[0].id,
          selectedLayerId: null,
          selectedIds: []
        }
      }),

    updateMusicClip: (id, patch, historyKey) =>
      set((state) => {
        const cur = state.musicClips.find((c) => c.id === id)
        if (!cur) return {}
        const fileSec = musicFileSec(cur.src)
        let next = sanitizeMusicClip({ ...cur, ...patch, id: cur.id, src: cur.src })
        // The offset cannot run past the end of the song, and the clip cannot play more than is left of it
        if (fileSec && next.offsetSec > fileSec - 1 / state.fps) next = { ...next, offsetSec: Math.max(0, fileSec - 1 / state.fps) }
        next = fitClipToFile(next, fileSec, state.fps)
        return {
          ...pushHistory(historyKey ?? `music:${id}:${Object.keys(patch).sort().join(',')}`),
          musicClips: sortMusicClips(state.musicClips.map((c) => (c.id === id ? next : c)))
        }
      }),

    setSongTempo: (src, tempo) =>
      set((state) => {
        if (!state.musicClips.some((c) => c.src === src)) return {}
        return { ...pushHistory(`music:tempo:${src}`), musicClips: withSongTempo(state.musicClips, src, tempo) }
      }),

    retimeMusicClip: (id, start, duration, mode, historyKey) =>
      set((state) => {
        const cur = state.musicClips.find((c) => c.id === id)
        if (!cur) return {}
        const fileSec = musicFileSec(cur.src)
        const next = retimeMusicClip(fitClipToFile(cur, fileSec, state.fps), start, duration, mode, state.fps, fileSec)
        if (next === cur) return {}
        return {
          ...pushHistory(historyKey ?? `music:${id}:retime`),
          musicClips: sortMusicClips(state.musicClips.map((c) => (c.id === id ? next : c)))
        }
      }),

    replaceMusicClipFile: (id, src) =>
      set((state) => {
        const cur = state.musicClips.find((c) => c.id === id)
        if (!cur || !src || /^https?:/i.test(src) || cur.src === src) return {}
        const fileSec = musicFileSec(src)
        let next: MusicClip = { ...cur, src }
        // The new song may be shorter: the offset and the length must still fit inside it
        if (fileSec && next.offsetSec > fileSec - 1 / state.fps) next = { ...next, offsetSec: Math.max(0, fileSec - 1 / state.fps) }
        next = fitClipToFile(next, fileSec, state.fps)
        return { ...pushHistory(), musicClips: state.musicClips.map((c) => (c.id === id ? next : c)) }
      }),

    deleteMusicClip: (id) =>
      set((state) =>
        state.musicClips.some((c) => c.id === id)
          ? {
              ...pushHistory(),
              musicClips: state.musicClips.filter((c) => c.id !== id),
              selectedMusicId: state.selectedMusicId === id ? null : state.selectedMusicId
            }
          : {}
      ),

    splitMusicClipAtPlayhead: (id) => {
      const state = get()
      const fit = (c: MusicClip) => fitClipToFile(c, musicFileSec(c.src), state.fps)
      const inside = (c: MusicClip) => state.currentFrame > c.start && state.currentFrame < c.start + fit(c).duration
      const wanted = id ?? state.selectedMusicId
      const target = wanted ? state.musicClips.find((c) => c.id === wanted) : state.musicClips.find(inside)
      if (!target || state.musicClips.length >= MAX_MUSIC_CLIPS) return false
      const halves = splitMusicClip(fit(target), state.currentFrame, state.fps, crypto.randomUUID())
      if (!halves) return false
      set({
        ...pushHistory(),
        musicClips: sortMusicClips(state.musicClips.flatMap((c) => (c.id === target.id ? halves : [c]))),
        selectedMusicId: halves[1].id,
        selectedLayerId: null,
        selectedIds: []
      })
      return true
    },

    crossfadeMusicClip: (id) => {
      const state = get()
      const target = id ?? state.selectedMusicId
      if (!target) return 0
      // Overlaps are measured on what really plays (a clip never runs past the end of its file)
      const fitted = state.musicClips.map((c) => fitClipToFile(c, musicFileSec(c.src), state.fps))
      const { clips, count } = crossfadeMusicClip(fitted, target)
      if (count) set({ ...pushHistory(), musicClips: clips })
      return count
    },

    setMusicClips: (clips, opts) =>
      set((state) => {
        const musicClips = normalizeMusicClips(clips)
        return {
          ...(opts?.resetHistory ? {} : pushHistory()),
          musicClips,
          selectedMusicId: musicClips.some((c) => c.id === state.selectedMusicId) ? state.selectedMusicId : null
        }
      }),

    selectMusicClip: (id) => set(id ? { selectedMusicId: id, selectedLayerId: null, selectedIds: [] } : { selectedMusicId: null }),

    setSfxEnabled: (sfxEnabled) => set({ sfxEnabled }),
    setSfxVolume: (sfxVolume) => set({ sfxVolume }),
    setBgmVolume: (bgmVolume) => set({ bgmVolume }),
    setBgmFadeOut: (bgmFadeOut) => set({ bgmFadeOut }),
    setBeatSettings: (patch) =>
      set((st) => ({
        beatSensitivity: Math.max(0, Math.min(1, patch.beatSensitivity ?? st.beatSensitivity)),
        bpm: Math.max(0, Math.min(400, patch.bpm ?? st.bpm)),
        bpmOffsetSec: Math.max(0, Math.min(86400, patch.bpmOffsetSec ?? st.bpmOffsetSec))
      })),
    setLoop: (loop) => set({ loop }),
    setVoiceSrc: (voiceSrc) => set({ voiceSrc }),
    toggleLaneMute: (lane) => set((s) => (lane === 'music' ? { musicMuted: !s.musicMuted } : { voiceMuted: !s.voiceMuted })),
    setVoiceVolume: (v) => set({ voiceVolume: Math.max(0, Math.min(2, Number.isFinite(v) ? v : 1)) }),
    setVoiceOffsetSec: (sec) => set({ voiceOffsetSec: Number.isFinite(sec) ? Math.max(-86400, Math.min(86400, sec)) : 0 }),
    setDuckMusic: (duckMusic) => set({ duckMusic }),
    setDuckAmount: (v) => set({ duckAmount: Math.max(0, Math.min(1, Number.isFinite(v) ? v : 0.3)) }),
    setCaptions: (cues, opts) =>
      set(() => ({
        ...(opts?.resetHistory ? {} : pushHistory()),
        // Same rules as loading a project (length limits, valid times), so a save + reopen changes nothing
        captions: normalizeCaptions(cues)
      })),
    updateCaption: (id, patch) =>
      set((state) => {
        if (!state.captions.some((c) => c.id === id)) return {}
        const key = `cap:${id}:${Object.keys(patch).sort().join(',')}`
        const captions = state.captions.map((c) => {
          if (c.id !== id) return c
          const next = { ...c, ...patch }
          if (typeof next.text === 'string' && next.text.length > 1000) next.text = next.text.slice(0, 1000)
          // Edited text no longer matches the old word timings: re-estimate them
          if (patch.text !== undefined && patch.words === undefined) delete next.words
          if (next.end <= next.start) next.end = next.start + 0.05
          return next
        })
        return { ...pushHistory(key), captions: captions.sort((a, b) => a.start - b.start) }
      }),
    deleteCaption: (id) =>
      set((state) => ({ ...pushHistory(), captions: state.captions.filter((c) => c.id !== id) })),
    setCaptionStyle: (patch) => set((state) => ({ captionStyle: { ...state.captionStyle, ...patch } })),

    setCurrentFrame: (frame) => {
      const next = clampFrame(Math.round(frame), get().slides)
      if (next !== get().currentFrame) set({ currentFrame: next })
    },

    stepFrame: (delta) => {
      set({ isPlaying: false })
      get().setCurrentFrame(get().currentFrame + delta)
    },

    setIsPlaying: (isPlaying) => set({ isPlaying: isPlaying && !get().exporting, ...(isPlaying ? null : { playbackRate: 1 }) }),

    togglePlay: () => {
      const { isPlaying, currentFrame, slides, exporting } = get()
      if (exporting) return
      const total = getTotalFrames(slides)
      if (!isPlaying && currentFrame >= total - 1) {
        set({ currentFrame: 0, isPlaying: true, playbackRate: 1 })
      } else {
        set({ isPlaying: !isPlaying, playbackRate: 1 })
      }
    },

    selectSlide: (id) => set({ selectedSlideId: id, selectedIds: [], selectedLayerId: null, selectedMusicId: null }),

    toggleSelect: (id) =>
      set((state) => {
        const current = state.selectedIds.length ? state.selectedIds : state.selectedSlideId ? [state.selectedSlideId] : []
        const has = current.includes(id)
        const next = has ? current.filter((x) => x !== id) : [...current, id]
        const ordered = state.slides.filter((s) => next.includes(s.id)).map((s) => s.id)
        return {
          selectedIds: ordered.length > 1 ? ordered : [],
          selectedSlideId: has ? (ordered[ordered.length - 1] ?? null) : id,
          selectedLayerId: null,
          selectedMusicId: null
        }
      }),

    selectRange: (id) =>
      set((state) => {
        const a = state.slides.findIndex((s) => s.id === state.selectedSlideId)
        const b = state.slides.findIndex((s) => s.id === id)
        if (b === -1) return {}
        if (a === -1) return { selectedSlideId: id, selectedIds: [], selectedLayerId: null, selectedMusicId: null }
        const [lo, hi] = a < b ? [a, b] : [b, a]
        const ids = state.slides.slice(lo, hi + 1).map((s) => s.id)
        return { selectedIds: ids.length > 1 ? ids : [], selectedSlideId: id, selectedLayerId: null, selectedMusicId: null }
      }),

    updateSlides: (ids, patch) =>
      set((state) => {
        const set_ = new Set(ids)
        if (!set_.size) return {}
        return {
          ...pushHistory(),
          slides: state.slides.map((s) => (set_.has(s.id) ? { ...s, ...(typeof patch === 'function' ? patch(s) : patch) } : s))
        }
      }),

    deleteSlides: (ids) =>
      set((state) => {
        const gone = new Set(ids)
        const slides = state.slides.filter((s) => !gone.has(s.id))
        if (!slides.length || slides.length === state.slides.length) return {}
        const firstIdx = state.slides.findIndex((s) => gone.has(s.id))
        const keep = slides[Math.min(firstIdx, slides.length - 1)]
        return {
          ...pushHistory(),
          slides,
          selectedIds: [],
          selectedSlideId: keep?.id ?? null,
          currentFrame: clampFrame(state.currentFrame, slides),
          isPlaying: false
        }
      }),

    addMarker: (frame, label) => {
      const state = get()
      const f = Math.max(0, Math.round(frame ?? state.currentFrame))
      const existing = state.markers.find((m) => m.frame === f)
      if (existing) return existing.id
      const id = crypto.randomUUID()
      const marker: Marker = { id, frame: f, label: label ?? `Marker ${state.markers.length + 1}`, color: MARKER_COLORS[0] }
      set({ ...pushHistory(), markers: [...state.markers, marker].sort((a, b) => a.frame - b.frame) })
      return id
    },

    updateMarker: (id, patch, historyKey) =>
      set((state) => ({
        ...pushHistory(historyKey ?? `marker:${id}:${Object.keys(patch).join()}`),
        markers: state.markers
          .map((m) => (m.id === id ? { ...m, ...patch, frame: Math.max(0, Math.round(patch.frame ?? m.frame)) } : m))
          .sort((a, b) => a.frame - b.frame)
      })),

    deleteMarker: (id) =>
      set((state) => (state.markers.some((m) => m.id === id) ? { ...pushHistory(), markers: state.markers.filter((m) => m.id !== id) } : {})),

    setMarkers: (markers, opts) =>
      set(() => ({ ...(opts?.resetHistory ? {} : pushHistory()), markers: [...markers].sort((a, b) => a.frame - b.frame) })),

    addLayer: (layer, beneathId) => set((state) => ({ ...pushHistory(), layers: insertBeneath(state.layers, layer, beneathId), selectedLayerId: layer.id, selectedIds: [], selectedMusicId: null })),

    updateLayer: (id, patch, historyKey) =>
      set((state) =>
        state.layers.some((l) => l.id === id)
          ? {
              ...pushHistory(historyKey ?? `layer:${id}:${Object.keys(patch).join()}`),
              layers: state.layers.map((l) => (l.id === id ? { ...l, ...patch } : l))
            }
          : {}
      ),

    retimeLayer: (id, start, duration, mode, historyKey) =>
      set((state) =>
        state.layers.some((l) => l.id === id)
          ? {
              ...pushHistory(historyKey ?? `layer:${id}:retime`),
              layers: state.layers.map((l) => (l.id === id ? retimeLayer(l, start, duration, mode) : l))
            }
          : {}
      ),

    setLayerTransform: (id, patch, historyKey) =>
      set((state) => {
        const layer = state.layers.find((l) => l.id === id)
        if (!layer) return {}
        const local = Math.max(0, Math.min(layer.duration - 1, state.currentFrame - layer.start))
        return {
          ...pushHistory(historyKey ?? `layer:${id}:tf:${Object.keys(patch).join()}:${local}`),
          layers: state.layers.map((l) => (l.id === id ? withTransformAt(l, local, patch) : l))
        }
      }),

    toggleKeyframe: (id) =>
      set((state) => {
        const layer = state.layers.find((l) => l.id === id)
        if (!layer) return {}
        const local = state.currentFrame - layer.start
        if (local < 0 || local >= layer.duration) return {}
        const next = keyframeAt(layer, local) ? withoutKeyframe(layer, local) : withKeyframe(layer, local)
        return { ...pushHistory(), layers: state.layers.map((l) => (l.id === id ? next : l)) }
      }),

    setKeyframeEase: (id, local, ease) =>
      set((state) => ({
        ...pushHistory(),
        layers: state.layers.map((l) =>
          l.id === id && l.keyframes
            ? {
                ...l,
                keyframes: l.keyframes.map((k) => {
                  if (k.frame !== local) return k
                  const { ease: _e, ...rest } = k
                  return ease === 'ease-in-out' ? rest : { ...rest, ease }
                })
              }
            : l
        )
      })),

    deleteLayer: (id) =>
      set((state) =>
        state.layers.some((l) => l.id === id)
          ? {
              ...pushHistory(),
              layers: state.layers.filter((l) => l.id !== id),
              selectedLayerId: state.selectedLayerId === id ? null : state.selectedLayerId
            }
          : {}
      ),

    duplicateLayer: (id) =>
      set((state) => {
        const i = state.layers.findIndex((l) => l.id === id)
        if (i === -1) return {}
        const src = state.layers[i]
        const copy: OverlayLayer = {
          ...src,
          id: crypto.randomUUID(),
          x: Math.min(1, src.x + 0.03),
          y: Math.min(1, src.y + 0.03),
          keyframes: src.keyframes?.map((k) => ({ ...k }))
        }
        if (!copy.keyframes) delete copy.keyframes
        const layers = [...state.layers]
        layers.splice(i + 1, 0, copy)
        return { ...pushHistory(), layers, selectedLayerId: copy.id }
      }),

    moveLayerZ: (id, dir) =>
      set((state) => {
        const i = state.layers.findIndex((l) => l.id === id)
        const j = i + dir
        if (i === -1 || j < 0 || j >= state.layers.length) return {}
        const layers = [...state.layers]
        ;[layers[i], layers[j]] = [layers[j], layers[i]]
        return { ...pushHistory(), layers }
      }),

    setLayers: (layers, opts) =>
      set((state) => ({
        ...(opts?.resetHistory ? {} : pushHistory()),
        layers,
        selectedLayerId: layers.some((l) => l.id === state.selectedLayerId) ? state.selectedLayerId : null
      })),

    selectLayer: (id) => set({ selectedLayerId: id, selectedIds: [], ...(id ? { selectedMusicId: null } : null) }),

    shuttle: (dir) =>
      set((state) => {
        if (state.exporting) return {}
        if (dir === 0) return { isPlaying: false, playbackRate: 1 }
        const r = state.playbackRate
        const sameWay = state.isPlaying && Math.sign(r) === dir
        const rate = sameWay ? Math.max(-8, Math.min(8, r * 2)) : dir
        // Forwards from the very end starts over, like Play does
        const atEnd = dir > 0 && state.currentFrame >= getTotalFrames(state.slides) - 1
        return { isPlaying: true, playbackRate: rate, ...(atEnd && !sameWay ? { currentFrame: 0 } : null) }
      }),

    setSlides: (input, opts) =>
      set((state) => {
        // Sounds from before 2.9 get the recording that replaced them
        const slides = input.some((s) => s.sfx && s.sfx in LEGACY_SFX)
          ? input.map((s) => (s.sfx && s.sfx in LEGACY_SFX ? { ...s, sfx: LEGACY_SFX[s.sfx] } : s))
          : input
        return {
        ...(opts?.resetHistory ? { past: [], future: [] } : pushHistory()),
        slides,
        selectedIds: [],
        selectedSlideId: slides.some((s) => s.id === state.selectedSlideId)
          ? state.selectedSlideId
          : (slides[0]?.id ?? null),
        currentFrame: opts?.resetHistory ? 0 : clampFrame(state.currentFrame, slides),
        isPlaying: false
        }
      }),

    addSlide: (preset: SlidePreset = 'black', patch?: Partial<Slide>) => {
      const newSlide: Slide = {
        id: crypto.randomUUID(),
        preset,
        durationFrames: preset === 'red' ? 4 : 30,
        text: preset === 'red' ? '赤' : 'New Slide',
        sfx: preset === 'red' ? 'shutter' : 'none'
      }
      get().insertSlides([{ ...newSlide, ...newSlideDefaults?.(preset), ...patch }])
    },

    appendSlideWithLayers: (slide, newLayers) =>
      set((state) => {
        const slides = [...state.slides, slide]
        return {
          ...pushHistory(),
          slides,
          layers: [...state.layers, ...newLayers],
          selectedSlideId: slide.id,
          selectedIds: [],
          selectedLayerId: null,
          currentFrame: getTotalFrames(slides) - 1,
          isPlaying: false
        }
      }),

    insertSlides: (newSlides, layersAt) =>
      set((state) => {
        if (newSlides.length === 0) return {}
        // Insert after the selected slide (append when nothing is selected)
        const at = state.slides.findIndex((s) => s.id === state.selectedSlideId)
        const index = at === -1 ? state.slides.length : at + 1
        const slides = [...state.slides]
        slides.splice(index, 0, ...newSlides)
        // Select the last inserted slide so inserting several templates in a row keeps each
        // multi-slide template together; park the playhead on it so it's what you see.
        const last = index + newSlides.length - 1
        const added = layersAt?.(getSlideStartFrame(slides, index)) ?? []
        return {
          ...pushHistory(),
          slides,
          ...(added.length > 0 && { layers: [...state.layers, ...added] }),
          selectedSlideId: newSlides[newSlides.length - 1].id,
          selectedMusicId: null,
          currentFrame: getSlideStartFrame(slides, last),
          isPlaying: false
        }
      }),

    duplicateSlide: (id) =>
      set((state) => {
        const targetId = id ?? state.selectedSlideId
        const at = state.slides.findIndex((s) => s.id === targetId)
        if (at === -1) return {}
        const copy: Slide = { ...state.slides[at], id: crypto.randomUUID() }
        const slides = [...state.slides]
        slides.splice(at + 1, 0, copy)
        return { ...pushHistory(), slides, selectedSlideId: copy.id }
      }),

    splitSlideAtPlayhead: () =>
      set((state) => {
        const active = getSlideAtFrame(state.slides, state.currentFrame)
        if (!active || active.localFrame <= 0) return {} // need at least 1f on each side
        const total = Math.max(1, active.slide.durationFrames)
        if (active.localFrame >= total) return {}
        const first: Slide = { ...active.slide, durationFrames: active.localFrame }
        const second: Slide = {
          ...active.slide,
          id: crypto.randomUUID(),
          durationFrames: total - active.localFrame,
          sfx: 'none', // the transition sound belongs to the first half only
          transition: undefined, // the second half continues seamlessly
          transitionFrames: undefined,
          animation: undefined,
          animationFrames: undefined,
          // keep a background video continuous across the cut
          bgVideoStart: isVideoSrc(active.slide.bgImageSrc)
            ? (active.slide.bgVideoStart ?? 0) + active.localFrame / state.fps
            : active.slide.bgVideoStart
        }
        const slides = [...state.slides]
        slides.splice(active.index, 1, first, second)
        return { ...pushHistory(), slides, selectedSlideId: second.id }
      }),

    updateSlide: (id, patch, historyKey) =>
      set((state) => {
        if (!state.slides.some((s) => s.id === id)) return {}
        const key = historyKey ?? `${id}:${Object.keys(patch).sort().join(',')}`
        return {
          ...pushHistory(key),
          slides: state.slides.map((s) => (s.id === id ? { ...s, ...patch } : s))
        }
      }),

    updateAllSlides: (patch) =>
      set((state) => ({
        ...pushHistory(),
        slides: state.slides.map((s) => ({ ...s, ...patch }))
      })),

    deleteSlide: (id) =>
      set((state) => {
        if (state.slides.length <= 1) return {}
        const idx = state.slides.findIndex((s) => s.id === id)
        if (idx === -1) return {}
        const slides = state.slides.filter((s) => s.id !== id)
        const selectedSlideId =
          state.selectedSlideId === id
            ? (slides[Math.min(idx, slides.length - 1)]?.id ?? null)
            : state.selectedSlideId
        return {
          ...pushHistory(),
          slides,
          selectedSlideId,
          currentFrame: clampFrame(state.currentFrame, slides)
        }
      }),

    moveSlide: (fromIndex, toIndex) =>
      set((state) => {
        const n = state.slides.length
        if (fromIndex === toIndex || fromIndex < 0 || fromIndex >= n || toIndex < 0 || toIndex >= n)
          return {}
        const next = [...state.slides]
        const [moved] = next.splice(fromIndex, 1)
        next.splice(toIndex, 0, moved)
        return { ...pushHistory(), slides: next }
      }),

    fitSlidesToBeats: (beatFrames, fromIndex, every = 1) => {
      const state = get()
      if (fromIndex < 0 || fromIndex >= state.slides.length || beatFrames.length === 0) return 0
      const step = Math.max(1, Math.round(every))
      let cursor = getSlideStartFrame(state.slides, fromIndex)
      const beats = beatFrames.filter((b) => b > cursor)
      const slides = [...state.slides]
      let changed = 0
      let b = step - 1
      for (let i = fromIndex; i < slides.length && b < beats.length; i++, b += step) {
        const dur = Math.max(1, beats[b] - cursor)
        if (dur !== slides[i].durationFrames) {
          slides[i] = { ...slides[i], durationFrames: dur }
          changed++
        }
        cursor += dur
      }
      if (changed) set({ ...pushHistory(), slides, currentFrame: clampFrame(state.currentFrame, slides) })
      return changed
    },

    undo: () =>
      set((state) => {
        const prev = state.past[state.past.length - 1]
        if (!prev) return {}
        lastEditKey = ''
        return {
          past: state.past.slice(0, -1),
          future: [
            ...state.future,
            { slides: state.slides, selectedSlideId: state.selectedSlideId, fps: state.fps, captions: state.captions, markers: state.markers, layers: state.layers, musicClips: state.musicClips }
          ],
          markers: prev.markers,
          musicClips: prev.musicClips,
          selectedMusicId: prev.musicClips.some((c) => c.id === state.selectedMusicId) ? state.selectedMusicId : null,
          layers: prev.layers,
          selectedLayerId: prev.layers.some((l) => l.id === state.selectedLayerId) ? state.selectedLayerId : null,
          selectedIds: [],
          slides: prev.slides,
          selectedSlideId: prev.selectedSlideId,
          fps: prev.fps,
          captions: prev.captions,
          currentFrame: clampFrame(state.currentFrame, prev.slides),
          isPlaying: false
        }
      }),

    redo: () =>
      set((state) => {
        const next = state.future[state.future.length - 1]
        if (!next) return {}
        lastEditKey = ''
        return {
          future: state.future.slice(0, -1),
          past: [
            ...state.past,
            { slides: state.slides, selectedSlideId: state.selectedSlideId, fps: state.fps, captions: state.captions, markers: state.markers, layers: state.layers, musicClips: state.musicClips }
          ],
          markers: next.markers,
          musicClips: next.musicClips,
          selectedMusicId: next.musicClips.some((c) => c.id === state.selectedMusicId) ? state.selectedMusicId : null,
          layers: next.layers,
          selectedLayerId: next.layers.some((l) => l.id === state.selectedLayerId) ? state.selectedLayerId : null,
          selectedIds: [],
          slides: next.slides,
          selectedSlideId: next.selectedSlideId,
          fps: next.fps,
          captions: next.captions,
          currentFrame: clampFrame(state.currentFrame, next.slides),
          isPlaying: false
        }
      })
  }
})

/*
 * The playhead never points past the end of the video: some edits (trims, deletes, undo) can make the
 * video shorter than where the playhead was. One guard here covers every action, now and later.
 */
/** `layers` with `layer` added on top, or just under the layer `beneathId` (layers later in the list are drawn on top) */
function insertBeneath(layers: OverlayLayer[], layer: OverlayLayer, beneathId?: string): OverlayLayer[] {
  const i = beneathId ? layers.findIndex((l) => l.id === beneathId) : -1
  return i === -1 ? [...layers, layer] : [...layers.slice(0, i), layer, ...layers.slice(i)]
}

const KNOWN_PRESETS: ReadonlySet<string> = new Set(['black', 'red', 'white', 'scene'])

/** Frame where the first thumbnail slide starts, or null when there is none */
function thumbnailStart(slides: Slide[]): number | null {
  const i = slides.findIndex((sl) => sl.thumbnail)
  return i === -1 ? null : getSlideStartFrame(slides, i)
}

useEditorStore.subscribe((s, prev) => {
  // Same for slide lengths: the script editor, trims and multi-edits can ask for any number
  if (s.slides.some((sl) => !(Number.isInteger(sl.durationFrames) && sl.durationFrames >= 1 && sl.durationFrames <= MAX_SLIDE_FRAMES))) {
    useEditorStore.setState({
      slides: s.slides.map((sl) =>
        Number.isInteger(sl.durationFrames) && sl.durationFrames >= 1 && sl.durationFrames <= MAX_SLIDE_FRAMES
          ? sl
          : { ...sl, durationFrames: Math.max(1, Math.min(MAX_SLIDE_FRAMES, Math.round(Number(sl.durationFrames)) || 1)) }
      )
    })
    return
  }
  // A slide with a colour set the app doesn't know (a hand-edited file, a newer version) would
  // break every screen that draws it: treat it as black
  if (s.slides.some((sl) => !KNOWN_PRESETS.has(sl.preset))) {
    useEditorStore.setState({ slides: s.slides.map((sl) => (KNOWN_PRESETS.has(sl.preset) ? sl : { ...sl, preset: 'black' as SlidePreset })) })
    return
  }
  // Thumbnail slides stay at the end, where they are left out of the exported video
  const ordered = thumbnailsLast(s.slides)
  if (ordered !== s.slides) {
    useEditorStore.setState({ slides: ordered })
    return
  }
  // Layers over the thumbnail slide (its text, the cut-out character) belong to it: when the video
  // before it gets longer or shorter, they move with it instead of landing on the last video slides.
  // Only when the slides alone changed; an undo or a project load brings its own layers.
  if (s.slides !== prev.slides && s.layers === prev.layers && s.layers.length) {
    const was = thumbnailStart(prev.slides)
    const now = thumbnailStart(s.slides)
    if (was !== null && now !== null && was !== now && s.layers.some((l) => l.start >= was)) {
      useEditorStore.setState({ layers: s.layers.map((l) => (l.start >= was ? { ...l, start: l.start + (now - was) } : l)) })
      return
    }
  }
  // Fades can't be longer than their layer (a layer added at the very end of the video can be 1 frame)
  if (s.layers.some((l) => (l.fadeIn ?? 0) > l.duration || (l.fadeOut ?? 0) > l.duration)) {
    useEditorStore.setState({
      layers: s.layers.map((l) =>
        (l.fadeIn ?? 0) > l.duration || (l.fadeOut ?? 0) > l.duration
          ? { ...l, ...(l.fadeIn ? { fadeIn: Math.min(l.fadeIn, l.duration) } : {}), ...(l.fadeOut ? { fadeOut: Math.min(l.fadeOut, l.duration) } : {}) }
          : l
      )
    })
    return
  }
  // Music clips stay playable whatever asked for the change: a start that is not negative, at least
  // one frame long, fades no longer than the clip, volume between 0 and 1, kept in timeline order
  if (!Array.isArray(s.musicClips) || s.musicClips.some((c) => !isValidMusicClip(c)) || sortMusicClips(s.musicClips) !== s.musicClips) {
    useEditorStore.setState({ musicClips: Array.isArray(s.musicClips) ? sortMusicClips(s.musicClips.map(sanitizeMusicClip)) : [] })
    return
  }
  if (s.selectedMusicId && !s.musicClips.some((c) => c.id === s.selectedMusicId)) {
    useEditorStore.setState({ selectedMusicId: null })
    return
  }
  const max = Math.max(0, getTotalFrames(s.slides) - 1)
  if (s.currentFrame > max || s.currentFrame < 0 || !Number.isFinite(s.currentFrame)) {
    useEditorStore.setState({ currentFrame: Number.isFinite(s.currentFrame) ? Math.max(0, Math.min(max, s.currentFrame)) : 0 })
  }
})
