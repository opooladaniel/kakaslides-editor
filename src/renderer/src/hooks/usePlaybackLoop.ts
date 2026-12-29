import { useEffect, useRef } from 'react'
import { useEditorStore, getTotalFrames } from '../store/useEditorStore'
import { Slide } from '../types/slide'
import { playSlideSfx, preloadSfx, sfxEvents, SfxEvent } from '../utils/sfxEngine'
import { duckGainAt, voiceAnalysisIfReady } from '../utils/speech'
import { endFadeGain } from '../utils/musicClips'
import { fitMusicClip } from '../utils/musicAnalysis'
import { musicClockFrame, pauseMusic, syncMusic } from '../utils/musicPlayback'
import { usePreviewMute } from '../store/usePreviewMute'

/** Sound events per slide list (recomputed only when the slides change) */
let cachedFor: { slides: Slide[]; fps: number; events: SfxEvent[] } | null = null
function eventsOf(slides: Slide[], fps: number): SfxEvent[] {
  if (!cachedFor || cachedFor.slides !== slides || cachedFor.fps !== fps)
    cachedFor = { slides, fps, events: sfxEvents(slides, fps) }
  return cachedFor.events
}

export function usePlaybackLoop(voiceRef?: React.RefObject<HTMLAudioElement | null>): void {
  const isPlaying = useEditorStore((s) => s.isPlaying)
  const fps = useEditorStore((s) => s.fps)
  const voiceSrc = useEditorStore((s) => s.voiceSrc)
  const rate = useEditorStore((s) => s.playbackRate)
  const rafId = useRef<number | null>(null)

  useEffect(() => {
    const voice = voiceRef?.current ?? null

    if (!isPlaying) {
      pauseMusic()
      voice?.pause()
      return
    }

    const initial = useEditorStore.getState()
    let anchorFrame = initial.currentFrame
    let anchorTimeMs = performance.now()
    let lastCommittedFrame = anchorFrame

    void preloadSfx(initial.slides)
    cachedFor = null // custom sounds may have finished loading: re-measure their lengths
    const fire = (ev: SfxEvent, vol: number, skip = 0) =>
      playSlideSfx(ev.slide, fps, vol, undefined, undefined, undefined, skip)
    /** Sounds already under way at `frame` (a riser leading in, a boom ringing out) */
    const fireRunningAt = (slides: Slide[], frame: number, vol: number) => {
      const t = frame / fps
      for (const ev of eventsOf(slides, fps)) {
        if (ev.timeSec > t + 0.5 / fps) break
        const skip = t - ev.timeSec
        if (skip < ev.durationSec - 0.05) fire(ev, vol, Math.max(0, skip))
      }
    }

    if (initial.sfxEnabled && rate === 1) fireRunningAt(initial.slides, anchorFrame, initial.sfxVolume)

    // Backwards shuttle: no sound (audio can't play in reverse); faster forwards: sped-up audio
    const reverse = rate < 0
    const hasAudio = !reverse && rate <= 4
    const hasVoice = Boolean(voice && voice.getAttribute('src')) && !reverse && rate <= 4
    if (voice) {
      voice.playbackRate = hasVoice ? Math.max(1, rate) : 1
      if (reverse || rate > 4) voice.pause()
    }
    if (!hasAudio) pauseMusic()

    type State = ReturnType<typeof useEditorStore.getState>
    /** The clips as they really play (never past the end of their files) */
    const clipsOf = (state: State) => state.musicClips.map((c) => fitMusicClip(c, fps))
    /** Everything the clips share: overall volume, ducking under the voice (as in the export mix), the end fade */
    const musicLevel = (state: State, frame: number): number => {
      const analysis = state.duckMusic && hasVoice ? voiceAnalysisIfReady(state.voiceSrc) : null
      const duck = analysis ? duckGainAt(analysis.regions, frame / fps - state.voiceOffsetSec, state.duckAmount) : 1
      const end = state.bgmFadeOut ? endFadeGain(frame / fps, getTotalFrames(state.slides) / fps) : 1
      if (usePreviewMute.getState().music) return 0
      return Math.max(0, Math.min(1, state.bgmVolume * duck * end))
    }

    /** Keeps the voiceover in step: it may start later than the timeline, or skip into the file. */
    const syncVoice = (frame: number, hard: boolean) => {
      if (!voice || !hasVoice) return
      const st = useEditorStore.getState()
      voice.volume = usePreviewMute.getState().voice ? 0 : Math.max(0, Math.min(1, st.voiceVolume))
      const t = frame / fps - st.voiceOffsetSec
      const dur = Number.isFinite(voice.duration) ? voice.duration : Infinity
      if (t < 0 || t >= dur) {
        if (!voice.paused) voice.pause()
        return
      }
      if (voice.paused) {
        voice.currentTime = t
        voice.play().catch(() => {})
      } else if (hard || Math.abs(voice.currentTime - t) > 0.15) {
        voice.currentTime = t
      }
    }

    /** The playhead jumped: every clip under it (and the voice) starts from the right place in its file */
    const seekAudio = (frame: number) => {
      syncVoice(frame, true)
      if (!hasAudio) return
      const state = useEditorStore.getState()
      syncMusic(clipsOf(state), frame, fps, rate, true, musicLevel(state, frame))
    }
    if (hasAudio && initial.musicClips.length) seekAudio(anchorFrame)

    const tick = (nowMs: number) => {
      const state = useEditorStore.getState()
      const { slides, sfxEnabled, sfxVolume, setCurrentFrame, setIsPlaying } = state
      const totalFrames = getTotalFrames(slides)
      const clips = hasAudio && state.musicClips.length ? clipsOf(state) : []

      // The user scrubbed / stepped / undid while playing: re-anchor to the new position
      if (state.currentFrame !== lastCommittedFrame) {
        anchorFrame = state.currentFrame
        anchorTimeMs = nowMs
        lastCommittedFrame = state.currentFrame
        seekAudio(anchorFrame)
      }

      // Music is the master clock whenever a clip is genuinely running; otherwise use wall time.
      const clock = clips.length ? musicClockFrame(clips, fps) : null
      let nextFrame: number
      if (clock !== null) {
        nextFrame = Math.max(0, clock)
        // Never step backwards by a frame or two because of clock jitter (that re-fired SFX)
        if (nextFrame < lastCommittedFrame && lastCommittedFrame - nextFrame <= 2) nextFrame = lastCommittedFrame
        // Keep the wall clock aligned so it can take over seamlessly if the audio ends first
        anchorFrame = nextFrame
        anchorTimeMs = nowMs
      } else {
        const elapsed = ((nowMs - anchorTimeMs) / 1000) * fps * rate
        nextFrame = anchorFrame + (elapsed >= 0 ? Math.floor(elapsed) : Math.ceil(elapsed))
      }

      if (reverse && nextFrame <= 0) {
        setCurrentFrame(0)
        setIsPlaying(false)
        return
      }

      if (nextFrame >= totalFrames) {
        if (state.loop && totalFrames > 1) {
          anchorFrame = 0
          anchorTimeMs = nowMs
          lastCommittedFrame = 0
          setCurrentFrame(0)
          seekAudio(0)
          if (sfxEnabled) fireRunningAt(slides, 0, sfxVolume)
          rafId.current = requestAnimationFrame(tick)
          return
        }
        setCurrentFrame(Math.max(0, totalFrames - 1))
        setIsPlaying(false)
        pauseMusic()
        return
      }

      syncVoice(nextFrame, false)
      // Clips start and stop as the playhead reaches them; volumes follow fades, ducking and edits
      if (hasAudio) syncMusic(clips, nextFrame, fps, rate, false, musicLevel(state, nextFrame))

      if (nextFrame !== lastCommittedFrame) {
        // Fire every sound whose start was crossed, so a dropped RAF never swallows a flash cut
        if (sfxEnabled && rate === 1 && nextFrame > lastCommittedFrame) {
          const t0 = (lastCommittedFrame + 0.5) / fps
          const t1 = (nextFrame + 0.5) / fps
          const crossed = eventsOf(slides, fps).filter((ev) => ev.timeSec >= t0 && ev.timeSec < t1).slice(-3)
          for (const ev of crossed) fire(ev, sfxVolume, Math.max(0, nextFrame / fps - ev.timeSec))
        }
        lastCommittedFrame = nextFrame
        setCurrentFrame(nextFrame)
      }

      rafId.current = requestAnimationFrame(tick)
    }

    rafId.current = requestAnimationFrame(tick)

    return () => {
      if (rafId.current !== null) cancelAnimationFrame(rafId.current)
      pauseMusic()
      voice?.pause()
    }
  }, [isPlaying, fps, voiceRef, voiceSrc, rate])
}
