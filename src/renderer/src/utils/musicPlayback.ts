import { MusicClip, clipFadeGain, clipFileTime, musicClipEnd } from './musicClips'

/*
 * Preview playback of the music clips. Each clip that is playing, or about to, gets its own
 * <audio> element (songs are streamed, never decoded whole, so long projects stay light). The
 * export does not use this: it mixes the clips sample by sample (see renderMixedAudio).
 */

/** A clip gets its element this long before it starts, so it can start on time */
const PREROLL_SEC = 2
/** A clip that has drifted this far from where it should be is put back in place */
const DRIFT_SEC = 0.15

interface Player {
  el: HTMLAudioElement
  src: string
}

const players = new Map<string, Player>() // by clip id

function release(p: Player): void {
  p.el.pause()
  p.el.removeAttribute('src')
  p.el.load() // lets the browser drop the file
}

let tap: { ctx: AudioContext; dest: MediaStreamAudioDestinationNode } | null = null

/**
 * For automated tests: from now on the preview's music goes into the returned stream instead of
 * the speakers, so a test can record exactly what would be heard (timing, fades, gaps) in real time.
 */
export function tapMusicForTests(): { stream: MediaStream; ctx: AudioContext } {
  if (!tap) {
    for (const [id, p] of players) {
      players.delete(id)
      release(p)
    }
    const ctx = new AudioContext()
    tap = { ctx, dest: ctx.createMediaStreamDestination() }
    // A source that is always running, so the stream has sound frames (silence) before any clip plays
    const keep = ctx.createConstantSource()
    const mute = ctx.createGain()
    mute.gain.value = 0
    keep.connect(mute).connect(tap.dest)
    keep.start()
  }
  return { stream: tap.dest.stream, ctx: tap.ctx }
}

function make(src: string): Player {
  const el = new Audio()
  if (tap) {
    el.crossOrigin = 'anonymous'
    tap.ctx.createMediaElementSource(el).connect(tap.dest)
  }
  el.preload = 'auto'
  ;(el as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = true
  el.src = src
  return { el, src }
}

const running = (el: HTMLAudioElement): boolean => !el.paused && !el.seeking && !el.ended && el.readyState >= 2

/**
 * Brings every clip's audio in line with the playhead.
 *  - `hard`: the playhead jumped (play pressed, scrub, loop): every playing clip seeks to its place
 *  - otherwise only clips that are starting, stopping or have drifted are touched
 * `level(clip)` is everything but the clip's own volume and fades (overall volume, ducking, end fade).
 */
export function syncMusic(clips: MusicClip[], frame: number, fps: number, rate: number, hard: boolean, level: number): void {
  const wantedIds = new Set<string>()
  const preroll = PREROLL_SEC * fps * Math.max(1, rate)
  const active: MusicClip[] = []
  const soon: MusicClip[] = []
  for (const c of clips) {
    if (frame >= musicClipEnd(c) || frame < c.start - preroll) continue
    wantedIds.add(c.id)
    ;(frame >= c.start ? active : soon).push(c)
  }
  // Elements of clips that are over: a clip that carries straight on in the same file (the second
  // half of a split) takes one over, so a cut that changes nothing is not heard
  const orphans: Player[] = []
  for (const [id, p] of players) {
    const clip = wantedIds.has(id) ? clips.find((c) => c.id === id) : undefined
    if (clip && clip.src === p.src) continue
    players.delete(id)
    orphans.push(p)
  }

  for (const c of active) {
    const t = clipFileTime(c, frame, fps)
    let p = players.get(c.id)
    if (!hard && (!p || p.el.paused)) {
      const i = orphans.findIndex((o) => o.src === c.src && running(o.el) && Math.abs(o.el.currentTime - t) < DRIFT_SEC)
      if (i !== -1) {
        if (p) release(p)
        p = orphans.splice(i, 1)[0]
        players.set(c.id, p)
      }
    }
    if (!p) {
      p = make(c.src)
      players.set(c.id, p)
    }
    const el = p.el
    el.playbackRate = Math.max(1, rate)
    el.volume = Math.max(0, Math.min(1, level * c.volume * clipFadeGain(c, frame)))
    if (Number.isFinite(el.duration) && t >= el.duration) {
      // The clip is longer than its file: nothing left to play
      if (!el.paused) el.pause()
      continue
    }
    if (el.paused) {
      el.currentTime = Math.max(0, t)
      el.play().catch(() => {})
    } else if (hard || Math.abs(el.currentTime - t) > DRIFT_SEC * Math.max(1, rate)) {
      el.currentTime = Math.max(0, t)
    }
  }

  for (const c of soon) {
    let p = players.get(c.id)
    if (!p) {
      p = make(c.src)
      players.set(c.id, p)
    }
    // Waiting at its first sample
    if (!p.el.paused) p.el.pause()
    if (Math.abs(p.el.currentTime - c.offsetSec) > 0.01) p.el.currentTime = c.offsetSec
  }

  for (const o of orphans) release(o)
}

/**
 * The timeline frame according to the music that is really playing (the audio card's clock), or
 * null when no clip is running. The picture follows this, so sound and picture cannot drift apart.
 */
export function musicClockFrame(clips: MusicClip[], fps: number): number | null {
  for (const c of clips) {
    const p = players.get(c.id)
    if (!p || !running(p.el)) continue
    // +1e-6: currentTime right after a seek can be a hair below the target frame's time
    return c.start + Math.floor((p.el.currentTime - c.offsetSec) * fps + 1e-6)
  }
  return null
}

/** Pauses the music (elements near the playhead are kept so play starts quickly again) */
export function pauseMusic(): void {
  for (const p of players.values()) p.el.pause()
}

/** Drops every element (the clips were removed, or the project was replaced) */
export function releaseMusic(keep?: MusicClip[]): void {
  for (const [id, p] of players) {
    if (keep?.some((c) => c.id === id && c.src === p.src)) continue
    players.delete(id)
    release(p)
  }
}

/** What each clip's player is doing right now (for automated tests) */
export function musicDebug(): { id: string; src: string; paused: boolean; currentTime: number; volume: number; rate: number; readyState: number }[] {
  return [...players].map(([id, p]) => ({
    id,
    src: p.src,
    paused: p.el.paused,
    currentTime: p.el.currentTime,
    volume: p.el.volume,
    rate: p.el.playbackRate,
    readyState: p.el.readyState
  }))
}
