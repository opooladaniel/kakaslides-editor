import { useEffect, useMemo, useState } from 'react'
import { useEditorStore } from '../store/useEditorStore'
import { fitMusicClip } from '../utils/musicAnalysis'
import { MixLevels, measureMixLevels } from '../utils/mixLevels'
import { musicUnderVoiceDb, musicVolumeFor } from '../utils/loudness'

export interface MixCheck {
  state: 'none' | 'measuring' | 'done' | 'failed'
  levels: MixLevels | null
  /** How far the music is under the voice while it speaks, in dB (null: one of them is missing or silent) */
  gapDb: number | null
  /** The "All music" volume that would put it 20 dB under */
  suggested: number | null
}

/**
 * The music measured against the voiceover, for the current project. Only works while `active`
 * (measuring decodes the files), and only when the project has both a voiceover and music.
 */
export function useMixLevels(active: boolean): MixCheck {
  const slides = useEditorStore((s) => s.slides)
  const fps = useEditorStore((s) => s.fps)
  const musicClips = useEditorStore((s) => s.musicClips)
  const voiceSrc = useEditorStore((s) => s.voiceSrc)
  const voiceVolume = useEditorStore((s) => s.voiceVolume)
  const voiceOffsetSec = useEditorStore((s) => s.voiceOffsetSec)
  const bgmVolume = useEditorStore((s) => s.bgmVolume)
  const duckMusic = useEditorStore((s) => s.duckMusic)
  const duckAmount = useEditorStore((s) => s.duckAmount)
  // Only the length of the video matters here, not what is on the slides
  const frames = slides.reduce((n, x) => n + Math.max(1, x.durationFrames), 0)
  const [result, setResult] = useState<{ key: string; state: 'measuring' | 'done' | 'failed'; levels: MixLevels | null }>({ key: '', state: 'measuring', levels: null })
  const has = Boolean(voiceSrc) && musicClips.length > 0
  const key = useMemo(() => JSON.stringify([frames, fps, musicClips, voiceSrc, voiceVolume, voiceOffsetSec]), [frames, fps, musicClips, voiceSrc, voiceVolume, voiceOffsetSec])

  useEffect(() => {
    if (!active || !has || !voiceSrc) return
    let alive = true
    setResult({ key, state: 'measuring', levels: null })
    const st = useEditorStore.getState()
    measureMixLevels(st.slides, st.fps, {
      musicClips: st.musicClips.map((c) => fitMusicClip(c, st.fps)),
      voice: { src: voiceSrc, volume: st.voiceVolume, offsetSec: st.voiceOffsetSec, duck: false, duckAmount: 1 }
    })
      .then((levels) => alive && setResult({ key, state: 'done', levels }))
      .catch((err) => {
        console.warn('Could not measure the sound levels:', err)
        if (alive) setResult({ key, state: 'failed', levels: null })
      })
    return () => {
      alive = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, has, key])

  if (!active || !has) return { state: 'none', levels: null, gapDb: null, suggested: null }
  if (result.key !== key || result.state !== 'done' || !result.levels) return { state: result.key === key ? result.state : 'measuring', levels: null, gapDb: null, suggested: null }
  const { voice, music } = result.levels
  if (voice === null || music === null) return { state: 'done', levels: result.levels, gapDb: null, suggested: null }
  return {
    state: 'done',
    levels: result.levels,
    gapDb: musicUnderVoiceDb(voice, music, bgmVolume, duckMusic, duckAmount),
    suggested: musicVolumeFor(voice, music, duckMusic, duckAmount)
  }
}
