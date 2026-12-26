import { AspectRatio, Slide, frameSize } from '../types/slide'
import { MixOptions, encodeWavChunks, mixHasAudio, renderMixedAudio } from './sfxEngine'
import { levelTo } from './loudness'
import { CaptionRenderInput, captionStateKey, findBrokenImages, frameCacheKey, renderFrame } from '../renderer/renderSlide'
import { layersStateKey, OverlayLayer } from '../types/layer'
import { pauseAllVideos } from '../renderer/videoPool'
import { getTotalFrames, videoEndFrame } from './timeline'
import { stripHighlights } from './textMarkup'
import { YuvConverter } from './yuvConverter'
import { prepareFramePort, sendFrameChunks } from './framePort'

type ExportFrameChunk = { data?: Uint8Array; key?: string; repeat: number; drop?: string[] }

export type ExportFormat = 'mp4' | 'gif' | 'mov' | 'webm'

/** Formats that keep transparent slide backgrounds see-through */
export const ALPHA_FORMATS: readonly ExportFormat[] = ['mov', 'webm']

export const FORMAT_INFO: Record<ExportFormat, { label: string; detail: string }> = {
  mp4: { label: 'MP4', detail: 'H.264 + AAC, plays everywhere' },
  mov: { label: 'MOV', detail: 'ProRes 4444 with transparency, for DaVinci Resolve / Premiere' },
  webm: { label: 'WebM', detail: 'VP9 with transparency, small files, for web and OBS' },
  gif: { label: 'GIF', detail: 'looping, no sound' }
}

export interface ExportSettings {
  format: ExportFormat
  /** GIF only: 15 fps / 128 colours */
  gifOptimize: boolean
  /** Short side of the output in pixels (720, 1080, 1440, 2160). */
  shortSide: number
  crf: number
  preset: 'veryfast' | 'fast' | 'medium' | 'slow'
  /** MP4: 'auto' uses the graphics card's encoder when it works (much faster), 'software' always x264 */
  encoder?: 'auto' | 'software'
}

export const EXPORT_SIZES: { label: string; shortSide: number }[] = [
  { label: '360p', shortSide: 360 },
  { label: '480p', shortSide: 480 },
  { label: '720p', shortSide: 720 },
  { label: '1080p', shortSide: 1080 },
  { label: '1440p', shortSide: 1440 },
  { label: '4K', shortSide: 2160 }
]

export const EXPORT_QUALITIES: { label: string; crf: number; preset: ExportSettings['preset'] }[] = [
  { label: 'Draft (fast)', crf: 26, preset: 'veryfast' },
  { label: 'Standard', crf: 20, preset: 'fast' },
  { label: 'High', crf: 16, preset: 'medium' },
  { label: 'Archive', crf: 12, preset: 'slow' }
]

export const DEFAULT_EXPORT_SETTINGS: ExportSettings = {
  format: 'mp4',
  gifOptimize: true,
  shortSide: 1080,
  crf: 20,
  preset: 'fast',
  encoder: 'auto'
}

export type ExportPhase = 'checking' | 'audio' | 'rendering' | 'finishing'

export interface ExportProgress {
  phase: ExportPhase
  /** 0..100 */
  percent: number
  detail?: string
}

export interface ExportOptions {
  settings: ExportSettings
  aspect: AspectRatio
  audio: MixOptions
  suggestedName?: string
  /** Export only frames [from, to) — used for "export selection". */
  range?: { from: number; to: number }
  /** Voiceover captions to burn into the picture */
  captions?: CaptionRenderInput
  /** Text / image layers above the slides */
  layers?: OverlayLayer[]
  /** Write into this picked folder under this name instead of asking where to save */
  target?: { dir: string; name: string }
  onProgress?: (p: ExportProgress) => void
  signal?: AbortSignal
  /** Internal: redoing an export whose hardware encoder failed */
  retrySoftware?: boolean
}

export class ExportCancelledError extends Error {
  constructor() {
    super('Export cancelled')
    this.name = 'ExportCancelledError'
  }
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new ExportCancelledError()
}

function isCancel(err: unknown): boolean {
  return err instanceof Error && err.message.includes('EXPORT_CANCELLED')
}

/** Slides visible in frames [from, to), plus the one before `from` when a transition reaches back into it. */
function slidesInRange(slides: Slide[], from: number, to: number): Slide[] {
  const out: Slide[] = []
  let cursor = 0
  slides.forEach((s, i) => {
    const start = cursor
    const end = cursor + Math.max(1, s.durationFrames)
    cursor = end
    if (end > from && start < to) {
      if (!out.length && i > 0 && s.transition && s.transition !== 'cut') out.push(slides[i - 1])
      out.push(s)
    }
  })
  return out
}

/** Where an export spent its time (ms), logged at the end as "[export-stats]" for profiling */
const stats = { render: 0, read: 0, wait: 0, post: 0, frames: 0, reused: 0 }

/** Tuning knobs for benchmarks (set on window from the dev tools or a test script) */
interface ExportTuning {
  /** Send RGBA and let FFmpeg convert, like before 2.11 */
  rgba?: boolean
  /** Draw on a CPU canvas even when converting on the GPU */
  cpuCanvas?: boolean
  /** Send frames with ipcRenderer.invoke instead of the frame port */
  invoke?: boolean
  /** Encode held cards frame by frame, like before */
  noHold?: boolean
  /** Frame batches allowed on their way to FFmpeg at once */
  inflight?: number
}
const tuning = (): ExportTuning => ((window as unknown as { __kakaExportTuning?: ExportTuning }).__kakaExportTuning ?? {})

/** Renders a frame on `ctx` and returns its pixels: yuv420p when `yuv` is given, else raw RGBA. */
async function grabFrame(
  ctx: CanvasRenderingContext2D,
  yuv: YuvConverter | null,
  slides: Slide[],
  frame: number,
  fps: number,
  captions?: CaptionRenderInput,
  layers?: OverlayLayer[]
): Promise<Uint8Array> {
  let t = performance.now()
  await renderFrame(ctx, slides, frame, fps, { mode: 'exact', pool: 'export', captions, layers })
  stats.render += performance.now() - t
  t = performance.now()
  let out: Uint8Array
  if (yuv) out = yuv.convert(ctx.canvas)
  else {
    const { width, height } = ctx.canvas
    const pixels = ctx.getImageData(0, 0, width, height).data
    out = new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength)
  }
  stats.read += performance.now() - t
  stats.frames++
  return out
}

/** A stretch of frames that all look the same. `key` is null when the frame is one of a kind. */
interface FrameRun {
  frame: number
  length: number
  key: string | null
}

/** Splits frames [from, to) into runs of identical frames */
async function planRuns(keyAt: (f: number) => string | null, from: number, to: number, signal?: AbortSignal): Promise<FrameRun[]> {
  const runs: FrameRun[] = []
  let last: FrameRun | null = null
  for (let f = from; f < to; f++) {
    const key = keyAt(f)
    if (last && key !== null && key === last.key) last.length++
    else runs.push((last = { frame: f, length: 1, key }))
    // A very long project takes a second or two: let the window breathe and Cancel work
    if ((f - from) % 20000 === 19999) {
      await new Promise((r) => setTimeout(r))
      throwIfAborted(signal)
    }
  }
  return runs
}

/** Share of the video that must be held cards (a second or longer each) before they are encoded once */
const HOLD_SHARE = 0.2

/** Encoder choice for an export: Archive quality always uses x264, the best-looking encoder */
function encoderFor(settings: ExportSettings): 'auto' | 'software' {
  if (settings.encoder === 'software' || settings.crf <= 12) return 'software'
  return 'auto'
}

/**
 * Renders the timeline frame by frame and streams it to FFmpeg in the main process.
 * Resolves to the saved path, or null if the user cancelled the save dialog.
 */
export async function exportTimelineToMp4(
  slides: Slide[],
  fps: number,
  options: ExportOptions
): Promise<string | null> {
  const { settings, signal, onProgress } = options
  const { width, height } = frameSize(options.aspect, settings.shortSide)
  const total = getTotalFrames(slides)
  const from = Math.max(0, Math.min(total - 1, options.range?.from ?? 0))
  // Without a range the video stops before the thumbnail slide(s) parked at the end of the timeline
  const to = Math.max(from + 1, Math.min(total, options.range?.to ?? Math.max(from + 1, videoEndFrame(slides))))
  const frameCount = to - from

  const t0 = performance.now()
  const phases: Record<string, number> = {}
  await document.fonts.ready
  pauseAllVideos('preview')

  onProgress?.({ phase: 'checking', percent: 0 })
  const layerSrcs = (options.layers ?? [])
    .filter((l) => l.kind === 'image' && l.src && l.start < to && l.start + l.duration > from)
    .map((l) => l.src as string)
  const broken = await findBrokenImages(slidesInRange(slides, from, to), layerSrcs)
  if (broken.length > 0) {
    const inLayers = broken.filter((b) => layerSrcs.includes(b)).length
    throw new Error(
      `${broken.length} image/video file${broken.length > 1 ? 's' : ''} could not be loaded ` +
        '(moved, deleted, or an unsupported codec?). ' +
        (inLayers === broken.length
          ? 'Replace the image on those layers before exporting.'
          : 'Re-pick the background on those slides' + (inLayers ? ' and the image on those layers' : '') + ' before exporting.')
    )
  }

  throwIfAborted(signal)
  phases.check = Math.round(performance.now() - t0)

  // The audio is mixed while the frames are drawn (decoding a long voiceover takes seconds;
  // it runs off the main thread). FFmpeg adds it to the finished picture at the end.
  const withAudio = settings.format !== 'gif' && mixHasAudio(slides, options.audio)
  let audioError: unknown = null
  const audioReady: Promise<string | undefined> = withAudio
    ? (async () => {
        const mix = await renderMixedAudio(slides, fps, { ...options.audio, range: { from, to } })
        if (!mix) return undefined
        // Upload in 8 MB pieces: a long mix is hundreds of MB, too big for a single IPC message
        const id = await window.videoApi.beginAudio()
        const channels: Float32Array[] = []
        for (let c = 0; c < mix.numberOfChannels; c++) channels.push(mix.getChannelData(c))
        // "Even out the loudness": the whole mix up or down to the target, never past the peaks
        if (options.audio.targetLufs !== undefined) {
          const done = levelTo(channels, mix.sampleRate, options.audio.targetLufs)
          if (done) console.info(`[export-stats] loudness ${done.from.toFixed(1)} -> ${done.to.toFixed(1)} LUFS (${done.gainDb >= 0 ? '+' : ''}${done.gainDb.toFixed(1)} dB${done.held ? ', held by the peaks' : ''})`)
        }
        for (const chunk of encodeWavChunks(channels, mix.sampleRate)) {
          throwIfAborted(signal)
          await window.videoApi.appendAudio(id, chunk)
        }
        phases.audio = Math.round(performance.now() - t0) - phases.check
        return id
      })()
    : Promise.resolve(undefined)
  audioReady.catch((e) => {
    audioError ??= e
  })

  // A frame is reusable only if both the slide AND the caption look the same
  const keyAt = (f: number): string | null => {
    const slideKey = frameCacheKey(slides, f)
    if (slideKey === null) return null
    const capKey = captionStateKey(options.captions, f, fps)
    if (capKey === null) return null
    const layerKey = options.layers?.length ? layersStateKey(options.layers, f) : ''
    return layerKey === null ? null : `${slideKey}|${capKey}|${layerKey}`
  }
  const runs = await planRuns(keyAt, from, to, signal)
  const heldFrames = runs.reduce((n, r) => n + (r.length >= fps ? r.length : 0), 0)

  // MP4 frames are converted to YUV on the graphics chip: 2.7x less data to move to FFmpeg
  const yuv = settings.format === 'mp4' && !tuning().rgba ? YuvConverter.create(width, height) : null
  const begun = await window.videoApi.beginExport({
    fps,
    width,
    height,
    crf: settings.crf,
    preset: settings.preset,
    totalFrames: frameCount,
    audioLater: withAudio,
    holdStills: settings.format === 'mp4' && !tuning().noHold && heldFrames >= frameCount * HOLD_SHARE,
    suggestedName: options.suggestedName,
    format: settings.format,
    gifOptimize: settings.gifOptimize,
    inputFormat: yuv ? 'yuv420p' : 'rgba',
    encoder: encoderFor(settings),
    retrySoftware: options.retrySoftware,
    ...(options.target ? { targetDir: options.target.dir, targetName: options.target.name } : null)
  })
  if (!begun) {
    yuv?.dispose()
    return null
  }
  phases.begin = Math.round(performance.now() - t0) - phases.check
  const yuvOut = begun.inputFormat === 'yuv420p' ? yuv : null
  if (!yuvOut) yuv?.dispose()
  const frameBytes = yuvOut ? yuvOut.bytes : width * height * 4

  if (!tuning().invoke) await prepareFramePort()
  const onAbort = () => void window.videoApi.cancelExport()
  signal?.addEventListener('abort', onAbort)

  try {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    // Opaque formats get a black backdrop under see-through slides; .mov / .webm keep the alpha.
    // Reading pixels back on the CPU is fastest from a CPU canvas; the GPU path wants a GPU one.
    const ctx = canvas.getContext('2d', {
      willReadFrequently: !yuvOut || !!tuning().cpuCanvas,
      alpha: ALPHA_FORMATS.includes(settings.format)
    })
    if (!ctx) throw new Error('Could not create a drawing surface for export.')

    // Frames FFmpeg's side keeps for reuse. We decide what it forgets (oldest first), so a
    // reference never points at a frame that's gone, even with several batches in flight.
    const cached = new Map<string, true>()
    const cacheSlots = Math.max(2, Math.floor((384 * 1024 * 1024) / frameBytes))

    // Batches on their way to FFmpeg. Drawing the next frame overlaps sending and encoding.
    const maxInflight = Math.max(1, tuning().inflight ?? 3)
    const inflight: Promise<void>[] = []
    let sendError: unknown = null
    let batch: ExportFrameChunk[] = []
    const flush = async () => {
      if (!batch.length) return
      const chunks = batch
      batch = []
      const tPost = performance.now()
      const sent = tuning().invoke ? window.videoApi.sendFrames(chunks) : sendFrameChunks(chunks)
      stats.post += performance.now() - tPost
      const p = sent.then((res) => {
        if (res.missing) throw new Error('Export frame cache went out of sync. Please export again.')
      })
      p.catch((e) => {
        sendError ??= e
      })
      inflight.push(p)
      if (inflight.length >= maxInflight) {
        const t = performance.now()
        await inflight.shift()!.catch(() => {})
        stats.wait += performance.now() - t
      }
      if (sendError) throw sendError
    }

    let lastReport = 0

    Object.assign(stats, { render: 0, read: 0, wait: 0, post: 0, frames: 0, reused: 0 })
    const tStart = performance.now()
    for (const { frame, length: run, key } of runs) {
      throwIfAborted(signal)
      if (audioError) throw audioError

      if (key && cached.has(key)) {
        stats.reused += run
        batch.push({ key, repeat: run })
        if (batch.length >= 64) await flush()
      } else {
        const data = await grabFrame(ctx, yuvOut, slides, frame, fps, options.captions, options.layers)
        const chunk: ExportFrameChunk = { data, repeat: run }
        if (key) {
          chunk.key = key
          if (cached.size >= cacheSlots) {
            const oldest = cached.keys().next().value as string
            cached.delete(oldest)
            chunk.drop = [oldest]
          }
          cached.set(key, true)
        }
        batch.push(chunk)
        await flush()
      }

      const now = performance.now()
      const done = frame + run - from
      if (now - lastReport > 100 || done >= frameCount) {
        lastReport = now
        onProgress?.({
          phase: 'rendering',
          percent: Math.round((done / frameCount) * 100),
          detail: `frame ${done} / ${frameCount}`
        })
      }
    }
    await flush()
    await Promise.all(inflight)

    throwIfAborted(signal)
    onProgress?.({ phase: 'finishing', percent: 100 })
    const tFinish = performance.now()
    const audioId = await audioReady
    phases.audioWait = Math.round(performance.now() - tFinish)
    const saved = await window.videoApi.finishExport(audioId)
    console.info(
      '[export-stats]',
      JSON.stringify({
        ...stats,
        loop: Math.round(tFinish - tStart),
        finish: Math.round(performance.now() - tFinish),
        frameCount,
        width,
        height,
        encoder: begun.encoder,
        held: begun.held ? heldFrames : 0,
        input: begun.inputFormat,
        ...phases
      })
    )
    return saved
  } catch (err) {
    if (err instanceof ExportCancelledError || isCancel(err) || signal?.aborted) {
      await window.videoApi.cancelExport().catch(() => {})
      throw new ExportCancelledError()
    }
    await window.videoApi.cancelExport().catch(() => {})
    if (!options.retrySoftware && /HW_ENCODER_FAILED|HELD_ENCODE_FAILED/.test(String(err instanceof Error ? err.message : err))) {
      // The graphics card's encoder gave up part-way (or the held cards could not be joined).
      // Do the whole export again with the plain software encoder, to the same file, without asking
      // where to save again.
      console.warn(`${/HELD_/.test(String(err)) ? 'Joining the held cards failed' : 'Hardware encoder failed'}, exporting again with x264:`, err)
      onProgress?.({ phase: 'rendering', percent: 0, detail: 'retrying with the software encoder' })
      return exportTimelineToMp4(slides, fps, { ...options, retrySoftware: true })
    }
    throw err
  } finally {
    signal?.removeEventListener('abort', onAbort)
    yuvOut?.dispose()
    pauseAllVideos('export')
  }
}

export const THUMBNAIL_SIZE = { width: 1280, height: 720 }
/** YouTube refuses thumbnails over 2 MB */
const THUMBNAIL_MAX_BYTES = 2 * 1024 * 1024

/**
 * Saves timeline frame `frame` as a YouTube thumbnail: a 1280×720 JPG under 2 MB. A project that
 * isn't 16:9 is centred over a blurred, darkened copy of itself. Captions are left out.
 */
export async function exportThumbnail(
  slides: Slide[],
  frame: number,
  fps: number,
  aspect: AspectRatio,
  suggestedName?: string,
  layers?: OverlayLayer[]
): Promise<{ path: string; bytes: number } | null> {
  await document.fonts.ready
  const { width, height } = THUMBNAIL_SIZE
  const out = document.createElement('canvas')
  out.width = width
  out.height = height
  const octx = out.getContext('2d', { alpha: false })!
  if (aspect === '16:9') {
    await renderFrame(octx, slides, frame, fps, { mode: 'exact', pool: 'export', layers })
  } else {
    const size = frameSize(aspect, aspect === '9:16' ? Math.round((height * 9) / 16 / 2) * 2 : height)
    const inner = document.createElement('canvas')
    inner.width = size.width
    inner.height = size.height
    await renderFrame(inner.getContext('2d', { alpha: false })!, slides, frame, fps, { mode: 'exact', pool: 'export', layers })
    const cover = Math.max(width / inner.width, height / inner.height) * 1.1
    octx.filter = 'blur(28px) brightness(0.45)'
    octx.drawImage(inner, (width - inner.width * cover) / 2, (height - inner.height * cover) / 2, inner.width * cover, inner.height * cover)
    octx.filter = 'none'
    const fit = Math.min(width / inner.width, height / inner.height)
    octx.drawImage(inner, (width - inner.width * fit) / 2, (height - inner.height * fit) / 2, inner.width * fit, inner.height * fit)
  }
  let bytes = new Uint8Array(0)
  for (let q = 0.93; q >= 0.5; q -= 0.07) {
    const blob = await new Promise<Blob>((resolve, reject) =>
      out.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not make the JPG.'))), 'image/jpeg', q)
    )
    bytes = new Uint8Array(await blob.arrayBuffer())
    if (bytes.byteLength <= THUMBNAIL_MAX_BYTES) break
  }
  const path = await window.videoApi.saveImage(bytes, 'jpg', suggestedName)
  return path ? { path, bytes: bytes.byteLength } : null
}

/** Saves timeline frame `frame` exactly as it appears, as a PNG. */
export async function exportFramePng(
  slides: Slide[],
  frame: number,
  fps: number,
  aspect: AspectRatio,
  shortSide: number,
  suggestedName?: string,
  captions?: CaptionRenderInput,
  target?: { dir: string; name: string },
  layers?: OverlayLayer[]
): Promise<string | null> {
  await document.fonts.ready
  const { width, height } = frameSize(aspect, shortSide)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  await renderFrame(ctx, slides, frame, fps, { mode: 'exact', pool: 'export', captions, layers })

  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('PNG encoding failed'))), 'image/png')
  )
  const bytes = new Uint8Array(await blob.arrayBuffer())
  return target ? window.videoApi.savePngTo(bytes, target.dir, target.name) : window.videoApi.savePng(bytes, suggestedName)
}

/** "01 Chapter 1", "02 嘘"…: number + the slide's words, safe for a file name */
export function slideFileName(slide: Slide, index: number, count: number): string {
  const digits = Math.max(2, String(count).length)
  const words = stripHighlights(slide.text)
    .replace(/\s+/g, ' ')
    .replace(/[\\/:*?"<>|]+/g, '')
    .trim()
    .slice(0, 40)
  return `${String(index + 1).padStart(digits, '0')}${words ? ` ${words}` : ''}`
}

export interface EachSlideProgress {
  index: number
  count: number
  /** Progress of the current slide's export */
  inner: ExportProgress | null
}

/**
 * Exports every slide as its own file into `dir`: a video clip per slide (the export settings'
 * format, audio included) or, with `png`, the slide's last frame as a PNG.
 */
export async function exportEachSlide(
  slides: Slide[],
  fps: number,
  dir: string,
  options: Omit<ExportOptions, 'range' | 'target' | 'onProgress' | 'suggestedName'> & {
    png?: boolean
    onProgress?: (p: EachSlideProgress) => void
  }
): Promise<string[]> {
  const written: string[] = []
  let start = 0
  for (let i = 0; i < slides.length; i++) {
    if (options.signal?.aborted) throw new ExportCancelledError()
    const dur = Math.max(1, slides[i].durationFrames)
    const name = slideFileName(slides[i], i, slides.length)
    // The thumbnail is a still, not a clip: "Save YouTube thumbnail" makes its file
    if (slides[i].thumbnail && !options.png) {
      start += dur
      continue
    }
    options.onProgress?.({ index: i, count: slides.length, inner: null })
    let out: string | null
    if (options.png) {
      // The slide's last frame, with the layers showing on it at that moment
      out = await exportFramePng(slides, start + dur - 1, fps, options.aspect, options.settings.shortSide, undefined, options.captions, { dir, name }, options.layers)
    } else {
      out = await exportTimelineToMp4(slides, fps, {
        ...options,
        range: { from: start, to: start + dur },
        target: { dir, name },
        onProgress: (p) => options.onProgress?.({ index: i, count: slides.length, inner: p })
      })
    }
    if (out) written.push(out)
    start += dur
  }
  return written
}
