import { useEffect, useMemo, useRef, useState } from 'react'
import { NumberInput } from './fields'
import { ScriptMatchForm } from './ScriptMatchForm'
import { extendVideoPatch, videoEndFrame } from '../utils/timeline'
import { useEditorStore, getTotalFrames, getSlideStartFrame } from '../store/useEditorStore'
import { SplitMode, fitSlidesToNarration, segmentNarration, slidesFromSegments } from '../utils/narrationSync'
import { FONT_LABELS } from '../renderer/renderSlide'
import { FONT_CHOICES, FontChoice } from '../types/slide'
import {
  CAPTION_MODES,
  CAPTION_POSITIONS,
  CaptionMode,
  CaptionPosition,
  captionAt,
  formatCueTime,
  parseSubtitles,
  serializeSrt,
  shiftCaptions,
  wordsToCues
} from '../utils/captions'
import { analyzeVoice } from '../utils/speech'
import { Section } from './Section'
import { Icon } from './Icon'
import { basename, mediaUrlToPath } from '../utils/mediaUrl'
import { MusicSection } from './MusicSection'

const MODE_LABELS: Record<CaptionMode, string> = {
  word: 'One word at a time',
  karaoke: 'Karaoke (highlight)',
  line: 'Whole line'
}

const SPLIT_LABELS: Record<SplitMode, string> = {
  sentence: 'Sentence',
  line: 'Caption line',
  pause: 'Pause (paragraph)'
}

export type AudioView = 'music' | 'voice' | 'captions'

interface Props {
  /** Which group of sections to show (the tool rail picks it) */
  view: AudioView
  /** Opens the file picker for music (several songs can be picked at once) */
  onPickMusic: () => void
  /** True while picked songs are being read */
  musicBusy: boolean
  voicePath: string | null
  setVoicePath: (p: string | null) => void
  projectName: string
  notify: (kind: 'info' | 'warn' | 'error', text: string, action?: { label: string; run: () => void }) => void
  /** Opens the Captions panel (from the hint in the Voice panel) */
  onOpenCaptions?: () => void
}

export function VoicePanel({ onOpenCaptions, view, onPickMusic, musicBusy, voicePath: voicePathProp, setVoicePath, projectName, notify }: Props): JSX.Element {
  const fps = useEditorStore((s) => s.fps)
  const voiceSrc = useEditorStore((s) => s.voiceSrc)
  const voiceVolume = useEditorStore((s) => s.voiceVolume)
  const voiceOffsetSec = useEditorStore((s) => s.voiceOffsetSec)
  const duckMusic = useEditorStore((s) => s.duckMusic)
  const duckAmount = useEditorStore((s) => s.duckAmount)
  const hasMusic = useEditorStore((s) => s.musicClips.length > 0)
  const sfxEnabled = useEditorStore((s) => s.sfxEnabled)
  const sfxVolume = useEditorStore((s) => s.sfxVolume)
  const captions = useEditorStore((s) => s.captions)
  const style = useEditorStore((s) => s.captionStyle)
  // Only re-render the list when the cue under the playhead changes, not on every frame
  const currentCueId = useEditorStore((s) => captionAt(s.captions, s.currentFrame / s.fps - s.voiceOffsetSec)?.cue.id ?? null)
  const st = useEditorStore.getState
  // The loaded audio is the source of truth; the path is only for display
  const voicePath = voiceSrc ? (voicePathProp ?? mediaUrlToPath(voiceSrc) ?? 'voiceover') : null

  const [voiceDuration, setVoiceDuration] = useState<number | null>(null)
  const justPicked = useRef<string | null>(null)
  const [voiceError, setVoiceError] = useState<string | null>(null)
  const [filter, setFilter] = useState('')
  const [whisperSize, setWhisperSize] = useState<'tiny' | 'base' | 'small'>('base')
  const [language, setLanguage] = useState<string>('en')
  const [tx, setTx] = useState<{ phase: 'prepare' | 'download' | 'transcribe'; percent: number; mb?: number } | null>(null)
  const txCancelled = useRef(false)
  const listRef = useRef<HTMLDivElement>(null)

  /* Slides from the narration */
  const slideCount = useEditorStore((s) => s.slides.length)
  const selectedIndex = useEditorStore((s) => s.slides.findIndex((x) => x.id === s.selectedSlideId))
  const [split, setSplit] = useState<SplitMode>('sentence')
  const [pauseSec, setPauseSec] = useState(0.6)
  const [minSec, setMinSec] = useState(1)
  const [showText, setShowText] = useState(true)
  const [matchText, setMatchText] = useState(true)
  const [fromSelected, setFromSelected] = useState(false)
  const segments = useMemo(
    () => (captions.length ? segmentNarration(captions, voiceOffsetSec, { split, pauseSec, minSec }) : []),
    [captions, voiceOffsetSec, split, pauseSec, minSec]
  )
  const syncFrom = fromSelected && selectedIndex > 0 ? selectedIndex : 0

  useEffect(() => {
    setVoiceDuration(null)
    setVoiceError(null)
    if (!voiceSrc) return
    let alive = true
    analyzeVoice(voiceSrc)
      .then((a) => {
        if (!alive) return
        setVoiceDuration(a.durationSec)
        // Just added by hand and longer than the video: say so now, not after an export that cuts it off
        if (justPicked.current === voiceSrc) {
          justPicked.current = null
          const s = st()
          const patch = extendVideoPatch(s.slides, Math.ceil((a.durationSec + s.voiceOffsetSec) * s.fps))
          if (patch && patch.added > s.fps / 2)
            notify(
              'warn',
              `The voiceover is ${formatCueTime(a.durationSec)} long but the video is only ${formatCueTime(videoEndFrame(s.slides) / s.fps)}. The video ends where the slides end, so the rest of the voice would be cut off.`,
              {
                label: 'Make the last slide longer',
                run: () => {
                  const now = st()
                  const p = extendVideoPatch(now.slides, Math.ceil((a.durationSec + now.voiceOffsetSec) * now.fps))
                  if (p) now.updateSlide(p.id, { durationFrames: p.durationFrames })
                  notify('info', 'The last slide now lasts to the end of the voiceover. Use "Time slides to the narration" below to make slides that follow it.')
                }
              }
            )
        }
      })
      .catch((err) => alive && setVoiceError(err instanceof Error ? err.message : String(err)))
    return () => {
      alive = false
    }
  }, [voiceSrc])

  // Keep the cue being spoken in view while playing
  useEffect(() => {
    if (!currentCueId || !listRef.current) return
    const el = listRef.current.querySelector(`[data-cue="${currentCueId}"]`)
    if (el && 'scrollIntoView' in el) (el as HTMLElement).scrollIntoView({ block: 'nearest' })
  }, [currentCueId])

  const pickVoice = async () => {
    const picked = await window.projectApi.pickAudio()
    if (!picked) return
    setVoicePath(picked.filePath)
    justPicked.current = picked.mediaUrl
    st().setVoiceSrc(picked.mediaUrl)
  }

  const removeVoice = () => {
    setVoicePath(null)
    st().setVoiceSrc(null)
  }

  const importCaptions = async () => {
    try {
      const picked = await window.projectApi.pickCaptions()
      if (!picked) return
      const cues = parseSubtitles(picked.text)
      if (!cues.length) {
        notify('warn', `No captions found in ${basename(picked.filePath)}.`)
        return
      }
      if (captions.length && !window.confirm(`Replace the ${captions.length} current captions?`)) return
      st().setCaptions(cues)
      notify('info', `Imported ${cues.length} captions from ${basename(picked.filePath)}.`)
    } catch (err) {
      notify('error', `Import failed: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  /** Replace the slides (from the selected one, or all) with one slide per piece of narration. */
  const makeSlides = () => {
    const s = st()
    const startSec = getSlideStartFrame(s.slides, syncFrom) / s.fps
    const base = s.slides[syncFrom]
    const made = slidesFromSegments(segments, base, { fps: s.fps, showText, startSec })
    if (!made.length) {
      notify('warn', 'There is no narration after the selected slide to make slides from.')
      return
    }
    const replaced = s.slides.length - syncFrom
    if (
      replaced > 3 &&
      !window.confirm(`Replace ${replaced} slide${replaced === 1 ? '' : 's'} with ${made.length} new ones timed to the narration?`)
    )
      return
    s.setSlides([...s.slides.slice(0, syncFrom), ...made])
    s.selectSlide(made[0].id)
    notify(
      'info',
      `Made ${made.length} slides timed to the narration (Ctrl+Z to undo).` +
        (showText && s.captionStyle.enabled ? ' Captions are still on; untick Show under Captions if the words on the slides are enough.' : '')
    )
  }

  /** Keep the slides, move their cuts onto the narration. */
  const fitSlides = () => {
    const s = st()
    const r = fitSlidesToNarration(s.slides, s.captions, s.voiceOffsetSec, { fps: s.fps, fromIndex: syncFrom, matchText })
    if (!r) {
      notify('warn', 'There is no narration after the selected slide to fit the slides to.')
      return
    }
    if (!r.changed) {
      notify('info', 'Your slides already fit the narration.')
      return
    }
    s.setSlides(r.slides)
    const parts = [
      matchText ? `${r.matched} started on their spoken words` : '',
      r.cuts ? `${r.snapped} of ${r.cuts} other cuts landed on a pause` : ''
    ].filter(Boolean)
    notify(
      'info',
      `Retimed ${r.changed} slide${r.changed === 1 ? '' : 's'} to end at ${formatCueTime(r.endSec)}${parts.length ? `: ${parts.join(', ')}` : ''} (Ctrl+Z to undo).`
    )
  }

  /** Transcribe the voiceover on this computer with Whisper, then turn the words into captions. */
  const transcribe = async () => {
    if (!voiceSrc || tx) return
    if (captions.length && !window.confirm(`Replace the ${captions.length} current captions with a new transcription?`)) return
    txCancelled.current = false
    setTx({ phase: 'prepare', percent: 0 })
    const stop = window.speechApi.onProgress((p) => setTx(p))
    try {
      // Whisper wants 16 kHz mono: decoding into a 16 kHz context resamples for us
      const resp = await fetch(voiceSrc)
      if (!resp.ok) throw new Error(`Could not read the voiceover (HTTP ${resp.status})`)
      const buf = await new OfflineAudioContext(1, 1, 16000).decodeAudioData(await resp.arrayBuffer())
      const mono = new Float32Array(buf.length)
      for (let c = 0; c < buf.numberOfChannels; c++) {
        const ch = buf.getChannelData(c)
        for (let i = 0; i < ch.length; i++) mono[i] += ch[i] / buf.numberOfChannels
      }
      const id = await window.videoApi.beginAudio()
      const bytes = new Uint8Array(mono.buffer)
      const CHUNK = 8 * 1024 * 1024
      for (let off = 0; off < bytes.byteLength; off += CHUNK) {
        if (txCancelled.current) throw new Error('TRANSCRIBE_CANCELLED')
        await window.videoApi.appendAudio(id, bytes.subarray(off, Math.min(bytes.byteLength, off + CHUNK)))
      }
      const res = await window.speechApi.transcribe(id, whisperSize, language === 'auto' ? null : language)
      const cues = wordsToCues(res.words)
      if (!cues.length) {
        notify('warn', 'No speech was recognised in the voiceover.')
        return
      }
      st().setCaptions(cues)
      notify('info', `Transcribed ${res.words.length} words into ${cues.length} captions. Check names and spellings in the list below.`)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      if (msg.includes('TRANSCRIBE_CANCELLED')) notify('info', 'Transcription cancelled.')
      else notify('error', `Transcription failed: ${msg.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')}`)
    } finally {
      stop()
      setTx(null)
    }
  }

  const cancelTranscribe = () => {
    txCancelled.current = true
    void window.speechApi.cancel()
  }

  const exportCaptions = async () => {
    if (!captions.length) return
    // Exported times follow the timeline (where the voice starts), which is what YouTube needs
    const timeline = shiftCaptions(captions, voiceOffsetSec)
    try {
      const out = await window.projectApi.saveCaptions(serializeSrt(timeline), projectName)
      if (out) notify('info', `Saved ${out}`)
    } catch (err) {
      notify('error', `Saving captions failed: ${err instanceof Error ? err.message : String(err)}`)
    }
  }

  const extendToVoice = () => {
    if (voiceDuration === null) return
    const s = st()
    const patch = extendVideoPatch(s.slides, Math.ceil((voiceDuration + s.voiceOffsetSec) * s.fps))
    if (!patch) {
      notify('info', 'The video is already as long as the voiceover.')
      return
    }
    s.updateSlide(patch.id, { durationFrames: patch.durationFrames })
    notify('info', `Last slide extended by ${(patch.added / s.fps).toFixed(2)}s to the end of the voiceover.`)
  }

  const seekToCue = (start: number) => {
    const s = st()
    s.setCurrentFrame(Math.round((start + s.voiceOffsetSec) * s.fps))
  }

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase()
    return q ? captions.filter((c) => c.text.toLowerCase().includes(q)) : captions
  }, [captions, filter])

  return (
    <aside style={styles.panel}>
      {view === 'music' && (
        <>
      {/* ---------------- Music ---------------- */}
      <MusicSection onPickMusic={onPickMusic} busy={musicBusy} notify={notify} />

      {/* ---------------- Sound effects ---------------- */}
      <Section title="Sound effects" collapsible defaultOpen={false} aside={sfxEnabled ? pct(sfxVolume) : 'off'}>
        <label className="check">
          <input type="checkbox" checked={sfxEnabled} onChange={(e) => st().setSfxEnabled(e.target.checked)} />
          <span>Play each slide's sound effect (snap, whoosh…)</span>
        </label>
        {sfxEnabled && (
          <Slider label="Volume" value={sfxVolume} min={0} max={1} step={0.05} format={pct} onChange={(v) => st().setSfxVolume(v)} />
        )}
      </Section>
        </>
      )}

      {view === 'voice' && (
        <>
      {/* ---------------- Voiceover ---------------- */}
      <Section
        title="Voiceover"
        collapsible
        aside={voicePath ? `${basename(voicePath)}${voiceDuration !== null ? `, ${formatCueTime(voiceDuration)}` : ''}` : 'none'}
      >
        <div style={{ display: 'flex', gap: 6 }}>
          <button onClick={pickVoice} className={voicePath ? 'btn' : 'btn btn-primary'}>
            {voicePath ? 'Replace…' : 'Add voiceover…'}
          </button>
          {voicePath && (
            <button onClick={removeVoice} className="btn btn-danger">
              Remove
            </button>
          )}
        </div>
        {voiceError && <span className="hint" style={{ color: 'var(--danger)' }}>{voiceError}</span>}
        {voicePath && (
          <>
            <Slider label="Volume" value={voiceVolume} min={0} max={1} step={0.05} format={pct} onChange={(v) => st().setVoiceVolume(v)} />
            <div style={styles.grid2}>
              <label style={styles.field}>
                <span style={styles.label} title="Where the voiceover starts on the timeline, in seconds">Starts at (s)</span>
                <NumberInput
                  step={0.1}
                  value={+voiceOffsetSec.toFixed(3)}
                  onCommit={(n) => st().setVoiceOffsetSec(n)}
                  
                  title="Negative values skip into the recording"
                />
              </label>
              <div style={{ paddingLeft: 90 }}>
                <button
                  className="btn btn-sm"
                  onClick={() => st().setVoiceOffsetSec(+(st().currentFrame / st().fps).toFixed(3))}
                  title="Start the voiceover at the playhead"
                >
                  Start at playhead
                </button>
              </div>
            </div>
            <button
              className="btn btn-block"
              style={{ whiteSpace: 'normal', height: 'auto', minHeight: 28, padding: '5px 10px' }}
              onClick={extendToVoice}
              disabled={voiceDuration === null}
              title="Make the timeline last as long as the narration"
            >
              Extend last slide to the end of the voiceover
            </button>
            <label className="check" style={{ opacity: hasMusic ? 1 : 0.5 }}>
              <input type="checkbox" checked={duckMusic} onChange={(e) => st().setDuckMusic(e.target.checked)} />
              <span>Lower the music while I'm speaking</span>
            </label>
            {duckMusic && (
              <Slider
                label="Music dips to"
                value={duckAmount}
                min={0}
                max={1}
                step={0.05}
                format={(v) => (v <= 0.001 ? 'silent' : `${(20 * Math.log10(v)).toFixed(0)} dB`)}
                onChange={(v) => st().setDuckAmount(v)}
              />
            )}
            {!hasMusic && duckMusic && <span className="hint">Add music (the Music panel) to hear the ducking.</span>}
          </>
        )}
      </Section>
        </>
      )}

      {view === 'captions' && (
        <>
      {/* ---------------- Captions ---------------- */}
      <Section
        title="Captions"
        collapsible
        aside={captions.length ? `${captions.length} lines` : undefined}
        right={
          <label className="check">
            <input type="checkbox" checked={style.enabled} onChange={(e) => st().setCaptionStyle({ enabled: e.target.checked })} />
            <span>Show</span>
          </label>
        }
      >
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button onClick={importCaptions} className="btn" title="Import an .srt or .vtt file (or drop one on the window)">
            Import .srt / .vtt…
          </button>
          <button onClick={exportCaptions} disabled={!captions.length} className="btn" title="Save as .srt for YouTube closed captions">
            Export .srt
          </button>
          {captions.length > 0 && (
            <button
              onClick={() => {
                if (window.confirm(`Delete all ${captions.length} captions?`)) st().setCaptions([])
              }}
              className="btn btn-danger"
            >
              Clear
            </button>
          )}
        </div>
        {voiceSrc && (
          <div style={styles.txBox}>
            <div style={styles.grid2}>
              <label style={styles.field}>
                <span style={styles.label} title="Speech-to-text model">Model</span>
                <select value={whisperSize} onChange={(e) => setWhisperSize(e.target.value as typeof whisperSize)}  disabled={!!tx}>
                  <option value="tiny">Fast (40 MB)</option>
                  <option value="base">Balanced (80 MB)</option>
                  <option value="small">Best (250 MB)</option>
                </select>
              </label>
              <label style={styles.field}>
                <span style={styles.label}>Language</span>
                <select value={language} onChange={(e) => setLanguage(e.target.value)}  disabled={!!tx}>
                  <option value="en">English</option>
                  <option value="auto">Detect</option>
                  <option value="ja">Japanese</option>
                  <option value="ko">Korean</option>
                  <option value="zh">Chinese</option>
                  <option value="es">Spanish</option>
                  <option value="fr">French</option>
                  <option value="pt">Portuguese</option>
                </select>
              </label>
            </div>
            {tx ? (
              <>
                <div style={styles.progressTrack}>
                  <div style={{ ...styles.progressFill, width: `${tx.phase === 'prepare' ? 3 : tx.percent}%` }} />
                </div>
                <div style={styles.rowBetween}>
                  <span className="hint">
                    {tx.phase === 'prepare'
                      ? 'Preparing the audio…'
                      : tx.phase === 'download'
                        ? `Downloading the model${tx.mb ? ` (${tx.mb} MB)` : ''}, first time only… ${tx.percent}%`
                        : `Transcribing… ${tx.percent}%`}
                  </span>
                  <button onClick={cancelTranscribe} className="btn btn-danger">
                    Cancel
                  </button>
                </div>
              </>
            ) : (
              <button onClick={transcribe} className="btn btn-primary" title="Make captions from the voiceover with Whisper, running on this computer">
                <Icon name="sparkles" size={14} />
                Transcribe voiceover
              </button>
            )}
            <span className="hint">Runs on this computer: nothing is uploaded. The model downloads once.</span>
          </div>
        )}
        {captions.length === 0 && !voiceSrc && (
          <span className="hint">
            Add a voiceover above to transcribe it, or import the .srt from your narration (ElevenLabs, Whisper and
            YouTube all make them). You can also drop an .srt on the window.
          </span>
        )}
      </Section>
        </>
      )}

      {view === 'voice' && (
        <>
      {/* ---------------- Slides from the narration ---------------- */}
      <Section title="Time slides to the narration" collapsible>
        {captions.length === 0 ? (
          <span className="hint">
            To make slides that change with the narration, the app first needs its words: transcribe the voiceover or import
            its .srt in the Captions panel.{' '}
            {onOpenCaptions && (
              <button className="btn btn-sm" onClick={onOpenCaptions} style={{ marginTop: 6, display: 'block' }} data-testid="open-captions">
                Open Captions
              </button>
            )}
          </span>
        ) : (
          <>
            <div style={styles.grid2}>
              <Select
                label="One slide per"
                value={split}
                options={['sentence', 'line', 'pause'] as const}
                labels={SPLIT_LABELS}
                onChange={(v) => setSplit(v as SplitMode)}
              />
              <label style={styles.field} title="Shorter pieces are joined to the one next to them">
                <span style={styles.label} title="Shorter pieces are joined to the one next to them">Min. length (s)</span>
                <NumberInput
                  min={0}
                  max={30}
                  step={0.25}
                  value={minSec}
                  onCommit={setMinSec}
                  
                />
              </label>
            </div>
            {split === 'pause' && (
              <Slider
                label="Pause length"
                value={pauseSec}
                min={0.2}
                max={2}
                step={0.05}
                format={(v) => `${v.toFixed(2)} s`}
                onChange={setPauseSec}
              />
            )}
            <label className="check" style={{ opacity: selectedIndex > 0 ? 1 : 0.5 }} title="Keep intro slides before the selected one as they are">
              <input
                type="checkbox"
                checked={fromSelected && selectedIndex > 0}
                disabled={selectedIndex <= 0}
                onChange={(e) => setFromSelected(e.target.checked)}
              />
              <span>Only from the selected slide on{selectedIndex > 0 ? ` (slide ${selectedIndex + 1})` : ''}</span>
            </label>
            <div style={styles.txBox}>
              <button onClick={makeSlides} disabled={!segments.length} className="btn btn-primary" data-testid="make-narration-slides">
                Make {segments.length} new slide{segments.length === 1 ? '' : 's'}
              </button>
              <label className="check">
                <input type="checkbox" checked={showText} onChange={(e) => setShowText(e.target.checked)} />
                <span>Put the words on the slides</span>
              </label>
              <span className="hint">
                Each slide starts as its {SPLIT_LABELS[split].toLowerCase().replace(/ \(.*\)/, '')} is spoken and uses the
                look of slide {syncFrom + 1}. Replaces {syncFrom > 0 ? 'the slides from there on' : 'all slides'}.
              </span>
            </div>
            <div style={styles.txBox}>
              <button onClick={fitSlides} disabled={!slideCount} className="btn" data-testid="fit-narration-slides">
                Fit my {slideCount - syncFrom} slide{slideCount - syncFrom === 1 ? '' : 's'} to the narration
              </button>
              <label className="check">
                <input type="checkbox" checked={matchText} onChange={(e) => setMatchText(e.target.checked)} />
                <span>Start a slide when its text is spoken</span>
              </label>
              <span className="hint">
                Keeps your slides and their order. Cuts move to the nearest pause, quick flashes (under ½ s) keep their
                length, and the last slide ends with the narration.
              </span>
            </div>
          </>
        )}
      </Section>
        </>
      )}

      {view === 'captions' && (
        <>
      {captions.length > 0 && (
        <Section title="Caption style" collapsible defaultOpen={false} aside={MODE_LABELS[style.mode]}>
          <div style={styles.grid2}>
            <Select
              label="Show"
              value={style.mode}
              options={CAPTION_MODES}
              labels={MODE_LABELS}
              onChange={(v) => st().setCaptionStyle({ mode: v as CaptionMode })}
            />
            <Select
              label="Position"
              value={style.position}
              options={CAPTION_POSITIONS}
              onChange={(v) => st().setCaptionStyle({ position: v as CaptionPosition })}
            />
            <Select
              label="Font"
              value={style.font}
              options={FONT_CHOICES}
              labels={FONT_LABELS}
              onChange={(v) => st().setCaptionStyle({ font: v as FontChoice })}
            />
            {style.mode === 'karaoke' ? (
              <label style={styles.field}>
                <span style={styles.label}>Words at once</span>
                <NumberInput
                  min={1}
                  max={20}
                  integer
                  value={style.maxWords}
                  onCommit={(n) => st().setCaptionStyle({ maxWords: n })}
                  
                />
              </label>
            ) : (
              <div />
            )}
          </div>
          <Slider label="Size" value={style.size} min={0.4} max={2.5} step={0.05} format={(v) => `${v.toFixed(2)}×`} onChange={(v) => st().setCaptionStyle({ size: v })} />
          <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
            <ColorInput label="Text" value={style.color} onChange={(v) => st().setCaptionStyle({ color: v })} />
            <ColorInput label="Highlight" value={style.highlight} onChange={(v) => st().setCaptionStyle({ highlight: v })} />
          </div>
          <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            {(['outline', 'box', 'uppercase'] as const).map((k) => (
              <label key={k} className="check">
                <input type="checkbox" checked={style[k]} onChange={(e) => st().setCaptionStyle({ [k]: e.target.checked })} />
                <span>{k === 'box' ? 'Background box' : k === 'uppercase' ? 'UPPERCASE' : 'Outline'}</span>
              </label>
            ))}
          </div>
        </Section>
      )}

      {captions.length > 0 && <ScriptMatchForm notify={notify} />}

      {captions.length > 0 && (
        <Section title="Caption lines" collapsible aside={`${captions.length}`}>
          <div style={styles.rowBetween}>
            <div style={{ display: 'flex', gap: 4, alignItems: 'center', flexWrap: 'wrap' }} title="Move every caption earlier or later, in seconds">
              <span className="hint" style={{ margin: 0, whiteSpace: 'nowrap' }}>Shift all captions</span>
              {[-0.5, -0.1, 0.1, 0.5].map((d) => (
                <button key={d} className="btn btn-sm" onClick={() => st().setCaptions(shiftCaptions(captions, d))}>
                  {d > 0 ? `+${d}` : d}
                </button>
              ))}
            </div>
          </div>
          <input
            type="search"
            placeholder="Find in captions…"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            
          />
          <div ref={listRef} style={styles.cueList}>
            {shown.map((c) => (
              <div
                key={c.id}
                data-cue={c.id}
                style={{ ...styles.cue, ...(c.id === currentCueId ? styles.cueActive : null) }}
              >
                <div style={styles.rowBetween}>
                  <button style={styles.timeBtn} onClick={() => seekToCue(c.start)} title="Jump to this caption">
                    {formatCueTime(c.start)} → {formatCueTime(c.end)}
                  </button>
                  <button className="icon-btn" onClick={() => st().deleteCaption(c.id)} title="Delete caption">
                    ✕
                  </button>
                </div>
                <textarea
                  rows={Math.min(3, Math.max(1, Math.ceil(c.text.length / 34)))}
                  value={c.text}
                  onChange={(e) => st().updateCaption(c.id, { text: e.target.value })}
                  style={{ resize: 'vertical', fontFamily: 'inherit', fontSize: 12 }}
                />
              </div>
            ))}
          </div>
        </Section>
      )}
        </>
      )}
    </aside>
  )
}

/* ------------------------------------------------------------------ */

const pct = (v: number) => `${Math.round(v * 100)}%`

function Select({
  label,
  value,
  options,
  labels,
  onChange
}: {
  label: string
  value: string
  options: readonly string[]
  labels?: Record<string, string>
  onChange: (v: string) => void
}): JSX.Element {
  return (
    <label className="row">
      <span className="row-label">{label}</span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o} value={o}>
            {labels?.[o] ?? o.charAt(0).toUpperCase() + o.slice(1)}
          </option>
        ))}
      </select>
    </label>
  )
}

function Slider({
  label,
  value,
  min,
  max,
  step,
  format,
  onChange
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  format: (v: number) => string
  onChange: (v: number) => void
}): JSX.Element {
  return (
    <div className="row">
      <span className="row-label" title={label}>
        {label}
      </span>
      <div className="row-value">
        <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(parseFloat(e.target.value))} aria-label={label} />
        <span className="num">{format(value)}</span>
      </div>
    </div>
  )
}

function ColorInput({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }): JSX.Element {
  const full = value.length === 4 ? `#${value[1]}${value[1]}${value[2]}${value[2]}${value[3]}${value[3]}` : value
  return (
    <label className="check" style={{ color: 'var(--text-2)' }}>
      <input type="color" value={full.toLowerCase()} onChange={(e) => onChange(e.target.value)} />
      {label}
    </label>
  )
}

const styles: Record<string, React.CSSProperties> = {
  panel: {
    flex: 1,
    minHeight: 0,
    color: 'var(--text)',
    padding: '4px 14px 14px',
    display: 'flex',
    flexDirection: 'column',
    gap: 10,
    overflowY: 'auto'
  },
  section: { display: 'flex', flexDirection: 'column', gap: 6 },
  sectionTitle: { fontSize: 12, color: 'var(--text)', fontWeight: 500 },
  label: { fontSize: 12, color: 'var(--text-2)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  field: { display: 'grid', gridTemplateColumns: '82px minmax(0, 1fr)', alignItems: 'center', gap: 8, minHeight: 28, minWidth: 0 },
  grid2: { display: 'flex', flexDirection: 'column', gap: 6 },
  rowBetween: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 },
  valueTag: { fontSize: 11, color: 'var(--text-2)', fontVariantNumeric: 'tabular-nums' },
  cueList: { display: 'flex', flexDirection: 'column', gap: 4 },
  txBox: {
    display: 'flex',
    flexDirection: 'column',
    gap: 8,
    padding: 10,
    borderRadius: 'var(--radius-lg)',
    background: 'var(--bg-2)'
  },
  progressTrack: { height: 4, background: 'var(--bg-4)', borderRadius: 2, overflow: 'hidden' },
  progressFill: { height: '100%', background: 'var(--accent)', transition: 'width 150ms linear' },
  cue: {
    display: 'flex',
    flexDirection: 'column',
    gap: 4,
    padding: 6,
    borderRadius: 6,
    border: '1px solid transparent',
    background: 'var(--bg-2)'
  },
  cueActive: { border: '1px solid rgba(var(--tint), 0.35)', background: 'var(--accent-weak)' },
  timeBtn: {
    background: 'none',
    border: 'none',
    color: 'var(--text-2)',
    cursor: 'pointer',
    fontVariantNumeric: 'tabular-nums',
    fontSize: 11,
    padding: 0
  }
}
