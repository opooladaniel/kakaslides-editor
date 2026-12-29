import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useEditorStore, getSlideAtFrame, getSlideStartFrame, getTotalFrames, INITIAL_SLIDES, Marker, MARKER_COLORS } from './store/useEditorStore'
import { usePlaybackLoop } from './hooks/usePlaybackLoop'
import { useShortcuts } from './hooks/useShortcuts'
import { PreviewCanvas } from './components/PreviewCanvas'
import { SlideInspector } from './components/SlideInspector'
import { Timeline } from './components/Timeline'
import { PRESET_THEMES } from './renderer/renderSlide'
import {
  FORMAT_INFO,
  DEFAULT_EXPORT_SETTINGS,
  EXPORT_SIZES,
  ExportCancelledError,
  ExportOptions,
  ExportProgress,
  ExportSettings,
  exportEachSlide,
  exportFramePng,
  exportThumbnail,
  exportTimelineToMp4
} from './utils/exportSlides'
import { buildCutoutLayer, buildThumbnail } from './utils/thumbnail'
import { extendVideoPatch, videoEndFrame } from './utils/timeline'
import { keepWhatScriptCannotSpell, parseScriptToSlides, serializeSlidesToScript } from './utils/scriptParser'
import { basename, dirname, mediaUrlToPath, pathToMediaUrl } from './utils/mediaUrl'
import { ASPECT_RATIOS, AspectRatio, Slide, frameSize, isHexColor, isVideoSrc, normalizeSlides } from './types/slide'
import { TEMPLATES, buildSlideshow, buildTemplate, buildTemplateLayers } from './utils/templates'
import { CaptionCue, CaptionStyle, DEFAULT_CAPTION_STYLE, normalizeCaptionStyle, normalizeCaptions, parseSubtitles } from './utils/captions'
import { VoicePanel, AudioView } from './components/VoicePanel'
import { PlayerBar } from './components/PlayerBar'
import { Icon, IconName } from './components/Icon'
import { Splitter } from './components/Splitter'
import { ChapterCardsForm } from './components/ChapterCardsForm'
import { reportError } from './utils/crashLog'
import { useLayoutStore } from './store/useLayoutStore'
import { TierBoard } from './components/TierBoard'
import { useUiStore } from './store/useUiStore'
import { buildProfileSlide, buildTierSlide } from './utils/cards'
import { loadBuiltInSfx, renderMixedAudioWav } from './utils/sfxEngine'
import { MOTION_FX, MOTION_PRESETS, MotionFx, newImageLayer, newMotionLayer, newTextLayer, normalizeLayers, OverlayLayer } from './types/layer'
import { MAX_MUSIC_CLIPS, MusicClip, musicClipsFromProject, placeNewMusicClips } from './utils/musicClips'
import { analyzeMusic, fitMusicClip, setMusicFileSec } from './utils/musicAnalysis'
import { musicDebug, releaseMusic, tapMusicForTests } from './utils/musicPlayback'
import { BrandPanel } from './components/BrandPanel'
import { ExportPage, ExportRange } from './components/ExportPage'
import { ExportSound, soundLabel } from './utils/exportSound'
import { ExportShape, ExportPreset, ownPresets, presetFrom, rememberedSettings, MAX_OWN_PRESETS } from './utils/exportPresets'
import { useSettingsStore } from './store/useSettingsStore'
import { YOUTUBE_LUFS } from './utils/loudness'
import { collectMediaPaths, countMediaUses, replaceMediaPaths } from './utils/mediaRefs'
import { MissingFile, MissingFilesDialog } from './components/MissingFilesDialog'
import { formatBytes } from '../../shared/exportEstimate'
import { THEMES, themeOf, type ThemeName } from './utils/theme'
import { StartScreen, RecentProject } from './components/StartScreen'
import { ShortcutsDialog } from './components/ShortcutsDialog'
import { AboutDialog } from './components/AboutDialog'
import { ExportResult, RenderDialog } from './components/RenderDialog'
import { SaveTemplateButton, TemplateList } from './components/LibraryLists'
import { useLibraryStore } from './store/useLibraryStore'

type RailPanel = 'add' | 'brand' | AudioView
/** The drawers shown by VoicePanel (everything except Add and Brand) */
const isAudioPanel = (p: RailPanel | null): p is AudioView => p === 'music' || p === 'voice' || p === 'captions'
const RAIL_KEY = 'kakaslides:rail-panel'
const RAIL_TITLES: Record<RailPanel, string> = { add: 'Add', brand: 'Your brand and library', music: 'Music and sound', voice: 'Voiceover', captions: 'Captions' }

interface Notice {
  kind: 'error' | 'info' | 'warn'
  text: string
  action?: { label: string; run: () => void }
  /** Called only when the user closes this notice with ✕ */
  onDismiss?: () => void
}

/** An export copied from the editor, ready to run now or later */
interface ExportJob {
  slides: Slide[]
  fps: number
  rangeLabel: string
  options: Omit<ExportOptions, 'signal' | 'onProgress' | 'target'>
}

interface QueueItem {
  id: string
  /** File name shown in the list */
  file: string
  /** "MP4 1080p, whole" */
  detail: string
  job: ExportJob
  target: { dir: string; name: string }
  status: 'waiting' | 'running' | 'done' | 'failed'
  percent?: number
  result?: string
  error?: string
}

const AUTOSAVE_KEY = 'kakaslides:autosave:v1'
/** Where unsaved work found at launch is parked until the user restores or dismisses it. */
const RECOVERY_KEY = 'kakaslides:recovered:v1'
const IMAGE_EXT = /\.(png|jpe?g|webp|gif|avif|bmp)$/i
const VIDEO_EXT = /\.(mp4|webm|mov|m4v|mkv)$/i
const AUDIO_EXT = /\.(mp3|wav|ogg|m4a|flac)$/i
const SUBTITLE_EXT = /\.(srt|vtt)$/i

interface DocState {
  fps: number
  aspect: AspectRatio
  /** Music on the timeline (files as media:// URLs; the project file stores paths) */
  musicClips: MusicClip[]
  slides: Slide[]
  sfxEnabled: boolean
  sfxVolume: number
  bgmVolume: number
  bgmFadeOut: boolean
  beatSensitivity: number
  bpm: number
  bpmOffsetSec: number
  voicePath: string | null
  voiceVolume: number
  musicMuted: boolean
  voiceMuted: boolean
  voiceOffsetSec: number
  duckMusic: boolean
  duckAmount: number
  captions: CaptionCue[]
  captionStyle: CaptionStyle
  markers: Marker[]
  layers: OverlayLayer[]
}

const docSnapshot = (d: DocState): string => JSON.stringify(d)

/** What went wrong, for people: errors from the main process arrive wrapped ("Error invoking remote method 'x': Error: …") */
const errText = (err: unknown): string => (err instanceof Error ? err.message : String(err)).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')

export function App(): JSX.Element {
  const voiceRef = useRef<HTMLAudioElement>(null)
  usePlaybackLoop(voiceRef)

  const fps = useEditorStore((s) => s.fps)
  const aspect = useEditorStore((s) => s.aspect)
  const slides = useEditorStore((s) => s.slides)
  const musicClips = useEditorStore((s) => s.musicClips)
  const sfxEnabled = useEditorStore((s) => s.sfxEnabled)
  const sfxVolume = useEditorStore((s) => s.sfxVolume)
  const bgmVolume = useEditorStore((s) => s.bgmVolume)
  const bgmFadeOut = useEditorStore((s) => s.bgmFadeOut)
  const beatSensitivity = useEditorStore((s) => s.beatSensitivity)
  const bpm = useEditorStore((s) => s.bpm)
  const bpmOffsetSec = useEditorStore((s) => s.bpmOffsetSec)
  const voiceSrc = useEditorStore((s) => s.voiceSrc)
  const voiceVolume = useEditorStore((s) => s.voiceVolume)
  const musicMuted = useEditorStore((s) => s.musicMuted)
  const voiceMuted = useEditorStore((s) => s.voiceMuted)
  const voiceOffsetSec = useEditorStore((s) => s.voiceOffsetSec)
  const duckMusic = useEditorStore((s) => s.duckMusic)
  const duckAmount = useEditorStore((s) => s.duckAmount)
  const captions = useEditorStore((s) => s.captions)
  const markers = useEditorStore((s) => s.markers)
  const layers = useEditorStore((s) => s.layers)
  const captionStyle = useEditorStore((s) => s.captionStyle)
  const canUndo = useEditorStore((s) => s.past.length > 0)
  const canRedo = useEditorStore((s) => s.future.length > 0)
  const store = useEditorStore.getState

  const [projectPath, setProjectPath] = useState<string | null>(null)
  // True while added songs are being read (their length is needed to place them)
  const [musicBusy, setMusicBusy] = useState(false)
  const [voicePath, setVoicePath] = useState<string | null>(null)
  const [railPanel, setRailPanelState] = useState<RailPanel | null>(() => {
    try {
      const v = localStorage.getItem(RAIL_KEY)
      return v === 'add' || v === 'brand' || v === 'music' || v === 'voice' || v === 'captions' ? v : 'add'
    } catch {
      return 'add'
    }
  })
  const setRailPanel = useCallback((next: RailPanel | null | ((cur: RailPanel | null) => RailPanel | null)) => {
    setRailPanelState((cur) => {
      const v = typeof next === 'function' ? next(cur) : next
      try {
        localStorage.setItem(RAIL_KEY, v ?? 'none')
      } catch {
        /* ignore */
      }
      return v
    })
  }, [])
  const [lastAudioView, setLastAudioView] = useState<AudioView>('music')
  const tierBoardSlideId = useUiStore((s) => s.tierBoardSlideId)
  const closeTierBoard = useUiStore((s) => s.closeTierBoard)
  const [mode, setMode] = useState<'visual' | 'script'>('visual')
  const [scriptText, setScriptText] = useState('')
  const [scriptBaseline, setScriptBaseline] = useState('')
  const [scriptWarnings, setScriptWarnings] = useState<string[]>([])
  const [notice, setNotice] = useState<Notice | null>(null)
  // How far the voiceover runs past the end of the video, in seconds (measured when the Export page opens)
  const [voiceOverrunSec, setVoiceOverrunSec] = useState(0)
  const [retimeOnFps, setRetimeOnFps] = useState(true)
  const [menu, setMenu] = useState<'export' | 'templates' | 'file' | 'add' | 'project' | 'add-motion' | 'add-cards' | 'add-chapters' | 'add-templates' | null>(null)
  const toggleMenu = (m: NonNullable<typeof menu>) => setMenu((cur) => (cur === m ? null : m))
  const drawerW = useLayoutStore((s) => s.drawerW)
  const inspectorW = useLayoutStore((s) => s.inspectorW)
  const timelineH = useLayoutStore((s) => s.timelineH)
  const [winSize, setWinSize] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }))
  useEffect(() => {
    const onResize = () => setWinSize({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  const [dragOver, setDragOver] = useState(false)
  // The user's own templates, looks and brand kit (kept outside projects): read once at start
  const brandTiles = useLibraryStore((s) => (s.library.brand.useForNewSlides ? s.library.brand : null))
  const libraryProblem = useLibraryStore((s) => s.problem)
  const libraryNotice = useLibraryStore((s) => s.notice)
  useEffect(() => {
    if (libraryNotice) setNotice(libraryNotice)
  }, [libraryNotice])
  useEffect(() => {
    void useLibraryStore.getState().load()
  }, [])
  useEffect(() => {
    // Never replaces a notice that is already up (e.g. "unsaved work was found"); the Brand panel shows it too
    if (libraryProblem) setNotice((cur) => cur ?? { kind: 'warn', text: libraryProblem, onDismiss: () => useLibraryStore.getState().dismissProblem() })
  }, [libraryProblem])

  const [exportStatus, setExportStatus] = useState<ExportProgress | null>(null)
  const [exportSettings, setExportSettings] = useState<ExportSettings>(DEFAULT_EXPORT_SETTINGS)
  const [exportRange, setExportRange] = useState<ExportRange>('all')
  // The picture's shape for this export only ("project" = as the project is). Back to the project's
  // own shape when another project is opened.
  const [exportShape, setExportShape] = useState<ExportShape>('project')
  // Remembered on this computer: the last export settings, your own presets, how fast exports go
  const settingsLoaded = useSettingsStore((x) => x.loaded)
  const remembered = useSettingsStore((x) => x.values)
  const putSetting = useSettingsStore((x) => x.put)
  useEffect(() => {
    void useSettingsStore.getState().load()
  }, [])
  const appliedRemembered = useRef(false)
  useEffect(() => {
    if (!settingsLoaded || appliedRemembered.current) return
    appliedRemembered.current = true
    setExportSettings((cur) => rememberedSettings(useSettingsStore.getState().values['exportSettings'], cur))
  }, [settingsLoaded])
  useEffect(() => {
    if (!appliedRemembered.current) return
    const { format, shortSide, crf, preset, gifOptimize, encoder } = exportSettings
    const next = { format, shortSide, crf, preset, gifOptimize, encoder: encoder ?? 'auto' }
    if (JSON.stringify(useSettingsStore.getState().values['exportSettings']) !== JSON.stringify(next)) putSetting('exportSettings', next)
  }, [exportSettings, putSetting])
  const myPresets = useMemo(() => ownPresets(remembered['exportPresets']), [remembered])
  // Which sounds go into the file (for a version without the music, a voice-only version…). Back to
  // "everything" whenever a project is opened, so a quiet export is never a leftover setting.
  const [exportSound, setExportSound] = useState<ExportSound>({ voice: true, music: true, sfx: true })
  // "Even out the loudness for YouTube": remembered on this computer
  const exportLevel = remembered['exportLevel'] === true
  // The export dialog: what it is called, when it started, and how it ended (kept up until closed)
  const [exportTitle, setExportTitle] = useState('Exporting')
  const [exportStartedAt, setExportStartedAt] = useState(0)
  const [exportResult, setExportResult] = useState<ExportResult | null>(null)
  const [queueFile, setQueueFile] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  // Graphics-card encoders that work on this computer (asked once, when the Export page opens)
  const [hwEncoders, setHwEncoders] = useState<string[] | null>(null)
  // Exports waiting to run one after another; each keeps a copy of the project as it was added
  const [queue, setQueue] = useState<QueueItem[]>([])
  const queueRef = useRef<QueueItem[]>([])
  const updateQueue = useCallback((fn: (q: QueueItem[]) => QueueItem[]) => {
    queueRef.current = fn(queueRef.current)
    setQueue(queueRef.current)
  }, [])
  const [queueLabel, setQueueLabel] = useState<string | null>(null)
  /** Puts the export dialog up; from here until it is closed the editor behind it is locked */
  const beginExport = (title: string) => {
    setExportResult(null)
    setQueueFile(null)
    setExportTitle(title)
    setExportStartedAt(Date.now())
    setExportStatus({ phase: 'checking', percent: 0 })
    useEditorStore.setState({ exporting: true })
  }
  const stageRef = useRef<HTMLDivElement>(null)
  const [fullscreen, setFullscreen] = useState(false)

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen()
    else void stageRef.current?.requestFullscreen().catch(() => {})
  }, [])
  // Decode the built-in sound effects in the background so the first play has them
  useEffect(() => {
    void loadBuiltInSfx()
  }, [])
  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement))
    document.addEventListener('fullscreenchange', onChange)
    return () => document.removeEventListener('fullscreenchange', onChange)
  }, [])

  const projectDir = useMemo(() => dirname(projectPath), [projectPath])

  /* ---------- dirty tracking ---------- */
  const doc: DocState = useMemo(
    () => ({
      fps,
      aspect,
      musicClips,
      slides,
      sfxEnabled,
      sfxVolume,
      bgmVolume,
      bgmFadeOut,
      beatSensitivity,
      bpm,
      bpmOffsetSec,
      voicePath,
      voiceVolume,
      musicMuted,
      voiceMuted,
      voiceOffsetSec,
      duckMusic,
      duckAmount,
      captions,
      captionStyle,
      markers,
      layers
    }),
    [fps, aspect, musicClips, slides, sfxEnabled, sfxVolume, bgmVolume, bgmFadeOut, beatSensitivity, bpm, bpmOffsetSec, voicePath, voiceVolume, musicMuted, voiceMuted, voiceOffsetSec, duckMusic, duckAmount, captions, captionStyle, markers, layers]
  )
  const snapshot = useMemo(() => docSnapshot(doc), [doc])
  const [savedSnapshot, setSavedSnapshot] = useState(snapshot)
  // Unapplied edits in Script mode count as unsaved work too
  const scriptDirty = mode === 'script' && scriptText !== scriptBaseline
  const dirty = snapshot !== savedSnapshot || scriptDirty

  useEffect(() => {
    window.appApi?.setDirty(dirty)
  }, [dirty])

  useEffect(() => {
    document.title = `${dirty ? '• ' : ''}${projectPath ? basename(projectPath) : 'Untitled'} — Kakaslides Editor`
  }, [dirty, projectPath])

  /* ---------- crash-safe autosave ---------- */
  const applyDoc = useCallback((d: DocState, opts: { resetHistory: boolean; voiceUrl?: string | null }) => {
    useEditorStore.setState({
      voiceSrc: opts.voiceUrl ?? (d.voicePath ? pathToMediaUrl(d.voicePath) : null),
      voiceVolume: d.voiceVolume,
      musicMuted: d.musicMuted,
      voiceMuted: d.voiceMuted,
      voiceOffsetSec: d.voiceOffsetSec,
      duckMusic: d.duckMusic,
      duckAmount: d.duckAmount,
      captionStyle: d.captionStyle,
      fps: d.fps,
      aspect: d.aspect,
      sfxEnabled: d.sfxEnabled,
      sfxVolume: d.sfxVolume,
      bgmVolume: d.bgmVolume,
      bgmFadeOut: d.bgmFadeOut,
      beatSensitivity: d.beatSensitivity,
      bpm: d.bpm,
      bpmOffsetSec: d.bpmOffsetSec,
      isPlaying: false
    })
    releaseMusic()
    store().setMusicClips(d.musicClips, { resetHistory: true })
    store().setSlides(d.slides, { resetHistory: opts.resetHistory })
    store().setCaptions(d.captions, { resetHistory: true })
    store().setMarkers(d.markers, { resetHistory: true })
    store().setLayers(d.layers, { resetHistory: true })
    if (opts.resetHistory) useEditorStore.setState({ past: [], future: [] })
    setVoicePath(d.voicePath)
    // Another project: its exports start with every sound in
    if (opts.resetHistory) {
      setExportSound({ voice: true, music: true, sfx: true })
      setExportShape('project')
    }
  }, [store])

  useEffect(() => {
    // Offer to bring back an unsaved session (crash, closed without saving). The backup is moved
    // to its own key first, so the normal autosave cleanup can't delete it before the user decides.
    try {
      const fresh = localStorage.getItem(AUTOSAVE_KEY)
      if (fresh) {
        localStorage.setItem(RECOVERY_KEY, fresh)
        localStorage.removeItem(AUTOSAVE_KEY)
      }
      const raw = localStorage.getItem(RECOVERY_KEY)
      if (!raw) return
      const saved = JSON.parse(raw) as { doc: DocState; projectPath: string | null; savedAt: number }
      const restoredSlides = normalizeSlides(saved?.doc?.slides)
      if (!restoredSlides.length) {
        localStorage.removeItem(RECOVERY_KEY)
        return
      }
      const when = new Date(saved.savedAt).toLocaleString()
      setNotice({
        kind: 'info',
        text: `Unsaved work from ${when} was found${saved.projectPath ? ` (${basename(saved.projectPath)})` : ''}.`,
        action: {
          label: 'Restore it',
          run: () => {
            const d = sanitizeDoc({ ...saved.doc, slides: restoredSlides })
            applyDoc(d, { resetHistory: true })
            setProjectPath(saved.projectPath ?? null)
            setSavedSnapshot('') // restored work is unsaved by definition
            setMode('visual')
            localStorage.removeItem(RECOVERY_KEY)
            setNotice({ kind: 'info', text: 'Session restored. Save it with Ctrl/Cmd+S.' })
          }
        },
        onDismiss: () => localStorage.removeItem(RECOVERY_KEY)
      })
    } catch {
      /* corrupt autosave: ignore */
    }
  }, [])

  useEffect(() => {
    const id = window.setTimeout(() => {
      try {
        if (dirty) localStorage.setItem(AUTOSAVE_KEY, JSON.stringify({ doc, projectPath, savedAt: Date.now() }))
        else localStorage.removeItem(AUTOSAVE_KEY)
      } catch {
        /* storage full / unavailable */
      }
    }, 1500)
    return () => window.clearTimeout(id)
  }, [doc, dirty, projectPath])

  /* ---------- close menus on outside click / Escape ---------- */
  useEffect(() => {
    if (!menu) return
    const onDown = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest('[data-menu]')) setMenu(null)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenu(null)
    }
    window.addEventListener('mousedown', onDown)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('mousedown', onDown)
      window.removeEventListener('keydown', onKey)
    }
  }, [menu])

  /* ---------- file actions ---------- */
  /** The document as it is right now in the store (not as of the last render). */
  const readDoc = useCallback((): DocState => {
    const st = store()
    return {
      fps: st.fps,
      aspect: st.aspect,
      musicClips: st.musicClips,
      slides: st.slides,
      sfxEnabled: st.sfxEnabled,
      sfxVolume: st.sfxVolume,
      bgmVolume: st.bgmVolume,
      bgmFadeOut: st.bgmFadeOut,
      beatSensitivity: st.beatSensitivity,
      bpm: st.bpm,
      bpmOffsetSec: st.bpmOffsetSec,
      voicePath,
      voiceVolume: st.voiceVolume,
      musicMuted: st.musicMuted,
      voiceMuted: st.voiceMuted,
      voiceOffsetSec: st.voiceOffsetSec,
      duckMusic: st.duckMusic,
      duckAmount: st.duckAmount,
      captions: st.captions,
      captionStyle: st.captionStyle,
      markers: st.markers,
      layers: st.layers
    }
  }, [voicePath, store])

  /**
   * Applies pending Script-mode edits to the timeline before anything reads it (save, export).
   * Returns false if the script has no slides, in which case the caller should stop.
   */
  const commitScript = (): boolean => {
    if (!scriptDirty) return true
    return applyScript() !== 'empty'
  }

  /** Resolves to whether the project is now on disk; when it is not, the reason is already on screen */
  const save = async (saveAs: boolean, quiet = false): Promise<boolean> => {
    if (!commitScript()) {
      setNotice({ kind: 'error', text: 'The script has a problem (see the warnings). Fix it, then save again.' })
      return false
    }
    try {
      const d = readDoc()
      const saved = await window.projectApi.saveProject({ version: 3, ...d }, saveAs ? null : projectPath)
      if (!saved) return false
      setProjectPath(saved)
      setSavedSnapshot(docSnapshot(d))
      if (!quiet) setNotice({ kind: 'info', text: `Saved ${basename(saved)}` })
      return true
    } catch (err) {
      setNotice({ kind: 'error', text: `Save failed: ${errText(err)}` })
      return false
    }
  }
  const handleSave = () => void save(false)
  const handleSaveAs = () => void save(true)

  // True once a project has been opened (the start screen then stays out of the way)
  const openedSomething = useRef(false)
  const openProject = useCallback(
    async (filePath?: string) => {
      if (dirty && !window.confirm('Discard unsaved changes and open another project?')) return
      try {
        const loaded = await window.projectApi.loadProject(filePath)
        if (!loaded) return

        const loadedSlides = normalizeSlides(loaded.data.slides)
        if (loadedSlides.length === 0) {
          setNotice({ kind: 'error', text: 'That project contains no valid slides.' })
          return
        }
        // A project from before music clips arrives with its one music file in audioMediaUrl
        const d = sanitizeDoc({ ...(loaded.data as Partial<DocState>), slides: loadedSlides }, loaded.audioMediaUrl)
        applyDoc(d, { resetHistory: true, voiceUrl: loaded.voiceMediaUrl })
        setProjectPath(loaded.filePath)
        openedSomething.current = true
        setDialog((cur) => (cur === 'start' ? null : cur))
        setMode('visual')
        // Snapshot must be computed from what we just applied, not from stale render state
        setSavedSnapshot(docSnapshot(d))

        if (loaded.missingFiles.length > 0) {
          const names = loaded.missingFiles.map(basename)
          setNotice({
            kind: 'warn',
            text: `Missing file${names.length > 1 ? 's' : ''}: ${names.slice(0, 4).join(', ')}${names.length > 4 ? ` and ${names.length - 4} more` : ''}. Their slides and sounds come out empty until they are found.`,
            action: { label: 'Find them…', run: () => void openMissingRef.current() }
          })
        } else setNotice(null)
      } catch (err) {
        setNotice({ kind: 'error', text: `Open failed: ${errText(err)}` })
      }
    },
    [dirty, applyDoc]
  )
  const handleLoad = useCallback(() => void openProject(), [openProject])

  /* ---------- the project's files on disk: missing ones, and collecting them ---------- */
  // Dialogs in front of the editor (one at a time)
  const [dialog, setDialog] = useState<null | 'missing' | 'start' | 'shortcuts' | 'about'>(null)
  const [missing, setMissing] = useState<MissingFile[]>([])
  const findMissing = async (): Promise<MissingFile[]> => {
    const st = store()
    const uses = countMediaUses({ slides: st.slides, layers: st.layers, musicClips: st.musicClips })
    const paths = [...uses.keys(), ...(voicePath && !uses.has(voicePath) ? [voicePath] : [])]
    if (!paths.length) return []
    const there = (await window.appApi.checkMedia?.(paths)) ?? {}
    return paths.filter((p) => there[p] === false).map((p) => ({ path: p, uses: uses.get(p) ?? 1, role: p === voicePath && !uses.has(p) ? 'voiceover' : undefined }))
  }
  const openMissing = async () => {
    setMenu(null)
    setMissing(await findMissing())
    setNotice(null)
    setDialog('missing')
  }
  const openMissingRef = useRef(openMissing)
  openMissingRef.current = openMissing
  /** Swaps files for others everywhere the project uses them (old path → new path) */
  const relink = (moves: Record<string, string>) => {
    const st = store()
    const data = { slides: st.slides, layers: st.layers, musicClips: st.musicClips }
    const next = replaceMediaPaths(data, moves)
    if (next.slides !== data.slides) st.setSlides(next.slides)
    if (next.layers !== data.layers) st.setLayers(next.layers)
    if (next.musicClips !== data.musicClips) st.setMusicClips(next.musicClips)
    if (voicePath && moves[voicePath]) {
      setVoicePath(moves[voicePath])
      st.setVoiceSrc(pathToMediaUrl(moves[voicePath]))
    }
    setMissing((cur) => cur.filter((m) => !moves[m.path]))
  }
  // "Collect files": copy everything the project uses into a folder next to it, then save
  const [collected, setCollected] = useState<string | null>(null)
  const handleCollect = async () => {
    setMenu(null)
    if (!projectPath) {
      setNotice({ kind: 'warn', text: 'Save the project first: its files are collected into a “media” folder next to it.' })
      return
    }
    const st = store()
    const paths = [...collectMediaPaths({ slides: st.slides, layers: st.layers, musicClips: st.musicClips }), ...(voicePath ? [voicePath] : [])]
    setNotice({ kind: 'info', text: 'Copying the project’s files…' })
    try {
      const res = await window.appApi.collectProject!(projectPath, paths)
      const n = Object.keys(res.moved).length
      const lost = res.missing.length ? ` ${res.missing.length} could not be copied because ${res.missing.length === 1 ? 'it is' : 'they are'} missing (File → Find missing files).` : ''
      if (!n) {
        setNotice({ kind: res.missing.length ? 'warn' : 'info', text: `Every file this project uses is already in its folder.${lost}` })
        return
      }
      relink(res.moved)
      // Saved once the new paths have landed (see the effect below)
      setCollected(`${n} file${n === 1 ? '' : 's'}${res.bytes ? ` (${formatBytes(res.bytes)})` : ''} now in ${res.dir}. The project uses those copies and was saved; the originals were left where they are.${lost}`)
    } catch (err) {
      setNotice({ kind: 'error', text: `Could not collect the files: ${errText(err)}` })
    }
  }
  useEffect(() => {
    if (!collected) return
    setCollected(null)
    // Only say it was saved when it was: a failed save has put its own reason on screen
    void save(false, true).then((ok) => ok && setNotice({ kind: 'info', text: collected }))
  }, [collected])

  // Projects opened from outside (command line, "Open with", a second launch)
  const openProjectRef = useRef(openProject)
  openProjectRef.current = openProject
  useEffect(() => window.projectApi.onOpenRequest((p) => void openProjectRef.current(p)), [])

  const handleNew = useCallback((): boolean => {
    if (dirty && !window.confirm('Discard unsaved changes and start a new project?')) return false
    const fresh: Slide[] = [{ id: crypto.randomUUID(), preset: 'black', durationFrames: 30, text: 'New Slide' }]
    const d: DocState = {
      fps: store().fps,
      aspect: store().aspect,
      musicClips: [],
      slides: fresh,
      sfxEnabled: true,
      sfxVolume: 0.7,
      bgmVolume: 0.9,
      bgmFadeOut: true,
      beatSensitivity: 0.5,
      bpm: 0,
      bpmOffsetSec: 0,
      voicePath: null,
      voiceVolume: 1,
      musicMuted: false,
      voiceMuted: false,
      voiceOffsetSec: 0,
      duckMusic: true,
      duckAmount: 0.3,
      captions: [],
      captionStyle: store().captionStyle,
      markers: [],
      layers: []
    }
    applyDoc(d, { resetHistory: true })
    setProjectPath(null)
    setSavedSnapshot(docSnapshot(d))
    setMode('visual')
    setNotice(null)
    return true
  }, [dirty, applyDoc, store])

  /* ---------- start screen, recent projects, earlier versions, interface size, updates ---------- */
  const [recent, setRecent] = useState<RecentProject[] | null>(null)
  const [startAtLaunch, setStartAtLaunch] = useState(false)
  const refreshRecent = () =>
    void window.projectApi
      .recent?.()
      .then(setRecent)
      .catch(() => setRecent([]))
  // The shortcut list and About, opened from the start screen, go back to it when closed
  const backToStart = useRef(false)
  const closeSmallDialog = () => {
    setDialog(backToStart.current ? 'start' : null)
    backToStart.current = false
  }
  const openStart = (atLaunch: boolean) => {
    setMenu(null)
    setStartAtLaunch(atLaunch)
    refreshRecent()
    setDialog('start')
  }
  // At launch, unless it was switched off, a project is being opened, or unsaved work was found
  const launchChecked = useRef(false)
  useEffect(() => {
    if (!settingsLoaded || launchChecked.current) return
    launchChecked.current = true
    const v = useSettingsStore.getState().values
    const scale = Number(v['uiScale'])
    if (scale >= 0.8 && scale <= 1.6 && scale !== 1) window.appApi.setZoom?.(scale)
    // Already on screen since before the first paint (see the preload script); this only matters if the two ever disagree
    if (themeOf(v['theme']) !== themeOf(document.documentElement.dataset.theme)) window.appApi.setTheme?.(themeOf(v['theme']))
    if (v['showStart'] !== false && !openedSomething.current && !localStorage.getItem(RECOVERY_KEY)) openStart(true)
    // A newer version? Asked at most once a day, and only when this build has an address to ask
    void (async () => {
      const info = await window.appApi.info?.()
      const last = Number(v['updateCheckedAt']) || 0
      if (!info?.updates || Date.now() - last < 20 * 3600 * 1000) return
      const u = await window.appApi.checkUpdate?.()
      putSetting('updateCheckedAt', Date.now())
      if (!u?.newer || !u.latest || useSettingsStore.getState().values['updateSeen'] === u.latest) return
      setUpdateOffer({ latest: u.latest, current: u.current, notes: u.notes, url: u.url })
    })().catch(() => {})
  }, [settingsLoaded])
  // Said once the start screen is out of the way (and not over another message)
  const [updateOffer, setUpdateOffer] = useState<{ latest: string; current: string; notes?: string; url?: string } | null>(null)
  useEffect(() => {
    if (!updateOffer || dialog !== null || notice) return
    const u = updateOffer
    setUpdateOffer(null)
    setNotice({
      kind: 'info',
      text: `Version ${u.latest} of Kakaslides Editor is out (this is ${u.current}).${u.notes ? ` ${u.notes}` : ''}`,
      action: u.url ? { label: 'Open the download page', run: () => window.appApi.openExternal?.(u.url as string) } : undefined,
      onDismiss: () => putSetting('updateSeen', u.latest)
    })
  }, [updateOffer, dialog, notice, putSetting])
  const uiScale = (() => {
    const v = Number(remembered['uiScale'])
    return v >= 0.8 && v <= 1.6 ? v : 1
  })()
  const setUiScale = (v: number) => {
    window.appApi.setZoom?.(v)
    putSetting('uiScale', v === 1 ? null : v)
  }
  const theme = themeOf(remembered['theme'])
  const setTheme = (name: ThemeName) => {
    // Colours first, then the setting: whatever redraws because the setting changed reads the new colours
    window.appApi.setTheme?.(name)
    putSetting('theme', name === 'dark' ? null : name)
  }
  const startFromTemplate = (id: string) => {
    if (!handleNew()) return
    const built = buildTemplate(id, store().fps)
    if (built.length) {
      store().setSlides(built, { resetHistory: true })
      store().selectSlide(built[0].id)
      store().setCurrentFrame(0)
    }
    setDialog(null)
  }
  /** "Open an earlier version": one of the copies kept before each save, in place of the project */
  const handleOpenBackup = async () => {
    setMenu(null)
    if (!projectPath) {
      setNotice({ kind: 'warn', text: 'Earlier versions are kept for saved projects: each time you save over the project, the version before is put aside.' })
      return
    }
    try {
      const loaded = await window.projectApi.loadBackup?.(projectPath)
      if (!loaded) return
      if ('none' in loaded) {
        setNotice({ kind: 'info', text: 'No earlier versions of this project yet. One is put aside each time you save over the project (at most one every five minutes; the newest twenty are kept).' })
        return
      }
      if (dirty && !window.confirm('Discard unsaved changes and open the earlier version?')) return
      const loadedSlides = normalizeSlides(loaded.data.slides)
      if (!loadedSlides.length) throw new Error('That version contains no valid slides.')
      const d = sanitizeDoc({ ...(loaded.data as Partial<DocState>), slides: loadedSlides }, loaded.audioMediaUrl)
      applyDoc(d, { resetHistory: true, voiceUrl: loaded.voiceMediaUrl })
      setSavedSnapshot('') // not what is on disk: Save writes it over the project
      setMode('visual')
      setNotice({
        kind: 'info',
        text: `This is the version saved ${loaded.backupName}. Save to keep it (today’s version is put aside first), or open the project again to go back.`
      })
    } catch (err) {
      setNotice({ kind: 'error', text: `Could not open the earlier version: ${errText(err)}` })
    }
  }

  /** "Each slide as its own file": a clip (or a PNG) per slide, into a folder */
  const handleExportEach = async (png: boolean) => {
    if (exportStatus) return
    setMenu(null)
    if (!commitScript()) {
      setNotice({ kind: 'error', text: 'The script has a problem (see the warnings). Fix it, then export again.' })
      return
    }
    const slides = store().slides
    if (!slides.length) return
    const dir = await window.videoApi.pickExportFolder()
    if (!dir) return
    setNotice(null)
    store().setIsPlaying(false)
    const controller = new AbortController()
    abortRef.current = controller
    beginExport(png ? `Saving ${slides.length} PNG file${slides.length === 1 ? '' : 's'}` : `Exporting ${slides.length} ${FORMAT_INFO[exportSettings.format].label} file${slides.length === 1 ? '' : 's'}`)
    try {
      const written = await exportEachSlide(slides, fps, dir, {
        png,
        settings: exportSettings,
        aspect: exportShape === 'project' ? aspect : exportShape,
        audio: {
          sfxEnabled: sfxEnabled && exportSound.sfx,
          sfxVolume,
          bgmVolume,
          // The clips as they really play (never past the end of their files)
          musicClips: exportSound.music && !musicMuted ? store().musicClips.map((c) => fitMusicClip(c, fps)) : [],
          bgmFadeOut,
          voice: voiceSrc && exportSound.voice && !voiceMuted ? { src: voiceSrc, volume: voiceVolume, offsetSec: voiceOffsetSec, duck: duckMusic, duckAmount } : null
        },
        captions: captions.length ? { cues: captions, style: captionStyle, offsetSec: voiceOffsetSec } : undefined,
        layers: layers.length ? layers : undefined,
        signal: controller.signal,
        onProgress: (p) => {
          const inner = p.inner?.phase === 'rendering' ? p.inner.percent / 100 : 0
          setExportStatus({
            phase: 'rendering',
            percent: Math.round(((p.index + inner) / p.count) * 100),
            detail: `slide ${p.index + 1} of ${p.count}`
          })
        }
      })
      setExportResult({
        kind: 'done',
        text: `Saved ${written.length} ${png ? 'PNG' : FORMAT_INFO[exportSettings.format].label} file${written.length === 1 ? '' : 's'} to ${dir}`,
        path: dir
      })
    } catch (err) {
      if (err instanceof ExportCancelledError) setNotice({ kind: 'info', text: 'Export cancelled. Files already written were kept.' })
      else {
        console.error('Export failed:', err)
        reportError('export-failed', err)
        setExportResult({ kind: 'failed', text: `Export failed: ${errText(err)}` })
      }
    } finally {
      abortRef.current = null
      setExportStatus(null)
      useEditorStore.setState({ exporting: false })
    }
  }

  /** Everything an export needs, copied from the editor now (so later edits don't change it) */
  const snapshotJob = (): ExportJob | null => {
    if (!commitScript()) {
      // Back to the editor, where the message and the script's warnings can be seen
      setMenu(null)
      setNotice({ kind: 'error', text: 'The script has a problem (see the warnings). Fix it, then export again.' })
      return null
    }
    const slides = store().slides
    if (slides.length === 0) return null
    let range: { from: number; to: number } | undefined
    const { currentFrame, selectedSlideId, selectedIds } = store()
    // "Selected slides": from the first selected slide to the last one (one slide, or a stretch picked
    // with Shift/Ctrl-click)
    const picked = (selectedIds.length ? selectedIds : selectedSlideId ? [selectedSlideId] : []).map((id) => slides.findIndex((s) => s.id === id)).filter((i) => i !== -1)
    const selIndex = picked.length ? Math.min(...picked) : -1
    const selLast = picked.length ? Math.max(...picked) : -1
    if (exportRange === 'selected' && selIndex !== -1) {
      const from = getSlideStartFrame(slides, selIndex)
      range = { from, to: getSlideStartFrame(slides, selLast) + slides[selLast].durationFrames }
    } else if (exportRange === 'from-playhead') {
      // To the end of the video; a playhead parked on the thumbnail slide exports just that
      const end = videoEndFrame(slides)
      range = { from: currentFrame, to: currentFrame < end ? end : Number.MAX_SAFE_INTEGER }
    }
    const base = projectPath ? basename(projectPath).replace(/\.kaka\.json$|\.json$/i, '') : 'kakaslides-export'
    return structuredClone({
      slides,
      fps,
      rangeLabel: range ? (exportRange === 'selected' ? (selLast > selIndex ? `slides ${selIndex + 1} to ${selLast + 1}` : `slide ${selIndex + 1}`) : 'from playhead') : 'whole',
      options: {
        settings: exportSettings,
        aspect: exportShape === 'project' ? aspect : exportShape,
        audio: {
          sfxEnabled: sfxEnabled && exportSound.sfx,
          sfxVolume,
          bgmVolume,
          // The clips as they really play (never past the end of their files)
          musicClips: exportSound.music && !musicMuted ? store().musicClips.map((c) => fitMusicClip(c, fps)) : [],
          bgmFadeOut,
          voice: voiceSrc && exportSound.voice && !voiceMuted ? { src: voiceSrc, volume: voiceVolume, offsetSec: voiceOffsetSec, duck: duckMusic, duckAmount } : null,
          targetLufs: exportLevel ? YOUTUBE_LUFS : undefined
        },
        captions: captions.length ? { cues: captions, style: captionStyle, offsetSec: voiceOffsetSec } : undefined,
        layers: layers.length ? layers : undefined,
        suggestedName: base,
        range
      }
    })
  }

  const handleExportMp4 = async () => {
    if (exportStatus) return
    if (exportRange === 'each') return handleExportEach(false)
    setMenu(null)
    const job = snapshotJob()
    if (!job) return
    setNotice(null)
    store().setIsPlaying(false)

    const controller = new AbortController()
    abortRef.current = controller
    beginExport(`Exporting ${FORMAT_INFO[job.options.settings.format].label}`)

    let renderT0 = 0
    try {
      const out = await exportTimelineToMp4(job.slides, job.fps, {
        ...job.options,
        signal: controller.signal,
        onProgress: (p) => {
          if (p.phase === 'rendering' && !renderT0) renderT0 = performance.now()
          setExportStatus(p)
        }
      })
      if (out) setExportResult({ kind: 'done', text: `Exported to ${out}`, path: out })
      // How fast this computer exports this kind of file, for the time estimate on the Export page
      const sec = renderT0 ? (performance.now() - renderT0) / 1000 : 0
      if (out && sec > 1.5) {
        const st = job.options.settings
        const size = frameSize(job.options.aspect, st.shortSide)
        const r = job.options.range
        const frames = r ? Math.min(r.to, getTotalFrames(job.slides)) - r.from : videoEndFrame(job.slides)
        const speeds = { ...((useSettingsStore.getState().values['exportSpeed'] as Record<string, number>) ?? {}) }
        speeds[`${st.format}:${st.format === 'mp4' ? (st.encoder ?? 'auto') : 'x'}`] = Math.round((size.width * size.height * Math.max(1, frames)) / sec)
        putSetting('exportSpeed', speeds)
      }
    } catch (err) {
      if (err instanceof ExportCancelledError) setNotice({ kind: 'info', text: 'Export cancelled.' })
      else {
        console.error('Export failed:', err)
        reportError('export-failed', err)
        setExportResult({ kind: 'failed', text: `Export failed: ${errText(err)}` })
      }
    } finally {
      abortRef.current = null
      setExportStatus(null)
      useEditorStore.setState({ exporting: false })
      setHwEncoders(null) // a graphics-card encoder that failed is no longer offered
    }
  }

  // What the project has to leave out in the first place
  const exportHas = { voice: Boolean(voiceSrc), music: musicClips.length > 0, sfx: sfxEnabled && slides.some((x) => Boolean(x.sfx) && x.sfx !== 'none') }

  /** "Add to queue": ask where the file goes now, export it later with Run queue */
  const handleAddToQueue = async () => {
    if (exportRange === 'each') return
    const job = snapshotJob()
    if (!job) return
    const target = await window.videoApi.pickExportFile(job.options.settings.format, job.options.suggestedName)
    if (!target) return
    const st = job.options.settings
    const size = EXPORT_SIZES.find((x) => x.shortSide === st.shortSide)?.label ?? `${st.shortSide}p`
    updateQueue((q) => [
      ...q,
      {
        id: `q${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
        file: `${target.name}.${FORMAT_INFO[st.format].label.toLowerCase()}`,
        detail: [`${FORMAT_INFO[st.format].label} ${size}`, job.rangeLabel, st.format === 'gif' ? '' : soundLabel({ ...exportSound, music: exportSound.music && !musicMuted, voice: exportSound.voice && !voiceMuted }, exportHas)].filter(Boolean).join(', '),
        job,
        target,
        status: 'waiting'
      }
    ])
  }

  /** Runs the waiting exports one after another, behind the same export dialog as a single export */
  const runQueue = async () => {
    if (exportStatus) return
    const waiting = queueRef.current.filter((q) => q.status === 'waiting')
    if (!waiting.length) return
    setMenu(null)
    setNotice(null)
    store().setIsPlaying(false)
    const controller = new AbortController()
    abortRef.current = controller
    beginExport('Exporting the queue')
    const total = waiting.length
    let n = 0
    let ok = 0
    const failed: string[] = []
    let cancelled = false
    let lastFile: string | undefined
    try {
      for (;;) {
        const item = queueRef.current.find((q) => q.status === 'waiting')
        if (!item) break
        n++
        setQueueLabel(`${n} of ${Math.max(total, n)}`)
        setQueueFile(item.file)
        updateQueue((q) => q.map((x) => (x.id === item.id ? { ...x, status: 'running', percent: 0 } : x)))
        let lastPct = -1
        try {
          const out = await exportTimelineToMp4(item.job.slides, item.job.fps, {
            ...item.job.options,
            target: item.target,
            signal: controller.signal,
            onProgress: (p) => {
              setExportStatus(p)
              const pct = p.phase === 'rendering' ? p.percent : 0
              if (pct !== lastPct) {
                lastPct = pct
                updateQueue((q) => q.map((x) => (x.id === item.id ? { ...x, percent: pct } : x)))
              }
            }
          })
          ok++
          if (out) lastFile = out
          updateQueue((q) => q.map((x) => (x.id === item.id ? { ...x, status: 'done', result: out ?? undefined } : x)))
        } catch (err) {
          if (err instanceof ExportCancelledError) {
            cancelled = true
            updateQueue((q) => q.map((x) => (x.id === item.id ? { ...x, status: 'waiting', percent: undefined } : x)))
            break
          }
          console.error('Queued export failed:', err)
          reportError('export-failed', err)
          failed.push(item.file)
          updateQueue((q) => q.map((x) => (x.id === item.id ? { ...x, status: 'failed', error: errText(err) } : x)))
        }
      }
    } finally {
      abortRef.current = null
      setExportStatus(null)
      setQueueLabel(null)
      useEditorStore.setState({ exporting: false })
      setHwEncoders(null)
    }
    const parts = [`${ok} queued export${ok === 1 ? '' : 's'} finished`]
    if (failed.length) parts.push(`${failed.length} failed (${failed.join(', ')}); open Export to see why`)
    if (cancelled) parts.push('the rest are still waiting in the queue')
    const text = `${parts.join(', ')}.`
    // Cancelled before anything finished: nothing to report but the cancellation itself
    if (cancelled && !ok && !failed.length) setNotice({ kind: 'info', text: 'Export cancelled. The queue is still waiting.' })
    else setExportResult({ kind: failed.length ? 'failed' : 'done', text, path: ok === 1 && !failed.length ? lastFile : undefined })
  }

  // The editor behind the Export page and the export dialog takes no clicks, focus or shortcuts
  const exportLocked = exportStatus !== null || exportResult !== null
  const appRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = appRef.current
    if (!el) return
    el.inert = exportLocked || menu === 'export' || dialog !== null
    return () => {
      el.inert = false
    }
  }, [exportLocked, menu, dialog])
  const lastPhase = useRef<string | null>(null)
  useEffect(() => {
    const phase = exportStatus?.phase ?? null
    if (lastPhase.current === 'checking' && phase && phase !== 'checking') setExportStartedAt(Date.now())
    lastPhase.current = phase
  }, [exportStatus?.phase])
  // Opening the Export page puts away the result of the export before it
  useEffect(() => {
    if (menu === 'export') setExportResult(null)
  }, [menu])
  // Progress on the taskbar button, so an export can be watched from another program
  const exportActive = exportStatus !== null
  const exportFraction = exportStatus?.phase === 'rendering' ? exportStatus.percent / 100 : null
  const wasExporting = useRef(false)
  useEffect(() => {
    if (exportActive) window.appApi.setExportState?.({ active: true, fraction: exportFraction })
    else if (wasExporting.current) window.appApi.setExportState?.({ active: false, ended: true })
    wasExporting.current = exportActive
  }, [exportActive, exportFraction])

  useEffect(() => {
    if (menu !== 'export') return
    const dur = voiceSrc ? voiceRef.current?.duration : undefined
    const st = useEditorStore.getState()
    setVoiceOverrunSec(dur && Number.isFinite(dur) ? Math.max(0, dur + st.voiceOffsetSec - videoEndFrame(st.slides) / st.fps) : 0)
  }, [menu, voiceSrc, slides, voiceOffsetSec])

  useEffect(() => {
    if (menu === 'export' && hwEncoders === null) {
      window.videoApi
        .hardwareEncoders()
        .then(setHwEncoders)
        .catch(() => setHwEncoders([]))
    }
  }, [menu, hwEncoders])

  useShortcuts({
    onSave: handleSave,
    onSaveAs: handleSaveAs,
    onOpen: handleLoad,
    onNew: handleNew,
    onExport: () => setMenu('export'),
    onFullscreen: toggleFullscreen,
    onShortcuts: () => {
      setMenu(null)
      setDialog('shortcuts')
    }
  })

  /**
   * Adds songs as music clips, one after another: from the playhead when that is past all the music
   * already on the timeline, otherwise right after the last clip. Each file is read first (its length
   * is needed), so a file that is not audio is reported here instead of failing at export.
   */
  const addMusicFiles = async (files: { filePath: string; mediaUrl: string }[]) => {
    if (!files.length) return
    if (musicBusy) {
      setNotice({ kind: 'warn', text: 'Still reading the songs you added a moment ago. Add these again when they have appeared on the timeline.' })
      return
    }
    setMusicBusy(true)
    try {
      const ok: { src: string; fileSec: number }[] = []
      const bad: string[] = []
      for (const f of files) {
        try {
          const a = await analyzeMusic(f.mediaUrl, store().fps)
          if (!(a.durationSec > 0)) throw new Error('empty')
          ok.push({ src: f.mediaUrl, fileSec: a.durationSec })
        } catch {
          bad.push(basename(f.filePath))
        }
      }
      const st = store()
      const room = MAX_MUSIC_CLIPS - st.musicClips.length
      const added = ok.slice(0, Math.max(0, room))
      let at = 0
      if (added.length) {
        const existing = st.musicClips.map((c) => fitMusicClip(c, st.fps))
        const clips = placeNewMusicClips(existing, added, st.currentFrame, st.fps)
        at = clips[0].start
        st.addMusicClips(clips)
        setRailPanel('music')
        setLastAudioView('music')
      }
      const parts: string[] = []
      if (added.length) {
        const m = Math.floor(at / st.fps / 60)
        const sec = Math.floor(at / st.fps - m * 60)
        parts.push(`Added ${added.length === 1 ? basename(mediaUrlToPath(added[0].src) ?? 'the song') : `${added.length} songs`} to the timeline at ${m}:${String(sec).padStart(2, '0')}. Drag a clip to move it, or its edges to trim it.`)
      }
      if (ok.length > added.length) parts.push(`A project can hold ${MAX_MUSIC_CLIPS} music clips; ${ok.length - added.length} more could not be added. Delete some clips first.`)
      if (bad.length)
        parts.push(`Could not read ${bad.join(', ')}. ${bad.length === 1 ? 'The file' : 'These files'} may be damaged or not audio; converting to MP3 or WAV usually fixes it.`)
      if (parts.length) setNotice({ kind: bad.length || ok.length > added.length ? (added.length ? 'warn' : 'error') : 'info', text: parts.join(' ') })
    } finally {
      setMusicBusy(false)
    }
  }

  const handlePickAudio = async () => {
    try {
      await addMusicFiles(await window.projectApi.pickAudios())
    } catch (err) {
      setNotice({ kind: 'error', text: `Could not add the music: ${errText(err)}` })
    }
  }

  const handleSlideshow = async () => {
    const picked = await window.projectApi.pickImages()
    if (!picked.length) return
    store().insertSlides(buildSlideshow(picked.map((p) => p.mediaUrl), fps))
    setNotice({ kind: 'info', text: `Added ${picked.length} slide${picked.length > 1 ? 's' : ''}.` })
  }

  const handleTemplate = (id: string) => {
    setMenu(null)
    const built = buildTemplate(id, fps)
    store().insertSlides(built, (firstFrame) => buildTemplateLayers(id, built, firstFrame))
  }

  /* ---------- drag & drop from the OS ---------- */
  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault()
    setDragOver(false)
    const files = Array.from(e.dataTransfer.files)
    if (!files.length) return
    const paths = files.map((f) => window.projectApi.pathForFile(f)).filter(Boolean)
    const project = paths.find((p) => /\.json$/i.test(p))
    if (project) {
      await openProject(project)
      return
    }
    const media = paths.filter((p) => IMAGE_EXT.test(p) || VIDEO_EXT.test(p)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    const subtitle = paths.find((p) => SUBTITLE_EXT.test(p))
    if (subtitle) {
      const file = files[paths.indexOf(subtitle)]
      const cues = parseSubtitles(await file.text())
      if (cues.length) {
        store().setCaptions(cues)
        setRailPanel('captions')
        setLastAudioView('captions')
        setNotice({ kind: 'info', text: `Imported ${cues.length} captions from ${basename(subtitle)}.` })
      } else setNotice({ kind: 'warn', text: `No captions found in ${basename(subtitle)}.` })
    }
    // Every dropped audio file becomes a music clip (in file-name order)
    const audio = paths.filter((p) => AUDIO_EXT.test(p)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    // A recording dropped on the empty Voice row of the timeline is the voiceover, not a song
    let asVoice = 0
    if (audio.length && !store().voiceSrc && document.elementsFromPoint(e.clientX, e.clientY).some((el) => el.closest('[data-drop="voice"]'))) {
      const voiceFile = audio.shift() as string
      asVoice = 1
      setVoicePath(voiceFile)
      store().setVoiceSrc(pathToMediaUrl(voiceFile))
      setNotice({ kind: 'info', text: `${basename(voiceFile)} is the voiceover.` })
    }
    if (audio.length) void addMusicFiles(audio.map((p) => ({ filePath: p, mediaUrl: pathToMediaUrl(p) })))
    if (media.length) {
      // One media file onto a selected scene slide replaces its background; otherwise add slides
      const sel = store().slides.find((s) => s.id === store().selectedSlideId)
      if (media.length === 1 && sel?.preset === 'scene' && !sel.bgImageSrc) {
        store().updateSlide(sel.id, { bgImageSrc: pathToMediaUrl(media[0]) })
      } else {
        store().insertSlides(buildSlideshow(media.map(pathToMediaUrl), fps))
      }
    }
    const used = audio.length + asVoice + (subtitle ? 1 : 0) + media.length
    if (!used) setNotice({ kind: 'warn', text: 'Drop images, videos, audio, subtitles (.srt/.vtt) or a project (.json) file.' })
  }

  const handleFpsChange = (next: number) => store().setFps(next, retimeOnFps)

  /* ---------- overlay layers ---------- */
  /** New layer at the playhead: 3 s long, or to the end of the video if that comes sooner */
  const addLayer = async (kind: 'text' | 'image') => {
    const st = store()
    const total = getTotalFrames(st.slides)
    const start = Math.min(st.currentFrame, Math.max(0, total - 1))
    const duration = Math.max(1, Math.min(st.fps * 3, total - start) || st.fps * 3)
    if (kind === 'text') {
      st.addLayer(newTextLayer(start, duration))
      return
    }
    const picked = await window.projectApi.pickImage()
    if (!picked) return
    if (isVideoSrc(picked.mediaUrl)) {
      setNotice({ kind: 'error', text: 'Image layers take pictures (PNG, JPG, WebP…). Put video clips on a slide background.' })
      return
    }
    st.addLayer(newImageLayer(start, duration, picked.mediaUrl))
  }

  /** A motion graphic at the playhead, as long as the preset suggests (or to the end of the video) */
  const addMotion = (fx: MotionFx) => {
    const st = store()
    const total = getTotalFrames(st.slides)
    const start = Math.min(st.currentFrame, Math.max(0, total - 1))
    const want = Math.round(MOTION_PRESETS[fx].seconds * st.fps)
    st.addLayer(newMotionLayer(start, Math.max(1, Math.min(want, total - start) || want), fx))
  }

  /** A drawer row that opens a menu beside the drawer */
  const addMenuRow = (id: 'add-motion' | 'add-cards' | 'add-templates', icon: IconName, label: string, hint: string, testId: string) => (
    <button
      className={`card-btn${menu === id ? ' is-on' : ''}`}
      style={styles.addRow}
      onClick={() => toggleMenu(id)}
      data-menu
      data-testid={testId}
      aria-haspopup="menu"
      aria-expanded={menu === id}
    >
      <span style={styles.addIcon}><Icon name={icon} size={15} /></span>
      <span style={styles.addText}>
        <span>{label}</span>
        <span className="hint">{hint}</span>
      </span>
      <span style={{ color: 'var(--text-3)', display: 'inline-flex', marginLeft: 'auto' }}><Icon name="chevron-right" size={14} /></span>
    </button>
  )

  /* ---------- export ---------- */
  /** A scene slide is a picture or clip: ask for it straight away (cancelling still adds the empty slide) */
  const handleAddScene = async () => {
    const picked = await window.projectApi.pickImage('scene')
    if (!picked) {
      store().addSlide('scene')
      setNotice({ kind: 'info', text: 'Empty scene slide added. Choose its picture or clip under Look → Background layer, or drop a file on the window.' })
      return
    }
    store().addSlide('scene', { bgImageSrc: picked.mediaUrl, text: '', durationFrames: Math.round(fps * 3) })
    setNotice({ kind: 'info', text: `Scene slide added with ${basename(picked.filePath)}. Type its text on the right, or leave it empty.` })
  }

  /** Adds the thumbnail slide (or goes to the one that exists) */
  const handleAddThumbnail = () => {
    setMenu(null)
    const st = store()
    const at = st.slides.findIndex((s) => s.thumbnail)
    const addCutout = {
      label: 'Add character image…',
      run: () => void handleAddCutout()
    }
    if (at !== -1) {
      st.selectSlide(st.slides[at].id)
      st.setCurrentFrame(getSlideStartFrame(st.slides, at) + st.slides[at].durationFrames - 1)
      setNotice({ kind: 'info', text: 'This project already has a thumbnail slide. It is selected now.', action: addCutout })
      return
    }
    const { slide, layers: thumbLayers } = buildThumbnail(fps, getTotalFrames(st.slides))
    st.appendSlideWithLayers(slide, thumbLayers)
    setNotice({
      kind: 'info',
      text: 'Thumbnail slide added at the end of the timeline. It is left out of the video. Click the text to change it, then use Export → Save YouTube thumbnail.',
      action: addCutout
    })
  }

  /** A cut-out character over the thumbnail slide, with a sticker outline */
  const handleAddCutout = async () => {
    const picked = await window.projectApi.pickImage('character')
    if (!picked) return
    if (/\.(mp4|webm|mov|m4v|mkv)$/i.test(picked.filePath)) {
      setNotice({ kind: 'error', text: 'Pick a picture for the character (a PNG with a see-through background works best), not a video.' })
      return
    }
    const st = store()
    const at = st.slides.findIndex((s) => s.thumbnail)
    if (at === -1) return
    // Under the thumbnail's text, so the words are never hidden behind the character
    const thumbStart = getSlideStartFrame(st.slides, at)
    const firstText = st.layers.find((l) => l.kind === 'text' && l.start >= thumbStart)
    st.addLayer(buildCutoutLayer(thumbStart, st.slides[at].durationFrames, picked.mediaUrl), firstText?.id)
    st.setCurrentFrame(getSlideStartFrame(st.slides, at) + st.slides[at].durationFrames - 1)
    setNotice({ kind: 'info', text: 'Character added. Drag it on the preview; change the outline in its panel on the right.' })
  }

  /** The thumbnail slide (or the frame under the playhead when there is none) as a 1280×720 JPG */
  const handleSaveThumbnail = async () => {
    setMenu(null)
    const st = store()
    const at = st.slides.findIndex((s) => s.thumbnail)
    const frame = at === -1 ? st.currentFrame : getSlideStartFrame(st.slides, at) + st.slides[at].durationFrames - 1
    const base = projectPath ? basename(projectPath).replace(/\.kaka\.json$|\.json$/i, '') : 'kakaslides'
    try {
      const out = await exportThumbnail(st.slides, frame, fps, aspect, `${base}-thumbnail`, layers.length ? layers : undefined)
      if (out)
        setNotice({
          kind: 'info',
          text: `Saved ${out.path} (1280×720, ${Math.max(1, Math.round(out.bytes / 1024))} KB)${at === -1 ? ', from the frame under the playhead' : ''}.`
        })
    } catch (err) {
      setNotice({ kind: 'error', text: `Could not save the thumbnail: ${errText(err)}` })
    }
  }

  const handleExportPng = async () => {
    const { currentFrame } = store()
    try {
      const active = getSlideAtFrame(slides, currentFrame)
      const name = `kakaslide-${String((active?.index ?? 0) + 1).padStart(3, '0')}-f${currentFrame}`
      const out = await exportFramePng(
        slides,
        currentFrame,
        fps,
        aspect,
        exportSettings.shortSide,
        name,
        captions.length ? { cues: captions, style: captionStyle, offsetSec: voiceOffsetSec } : undefined,
        undefined,
        layers.length ? layers : undefined
      )
      if (out) setNotice({ kind: 'info', text: `Saved ${out}` })
    } catch (err) {
      setNotice({ kind: 'error', text: `PNG export failed: ${errText(err)}` })
    }
  }

  const handleCancelExport = () => abortRef.current?.abort()

  /* ---------- script mode ---------- */
  const handleSwitchMode = (nextMode: 'visual' | 'script') => {
    if (nextMode === mode) return
    if (nextMode === 'script') {
      const text = serializeSlidesToScript(slides, { projectDir })
      setScriptText(text)
      setScriptBaseline(text)
      setScriptWarnings([])
      setMode('script')
      return
    }
    // Leaving script mode: never silently discard edits — apply them first
    if (scriptText !== scriptBaseline) {
      if (applyScript() !== 'applied') return
    }
    setMode('visual')
  }

  /** 'applied' = clean, 'warnings' = applied but with warnings shown, 'empty' = nothing applied. */
  const applyScript = (): 'applied' | 'warnings' | 'empty' => {
    const { slides: parsed, warnings } = parseScriptToSlides(scriptText, store().fps, { projectDir })
    setScriptWarnings(warnings)
    if (parsed.length === 0) {
      setScriptWarnings([...warnings, 'The script has no slides.'])
      return 'empty'
    }
    // Keep each slide's id by position so selection and the random patterns (glitch, shake,
    // grain…) seeded from it don't all change on every Apply
    const old = store().slides
    store().setSlides(keepWhatScriptCannotSpell(parsed, old)) // undoable
    setScriptBaseline(scriptText)
    return warnings.length === 0 ? 'applied' : 'warnings'
  }

  const handleApplyScript = () => {
    if (applyScript() === 'applied') setMode('visual')
  }


  const projectTitle = projectPath ? basename(projectPath).replace(/\.kaka\.json$|\.json$/i, '') : 'Untitled project'
  const audioView: AudioView = isAudioPanel(railPanel) ? railPanel : lastAudioView
  const openRail = (p: RailPanel) => {
    if (tierBoardSlideId) {
      closeTierBoard()
      setRailPanel(p)
      if (isAudioPanel(p)) setLastAudioView(p)
      return
    }
    setRailPanel((cur) => (cur === p ? null : p))
    if (isAudioPanel(p)) setLastAudioView(p)
  }

  return (
    <div
      ref={appRef}
      style={styles.app}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          setDragOver(true)
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragOver(false)
      }}
      onDrop={handleDrop}
    >
      <audio ref={voiceRef} src={voiceSrc ?? undefined} preload="auto" />

      {dragOver && (
        <div style={styles.dropOverlay} onDragLeave={() => setDragOver(false)}>
          <div style={styles.dropCard}>
            <Icon name="download" size={28} />
            <span style={{ fontSize: 14, fontWeight: 500 }}>Drop to add</span>
            <span className="hint">Images and clips become slides, audio files become music clips, .srt becomes captions and a .json project opens.</span>
          </div>
        </div>
      )}

      {/* ================= Top bar ================= */}
      <header style={styles.topbar}>
        <div style={styles.topLeft}>
          <span className="wordmark" style={{ margin: '0 10px 0 4px' }} title="Kakaslides">
            Kakaslides
          </span>
          <div style={{ position: 'relative' }} data-menu>
            <button className="btn btn-ghost" onClick={() => toggleMenu('file')} title="File" style={{ gap: 6, maxWidth: 260 }} data-testid="file-menu">
              <span style={styles.projName}>{projectTitle}</span>
              {dirty && <span style={styles.dirtyDot} title="Unsaved changes" />}
              <Icon name="chevron-down" size={14} />
            </button>
            {menu === 'file' && (
              <div style={{ ...styles.popover, left: 0, right: 'auto', width: 290, padding: 4, gap: 0 }}>
                {(
                  [
                    ['New project', 'Ctrl+N', handleNew],
                    ['Open…', 'Ctrl+O', handleLoad],
                    ['Save', 'Ctrl+S', handleSave],
                    ['Save as…', 'Ctrl+Shift+S', handleSaveAs]
                  ] as const
                ).map(([label, keys, run]) => (
                  <button
                    key={label}
                    className="menu-item"
                    onClick={() => {
                      setMenu(null)
                      run()
                    }}
                    style={styles.menuRow}
                  >
                    <span>{label}</span>
                    <span className="kbd">{keys}</span>
                  </button>
                ))}
                <button className="menu-item" style={styles.menuRow} onClick={() => void handleOpenBackup()} title="Each time you save over a project, the version before is put aside. Open one of them here." data-testid="menu-backup">
                  <span>Open an earlier version…</span>
                </button>
                <button className="menu-item" style={styles.menuRow} onClick={() => openStart(false)} data-testid="menu-start">
                  <span>Start screen</span>
                </button>
                <div style={styles.menuDivider} />
                <button
                  className="menu-item"
                  style={styles.menuRow}
                  title="Checks that every picture, clip and sound the project uses is still on disk, and helps find the ones that moved"
                  onClick={() => void openMissing()}
                  data-testid="menu-missing"
                >
                  <span>Find missing files…</span>
                </button>
                <button
                  className="menu-item"
                  style={styles.menuRow}
                  title="Copies every picture, clip and sound the project uses into a “media” folder next to the project file, so the folder can be moved, backed up or handed to someone"
                  onClick={() => void handleCollect()}
                  data-testid="menu-collect"
                >
                  <span>Collect files into the project folder…</span>
                </button>
                <div style={styles.menuDivider} />
                <button
                  className="menu-item"
                  style={styles.menuRow}
                  title="A file on this computer with any errors and the steps before them. Nothing is sent anywhere; attach it when you report a problem."
                  onClick={() => {
                    setMenu(null)
                    void window.appApi.showLog?.()
                  }}
                  data-testid="show-log"
                >
                  <span>Show the error log</span>
                </button>
                <button
                  className="menu-item"
                  style={styles.menuRow}
                  onClick={() => {
                    setMenu(null)
                    setDialog('shortcuts')
                  }}
                  data-testid="menu-shortcuts"
                >
                  <span>Keyboard shortcuts</span>
                  <span className="kbd">?</span>
                </button>
                <button
                  className="menu-item"
                  style={styles.menuRow}
                  onClick={() => {
                    setMenu(null)
                    setDialog('about')
                  }}
                  data-testid="menu-about"
                >
                  <span>About Kakaslides Editor</span>
                </button>
                <div style={styles.menuDivider} />
                <div style={{ ...styles.menuRow, cursor: 'default' }} title="Makes everything in the window larger, for high-resolution screens or tired eyes">
                  <span>Interface size</span>
                  <span className="seg" data-testid="ui-scale">
                    {[1, 1.15, 1.3].map((v) => (
                      <button key={v} className={Math.abs(uiScale - v) < 0.01 ? 'is-on' : ''} onClick={() => setUiScale(v)} style={{ padding: '0 6px' }}>
                        {Math.round(v * 100)}%
                      </button>
                    ))}
                  </span>
                </div>
                <div style={{ ...styles.menuRow, cursor: 'default' }} title="The colours of the app around your slides. The preview and the exported video stay as they are.">
                  <span>Theme</span>
                  <span className="seg" data-testid="ui-theme">
                    {THEMES.map((t) => (
                      <button key={t.id} className={theme === t.id ? 'is-on' : ''} aria-pressed={theme === t.id} onClick={() => setTheme(t.id)} style={{ padding: '0 6px' }}>
                        {t.label}
                      </button>
                    ))}
                  </span>
                </div>
              </div>
            )}
          </div>
          <div style={styles.divider} />
          <button className="icon-btn" onClick={handleSave} title="Save (Ctrl+S)" aria-label="Save">
            <Icon name="save" />
          </button>
          <button className="icon-btn" onClick={() => store().undo()} disabled={!canUndo} title="Undo (Ctrl+Z)" aria-label="Undo">
            <Icon name="undo" />
          </button>
          <button className="icon-btn" onClick={() => store().redo()} disabled={!canRedo} title="Redo (Ctrl+Shift+Z)" aria-label="Redo">
            <Icon name="redo" />
          </button>
        </div>

        <div className="seg" style={{ justifySelf: 'center' }}>
          <button className={mode === 'visual' ? 'is-on' : ''} onClick={() => handleSwitchMode('visual')} style={{ padding: '0 14px' }}>
            Visual
          </button>
          <button className={mode === 'script' ? 'is-on' : ''} onClick={() => handleSwitchMode('script')} style={{ padding: '0 14px' }}>
            Script
          </button>
        </div>

        <div style={styles.topRight}>
          <div style={{ position: 'relative' }} data-menu>
            <button className="btn btn-ghost" onClick={() => toggleMenu('project')} title="Frame shape and frame rate">
              <span>{aspect}</span>
              <span style={{ color: 'var(--text-3)' }}>{fps} fps</span>
              <Icon name="chevron-down" size={14} />
            </button>
            {menu === 'project' && (
              <div style={{ ...styles.popover, width: 260 }}>
                <span className="panel-title">Project</span>
                <label className="row">
                  <span className="row-label">Frame</span>
                  <select value={aspect} onChange={(e) => store().setAspect(e.target.value as AspectRatio)}>
                    {ASPECT_RATIOS.map((a) => (
                      <option key={a} value={a}>
                        {a === '16:9' ? '16:9 (YouTube)' : a === '9:16' ? '9:16 (Shorts, TikTok)' : '1:1 (square post)'}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="row">
                  <span className="row-label">Frame rate</span>
                  <select value={fps} onChange={(e) => handleFpsChange(Number(e.target.value))}>
                    {[24, 25, 30, 50, 60].map((f) => (
                      <option key={f} value={f}>
                        {f} fps
                      </option>
                    ))}
                  </select>
                </label>
                <label className="check" title="When changing fps, rescale frame counts so every slide keeps its real-time duration">
                  <input type="checkbox" checked={retimeOnFps} onChange={(e) => setRetimeOnFps(e.target.checked)} />
                  Keep slide timing when changing fps
                </label>
              </div>
            )}
          </div>

          <button className="btn btn-primary" onClick={() => toggleMenu('export')} style={{ padding: '0 12px' }} data-testid="export-menu" title="Export (Ctrl+E)">
            Export
          </button>
        </div>
      </header>

      {notice && (
        <div
          role={notice.kind === 'error' ? 'alert' : 'status'}
          style={{
            ...styles.notice,
            ...(notice.kind === 'error' ? styles.noticeError : notice.kind === 'warn' ? styles.noticeWarn : null)
          }}
        >
          <span style={{ whiteSpace: 'pre-wrap', flex: 1 }}>{notice.text}</span>
          {notice.action && (
            <button onClick={notice.action.run} className="btn btn-sm">
              {notice.action.label}
            </button>
          )}
          <button
            onClick={() => {
              notice.onDismiss?.()
              setNotice(null)
            }}
            className="icon-btn"
            style={{ width: 24, height: 24 }}
            aria-label="Dismiss"
          >
            <Icon name="x" size={14} />
          </button>
        </div>
      )}

      {mode === 'visual' ? (
        <main style={styles.workspace}>
          {/* ----- tool rail ----- */}
          <nav style={styles.rail} aria-label="Tools">
            {(
              [
                ['add', 'plus-square', 'Add', false],
                ['brand', 'palette', 'Brand', false],
                ['music', 'music', 'Music', musicClips.length > 0],
                ['voice', 'mic', 'Voice', Boolean(voiceSrc)],
                ['captions', 'captions', 'Captions', captions.length > 0]
              ] as const
            ).map(([id, icon, label, dot]) => (
              <button
                key={id}
                className={`rail-btn${railPanel === id && !tierBoardSlideId ? ' is-on' : ''}`}
                onClick={() => openRail(id)}
                title={label}
                data-rail={id}
              >
                <Icon name={icon} size={20} />
                {label}
                {dot && <span className="dot" />}
              </button>
            ))}
          </nav>

          {/* ----- tool drawer (stays mounted so a transcription keeps running when it's closed) ----- */}
          <div style={{ ...styles.drawer, width: tierBoardSlideId ? Math.max(560, drawerW) : drawerW, display: railPanel || tierBoardSlideId ? 'flex' : 'none' }}>
            <div style={styles.drawerHead}>
              <span className="panel-title">{tierBoardSlideId ? 'Tier board' : railPanel ? RAIL_TITLES[railPanel] : ''}</span>
              <button
                className="icon-btn"
                onClick={() => (tierBoardSlideId ? closeTierBoard() : setRailPanel(null))}
                title="Close panel"
                aria-label="Close panel"
              >
                <Icon name="x" size={14} />
              </button>
            </div>
            {tierBoardSlideId && <TierBoard slideId={tierBoardSlideId} />}
            <div style={{ ...styles.drawerBody, display: railPanel === 'add' && !tierBoardSlideId ? 'flex' : 'none' }}>
              <span className="group-label">Slide</span>
              <div style={styles.slideTiles}>
                {(
                  [
                    ['black', '黒', 'Black', 'Black card: text on black'],
                    ['red', '赤', 'Red', 'Red flash: a snap of red'],
                    ['white', '白', 'White', 'White card: text on white'],
                    ['scene', '', 'Scene', 'Scene: an image or clip behind the text']
                  ] as const
                ).map(([preset, glyph, label, hint]) => (
                  <button key={preset} className="card-btn" style={styles.slideTile} onClick={() => (preset === 'scene' ? void handleAddScene() : store().addSlide(preset))} title={`${hint}. Added after the selected slide.${brandTiles ? (preset === 'red' ? ' Uses your brand fonts.' : ' Starts with your brand colours and fonts (Brand panel).') : ''}`} data-add-slide={preset}>
                    <span style={{ ...styles.tileSwatch, background: PRESET_THEMES[preset].bg, color: PRESET_THEMES[preset].text, ...(brandTiles && preset !== 'red' ? { background: brandTiles.bgColor, color: brandTiles.textColor } : null) }}>
                      {glyph || <Icon name="image" size={14} />}
                    </span>
                    <span>{label}</span>
                  </button>
                ))}
              </div>
              <span className="group-label">On top of the slides</span>
              <button className="card-btn" style={styles.addRow} onClick={() => addLayer('text')} data-testid="add-text-layer" title="A text layer at the playhead; it can run across several slides">
                <span style={styles.addIcon}><Icon name="type" size={15} /></span>
                <span style={styles.addText}>
                  <span>Text</span>
                  <span className="hint">Titles, labels, notes</span>
                </span>
              </button>
              <button className="card-btn" style={styles.addRow} onClick={() => void addLayer('image')} data-testid="add-image-layer" title="An image layer at the playhead (logo, sticker, cut-out)">
                <span style={styles.addIcon}><Icon name="image" size={15} /></span>
                <span style={styles.addText}>
                  <span>Image</span>
                  <span className="hint">Logo, sticker, cut-out</span>
                </span>
              </button>
              {addMenuRow('add-motion', 'sparkles', 'Motion graphics', `${MOTION_FX.length} animated effects`, 'add-motion-menu')}
              <span className="group-label">More</span>
              {addMenuRow('add-cards', 'user', 'Web-novel cards', 'Character card, tier list, chapter cards', 'add-cards-menu')}
              {addMenuRow('add-templates', 'templates', 'Templates', `${TEMPLATES.length} ready-made sequences`, 'add-templates-menu')}
              <button
                className="card-btn"
                style={styles.addRow}
                onClick={handleAddThumbnail}
                title="A still at the end of the timeline with big text and room for a cut-out character. It is left out of the video."
                data-testid="add-thumbnail"
              >
                <span style={styles.addIcon}><Icon name="image" size={15} /></span>
                <span style={styles.addText}>
                  <span>YouTube thumbnail</span>
                  <span className="hint">Big text and a cut-out character</span>
                </span>
              </button>
              <button className="card-btn" style={styles.addRow} onClick={() => void handleSlideshow()} title="One slide per image or clip. You can also drop files on the window.">
                <span style={styles.addIcon}><Icon name="folder" size={15} /></span>
                <span style={styles.addText}>
                  <span>Slideshow from files…</span>
                  <span className="hint">One slide per image or clip</span>
                </span>
              </button>
            </div>
            {railPanel === 'add' && !tierBoardSlideId && menu === 'add-motion' && (
              <div style={{ ...styles.flyout, width: 420 }} data-menu data-testid="motion-presets">
                <span className="panel-title">Motion graphics</span>
                <span className="hint" style={{ marginTop: -4 }}>Added at the playhead, on the layer row.</span>
                {(['Particles', 'Energy', 'Space', 'Destruction', 'Cultivation', 'Everyday', 'Diagrams'] as const).map((g) => (
                  <div key={g}>
                    <span className="group-label" style={{ display: 'block', margin: '6px 0 2px' }}>{g}</span>
                    <div style={styles.flyoutGrid}>
                      {MOTION_FX.filter((fx) => MOTION_PRESETS[fx].group === g).map((fx) => (
                        <button
                          key={fx}
                          className="menu-item"
                          style={styles.flyoutItem}
                          onClick={() => {
                            setMenu(null)
                            addMotion(fx)
                          }}
                          title={`${MOTION_PRESETS[fx].hint}.`}
                          data-motion={fx}
                        >
                          {MOTION_PRESETS[fx].label}
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
            {railPanel === 'add' && !tierBoardSlideId && menu === 'add-cards' && (
              <div style={{ ...styles.flyout, width: 280 }} data-menu>
                <span className="panel-title">Web-novel cards</span>
                <button
                  className="menu-item"
                  style={styles.flyoutRow}
                  onClick={() => {
                    setMenu(null)
                    store().insertSlides([buildProfileSlide(fps)])
                  }}
                  data-testid="add-profile"
                >
                  <span>Character card</span>
                  <span className="hint">Portrait, rank and stats</span>
                </button>
                <button
                  className="menu-item"
                  style={styles.flyoutRow}
                  onClick={() => {
                    setMenu(null)
                    const slide = buildTierSlide(fps)
                    store().insertSlides([slide])
                    useUiStore.getState().openTierBoard(slide.id)
                  }}
                  data-testid="add-tierlist"
                >
                  <span>Tier list</span>
                  <span className="hint">Drag to rank from S to D</span>
                </button>
                <button className="menu-item" style={styles.flyoutRow} onClick={() => setMenu('add-chapters')} data-testid="add-chapters">
                  <span>Chapter cards from a list…</span>
                  <span className="hint">Paste the chapter titles, get a card for each</span>
                </button>
              </div>
            )}
            {railPanel === 'add' && !tierBoardSlideId && menu === 'add-chapters' && (
              <div style={{ ...styles.flyout, width: 320 }} data-menu>
                <ChapterCardsForm
                  onDone={(made) => {
                    setMenu(null)
                    setNotice({ kind: 'info', text: `Added ${made} chapter card${made === 1 ? "" : "s"}. Drag each one to where its chapter starts.` })
                  }}
                />
              </div>
            )}
            {railPanel === 'add' && !tierBoardSlideId && menu === 'add-templates' && (
              <div style={{ ...styles.flyout, width: 320 }} data-menu data-testid="templates-menu">
                <span className="panel-title">Templates</span>
                <span className="hint" style={{ marginTop: -4 }}>Inserted after the selected slide.</span>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 'none' }} data-testid="your-templates">
                  <span className="group-label" style={{ margin: '8px 0 2px' }}>Your templates</span>
                  <TemplateList onInserted={() => setMenu(null)} />
                  <SaveTemplateButton />
                  <span className="group-label" style={{ margin: '10px 0 0' }}>Ready-made</span>
                </div>
                {TEMPLATES.map((t) => (
                  <button
                    key={t.id}
                    className="menu-item"
                    style={styles.flyoutRow}
                    onClick={() => {
                      handleTemplate(t.id)
                    }}
                  >
                    <span>{t.label}</span>
                    <span className="hint">{t.description}</span>
                  </button>
                ))}
              </div>
            )}
            {railPanel === 'brand' && !tierBoardSlideId && (
              <div style={{ ...styles.drawerBody, padding: 0, display: 'flex' }}>
                <BrandPanel />
              </div>
            )}
            <div style={{ ...styles.drawerBody, padding: 0, display: isAudioPanel(railPanel) && !tierBoardSlideId ? 'flex' : 'none' }}>
              <VoicePanel
                view={audioView}
                onPickMusic={() => void handlePickAudio()}
                musicBusy={musicBusy}
                voicePath={voicePath}
                setVoicePath={setVoicePath}
                projectName={projectPath ? basename(projectPath).replace(/\.kaka\.json$|\.json$/i, '') : 'captions'}
                notify={(kind, text, action) => setNotice({ kind, text, action })}
                onOpenCaptions={() => openRail('captions')}
              />
            </div>
          </div>

          {(railPanel || tierBoardSlideId) && <Splitter axis="x" size="drawerW" sign={1} label="Panel width" max={winSize.w - 64 - inspectorW - 360} />}

          {/* ----- preview ----- */}
          <section style={styles.stageCol}>
            <div ref={stageRef} style={{ ...styles.stage, ...(fullscreen ? { padding: 0, background: '#000' } : null) }}>
              <PreviewCanvas />
            </div>
            <PlayerBar onFullscreen={toggleFullscreen} />
          </section>

          <Splitter axis="x" size="inspectorW" sign={-1} label="Inspector width" max={winSize.w - 64 - (railPanel || tierBoardSlideId ? drawerW : 0) - 360} />

          {/* ----- selected slide ----- */}
          <aside style={{ ...styles.inspector, width: inspectorW }}>
            <SlideInspector />
          </aside>
        </main>
      ) : (
        <main style={styles.scriptPane}>
          <div style={styles.scriptHeader}>
            <span style={{ fontSize: 12, color: 'var(--text-2)', lineHeight: 1.8 }}>
              <code>[RED | 4f | v | sfx:shutter | sub:SCENE 01] 嘘</code>. Options: <code>1.5s</code> <code>250ms</code>{' '}
              <code>anim:typewriter/1s</code> <code>tr:flash/4f</code> <code>cam:zoom-in</code> <code>font:gothic</code>{' '}
              <code>at:bottom</code> <code>bg:file.jpg</code> <code>bg:clip.mp4</code> <code>start:12s</code>{' '}
              <code>fit:blur</code> <code>dim:0.4</code> <code>scale:0.9</code> <code>pos:top-left</code>{' '}
              <code>bgcolor:#B50A0A</code> <code>fg:#fff</code> <code>vignette</code> <code>letterbox</code>{' '}
              <code>grain</code> <code>inkwash</code> <code>scrollborder</code> <code>goldleaf</code> <code>transparent</code>
            </span>
            <button onClick={handleApplyScript} className="btn btn-primary">
              Apply script
            </button>
          </div>
          <textarea value={scriptText} onChange={(e) => setScriptText(e.target.value)} spellCheck={false} style={styles.scriptTextarea} />
          {scriptWarnings.length > 0 && (
            <div style={styles.warningBox}>
              {scriptWarnings.map((w, i) => (
                <div key={i}>{w}</div>
              ))}
            </div>
          )}
        </main>
      )}

      <Splitter axis="y" size="timelineH" sign={-1} label="Timeline height" max={winSize.h - 300} />
      <footer style={{ ...styles.timelineWrap, height: Math.min(timelineH, Math.max(150, winSize.h - 300)) }}>
        {/* a lane's name opens its panel and never closes it: the rail button is the toggle */}
        <Timeline onOpenPanel={(p) => (railPanel !== p || tierBoardSlideId) && openRail(p)} />
      </footer>
      {menu === 'export' && !exportLocked && (
        <ExportPage
          settings={exportSettings}
          setSettings={setExportSettings}
          range={exportRange}
          setRange={setExportRange}
          sound={exportSound}
          setSound={setExportSound}
          has={exportHas}
          muted={{ music: musicMuted, voice: voiceMuted }}
          shape={exportShape}
          setShape={setExportShape}
          level={exportLevel}
          setLevel={(on) => putSetting('exportLevel', on ? true : null)}
          presets={myPresets}
          onSavePreset={(name) => {
            if (myPresets.length < MAX_OWN_PRESETS) putSetting('exportPresets', [...myPresets, presetFrom(name, exportSettings, exportShape)])
          }}
          onDeletePreset={(id) => putSetting('exportPresets', myPresets.filter((x: ExportPreset) => x.id !== id))}
          speeds={remembered['exportSpeed']}
          hwEncoders={hwEncoders}
          voiceOverrunSec={voiceOverrunSec}
          onFixVoiceOverrun={() => {
            const st = store()
            const dur = voiceRef.current?.duration ?? 0
            const p = extendVideoPatch(st.slides, Math.ceil((dur + st.voiceOffsetSec) * st.fps))
            if (p) st.updateSlide(p.id, { durationFrames: p.durationFrames })
          }}
          queue={queue}
          onExport={() => void handleExportMp4()}
          onAddToQueue={() => void handleAddToQueue()}
          onRunQueue={() => void runQueue()}
          onRemoveFromQueue={(id) => updateQueue((list) => list.filter((x) => x.id !== id))}
          onClearFinished={() => updateQueue((list) => list.filter((x) => x.status === 'waiting' || x.status === 'running'))}
          onSaveThumbnail={() => void handleSaveThumbnail()}
          onSaveFramePng={() => {
            setMenu(null)
            void handleExportPng()
          }}
          onSaveEveryPng={() => void handleExportEach(true)}
          onClose={() => setMenu(null)}
        />
      )}
      {dialog === 'start' && (
        <StartScreen
          recent={recent}
          atLaunch={startAtLaunch}
          onNew={() => {
            if (handleNew()) setDialog(null)
          }}
          onOpen={() => void openProject()}
          onOpenRecent={(path) => void openProject(path)}
          onForget={(path) => void window.projectApi.forgetRecent?.(path).then(refreshRecent)}
          onTemplate={startFromTemplate}
          onClose={() => setDialog(null)}
          showAtStart={remembered['showStart'] !== false}
          setShowAtStart={(on) => putSetting('showStart', on ? null : false)}
          onShortcuts={() => {
            backToStart.current = true
            setDialog('shortcuts')
          }}
          onAbout={() => {
            backToStart.current = true
            setDialog('about')
          }}
        />
      )}
      {dialog === 'shortcuts' && <ShortcutsDialog onClose={closeSmallDialog} />}
      {dialog === 'about' && <AboutDialog onClose={closeSmallDialog} />}
      {dialog === 'missing' && <MissingFilesDialog missing={missing} onRelink={relink} onClose={() => setDialog(null)} />}
      {exportLocked && (
        <RenderDialog
          title={exportTitle}
          status={exportStatus}
          result={exportResult}
          queueLabel={queueLabel}
          fileLabel={queueFile}
          startedAt={exportStartedAt}
          onCancel={handleCancelExport}
          onClose={() => setExportResult(null)}
        />
      )}
    </div>
  )
}

/** Fills defaults / clamps values for a document coming from disk or autosave. */
function sanitizeDoc(
  d: Partial<DocState> & { slides: Slide[]; audioPath?: unknown; bgmStartSec?: unknown },
  /** The one music file of a project from before music clips (when the project file was just loaded) */
  legacyAudioUrl?: string | null
): DocState {
  const num = (v: unknown, lo: number, hi: number, dflt: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : dflt
  return {
    fps: [24, 25, 30, 50, 60].includes(d.fps as number) ? (d.fps as number) : 30,
    aspect: ASPECT_RATIOS.includes(d.aspect as AspectRatio) ? (d.aspect as AspectRatio) : '16:9',
    // Projects (and autosaves) from before music clips had one file that played from the start
    musicClips: musicClipsFromProject({
      musicClips: d.musicClips,
      audioSrc: legacyAudioUrl ?? (typeof d.audioPath === 'string' && d.audioPath ? pathToMediaUrl(d.audioPath) : null),
      bgmStartSec: d.bgmStartSec
    }),
    slides: d.slides,
    sfxEnabled: d.sfxEnabled ?? true,
    sfxVolume: num(d.sfxVolume, 0, 1, 0.7),
    bgmVolume: num(d.bgmVolume, 0, 1, 0.9),
    bgmFadeOut: d.bgmFadeOut ?? true,
    beatSensitivity: num(d.beatSensitivity, 0, 1, 0.5),
    bpm: num(d.bpm, 0, 400, 0),
    bpmOffsetSec: num(d.bpmOffsetSec, 0, 86400, 0),
    voicePath: typeof d.voicePath === 'string' && d.voicePath ? d.voicePath : null,
    voiceVolume: num(d.voiceVolume, 0, 2, 1),
    musicMuted: d.musicMuted === true,
    voiceMuted: d.voiceMuted === true,
    voiceOffsetSec: num(d.voiceOffsetSec, -86400, 86400, 0),
    duckMusic: d.duckMusic ?? true,
    duckAmount: num(d.duckAmount, 0, 1, 0.3),
    captions: normalizeCaptions(d.captions),
    captionStyle: d.captionStyle ? normalizeCaptionStyle(d.captionStyle) : DEFAULT_CAPTION_STYLE,
    markers: normalizeMarkers(d.markers),
    layers: normalizeLayers(d.layers)
  }
}

function normalizeMarkers(input: unknown): Marker[] {
  if (!Array.isArray(input)) return []
  const out: Marker[] = []
  for (const r of input.slice(0, 500)) {
    if (!r || typeof r !== 'object') continue
    const m = r as Record<string, unknown>
    const frame = typeof m.frame === 'number' && Number.isFinite(m.frame) ? Math.max(0, Math.round(m.frame)) : null
    if (frame === null) continue
    out.push({
      id: typeof m.id === 'string' && m.id ? m.id : crypto.randomUUID(),
      frame,
      label: typeof m.label === 'string' ? m.label.slice(0, 80) : '',
      color: isHexColor(m.color) ? m.color : MARKER_COLORS[0]
    })
  }
  return out.sort((a, b) => a.frame - b.frame)
}

// Exposed for automated tests (harmless in normal use)
;(window as unknown as Record<string, unknown>).__kaka = { useEditorStore, INITIAL_SLIDES, buildTemplate, renderMixedAudioWav, musicDebug, setMusicFileSec, tapMusicForTests }

export default App

const styles: Record<string, React.CSSProperties> = {
  app: {
    display: 'flex',
    flexDirection: 'column',
    height: '100vh',
    background: 'var(--bg-0)',
    color: 'var(--text)',
    position: 'relative'
  },
  topbar: {
    display: 'grid',
    gridTemplateColumns: '1fr auto 1fr',
    alignItems: 'center',
    gap: 12,
    height: 48,
    padding: '0 10px 0 12px',
    background: 'var(--bg-1)',
    borderBottom: '1px solid var(--line)',
    flex: 'none'
  },
  topLeft: { display: 'flex', alignItems: 'center', gap: 2, minWidth: 0 },
  topRight: { display: 'flex', alignItems: 'center', gap: 6, justifyContent: 'flex-end', minWidth: 0 },
  projName: { fontWeight: 500, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  dirtyDot: { width: 6, height: 6, borderRadius: 3, background: 'var(--text-2)', flex: 'none' },
  divider: { width: 1, height: 18, background: 'var(--line-2)', margin: '0 6px' },
  popover: {
    position: 'absolute',
    right: 0,
    top: 'calc(100% + 6px)',
    zIndex: 40,
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    padding: 12,
    background: 'var(--bg-2)',
    border: '1px solid var(--line-2)',
    borderRadius: 'var(--radius-lg)',
    boxShadow: '0 10px 28px rgb(0 0 0 / calc(0.5 * var(--shadow-k)))'
  },
  menuRow: {
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: 12,
    height: 30,
    padding: '0 10px',
    background: 'transparent',
    color: 'var(--text)',
    border: 'none',
    borderRadius: 'var(--radius)',
    cursor: 'pointer',
    textAlign: 'left',
    fontSize: 12
  },
  menuDivider: { height: 1, background: 'var(--line-2)', margin: '2px 0' },
  addRow: { flexDirection: 'row', alignItems: 'center', gap: 10, width: '100%' },
  slideTiles: { display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 4 },
  slideTile: { flexDirection: 'column', alignItems: 'center', gap: 5, padding: '8px 0 6px', fontSize: 12 },
  tileSwatch: {
    width: 40,
    height: 26,
    borderRadius: 2,
    boxShadow: 'inset 0 0 0 1px rgba(var(--tint), 0.12)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontFamily: 'var(--mincho)',
    fontSize: 13
  },
  flyout: {
    position: 'absolute',
    left: 'calc(100% + 6px)',
    top: 48,
    zIndex: 40,
    maxHeight: 'calc(100% - 60px)',
    overflowY: 'auto',
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
    padding: 12,
    background: 'var(--bg-2)',
    border: '1px solid var(--line-2)',
    borderRadius: 'var(--radius-lg)',
    boxShadow: '0 10px 28px rgb(0 0 0 / calc(0.5 * var(--shadow-k)))'
  },
  flyoutGrid: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 2 },
  flyoutItem: { textAlign: 'left', padding: '6px 8px', border: 'none', borderRadius: 'var(--radius)', background: 'transparent', color: 'var(--text)', fontSize: 12.5, cursor: 'pointer' },
  flyoutRow: { display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 1, textAlign: 'left', padding: '7px 8px', border: 'none', borderRadius: 'var(--radius)', background: 'transparent', color: 'var(--text)', fontSize: 13, cursor: 'pointer' },
  addIcon: { width: 34, height: 20, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-2)' },
  addText: { display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 },
  notice: {
    display: 'flex',
    alignItems: 'center',
    gap: 10,
    padding: '6px 10px 6px 14px',
    background: 'var(--bg-2)',
    border: '1px solid var(--line)',
    borderRadius: 'var(--radius-lg)',
    boxShadow: '0 8px 24px rgb(0 0 0 / calc(0.45 * var(--shadow-k)))',
    color: 'var(--text)',
    fontSize: 12,
    // Floats over the top of the workspace, so nothing moves under the mouse when it appears
    position: 'fixed',
    top: 54,
    left: '50%',
    transform: 'translateX(-50%)',
    width: 'max-content',
    maxWidth: 'min(820px, calc(100vw - 32px))',
    zIndex: 60
  },
  noticeWarn: { background: 'var(--warn-bg)', color: 'var(--warn-text)' },
  noticeError: { background: 'var(--danger-bg)', color: 'var(--danger-text)' },
  workspace: { flex: 1, minHeight: 0, display: 'flex', overflow: 'hidden' },
  rail: {
    width: 64,
    flex: 'none',
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 2,
    padding: '6px 0',
    background: 'var(--bg-1)'
  },
  drawer: {
    position: 'relative',
    flex: 'none',
    flexDirection: 'column',
    minHeight: 0,
    background: 'var(--bg-1)',
    borderLeft: '1px solid var(--line)'
  },
  drawerHead: {
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'space-between',
    height: 42,
    padding: '0 8px 0 14px',
    flex: 'none'
  },
  drawerBody: { flex: 1, minHeight: 0, overflowY: 'auto', flexDirection: 'column', gap: 0, padding: '0 8px 14px' },
  stageCol: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', background: 'var(--bg-0)' },
  stage: {
    flex: 1,
    minHeight: 0,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '20px 24px 8px',
    position: 'relative'
  },
  inspector: {
    flex: 'none',
    display: 'flex',
    flexDirection: 'column',
    minHeight: 0,
    background: 'var(--bg-1)'
  },
  timelineWrap: { flex: 'none', display: 'flex', flexDirection: 'column', minHeight: 0, background: 'var(--bg-1)' },
  dropOverlay: {
    position: 'absolute',
    inset: 0,
    zIndex: 100,
    background: 'var(--drop-scrim)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    pointerEvents: 'none'
  },
  dropCard: {
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    gap: 8,
    padding: '28px 36px',
    border: '2px dashed var(--accent)',
    borderRadius: 14,
    background: 'var(--bg-1)',
    color: 'var(--text)',
    maxWidth: 420,
    textAlign: 'center'
  },
  scriptPane: { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10, padding: 14, background: 'var(--bg-0)' },
  scriptHeader: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16 },
  scriptTextarea: {
    flex: 1,
    minHeight: 0,
    height: 'auto',
    fontFamily: 'var(--mono)',
    fontSize: 13,
    lineHeight: 1.6,
    padding: 12,
    background: 'var(--bg-1)'
  },
  warningBox: {
    maxHeight: 140,
    overflowY: 'auto',
    padding: 10,
    borderRadius: 8,
    background: 'var(--script-warn-bg)',
    color: 'var(--script-warn-text)',
    fontSize: 12,
    fontFamily: 'var(--mono)'
  }
}
