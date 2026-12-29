import { CSSProperties, Dispatch, SetStateAction, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useEditorStore, getTotalFrames } from '../store/useEditorStore'
import { useModalKeys } from '../hooks/useModalKeys'
import { renderFrame } from '../renderer/renderSlide'
import { frameSize } from '../types/slide'
import { videoEndFrame } from '../utils/timeline'
import { ALPHA_FORMATS, EXPORT_QUALITIES, EXPORT_SIZES, ExportSettings, FORMAT_INFO } from '../utils/exportSlides'
import { Icon } from './Icon'
import { ExportSound, soundLabel } from '../utils/exportSound'
import { BUILT_IN_PRESETS, ExportPreset, ExportShape, MAX_OWN_PRESETS, estimateSeconds, matchingPreset } from '../utils/exportPresets'
import { estimateExportBytes, formatBytes } from '../../../shared/exportEstimate'
import { useMixLevels } from '../hooks/useMixLevels'
import { MUSIC_TOO_CLOSE_DB, MUSIC_UNDER_VOICE_DB, YOUTUBE_LUFS } from '../utils/loudness'

export type ExportRange = 'all' | 'selected' | 'from-playhead' | 'each'

/** One export waiting in (or done by) the queue, as the page lists it */
export interface QueueRow {
  id: string
  file: string
  detail: string
  status: 'waiting' | 'running' | 'done' | 'failed'
  percent?: number
  result?: string
  error?: string
}

interface Props {
  settings: ExportSettings
  setSettings: Dispatch<SetStateAction<ExportSettings>>
  range: ExportRange
  setRange: (r: ExportRange) => void
  /** The picture's shape for this export: the project's, or another one (a vertical cut) */
  shape: ExportShape
  setShape: (s: ExportShape) => void
  /** Your own presets (the built-in ones are always listed first) */
  presets: ExportPreset[]
  onSavePreset: (name: string) => void
  onDeletePreset: (id: string) => void
  /** How fast earlier exports went on this computer, by kind (from the settings file) */
  speeds: unknown
  /** Bring the finished sound to YouTube's level */
  level: boolean
  setLevel: (on: boolean) => void
  sound: ExportSound
  setSound: Dispatch<SetStateAction<ExportSound>>
  /** What the project has: a sound it does not have cannot be ticked */
  has: ExportSound
  /** Lanes switched off on the timeline: they are left out whatever is ticked here */
  muted: { music: boolean; voice: boolean }
  /** Graphics-card encoders that work here; null while they are being checked */
  hwEncoders: string[] | null
  /** Seconds the voiceover runs past the end of the video (0 = it fits) */
  voiceOverrunSec: number
  onFixVoiceOverrun: () => void
  queue: QueueRow[]
  onExport: () => void
  onAddToQueue: () => void
  onRunQueue: () => void
  onRemoveFromQueue: (id: string) => void
  onClearFinished: () => void
  onSaveThumbnail: () => void
  onSaveFramePng: () => void
  onSaveEveryPng: () => void
  onClose: () => void
}

/** 742.5 → "12 min 22 s", 9 → "9 s", 3725 → "1 h 2 min" */
export function spokenLength(sec: number): string {
  const s = Math.max(0, Math.round(sec))
  if (s < 60) return `${s} s`
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  if (h) return `${h} h ${m} min`
  return s % 60 ? `${m} min ${s % 60} s` : `${m} min`
}

/**
 * The Export page: everything about making a file in one place, in front of the editor. The left
 * side shows the frame under the playhead as it will be written; the right side has the settings,
 * the queue and the still pictures.
 */
export function ExportPage(p: Props): JSX.Element {
  const { settings, setSettings, range, setRange, hwEncoders, queue } = p
  const slides = useEditorStore((s) => s.slides)
  const fps = useEditorStore((s) => s.fps)
  const projectAspect = useEditorStore((s) => s.aspect)
  // The shape this export is drawn in (everything on the page follows it, the preview included)
  const aspect = p.shape === 'project' ? projectAspect : p.shape
  const selectedIds = useEditorStore((s) => s.selectedIds)
  const currentFrame = useEditorStore((s) => s.currentFrame)
  const selectedSlideId = useEditorStore((s) => s.selectedSlideId)
  const layers = useEditorStore((s) => s.layers)
  const captions = useEditorStore((s) => s.captions)
  const captionStyle = useEditorStore((s) => s.captionStyle)
  const voiceOffsetSec = useEditorStore((s) => s.voiceOffsetSec)

  const [narrow, setNarrow] = useState(() => window.innerWidth < 820)
  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth < 820)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  useModalKeys(p.onClose)
  // Focus goes to the page itself, not to a button: a stray Space must not press anything
  const pageRef = useRef<HTMLDivElement>(null)
  useEffect(() => pageRef.current?.focus(), [])

  // The frame under the playhead, drawn the way the export draws it
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const view = frameSize(aspect, 540)
  const token = useRef(0)
  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d')
    if (!ctx || narrow) return
    const mine = ++token.current
    void renderFrame(ctx, slides, currentFrame, fps, {
      mode: 'exact',
      captions: captions.length ? { cues: captions, style: captionStyle, offsetSec: voiceOffsetSec } : undefined,
      layers: layers.length ? layers : undefined,
      shouldPaint: () => mine === token.current
    }).catch((err) => console.error('Export preview failed', err))
  }, [slides, currentFrame, fps, captions, captionStyle, voiceOffsetSec, layers, view.width, view.height, narrow])

  const fmt = FORMAT_INFO[settings.format]
  const out = frameSize(aspect, settings.shortSide)
  const anyTransparent = slides.some((x) => x.transparentBg)
  const hasThumbnail = slides.some((s) => s.thumbnail)
  const endFrame = videoEndFrame(slides)
  const picked = (selectedIds.length ? selectedIds : selectedSlideId ? [selectedSlideId] : []).map((id) => slides.findIndex((s) => s.id === id)).filter((i) => i !== -1)
  const selIndex = picked.length ? Math.min(...picked) : -1
  const selLast = picked.length ? Math.max(...picked) : -1
  const waiting = queue.filter((q) => q.status === 'waiting').length

  let what = 'Whole timeline'
  let frames = endFrame
  if (range === 'selected') {
    what = selIndex === -1 ? 'No slide is selected: the whole timeline' : selLast > selIndex ? `Slides ${selIndex + 1} to ${selLast + 1}` : `Slide ${selIndex + 1} only`
    if (selIndex !== -1) frames = slides.slice(selIndex, selLast + 1).reduce((n, x) => n + x.durationFrames, 0)
  } else if (range === 'from-playhead') {
    what = 'From the playhead to the end'
    frames = currentFrame < endFrame ? endFrame - currentFrame : Math.max(0, getTotalFrames(slides) - currentFrame)
  } else if (range === 'each') {
    what = `${slides.length} files, one per slide`
  }
  const allPresets = [...BUILT_IN_PRESETS, ...p.presets]
  const presetId = matchingPreset(allPresets, settings, p.shape)
  const current = allPresets.find((x) => x.id === presetId)
  const isOwn = p.presets.some((x) => x.id === presetId)
  const [naming, setNaming] = useState<string | null>(null)
  // Up to how big, and about how long (the time needs one earlier export of this kind to go on)
  const outFrames = range === 'each' ? getTotalFrames(slides) : frames
  const maxBytes = estimateExportBytes({ format: settings.format, width: out.width, height: out.height, fps, frames: outFrames, crf: settings.crf, gifOptimize: settings.gifOptimize })
  const speedKey = `${settings.format}:${settings.format === 'mp4' ? (settings.encoder ?? 'auto') : 'x'}`
  const takes = estimateSeconds(out.width * out.height * outFrames, p.speeds && typeof p.speeds === 'object' ? (p.speeds as Record<string, unknown>)[speedKey] : undefined)
  const quiet = settings.format === 'gif' ? '' : soundLabel(p.sound, p.has)
  // The music against the voice, measured (only when both are going into the file)
  const mix = useMixLevels(settings.format !== 'gif' && p.has.voice && p.has.music && p.sound.voice && p.sound.music && !p.muted.voice && !p.muted.music)
  const bgmVolume = useEditorStore((s) => s.bgmVolume)
  const lengthSec = frames / fps
  const outFps = settings.format === 'gif' ? (settings.gifOptimize ? Math.min(15, fps) : fps) : fps
  const codec =
    settings.format === 'gif'
      ? 'Loops, no sound'
      : settings.format === 'mov'
        ? 'ProRes 4444 with transparency; large files'
        : settings.format === 'webm'
          ? 'VP9 with transparency, Opus audio'
          : 'H.264 video, AAC audio'

  return createPortal(
    <div ref={pageRef} tabIndex={-1} style={styles.page} data-menu data-testid="export-page" role="dialog" aria-modal="true" aria-label="Export">
      <header style={styles.bar}>
        <button className="btn btn-ghost" onClick={p.onClose} data-testid="export-back" title="Back to the editor (Esc)">
          <Icon name="arrow-left" size={14} />
          Back to editor
        </button>
        <h1 style={styles.heading}>Export</h1>
      </header>

      <div style={styles.body}>
        {!narrow && (
          <section style={styles.stage} aria-label="What will be exported">
            <div style={styles.canvasWrap}>
              <canvas ref={canvasRef} width={view.width} height={view.height} style={{ ...styles.canvas, aspectRatio: `${view.width} / ${view.height}` }} />
            </div>
            <div style={styles.summary} data-testid="export-summary">
              <span style={styles.summaryWhat}>{what}</span>
              <span style={styles.summaryFacts}>
                {range !== 'each' && <span>{spokenLength(lengthSec)}</span>}
                <span>
                  {out.width}×{out.height}
                </span>
                <span>{outFps} fps</span>
                <span>{fmt.label}</span>
                {quiet && <span style={{ color: 'var(--warn)' }}>{quiet[0].toUpperCase() + quiet.slice(1)}</span>}
              </span>
              <span style={styles.summaryFacts} data-testid="export-estimate">
                <span title="An upper figure: still slides take far less room than moving ones">Up to about {formatBytes(maxBytes)}</span>
                {takes !== null && <span title="From how long your last export of this kind took on this computer">About {spokenLength(Math.max(1, takes))} to export</span>}
              </span>
              <span className="hint">The picture is the frame under the playhead, drawn as the export draws it.</span>
            </div>
          </section>
        )}

        <aside style={{ ...styles.side, ...(narrow ? styles.sideNarrow : null) }}>
          <section style={styles.group}>
            <h2 className="panel-title" style={styles.groupTitle}>
              Video file
            </h2>
            <label className="row">
              <span className="row-label">Preset</span>
              <select
                value={presetId}
                data-testid="export-preset"
                onChange={(e) => {
                  const next = allPresets.find((x) => x.id === e.target.value)
                  if (!next) return
                  setSettings((cur) => ({ ...cur, format: next.format, shortSide: next.shortSide, crf: next.crf, preset: next.preset, gifOptimize: next.gifOptimize }))
                  p.setShape(next.shape)
                }}
              >
                {!presetId && <option value="">Custom</option>}
                {BUILT_IN_PRESETS.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
                {p.presets.length > 0 && (
                  <optgroup label="Your presets">
                    {p.presets.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </label>
            {current?.note && <span className="hint">{current.note}</span>}
            {naming !== null ? (
              <form
                style={styles.nameRow}
                onSubmit={(e) => {
                  e.preventDefault()
                  if (naming.trim()) p.onSavePreset(naming)
                  setNaming(null)
                }}
              >
                <input
                  autoFocus
                  type="text"
                  value={naming}
                  maxLength={60}
                  placeholder="Name of the preset"
                  aria-label="Name of the preset"
                  onChange={(e) => setNaming(e.target.value)}
                  style={{ flex: 1, minWidth: 0 }}
                  data-testid="preset-name"
                />
                <button type="submit" className="btn" disabled={!naming.trim()} data-testid="preset-save-ok">
                  Save
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => setNaming(null)}>
                  Cancel
                </button>
              </form>
            ) : (
              (!presetId || isOwn) && (
                <div style={styles.nameRow}>
                  {!presetId && p.presets.length < MAX_OWN_PRESETS && (
                    <button className="btn btn-sm" onClick={() => setNaming('')} data-testid="preset-save">
                      Save these settings as a preset…
                    </button>
                  )}
                  {isOwn && (
                    <button className="btn btn-sm btn-ghost" onClick={() => p.onDeletePreset(presetId)} data-testid="preset-delete">
                      Remove this preset
                    </button>
                  )}
                </div>
              )
            )}
            <div className="seg" style={{ display: 'flex' }}>
              {(['mp4', 'mov', 'webm', 'gif'] as const).map((f) => (
                <button
                  key={f}
                  className={settings.format === f ? 'is-on' : ''}
                  title={FORMAT_INFO[f].detail}
                  onClick={() =>
                    setSettings((s) => ({
                      ...s,
                      format: f,
                      // GIFs get huge fast: start them small
                      shortSide: f === 'gif' && s.shortSide > 720 ? 480 : s.shortSide
                    }))
                  }
                >
                  {FORMAT_INFO[f].label}
                </button>
              ))}
            </div>
            <span className="hint">{fmt.detail}</span>
            <label className="row" title="The shape of the exported picture. Another shape lays the slides out again for it; the project is not changed.">
              <span className="row-label">Shape</span>
              <select value={p.shape} onChange={(e) => p.setShape(e.target.value as ExportShape)} data-testid="export-shape">
                <option value="project">As the project ({projectAspect})</option>
                {(['16:9', '9:16', '1:1'] as const)
                  .filter((a) => a !== projectAspect)
                  .map((a) => (
                    <option key={a} value={a}>
                      {a === '9:16' ? 'Vertical 9:16 (Shorts, Reels, TikTok)' : a === '1:1' ? 'Square 1:1' : 'Wide 16:9'}
                    </option>
                  ))}
              </select>
            </label>
            <label className="row">
              <span className="row-label">Size</span>
              <select value={settings.shortSide} onChange={(e) => setSettings((s) => ({ ...s, shortSide: Number(e.target.value) }))}>
                {EXPORT_SIZES.map((sz) => {
                  const d = frameSize(aspect, sz.shortSide)
                  return (
                    <option key={sz.label} value={sz.shortSide}>
                      {sz.label} ({d.width}×{d.height})
                    </option>
                  )
                })}
              </select>
            </label>
            {(settings.format === 'mp4' || settings.format === 'webm') && (
              <label className="row">
                <span className="row-label">Quality</span>
                <select
                  value={settings.crf}
                  onChange={(e) => {
                    const q = EXPORT_QUALITIES.find((x) => x.crf === Number(e.target.value))
                    if (q) setSettings((s) => ({ ...s, crf: q.crf, preset: q.preset }))
                  }}
                >
                  {EXPORT_QUALITIES.map((q) => (
                    <option key={q.label} value={q.crf}>
                      {q.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {settings.format === 'mp4' && (
              <label className="row" title="The graphics card's video encoder is several times faster; the software one makes slightly smaller files">
                <span className="row-label">Encoder</span>
                {hwEncoders && hwEncoders.length > 0 && settings.crf > 12 ? (
                  <select
                    value={settings.encoder ?? 'auto'}
                    onChange={(e) => setSettings((s) => ({ ...s, encoder: e.target.value as 'auto' | 'software' }))}
                    data-testid="export-encoder"
                  >
                    <option value="auto">Graphics card ({hwEncoders[0]})</option>
                    <option value="software">Software (x264)</option>
                  </select>
                ) : (
                  <span className="hint" style={{ margin: 0 }}>
                    {hwEncoders === null ? 'Checking…' : settings.crf <= 12 ? 'Software (x264), best for Archive' : 'Software (x264)'}
                  </span>
                )}
              </label>
            )}
            <label className="row">
              <span className="row-label">Range</span>
              <select value={range} onChange={(e) => setRange(e.target.value as ExportRange)}>
                <option value="all">Whole timeline</option>
                <option value="selected">{selLast > selIndex ? `Selected slides (${selIndex + 1} to ${selLast + 1})` : 'Selected slide only'}</option>
                <option value="from-playhead">From playhead to end</option>
                <option value="each">Every slide as its own file</option>
              </select>
            </label>
            {settings.format === 'gif' && (
              <label className="check">
                <input type="checkbox" checked={settings.gifOptimize} onChange={(e) => setSettings((s) => ({ ...s, gifOptimize: e.target.checked }))} />
                Smaller file (15 fps, 128 colours)
              </label>
            )}
            <span className="hint">
              {out.width}×{out.height} at {outFps} fps. {codec}.
            </span>
            {ALPHA_FORMATS.includes(settings.format) && !anyTransparent && (
              <span style={styles.warn}>No slide is see-through yet. Turn on Transparent background in the slide's Look tab.</span>
            )}
            {!ALPHA_FORMATS.includes(settings.format) && anyTransparent && (
              <span style={styles.warn}>
                Transparent slides get a black background in {fmt.label}. Pick MOV or WebM to keep them see-through.
              </span>
            )}
            {p.voiceOverrunSec > 0.5 && range !== 'selected' && range !== 'each' && (
              <span style={styles.warn} data-testid="voice-overrun">
                The voiceover runs {p.voiceOverrunSec.toFixed(1)} s past the end of the video and will be cut off there.{' '}
                <button className="btn btn-sm" style={{ marginTop: 4, display: 'block' }} onClick={p.onFixVoiceOverrun}>
                  Make the last slide longer
                </button>
              </span>
            )}
            {aspect === '9:16' && range !== 'each' && lengthSec > 180 && (
              <span style={styles.warn} data-testid="shorts-long">
                YouTube Shorts can be 3 minutes at most and this is {spokenLength(lengthSec)}. Select the slides for the cut on the timeline (Shift-click),
                then pick “Selected slides” under Range.
              </span>
            )}
            {p.shape !== 'project' && (
              <span className="hint">
                Drawn in {aspect} for this export only; the project stays {projectAspect}. The picture on this page shows how the slide under the playhead
                comes out.
              </span>
            )}
            {settings.format === 'gif' && lengthSec > 20 && range === 'all' && (
              <span style={styles.warn}>GIFs over ~20 s get very large. Consider “Selected slide only”.</span>
            )}
            {range === 'each' && (
              <span className="hint">
                {slides.length} {fmt.label} files, numbered and named after each slide's text, into a folder you pick.
              </span>
            )}
            <button onClick={p.onExport} className="btn btn-primary btn-block" style={styles.go} data-testid="export-go">
              {range === 'each' ? `Choose folder & export ${slides.length} ${fmt.label} files` : `Choose file & export ${fmt.label}`}
            </button>
            {range !== 'each' && (
              <button
                className="btn btn-block"
                onClick={p.onAddToQueue}
                title="Choose where it goes now and export later, after the others in the queue. Your later edits don't change it."
                data-testid="queue-add"
              >
                <Icon name="plus" size={14} />
                Add to queue…
              </button>
            )}
            <span className="hint">While a video exports, the editor is locked and a progress window stays in front.</span>
          </section>

          {settings.format !== 'gif' && (
            <section style={styles.group} data-testid="export-sound">
              <h2 className="panel-title" style={styles.groupTitle}>
                Sound in the file
              </h2>
              {(
                [
                  ['voice', 'Voiceover', 'This project has no voiceover'],
                  ['music', 'Music', 'This project has no music'],
                  ['sfx', 'Sound effects', 'No slide has a sound effect, or they are switched off']
                ] as const
              ).map(([k, label, none]) => {
                const off = k !== 'sfx' && p.muted[k] && p.has[k]
                return (
                  <label key={k} className="check" style={p.has[k] && !off ? undefined : styles.off} title={off ? `The ${label.toLowerCase()} is switched off on the timeline` : p.has[k] ? undefined : none}>
                    <input
                      type="checkbox"
                      checked={p.has[k] && p.sound[k] && !off}
                      disabled={!p.has[k] || off}
                      onChange={(e) => p.setSound((cur) => ({ ...cur, [k]: e.target.checked }))}
                      data-testid={`export-sound-${k}`}
                    />
                    {label}
                    {!p.has[k] && <span style={styles.none}>none in this project</span>}
                    {off && (
                      <>
                        <span style={styles.none}>switched off on the timeline</span>
                        <button className="btn btn-sm" style={{ marginLeft: 8 }} onClick={() => useEditorStore.getState().toggleLaneMute(k)} data-testid={`export-unmute-${k}`}>
                          Switch on
                        </button>
                      </>
                    )}
                  </label>
                )
              })}
              {mix.state === 'measuring' && <span className="hint" data-testid="mix-check">Checking the music against your voice…</span>}
              {mix.state === 'done' && mix.gapDb !== null && mix.gapDb < MUSIC_TOO_CLOSE_DB && (
                <span style={styles.warn} data-testid="mix-check">
                  {mix.gapDb <= 0.5
                    ? 'The music is as loud as your voice, or louder, while you speak.'
                    : `The music is only ${Math.round(mix.gapDb)} dB under your voice while you speak.`}{' '}
                  Narration usually keeps its music about {MUSIC_UNDER_VOICE_DB} dB under.
                  {mix.suggested !== null && mix.suggested < bgmVolume && (
                    <button
                      className="btn btn-sm"
                      style={{ marginTop: 4, display: 'block' }}
                      onClick={() => useEditorStore.getState().setBgmVolume(mix.suggested as number)}
                      title="Changes “All music” in the project (the slider in the Music panel sets it back)"
                      data-testid="mix-fix"
                    >
                      Lower the music to {Math.round((mix.suggested as number) * 100)}% in the project
                    </button>
                  )}
                </span>
              )}
              {mix.state === 'done' && mix.gapDb !== null && mix.gapDb >= MUSIC_TOO_CLOSE_DB && (
                <span className="hint" data-testid="mix-check">
                  The music sits {Math.round(mix.gapDb)} dB under your voice while you speak.
                </span>
              )}
              <label
                className="check"
                style={range === 'each' ? styles.off : undefined}
                title={
                  range === 'each'
                    ? 'Not for one file per slide: each clip would be levelled on its own and they would no longer match'
                    : `Turns the whole sound up or down so it plays at YouTube's level (${YOUTUBE_LUFS} LUFS). Nothing is squashed: it stops before the peaks would clip.`
                }
              >
                <input type="checkbox" checked={p.level && range !== 'each'} disabled={range === 'each'} onChange={(e) => p.setLevel(e.target.checked)} data-testid="export-level" />
                Even out the loudness for YouTube
              </label>
              <span className="hint">
                {quiet
                  ? `This file will have ${quiet}. The project itself is not changed.`
                  : 'Untick one for a version without it, for example the same video with no music. The project itself is not changed.'}
              </span>
            </section>
          )}

          {queue.length > 0 && (
            <section style={styles.group} data-testid="export-queue">
              <h2 className="panel-title" style={styles.groupTitle}>
                Queue
              </h2>
              {queue.map((q) => (
                <div key={q.id} style={styles.queueRow} title={q.error ?? q.result ?? q.detail}>
                  <span style={styles.queueName}>
                    {q.file}
                    <span style={styles.queueDetail}>{q.status === 'failed' && q.error ? q.error : q.detail}</span>
                  </span>
                  <span
                    style={{
                      ...styles.queueStatus,
                      color: q.status === 'failed' ? 'var(--danger)' : q.status === 'done' ? 'var(--text-2)' : 'var(--text-3)'
                    }}
                  >
                    {q.status === 'running' ? `${q.percent ?? 0}%` : q.status === 'done' ? 'Done' : q.status === 'failed' ? 'Failed' : 'Waiting'}
                  </span>
                  <button
                    className="icon-btn"
                    style={{ width: 22, height: 22 }}
                    aria-label={`Remove ${q.file} from the queue`}
                    onClick={() => p.onRemoveFromQueue(q.id)}
                    disabled={q.status === 'running'}
                  >
                    <Icon name="x" size={12} />
                  </button>
                </div>
              ))}
              <div style={{ display: 'flex', gap: 6 }}>
                <button className="btn btn-primary" style={{ flex: 1 }} onClick={p.onRunQueue} disabled={!waiting} data-testid="queue-run">
                  Run queue ({waiting})
                </button>
                {queue.some((q) => q.status === 'done' || q.status === 'failed') && (
                  <button className="btn" onClick={p.onClearFinished}>
                    Clear finished
                  </button>
                )}
              </div>
            </section>
          )}

          <section style={styles.group}>
            <h2 className="panel-title" style={styles.groupTitle}>
              Pictures
            </h2>
            <button
              className="btn btn-block"
              style={styles.left}
              onClick={p.onSaveThumbnail}
              title={
                hasThumbnail
                  ? 'Saves the thumbnail slide as a 1280×720 JPG under 2 MB, the size YouTube asks for'
                  : 'Saves the frame under the playhead as a 1280×720 JPG under 2 MB. Add → YouTube thumbnail gives you a slide made for it.'
              }
              data-testid="save-thumbnail"
            >
              <Icon name="image" size={14} />
              Save YouTube thumbnail (1280×720)
            </button>
            <button
              className="btn btn-block"
              style={styles.left}
              onClick={p.onSaveFramePng}
              title="Save the frame under the playhead as a PNG (keeps transparency)"
              data-testid="save-frame-png"
            >
              <Icon name="image" size={14} />
              Save this frame as PNG
            </button>
            <button
              className="btn btn-block"
              style={styles.left}
              onClick={p.onSaveEveryPng}
              title="One PNG per slide (its last frame, when everything has animated in), into a folder you pick"
              data-testid="png-each"
            >
              <Icon name="folder" size={14} />
              Save every slide as a PNG…
            </button>
          </section>
        </aside>
      </div>
    </div>,
    document.body
  )
}

const styles: Record<string, CSSProperties> = {
  page: { position: 'fixed', inset: 0, zIndex: 70, display: 'flex', flexDirection: 'column', background: 'var(--bg-0)', outline: 'none' },
  bar: { flex: 'none', height: 44, display: 'flex', alignItems: 'center', gap: 12, padding: '0 10px', background: 'var(--bg-1)' },
  heading: { margin: 0, fontSize: 13, fontWeight: 500, color: 'var(--text)' },
  body: { flex: 1, minHeight: 0, display: 'flex' },
  stage: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 14, padding: '28px 32px 22px' },
  canvasWrap: { flex: 1, minHeight: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' },
  canvas: { maxWidth: '100%', maxHeight: '100%', background: '#000', boxShadow: '0 0 0 1px rgba(var(--tint), 0.06)' },
  summary: { flex: 'none', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4, textAlign: 'center' },
  summaryWhat: { fontSize: 13, color: 'var(--text)' },
  summaryFacts: { display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '2px 18px', fontSize: 12, color: 'var(--text-2)', fontVariantNumeric: 'tabular-nums' },
  side: { flex: 'none', width: 380, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 26, padding: '18px 18px 24px', background: 'var(--bg-1)' },
  sideNarrow: { flex: 1, width: 'auto' },
  group: { display: 'flex', flexDirection: 'column', gap: 10 },
  groupTitle: { margin: 0 },
  go: { height: 34, fontSize: 13, marginTop: 4 },
  left: { justifyContent: 'flex-start' },
  nameRow: { display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' },
  off: { color: 'var(--text-3)', cursor: 'default' },
  none: { fontSize: 11, color: 'var(--text-3)' },
  warn: { fontSize: 11, color: 'var(--warn)', lineHeight: 1.45 },
  queueRow: { display: 'flex', alignItems: 'center', gap: 6, minHeight: 32 },
  queueName: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', fontSize: 12, lineHeight: 1.25, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  queueDetail: { fontSize: 11, color: 'var(--text-3)', overflow: 'hidden', textOverflow: 'ellipsis' },
  queueStatus: { fontSize: 11, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }
}
