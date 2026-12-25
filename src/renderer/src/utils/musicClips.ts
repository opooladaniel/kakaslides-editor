/*
 * Music clips: pieces of songs placed on the timeline. Everything here is plain maths on plain
 * objects (no audio, no React), so the store, the timeline, the preview, the export mix and the
 * unit tests all share one set of rules.
 */

export interface MusicClip {
  id: string
  /** The audio file (a media:// URL; saved in the project file as a path) */
  src: string
  /** Timeline frame where the clip starts */
  start: number
  /** Seconds skipped at the start of the file */
  offsetSec: number
  /** Length on the timeline, in frames. Longer than what is left of the file = "to the end of the file" */
  duration: number
  /** The clip's own volume, 0..1 (multiplied by the overall music volume) */
  volume: number
  /** Fade lengths, in frames */
  fadeIn: number
  fadeOut: number
  /**
   * The song's own tempo for the steady BPM grid, when it has been measured or typed (every clip
   * of the same song carries the same). Without it the song uses the project's one tempo.
   */
  bpm?: number
  /** Second of the song where a beat falls (the grid's anchor) */
  bpmOffsetSec?: number
}

/** A song's tempo: beats per minute and the second of the song where a beat falls */
export interface SongTempo {
  bpm: number
  offsetSec: number
}

const validBpm = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 30 && v <= 300

/**
 * The tempo the BPM grid uses for one song: its own when one of its clips carries one, otherwise
 * the project's (null when neither is set). Two songs at different speeds each get a grid that fits.
 */
export function songTempo(clips: MusicClip[], src: string, projectBpm: number, projectOffsetSec: number): SongTempo | null {
  const own = clips.find((c) => c.src === src && validBpm(c.bpm))
  if (own) return { bpm: own.bpm as number, offsetSec: Number.isFinite(own.bpmOffsetSec) ? Math.max(0, own.bpmOffsetSec as number) : 0 }
  return validBpm(projectBpm) ? { bpm: projectBpm, offsetSec: Math.max(0, projectOffsetSec || 0) } : null
}

/** Every clip of `src` with this tempo (null takes the song's own tempo away again) */
export function withSongTempo(clips: MusicClip[], src: string, tempo: SongTempo | null): MusicClip[] {
  return clips.map((c) => {
    if (c.src !== src) return c
    const { bpm: _b, bpmOffsetSec: _o, ...rest } = c
    void _b
    void _o
    return tempo && validBpm(tempo.bpm) ? { ...rest, bpm: Math.round(tempo.bpm * 100) / 100, bpmOffsetSec: Math.max(0, tempo.offsetSec || 0) } : rest
  })
}

/** 24 hours at 60 fps. A clip this long means "play to the end of the file" (projects from before clips). */
export const MAX_MUSIC_CLIP_FRAMES = 24 * 3600 * 60
export const MAX_MUSIC_CLIPS = 200
const MAX_OFFSET_SEC = 86400

const num = (v: unknown, lo: number, hi: number, dflt: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : dflt
const int = (v: unknown, lo: number, hi: number, dflt: number): number => Math.round(num(v, lo, hi, dflt))

/** True when every number of the clip is in range (the store repairs clips that are not) */
export function isValidMusicClip(c: MusicClip): boolean {
  return (
    Number.isInteger(c.start) && c.start >= 0 && c.start <= MAX_MUSIC_CLIP_FRAMES &&
    Number.isInteger(c.duration) && c.duration >= 1 && c.duration <= MAX_MUSIC_CLIP_FRAMES &&
    Number.isFinite(c.offsetSec) && c.offsetSec >= 0 && c.offsetSec <= MAX_OFFSET_SEC &&
    Number.isFinite(c.volume) && c.volume >= 0 && c.volume <= 1 &&
    Number.isInteger(c.fadeIn) && c.fadeIn >= 0 && c.fadeIn <= c.duration &&
    Number.isInteger(c.fadeOut) && c.fadeOut >= 0 && c.fadeOut <= c.duration
  )
}

/** The same clip with every number forced into range: start >= 0, at least 1 frame, fades no longer than the clip */
export function sanitizeMusicClip(c: MusicClip): MusicClip {
  if (isValidMusicClip(c)) return c
  const duration = int(c.duration, 1, MAX_MUSIC_CLIP_FRAMES, 1)
  return {
    ...c,
    start: int(c.start, 0, MAX_MUSIC_CLIP_FRAMES, 0),
    duration,
    offsetSec: num(c.offsetSec, 0, MAX_OFFSET_SEC, 0),
    volume: num(c.volume, 0, 1, 1),
    fadeIn: int(c.fadeIn, 0, duration, 0),
    fadeOut: int(c.fadeOut, 0, duration, 0)
  }
}

/** Clips in timeline order (clips that start together keep their order) */
export function sortMusicClips(clips: MusicClip[]): MusicClip[] {
  for (let i = 1; i < clips.length; i++) if (clips[i].start < clips[i - 1].start) return [...clips].sort((a, b) => a.start - b.start)
  return clips
}

/** Clips from a project file or an autosave: drops what is not a clip, repairs the rest */
export function normalizeMusicClips(input: unknown): MusicClip[] {
  if (!Array.isArray(input)) return []
  const out: MusicClip[] = []
  const ids = new Set<string>()
  for (const r of input.slice(0, MAX_MUSIC_CLIPS)) {
    if (!r || typeof r !== 'object') continue
    const c = r as Record<string, unknown>
    // Like slide media: a project file cannot point at a remote web host
    if (typeof c.src !== 'string' || !c.src || /^https?:/i.test(c.src)) continue
    let id = typeof c.id === 'string' && c.id ? c.id : crypto.randomUUID()
    if (ids.has(id)) id = crypto.randomUUID()
    ids.add(id)
    out.push(
      sanitizeMusicClip({
        id,
        src: c.src,
        start: c.start as number,
        offsetSec: c.offsetSec as number,
        duration: c.duration as number,
        volume: c.volume as number,
        fadeIn: c.fadeIn as number,
        fadeOut: c.fadeOut as number,
        ...(validBpm(c.bpm) ? { bpm: c.bpm, bpmOffsetSec: typeof c.bpmOffsetSec === 'number' && Number.isFinite(c.bpmOffsetSec) ? Math.max(0, c.bpmOffsetSec) : 0 } : null)
      })
    )
  }
  return sortMusicClips(out)
}

/**
 * The one music file of a project from before clips, as a clip: it starts with the video, skips
 * the same number of seconds and runs to the end of the file, so it sounds exactly as it did.
 */
export function legacyMusicClip(src: string, startSec?: unknown): MusicClip {
  return {
    id: 'music-1',
    src,
    start: 0,
    offsetSec: num(startSec, 0, MAX_OFFSET_SEC, 0),
    duration: MAX_MUSIC_CLIP_FRAMES,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0
  }
}

/** Music of a loaded project: its clips, or the single file of an older project turned into one clip */
export function musicClipsFromProject(d: { musicClips?: unknown; audioSrc?: string | null; bgmStartSec?: unknown }): MusicClip[] {
  if (Array.isArray(d.musicClips)) return normalizeMusicClips(d.musicClips)
  return typeof d.audioSrc === 'string' && d.audioSrc ? normalizeMusicClips([legacyMusicClip(d.audioSrc, d.bgmStartSec)]) : []
}

const clampFades = (c: MusicClip): MusicClip =>
  c.fadeIn <= c.duration && c.fadeOut <= c.duration ? c : { ...c, fadeIn: Math.min(c.fadeIn, c.duration), fadeOut: Math.min(c.fadeOut, c.duration) }

/** Frames of the file left after the clip's offset (at least 1) */
export function fileFramesLeft(clip: MusicClip, fileSec: number, fps: number): number {
  return Math.max(1, Math.min(MAX_MUSIC_CLIP_FRAMES, Math.ceil((fileSec - clip.offsetSec) * fps - 1e-6)))
}

/** The clip as it really plays: never longer than what is left of its file (when the file's length is known) */
export function fitClipToFile(clip: MusicClip, fileSec: number | undefined, fps: number): MusicClip {
  if (!(typeof fileSec === 'number' && fileSec > 0)) return clip
  const max = fileFramesLeft(clip, fileSec, fps)
  return clip.duration <= max ? clip : clampFades({ ...clip, duration: max })
}

export const musicClipEnd = (c: MusicClip): number => c.start + c.duration

/** Frame after the last clip (0 without music) */
export function musicEndFrame(clips: MusicClip[]): number {
  let end = 0
  for (const c of clips) end = Math.max(end, musicClipEnd(c))
  return end
}

/** Shape of every fade: equal power, so two songs crossfading keep a steady loudness */
export function fadeCurve(x: number): number {
  return Math.sin((Math.max(0, Math.min(1, x)) * Math.PI) / 2)
}

/** Fade level (0..1) of a clip at a timeline position in frames (fractions allowed); 0 outside the clip */
export function clipFadeGain(clip: MusicClip, frame: number): number {
  const local = frame - clip.start
  if (local < 0 || local >= clip.duration) return 0
  let g = 1
  if (clip.fadeIn > 0 && local < clip.fadeIn) g *= fadeCurve(local / clip.fadeIn)
  const left = clip.duration - local
  if (clip.fadeOut > 0 && left < clip.fadeOut) g *= fadeCurve(left / clip.fadeOut)
  return g
}

/** Level of the fade at the very end of the video: the last 0.75 s (or a third of a very short video) */
export function endFadeGain(tSec: number, totalSec: number): number {
  const fade = Math.min(0.75, totalSec / 3)
  if (!(fade > 0) || tSec <= totalSec - fade) return 1
  return Math.max(0, Math.min(1, (totalSec - tSec) / fade))
}

/** Second of the file heard at a timeline frame */
export function clipFileTime(clip: MusicClip, frame: number, fps: number): number {
  return clip.offsetSec + (frame - clip.start) / fps
}

export type RetimeMode = 'move' | 'trim-start' | 'trim-end'

/**
 * Move a clip, or drag one of its edges. Trimming never shows more than the file has: the left edge
 * stops at the start of the file, the right edge at its end (when the file's length is known).
 */
export function retimeMusicClip(clip: MusicClip, start: number, duration: number, mode: RetimeMode, fps: number, fileSec?: number): MusicClip {
  const end0 = musicClipEnd(clip)
  if (mode === 'move') {
    const s = Math.max(0, Math.min(MAX_MUSIC_CLIP_FRAMES, Math.round(start)))
    return s === clip.start ? clip : { ...clip, start: s }
  }
  if (mode === 'trim-start') {
    const earliest = Math.max(0, clip.start - Math.floor(clip.offsetSec * fps + 1e-6))
    const s = Math.max(earliest, Math.min(end0 - 1, Math.round(start)))
    if (s === clip.start) return clip
    const offsetSec = Math.max(0, clip.offsetSec + (s - clip.start) / fps)
    return clampFades({ ...clip, start: s, duration: end0 - s, offsetSec: offsetSec < 1e-9 ? 0 : offsetSec })
  }
  const max = typeof fileSec === 'number' && fileSec > 0 ? fileFramesLeft(clip, fileSec, fps) : MAX_MUSIC_CLIP_FRAMES
  const d = Math.max(1, Math.min(max, Math.round(duration)))
  return d === clip.duration ? clip : clampFades({ ...clip, duration: d })
}

/** Cuts a clip in two at a timeline frame (null when the frame is not inside it). The cut itself is seamless. */
export function splitMusicClip(clip: MusicClip, frame: number, fps: number, newId: string): [MusicClip, MusicClip] | null {
  const cut = Math.round(frame) - clip.start
  if (cut <= 0 || cut >= clip.duration) return null
  const first = clampFades({ ...clip, duration: cut, fadeOut: 0 })
  const second = clampFades({ ...clip, id: newId, start: clip.start + cut, offsetSec: clip.offsetSec + cut / fps, duration: clip.duration - cut, fadeIn: 0 })
  return [first, second]
}

/** Frames two clips share where the earlier one ends inside the later one (0 = nothing to crossfade) */
export function crossfadeOverlap(a: MusicClip, b: MusicClip): { earlier: MusicClip; later: MusicClip; frames: number } | null {
  if (a.id === b.id || a.start === b.start) return null
  const [earlier, later] = a.start < b.start ? [a, b] : [b, a]
  const eEnd = musicClipEnd(earlier)
  if (later.start >= eEnd || musicClipEnd(later) <= eEnd) return null
  return { earlier, later, frames: eEnd - later.start }
}

/**
 * Crossfade a clip with every clip it overlaps: the earlier clip fades out and the later one fades
 * in over exactly the frames they share. Returns the new list and how many crossfades were made.
 */
export function crossfadeMusicClip(clips: MusicClip[], id: string): { clips: MusicClip[]; count: number } {
  const me = clips.find((c) => c.id === id)
  if (!me) return { clips, count: 0 }
  const patch = new Map<string, Partial<MusicClip>>()
  let count = 0
  for (const other of clips) {
    const o = crossfadeOverlap(me, other)
    if (!o) continue
    count++
    patch.set(o.earlier.id, { ...patch.get(o.earlier.id), fadeOut: o.frames })
    patch.set(o.later.id, { ...patch.get(o.later.id), fadeIn: o.frames })
  }
  return count ? { clips: clips.map((c) => (patch.has(c.id) ? clampFades({ ...c, ...patch.get(c.id) }) : c)), count } : { clips, count }
}

/**
 * New clips for added files, one after another. They start at the playhead when that is past all
 * the music already there; otherwise right after the last clip, so nothing overlaps by accident.
 */
export function placeNewMusicClips(
  existing: MusicClip[],
  files: { src: string; fileSec: number }[],
  playhead: number,
  fps: number,
  makeId: () => string = () => crypto.randomUUID()
): MusicClip[] {
  // The first song goes under the video from its start; later ones from the playhead, or after the music already there
  let at = existing.length ? Math.max(0, Math.round(playhead), musicEndFrame(existing)) : 0
  const out: MusicClip[] = []
  for (const f of files) {
    const clip: MusicClip = { id: makeId(), src: f.src, start: at, offsetSec: 0, duration: 1, volume: 1, fadeIn: 0, fadeOut: 0 }
    clip.duration = fileFramesLeft(clip, f.fileSec, fps)
    out.push(clip)
    at += clip.duration
  }
  return out
}

/** Row of each clip on the timeline lane: clips that overlap in time get their own rows */
export function packMusicRows(clips: MusicClip[]): Map<string, number> {
  const rows: number[] = [] // end frame of each row
  const out = new Map<string, number>()
  for (const c of [...clips].sort((a, b) => a.start - b.start)) {
    let r = rows.findIndex((end) => end <= c.start)
    if (r === -1) {
      r = rows.length
      rows.push(0)
    }
    rows[r] = musicClipEnd(c)
    out.set(c.id, r)
  }
  return out
}

/** Beats of a clip's file (in file frames) as timeline frames, kept to the part the clip plays */
export function clipBeatsOnTimeline(clip: MusicClip, fileBeatFrames: number[], fps: number): number[] {
  const offsetFrames = Math.round(clip.offsetSec * fps)
  const end = musicClipEnd(clip)
  const out: number[] = []
  for (const b of fileBeatFrames) {
    const f = clip.start + b - offsetFrames
    if (f > 0 && f >= clip.start && f < end) out.push(f)
  }
  return out
}

/** Several sorted beat lists as one sorted list without repeats */
export function mergeBeats(lists: number[][]): number[] {
  if (lists.length === 1) return lists[0]
  const all = ([] as number[]).concat(...lists).sort((a, b) => a - b)
  return all.filter((f, i) => i === 0 || f !== all[i - 1])
}

/**
 * Clips after a frame-rate change. Audio cannot run faster or slower, so every clip keeps its
 * length in seconds. With `retime` (slides keep their real-time lengths) the start scales too;
 * without it the start stays on the same frame, next to the slide it was lined up with.
 */
export function rescaleMusicClips(clips: MusicClip[], ratio: number, retime: boolean): MusicClip[] {
  if (!(ratio > 0) || ratio === 1) return clips
  const scale = (n: number, lo: number) => Math.max(lo, Math.min(MAX_MUSIC_CLIP_FRAMES, Math.round(n * ratio)))
  return clips.map((c) => {
    const duration = scale(c.duration, 1)
    return {
      ...c,
      start: retime ? scale(c.start, 0) : c.start,
      duration,
      fadeIn: Math.min(duration, scale(c.fadeIn, 0)),
      fadeOut: Math.min(duration, scale(c.fadeOut, 0))
    }
  })
}

/** The part of a clip heard inside an export range (seconds), or null when it is not heard at all */
export function clipMixWindow(
  clip: MusicClip,
  fps: number,
  rangeStartSec: number,
  rangeDurSec: number
): { outAt: number; fileAt: number; dur: number } | null {
  const cs = clip.start / fps
  const a = Math.max(cs, rangeStartSec)
  const b = Math.min(musicClipEnd(clip) / fps, rangeStartSec + rangeDurSec)
  if (b - a <= 1e-9) return null
  return { outAt: a - rangeStartSec, fileAt: clip.offsetSec + (a - cs), dur: b - a }
}

/**
 * Fade automation for a clip inside an export range: curves of fade levels (see clipFadeGain) with
 * the output second where each starts and how long it lasts. Empty when no fade falls in the range.
 */
export function clipFadeCurves(
  clip: MusicClip,
  fps: number,
  rangeStartSec: number,
  rangeDurSec: number,
  pointsPerSec = 200
): { at: number; dur: number; values: Float32Array }[] {
  const win = clipMixWindow(clip, fps, rangeStartSec, rangeDurSec)
  if (!win || (clip.fadeIn <= 0 && clip.fadeOut <= 0)) return []
  const cs = clip.start / fps
  const ce = musicClipEnd(clip) / fps
  // Fade regions on the timeline (seconds); merged into one when they touch or overlap
  let regions: [number, number][] = []
  if (clip.fadeIn > 0) regions.push([cs, cs + clip.fadeIn / fps])
  if (clip.fadeOut > 0) regions.push([ce - clip.fadeOut / fps, ce])
  if (regions.length === 2 && regions[0][1] >= regions[1][0] - 1e-3) regions = [[cs, ce]]
  const w0 = rangeStartSec + win.outAt
  const w1 = w0 + win.dur
  const out: { at: number; dur: number; values: Float32Array }[] = []
  for (const [r0, r1] of regions) {
    const t0 = Math.max(r0, w0)
    const t1 = Math.min(r1, w1)
    if (t1 - t0 <= 1e-6) continue
    const n = Math.max(2, Math.ceil((t1 - t0) * pointsPerSec) + 1)
    const values = new Float32Array(n)
    for (let i = 0; i < n; i++) {
      const t = t0 + ((t1 - t0) * i) / (n - 1)
      // The very end of the clip is silence (clipFadeGain is 0 from there on anyway)
      values[i] = t >= ce ? 0 : clipFadeGain(clip, t * fps)
    }
    out.push({ at: t0 - rangeStartSec, dur: t1 - t0, values })
  }
  return out
}

/** File name of a clip for lists and messages */
export function musicClipName(clip: Pick<MusicClip, 'src'>): string {
  let p = clip.src
  const i = p.indexOf('path=')
  if (i !== -1) {
    try {
      p = decodeURIComponent(p.slice(i + 5))
    } catch {
      /* keep the raw text */
    }
  }
  p = p.replace(/\\/g, '/')
  return p.slice(p.lastIndexOf('/') + 1) || 'music'
}
