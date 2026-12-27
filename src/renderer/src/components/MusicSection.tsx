import { useEffect, useState } from 'react'
import { useEditorStore } from '../store/useEditorStore'
import { crossfadeOverlap, musicClipEnd, musicClipName } from '../utils/musicClips'
import { analyzeMusic, fitMusicClip } from '../utils/musicAnalysis'
import { useMusicFilesVersion } from '../hooks/useMusicFiles'
import { useMixLevels } from '../hooks/useMixLevels'
import { NumberInput, Slider } from './fields'
import { Section } from './Section'
import { Icon } from './Icon'

const pct = (v: number): string => `${Math.round(v * 100)}%`
const clock = (sec: number): string => {
  const m = Math.floor(sec / 60)
  return `${m}:${String(Math.floor(sec - m * 60)).padStart(2, '0')}`
}

/**
 * The Music part of the Audio drawer: add songs, the overall volume, the list of clips on the
 * timeline, and the selected clip's own volume, fades and offset into its song.
 */
export function MusicSection({
  onPickMusic,
  busy,
  notify
}: {
  onPickMusic: () => void
  busy: boolean
  notify: (kind: 'info' | 'warn' | 'error', text: string) => void
}): JSX.Element {
  const fps = useEditorStore((s) => s.fps)
  const stored = useEditorStore((s) => s.musicClips)
  const selectedMusicId = useEditorStore((s) => s.selectedMusicId)
  // Only whether the playhead is inside the selected clip, so playing does not redraw the panel every frame
  const canSplit = useEditorStore((s) => {
    const c = s.musicClips.find((x) => x.id === s.selectedMusicId)
    return !!c && s.currentFrame > c.start && s.currentFrame < musicClipEnd(fitMusicClip(c, s.fps))
  })
  const bgmVolume = useEditorStore((s) => s.bgmVolume)
  const bgmFadeOut = useEditorStore((s) => s.bgmFadeOut)
  const st = useEditorStore.getState
  useMusicFilesVersion() // lengths below update once a song has been read
  // The clips as they really play (never past the end of their files)
  const clips = stored.map((c) => fitMusicClip(c, fps))
  const sel = clips.find((c) => c.id === selectedMusicId) ?? null
  const canCrossfade = sel !== null && clips.some((o) => crossfadeOverlap(sel, o))
  const secs = (frames: number): number => +(frames / fps).toFixed(2)
  const [replacing, setReplacing] = useState(false)

  /** Another file for the selected clip (a different song, or the same one after it was moved) */
  const replaceFile = async (id: string) => {
    if (replacing) return
    setReplacing(true)
    try {
      const picked = await window.projectApi.pickAudio()
      if (!picked) return
      try {
        const a = await analyzeMusic(picked.mediaUrl, st().fps)
        if (!(a.durationSec > 0)) throw new Error('empty')
      } catch {
        notify('error', `Could not read ${musicClipName({ src: picked.mediaUrl })}. The file may be damaged or not audio; converting to MP3 or WAV usually fixes it.`)
        return
      }
      st().replaceMusicClipFile(id, picked.mediaUrl)
    } catch (err) {
      notify('error', `Could not replace the file: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setReplacing(false)
    }
  }

  return (
    <Section title="Music" collapsible aside={clips.length ? `${clips.length} clip${clips.length === 1 ? '' : 's'}` : 'none'}>
      <div style={{ display: 'flex', gap: 6 }}>
        <button
          onClick={onPickMusic}
          className={clips.length ? 'btn' : 'btn btn-primary'}
          disabled={busy}
          title="Pick one or more songs. They are placed one after another on the timeline."
          data-testid="pick-music"
        >
          {busy ? 'Reading the songs…' : 'Add music…'}
        </button>
      </div>
      {clips.length === 0 ? (
        <span className="hint">
          Pick one or more songs. They go on the timeline one after another, where you can drag them, trim their ends, and overlap two of them to crossfade. Beats in each song are
          detected so you can snap cuts to them.
        </span>
      ) : (
        <>
          <Slider label="All music" value={bgmVolume} min={0} max={1} step={0.01} format={pct} onChange={(v) => st().setBgmVolume(v)} />
          <MatchToVoice />
          <label className="check" title="The music fades away over the last moments of the video">
            <input type="checkbox" checked={bgmFadeOut} onChange={(e) => st().setBgmFadeOut(e.target.checked)} />
            <span>Fade out at the end of the video</span>
          </label>

          <div className="group-label">Clips on the timeline</div>
          <div style={list} data-testid="music-list">
            {clips.map((c) => (
              <div
                key={c.id}
                data-music-item={c.id}
                onClick={() => st().selectMusicClip(c.id)}
                title={`${musicClipName(c)}: click to select`}
                style={{ ...item, ...(c.id === selectedMusicId ? itemOn : null) }}
              >
                <span style={{ display: 'inline-flex', color: 'var(--text-3)', flex: 'none' }}>
                  <Icon name="music" size={13} />
                </span>
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{musicClipName(c)}</span>
                <span className="num" style={{ minWidth: 0, whiteSpace: 'nowrap' }}>
                  {clock(c.start / fps)} to {clock(musicClipEnd(c) / fps)}
                </span>
                <button
                  className="icon-btn"
                  style={{ width: 22, height: 22, flex: 'none' }}
                  onClick={(e) => {
                    e.stopPropagation()
                    st().deleteMusicClip(c.id)
                  }}
                  title="Remove this clip from the timeline"
                  aria-label={`Remove ${musicClipName(c)}`}
                >
                  <Icon name="trash" size={12} />
                </button>
              </div>
            ))}
          </div>

          {sel ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }} data-testid="music-selected">
              <div className="group-label" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={musicClipName(sel)}>
                Selected clip: {musicClipName(sel)}
              </div>
              <Slider label="This clip" value={sel.volume} min={0} max={1} step={0.05} format={pct} onChange={(v) => st().updateMusicClip(sel.id, { volume: v })} />
              <label style={field} title="How long the clip takes to come up from silence at its start">
                <span style={fieldLabel}>Fade in (seconds)</span>
                <NumberInput
                  min={0}
                  max={secs(sel.duration)}
                  step={0.1}
                  value={secs(sel.fadeIn)}
                  onCommit={(n) => st().updateMusicClip(sel.id, { fadeIn: Math.round(n * fps) })}
                  style={numBox}
                  data-testid="music-fade-in"
                />
              </label>
              <label style={field} title="How long the clip takes to die away at its end">
                <span style={fieldLabel}>Fade out (seconds)</span>
                <NumberInput
                  min={0}
                  max={secs(sel.duration)}
                  step={0.1}
                  value={secs(sel.fadeOut)}
                  onCommit={(n) => st().updateMusicClip(sel.id, { fadeOut: Math.round(n * fps) })}
                  style={numBox}
                  data-testid="music-fade-out"
                />
              </label>
              <label style={field} title="Skip this many seconds at the start of the song. The clip stays where it is on the timeline.">
                <span style={fieldLabel}>Offset into the song (seconds)</span>
                <NumberInput
                  min={0}
                  max={86400}
                  step={0.1}
                  value={+sel.offsetSec.toFixed(2)}
                  onCommit={(n) => st().updateMusicClip(sel.id, { offsetSec: n })}
                  style={numBox}
                  data-testid="music-offset"
                />
              </label>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button
                  className="btn btn-sm"
                  onClick={() => st().splitMusicClipAtPlayhead(sel.id)}
                  disabled={!canSplit}
                  title={canSplit ? 'Cut this clip in two at the playhead (S)' : 'Move the playhead inside this clip, then split it there'}
                >
                  <Icon name="scissors" size={13} />
                  Split at playhead
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() => st().crossfadeMusicClip(sel.id)}
                  disabled={!canCrossfade}
                  title={
                    canCrossfade
                      ? 'Blend this clip into the one it overlaps: the earlier song fades out while the later one fades in'
                      : 'Drag this clip on the timeline so it overlaps the end of the clip before it (or the start of the one after it), then crossfade'
                  }
                >
                  <Icon name="shuffle" size={13} />
                  Crossfade
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() => void replaceFile(sel.id)}
                  disabled={replacing}
                  title="Use another file for this clip (a different song, or this one after it was moved). Its place, volume and fades stay."
                  data-testid="music-replace"
                >
                  Replace file…
                </button>
              </div>
              {!canCrossfade && clips.length > 1 && (
                <span className="hint">To blend two songs, drag one clip on the timeline so it overlaps the other, then press Crossfade.</span>
              )}
            </div>
          ) : (
            <span className="hint">Click a clip here or on the timeline to change its volume, its fades and where in the song it starts.</span>
          )}
        </>
      )}
    </Section>
  )
}

const list: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 4 }
const item: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 6,
  minHeight: 28,
  padding: '2px 4px 2px 8px',
  borderRadius: 6,
  border: '1px solid transparent',
  background: 'var(--bg-2)',
  fontSize: 12,
  cursor: 'pointer'
}
const itemOn: React.CSSProperties = { border: '1px solid rgba(var(--tint), 0.35)', background: 'var(--accent-weak)' }
const field: React.CSSProperties = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 28, minWidth: 0 }
const fieldLabel: React.CSSProperties = { fontSize: 12, color: 'var(--text-2)', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
const numBox: React.CSSProperties = { width: 76, flex: 'none' }

/**
 * "Set from the voiceover": measures the voice and the music and puts the music 20 dB under the
 * voice while it speaks, instead of leaving it to the ear (and to whatever the speakers are).
 */
function MatchToVoice(): JSX.Element | null {
  const hasVoice = useEditorStore((s) => Boolean(s.voiceSrc))
  const [asked, setAsked] = useState(false)
  const [applied, setApplied] = useState<number | null>(null)
  const [failed, setFailed] = useState(false)
  const mix = useMixLevels(asked)
  useEffect(() => {
    if (!asked || (mix.state !== 'done' && mix.state !== 'failed' && mix.state !== 'none')) return
    if (mix.state === 'done' && mix.suggested !== null) {
      useEditorStore.getState().setBgmVolume(mix.suggested)
      setApplied(mix.suggested)
    } else setFailed(true)
    setAsked(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked, mix.state])
  if (!hasVoice) return null
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <button
        className="btn btn-sm"
        style={{ alignSelf: 'flex-start' }}
        disabled={asked}
        onClick={() => {
          setApplied(null)
          setFailed(false)
          setAsked(true)
        }}
        title="Measures your voice and the music, then sets “All music” so the music is 20 dB under the voice while you speak"
        data-testid="music-match-voice"
      >
        {asked ? 'Measuring…' : 'Set from the voiceover'}
      </button>
      {applied !== null && (
        <span className="hint" data-testid="music-match-note">
          Music set to {Math.round(applied * 100)}%: 20 dB under your voice while you speak.
        </span>
      )}
      {failed && <span className="hint">Could not measure the sound. Check that the voiceover and the songs still open, and that neither is silent.</span>}
    </div>
  )
}
