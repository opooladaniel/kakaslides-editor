import { SfxType, Slide } from '../types/slide'
import { animationFramesOf } from './timeline'
import { detectSpeech, scheduleDucking } from './speech'
import { SFX_SAMPLES } from './sfxSamples'
import { MusicClip, clipFadeCurves, clipMixWindow, legacyMusicClip, musicClipName } from './musicClips'

let sharedAudioCtx: AudioContext | null = null

function getAudioContext(): AudioContext {
  if (!sharedAudioCtx) {
    sharedAudioCtx = new AudioContext()
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume().catch(() => {})
  }
  return sharedAudioCtx
}

/** Small seeded PRNG so a given SFX sounds identical in preview and in every export. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}


/**
 * Schedules a synthesized Shaft-style SFX at `startTime` on any AudioContext or OfflineAudioContext.
 */
export interface SfxParams {
  /** Length of stretchable effects (typing) in seconds */
  durationSec?: number
  /** Number of key clicks for 'typing' */
  count?: number
  /** Audio file for 'custom' */
  src?: string
  /** Start this many seconds into the sound (it began before the playhead / mix range) */
  skipSec?: number
}

// ---------------------------------------------------------------------------------------------
// Built-in samples (scripts/sfx) and the user's own sound files
// ---------------------------------------------------------------------------------------------

/** Samples are mastered loud; this keeps them level with music at the same volume setting */
const SAMPLE_GAIN = 0.85
const sampleBuffers = new Map<string, AudioBuffer>()
let samplesLoading: Promise<void> | null = null

function base64ToBuffer(b64: string): ArrayBuffer {
  const bin = atob(b64)
  const out = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i)
  return out.buffer
}

/** Decodes the built-in sounds once (real recordings, see scripts/sfx/CREDITS.md). */
export function loadBuiltInSfx(): Promise<void> {
  if (!samplesLoading) {
    samplesLoading = (async () => {
      const ctx = new OfflineAudioContext(2, 1, 48000)
      await Promise.all(
        Object.entries(SFX_SAMPLES).map(async ([name, b64]) => {
          try {
            sampleBuffers.set(name, await ctx.decodeAudioData(base64ToBuffer(b64)))
          } catch {
            /* keep the synth fallback for this one */
          }
        })
      )
    })()
  }
  return samplesLoading
}

const customBuffers = new Map<string, AudioBuffer>()
const customLoading = new Map<string, Promise<AudioBuffer | null>>()
const customErrors = new Map<string, string>()

/** Loads (once) a sound file the user picked for a slide. Resolves null when it can't be read. */
export function loadCustomSfx(src: string): Promise<AudioBuffer | null> {
  let job = customLoading.get(src)
  if (!job) {
    job = (async () => {
      try {
        const resp = await fetch(src)
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
        const buf = await new OfflineAudioContext(2, 1, 48000).decodeAudioData(await resp.arrayBuffer())
        customBuffers.set(src, buf)
        customErrors.delete(src)
        return buf
      } catch (err) {
        customErrors.set(src, err instanceof Error ? err.message : String(err))
        customLoading.delete(src) // let a later attempt retry (the file may come back)
        return null
      }
    })()
    customLoading.set(src, job)
  }
  return job
}

/** Length of a loaded custom sound, or null while it isn't loaded */
export function customSfxDuration(src: string): number | null {
  return customBuffers.get(src)?.duration ?? null
}

/** Loads every sound the slides use, so playback and export never wait or skip one. */
export async function preloadSfx(slides: Slide[]): Promise<void> {
  const jobs: Promise<unknown>[] = [loadBuiltInSfx()]
  for (const s of slides) if (s.sfx === 'custom' && s.sfxSrc) jobs.push(loadCustomSfx(s.sfxSrc))
  await Promise.all(jobs)
}

/** Seconds a sound starts before its slide, so its peak lands on the cut */
const LEAD_SEC: Partial<Record<SfxType, number>> = { whoosh: 0.27, swish: 0.15 }

export interface SfxEvent {
  slide: Slide
  index: number
  /** Timeline second the sound starts (negative for a lead-in on the first slide) */
  timeSec: number
  durationSec: number
}

function sfxDurationSec(slide: Slide, fps: number): number {
  if (slide.sfx === 'typing') return (sfxParamsFor(slide, fps).durationSec ?? 0.6) + 0.35
  if (slide.sfx === 'custom') return (slide.sfxSrc && customBuffers.get(slide.sfxSrc)?.duration) || 2
  return sampleBuffers.get(slide.sfx ?? '')?.duration ?? 0.5
}

/** When every slide's sound plays, sorted by time. Per-slide offsets and lead-ins included. */
export function sfxEvents(slides: Slide[], fps: number): SfxEvent[] {
  const out: SfxEvent[] = []
  let cursor = 0
  slides.forEach((slide, index) => {
    const start = cursor
    cursor += Math.max(1, slide.durationFrames)
    if (!slide.sfx || slide.sfx === 'none') return
    if (slide.sfx === 'custom' && !slide.sfxSrc) return
    out.push({
      slide,
      index,
      timeSec: start / fps + (slide.sfxOffset ?? 0) - (LEAD_SEC[slide.sfx] ?? 0),
      durationSec: sfxDurationSec(slide, fps)
    })
  })
  return out.sort((a, b) => a.timeSec - b.timeSec)
}

/** Plays one slide's sound with its own volume. `skipSec` starts part-way into it. */
export function playSlideSfx(
  slide: Slide,
  fps: number,
  masterVolume: number,
  audioCtx?: BaseAudioContext,
  destinationNode?: AudioNode,
  startTime?: number,
  skipSec = 0
): void {
  playSfx(slide.sfx, masterVolume * (slide.sfxGain ?? 1), audioCtx, destinationNode, startTime, {
    ...sfxParamsFor(slide, fps),
    src: slide.sfxSrc,
    skipSec
  })
}

function playBuffer(
  ctx: BaseAudioContext,
  buf: AudioBuffer,
  dest: AudioNode,
  when: number,
  skip: number,
  gain: number,
  rate = 1
): void {
  if (skip >= buf.duration || gain <= 0) return
  const src = ctx.createBufferSource()
  src.buffer = buf
  src.playbackRate.value = rate
  const g = ctx.createGain()
  g.gain.value = gain
  src.connect(g)
  g.connect(dest)
  src.start(Math.max(0, when), skip)
}

/** Schedules a sound effect at `startTime` on any AudioContext or OfflineAudioContext. */
export function playSfx(
  type: SfxType | undefined,
  volume = 0.7,
  audioCtx?: BaseAudioContext,
  destinationNode?: AudioNode,
  startTime?: number,
  params: SfxParams = {}
): void {
  if (!type || type === 'none') return
  const ctx = audioCtx ?? getAudioContext()
  const dest = destinationNode ?? ctx.destination
  const now = startTime ?? ctx.currentTime
  const vol = Math.max(0, Math.min(2, volume))
  const skip = Math.max(0, params.skipSec ?? 0)

  if (type === 'custom') {
    const buf = params.src ? customBuffers.get(params.src) : undefined
    if (buf) playBuffer(ctx, buf, dest, now, skip, vol)
    else if (params.src) void loadCustomSfx(params.src) // ready by the next play
    return
  }

  if (type === 'typing') {
    const keys = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => sampleBuffers.get(`key${i}`)).filter((b): b is AudioBuffer => !!b)
    if (keys.length) {
      const count = Math.max(1, Math.min(64, Math.round(params.count ?? 8)))
      const span = Math.max(0.05, params.durationSec ?? 0.6)
      const rand = mulberry32(83)
      for (let i = 0; i < count; i++) {
        const at = (i / count) * span + rand() * Math.min(0.02, span / count / 3)
        const key = keys[Math.floor(rand() * keys.length)]
        const rate = 0.94 + rand() * 0.12
        const g = 0.6 + rand() * 0.35
        if (at < skip) continue
        playBuffer(ctx, key, dest, now + at - skip, 0, vol * SAMPLE_GAIN * g, rate)
      }
      return
    }
  }

  const buf = sampleBuffers.get(type)
  if (buf) playBuffer(ctx, buf, dest, now, skip, vol * SAMPLE_GAIN)
  else void loadBuiltInSfx() // still decoding (only possible in the first moment after launch)
}

/** Per-slide SFX parameters, e.g. typing clicks that follow the typewriter reveal. */
export function sfxParamsFor(slide: Slide, fps: number): SfxParams {
  if (slide.sfx !== 'typing') return {}
  const chars = Array.from(slide.text.replace(/\s+/g, '')).length
  const frames =
    slide.animation === 'typewriter' ? animationFramesOf(slide) : Math.max(1, Math.round(slide.durationFrames * 0.6))
  return { durationSec: frames / fps, count: Math.max(1, Math.min(chars || 6, 48)) }
}

/**
 * Encodes channel data as a 16-bit PCM WAV, yielded in pieces of about `chunkBytes`, so a long
 * mix never needs one giant buffer (or one giant IPC message).
 */
export function* encodeWavChunks(
  channels: Float32Array[],
  sampleRate: number,
  chunkBytes = 8 * 1024 * 1024
): Generator<Uint8Array> {
  const numChannels = Math.max(1, channels.length)
  const frames = channels[0]?.length ?? 0
  const dataBytes = frames * numChannels * 2
  const header = new DataView(new ArrayBuffer(44))
  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) header.setUint8(offset + i, str.charCodeAt(i))
  }
  writeStr(0, 'RIFF')
  header.setUint32(4, 36 + dataBytes, true)
  writeStr(8, 'WAVE')
  writeStr(12, 'fmt ')
  header.setUint32(16, 16, true)
  header.setUint16(20, 1, true)
  header.setUint16(22, numChannels, true)
  header.setUint32(24, sampleRate, true)
  header.setUint32(28, sampleRate * numChannels * 2, true)
  header.setUint16(32, numChannels * 2, true)
  header.setUint16(34, 16, true)
  writeStr(36, 'data')
  header.setUint32(40, dataBytes, true)
  yield new Uint8Array(header.buffer)

  const framesPerChunk = Math.max(1, Math.floor(chunkBytes / (numChannels * 2)))
  for (let start = 0; start < frames; start += framesPerChunk) {
    const end = Math.min(frames, start + framesPerChunk)
    const out = new DataView(new ArrayBuffer((end - start) * numChannels * 2))
    let offset = 0
    for (let i = start; i < end; i++) {
      for (let c = 0; c < numChannels; c++) {
        const v = Math.max(-1, Math.min(1, channels[c][i]))
        out.setInt16(offset, v < 0 ? v * 0x8000 : v * 0x7fff, true)
        offset += 2
      }
    }
    yield new Uint8Array(out.buffer)
  }
}

/** Encodes a whole AudioBuffer as one WAV (fine for short clips and tests). */
export function encodeWav(buffer: AudioBuffer): Uint8Array {
  const channels: Float32Array[] = []
  for (let c = 0; c < buffer.numberOfChannels; c++) channels.push(buffer.getChannelData(c))
  const parts = [...encodeWavChunks(channels, buffer.sampleRate, Number.MAX_SAFE_INTEGER)]
  const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0))
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.byteLength
  }
  return out
}

export interface MixOptions {
  sfxEnabled: boolean
  sfxVolume: number
  /** Overall music volume (each clip also has its own) */
  bgmVolume: number
  /** Music on the timeline */
  musicClips?: MusicClip[]
  /** Older way to ask for music: one file from the start of the video. Used when `musicClips` is not given. */
  audioSrc?: string | null
  /** With `audioSrc`: skip this many seconds at the start of the file */
  bgmStartSec?: number
  /** Fade the music out over the last ~0.75 s of the video */
  bgmFadeOut?: boolean
  /** Only mix timeline frames [from, to) */
  range?: { from: number; to: number }
  /** A one-channel file exactly as loud as when the whole file is decoded, in a short range too (for measuring) */
  trueLevel?: boolean
  /** Bring the finished mix to this loudness (LUFS) by turning all of it up or down. Exports only. */
  targetLufs?: number
  /** Voiceover track */
  voice?: {
    src: string
    volume: number
    /** Timeline second where the voice file starts (negative = skip into the file) */
    offsetSec: number
    /** Lower the music while the voice speaks */
    duck: boolean
    /** Music level while ducked, 0..1 */
    duckAmount: number
  } | null
}

/*
 * Decoded audio is kept for a little while after an export, because decoding a long voiceover
 * takes seconds and exports come in bursts (a queue, "each slide as its own file", a re-export
 * after a fix). The key includes the file's size and a sample of its bytes, so a file that was
 * replaced on disk is decoded again.
 */
const decodeCache = new Map<string, { buf: AudioBuffer; bytes: number }>()
let decodeCacheTimer: ReturnType<typeof setTimeout> | undefined
const DECODE_CACHE_MAX_BYTES = 1024 * 1024 * 1024
const DECODE_CACHE_IDLE_MS = 90_000

function fingerprint(data: ArrayBuffer): string {
  const v = new Uint8Array(data)
  let h = 2166136261
  const step = Math.max(1, Math.floor(v.length / 4096))
  for (let i = 0; i < v.length; i += step) h = Math.imul(h ^ v[i], 16777619)
  for (let i = Math.max(0, v.length - 4096); i < v.length; i++) h = Math.imul(h ^ v[i], 16777619)
  return `${v.length}:${(h >>> 0).toString(16)}`
}

function touchDecodeCache(): void {
  clearTimeout(decodeCacheTimer)
  decodeCacheTimer = setTimeout(() => decodeCache.clear(), DECODE_CACHE_IDLE_MS)
}

async function decodeOrThrow(ctx: BaseAudioContext, src: string, what: string): Promise<AudioBuffer> {
  try {
    const resp = await fetch(src)
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`)
    const data = await resp.arrayBuffer()
    const key = `${src}@${ctx.sampleRate}#${fingerprint(data)}`
    const hit = decodeCache.get(key)
    touchDecodeCache()
    if (hit) return hit.buf
    const buf = await ctx.decodeAudioData(data)
    const bytes = buf.length * buf.numberOfChannels * 4
    let total = bytes
    for (const e of decodeCache.values()) total += e.bytes
    for (const [k, e] of decodeCache) {
      if (total <= DECODE_CACHE_MAX_BYTES) break
      decodeCache.delete(k)
      total -= e.bytes
    }
    if (bytes <= DECODE_CACHE_MAX_BYTES) decodeCache.set(key, { buf, bytes })
    return buf
  } catch (err) {
    throw new Error(
      `Could not read the ${what} (${err instanceof Error ? err.message : String(err)}). ` +
        'Check that the file still exists, or remove it and export again.'
    )
  }
}

/** Ranges up to this long decode only the part they need (via FFmpeg); longer ones decode the whole file */
export const WINDOW_DECODE_MAX_SEC = 180

/**
 * Decodes `durSec` seconds of `src` from file time `startSec`, or returns null when the file
 * can't be decoded that way (not a local file, or no desktop app API, as in unit tests).
 */
async function decodeWindow(
  ctx: BaseAudioContext,
  src: string,
  startSec: number,
  durSec: number,
  what: string,
  trueLevel = false
): Promise<AudioBuffer | null> {
  const api = typeof window !== 'undefined' ? window.videoApi?.decodeAudioWindow : undefined
  if (!api || !src.startsWith('media:')) return null
  let bytes: Uint8Array
  try {
    bytes = await api(src, startSec, durSec, ctx.sampleRate, trueLevel)
  } catch (err) {
    throw new Error(
      `Could not read the ${what} (${err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : String(err)}). ` +
        'Check that the file still exists, or remove it and export again.'
    )
  }
  const frames = Math.floor(bytes.byteLength / 8)
  const buf = ctx.createBuffer(2, Math.max(1, frames), ctx.sampleRate)
  if (frames > 0) {
    const inter = new Float32Array(bytes.buffer, bytes.byteOffset, frames * 2)
    const l = buf.getChannelData(0)
    const r = buf.getChannelData(1)
    for (let i = 0, j = 0; i < frames; i++, j += 2) {
      l[i] = inter[j]
      r[i] = inter[j + 1]
    }
  }
  return buf
}

/** A fade curve multiplied by the clip's volume (one AudioParam carries both) */
function scaled(values: Float32Array, by: number): Float32Array {
  if (by === 1) return values
  const out = new Float32Array(values.length)
  for (let i = 0; i < values.length; i++) out[i] = values[i] * by
  return out
}

const speechCache = new WeakMap<AudioBuffer, ReturnType<typeof detectSpeech>>()

/** Starts `buffer` so that file time 0 plays at output time `outAt` (may be negative). */
function startAligned(src: AudioBufferSourceNode, outAt: number, duration: number): void {
  if (outAt >= 0) src.start(outAt)
  else if (-outAt < duration) src.start(0, -outAt)
}

/**
 * Offline-renders all slide SFX + optional background audio into a single WAV track
 * so the exported video's audio is sample-accurate with the frames.
 *
 * Throws if a background track was requested but cannot be decoded — silently exporting a
 * video without its music is worse than failing loudly.
 */
/** The music a mix was asked for, as clips */
function mixMusicClips(opts: MixOptions): MusicClip[] {
  if (opts.musicClips) return opts.musicClips
  return opts.audioSrc ? [legacyMusicClip(opts.audioSrc, opts.bgmStartSec)] : []
}

/** Whether renderMixedAudio would produce a track at all (no decoding) */
export function mixHasAudio(slides: Slide[], opts: MixOptions): boolean {
  const hasSfx = opts.sfxEnabled && slides.some((s) => s.sfx && s.sfx !== 'none' && (s.sfx !== 'custom' || s.sfxSrc))
  return hasSfx || mixMusicClips(opts).length > 0 || !!opts.voice?.src
}

export async function renderMixedAudio(
  slides: Slide[],
  fps: number,
  opts: MixOptions
): Promise<AudioBuffer | undefined> {
  const { sfxEnabled, sfxVolume, bgmVolume } = opts
  const musicClips = mixMusicClips(opts)
  const hasSfx = sfxEnabled && slides.some((s) => s.sfx && s.sfx !== 'none' && (s.sfx !== 'custom' || s.sfxSrc))
  const voice = opts.voice?.src ? opts.voice : null
  if (!hasSfx && !musicClips.length && !voice) return undefined

  const totalFrames = slides.reduce((sum, s) => sum + Math.max(1, s.durationFrames), 0)
  const from = Math.max(0, opts.range?.from ?? 0)
  const to = Math.min(totalFrames, opts.range?.to ?? totalFrames)
  const offsetSec = from / fps
  const durationSec = Math.max(1 / fps, (to - from) / fps)
  const sampleRate = 48000 // matches the AAC/video standard rate, avoids a resample in FFmpeg
  const offline = new OfflineAudioContext(2, Math.ceil(durationSec * sampleRate), sampleRate)

  // Safety limiter: BGM + stacked SFX can exceed 0 dBFS and clip hard when quantised to 16-bit.
  const limiter = offline.createDynamicsCompressor()
  limiter.threshold.value = -4
  limiter.knee.value = 6
  limiter.ratio.value = 12
  limiter.attack.value = 0.002
  limiter.release.value = 0.12
  // Leave ~1.5 dB of headroom: AAC encoding adds inter-sample peaks above the limiter's ceiling
  const output = offline.createGain()
  output.gain.value = 0.84
  limiter.connect(output)
  output.connect(offline.destination)

  // Voice first: the music's ducking curve is computed from it
  let voiceBuf: AudioBuffer | null = null
  let voiceStart = 0 // file time where voiceBuf begins (a short range decodes only its part)
  const windowed = durationSec <= WINDOW_DECODE_MAX_SEC
  if (voice) {
    if (windowed) {
      // 2 s either side so the speech detection for ducking sees whole words at the edges
      const start = Math.max(0, offsetSec - voice.offsetSec - 2)
      const end = offsetSec - voice.offsetSec + durationSec + 2
      if (end > 0) {
        voiceBuf = await decodeWindow(offline, voice.src, start, end - start, 'voiceover', opts.trueLevel)
        if (voiceBuf) voiceStart = start
      } else voiceBuf = offline.createBuffer(2, 1, sampleRate) // the voice starts after this range

    }
    voiceBuf ??= await decodeOrThrow(offline, voice.src, 'voiceover')
    const src = offline.createBufferSource()
    src.buffer = voiceBuf
    const g = offline.createGain()
    g.gain.value = Math.max(0, Math.min(2, voice.volume))
    src.connect(g)
    g.connect(limiter)
    startAligned(src, voice.offsetSec - offsetSec + voiceStart, voiceBuf.duration)
  }

  // Music: every clip that is heard inside the range, each with its own volume and fades, into one
  // bus that carries the overall volume, the ducking under the voice and the fade at the very end
  const heard = musicClips
    .map((clip) => ({ clip, win: clipMixWindow(clip, fps, offsetSec, durationSec) }))
    .filter((x): x is { clip: MusicClip; win: NonNullable<ReturnType<typeof clipMixWindow>> } => x.win !== null)
  if (heard.length) {
    // Separate gain stages so volume, ducking and the end fade never fight over one AudioParam
    const bgmGain = offline.createGain()
    bgmGain.gain.value = Math.max(0, Math.min(1, bgmVolume))
    const duckGain = offline.createGain()
    const fadeGain = offline.createGain()
    if (voice && voiceBuf && voice.duck) {
      const channels: Float32Array[] = []
      for (let c = 0; c < voiceBuf.numberOfChannels; c++) channels.push(voiceBuf.getChannelData(c))
      let regions = speechCache.get(voiceBuf)
      if (!regions) {
        regions = detectSpeech(channels, voiceBuf.sampleRate)
        speechCache.set(voiceBuf, regions)
      }
      scheduleDucking(duckGain.gain, regions, Math.max(0, Math.min(1, voice.duckAmount)), (t) => t + voiceStart + voice.offsetSec - offsetSec, durationSec)
    }
    if (opts.bgmFadeOut) {
      const fade = Math.min(0.75, durationSec / 3)
      fadeGain.gain.setValueAtTime(1, Math.max(0, durationSec - fade))
      fadeGain.gain.linearRampToValueAtTime(0, durationSec)
    }
    bgmGain.connect(duckGain)
    duckGain.connect(fadeGain)
    fadeGain.connect(limiter)

    // A long export decodes each file once, however many clips use it
    const whole = new Map<string, Promise<AudioBuffer>>()
    for (const { clip, win } of heard) {
      const what = `music "${musicClipName(clip)}"`
      // A short range decodes only the part of the file this clip plays in it
      let bufStart = 0
      let decoded: AudioBuffer | null = windowed ? await decodeWindow(offline, clip.src, win.fileAt, win.dur + 0.5, what, opts.trueLevel) : null
      if (decoded) bufStart = win.fileAt
      else {
        let p = whole.get(clip.src)
        if (!p) whole.set(clip.src, (p = decodeOrThrow(offline, clip.src, what)))
        decoded = await p
      }
      if (win.fileAt - bufStart >= decoded.duration) continue // the clip is longer than its file: nothing left to play here
      const src = offline.createBufferSource()
      src.buffer = decoded
      const clipGain = offline.createGain()
      clipGain.gain.value = Math.max(0, Math.min(1, clip.volume))
      for (const curve of clipFadeCurves(clip, fps, offsetSec, durationSec)) clipGain.gain.setValueCurveAtTime(scaled(curve.values, clipGain.gain.value), curve.at, curve.dur)
      src.connect(clipGain)
      clipGain.connect(bgmGain)
      src.start(win.outAt, win.fileAt - bufStart, win.dur)
    }
  }

  // Every sound that is audible inside the range, at its exact time (a sound that started before
  // the range plays from part-way in, as it would in the full video)
  if (hasSfx) {
    await preloadSfx(slides)
    for (const s of slides) {
      if (s.sfx === 'custom' && s.sfxSrc && !customBuffers.has(s.sfxSrc))
        throw new Error(
          `Could not read the sound for slide ${slides.indexOf(s) + 1} (${customErrors.get(s.sfxSrc) ?? 'unknown error'}). ` +
            'Check that the file still exists, or pick it again.'
        )
    }
    for (const ev of sfxEvents(slides, fps)) {
      const rel = ev.timeSec - offsetSec
      if (rel >= durationSec || rel + ev.durationSec <= 0) continue
      playSlideSfx(ev.slide, fps, sfxVolume, offline, limiter, Math.max(0, rel), Math.max(0, -rel))
    }
  }

  return offline.startRendering()
}

/** Offline mix as one WAV file in memory (short timelines / tests). */
export async function renderMixedAudioWav(slides: Slide[], fps: number, opts: MixOptions): Promise<Uint8Array | undefined> {
  const buf = await renderMixedAudio(slides, fps, opts)
  return buf ? encodeWav(buf) : undefined
}
