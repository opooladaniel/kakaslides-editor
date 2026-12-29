import { fantasyComposite } from './fantasyTransitions'
import {
  BlendMode,
  FontChoice,
  ProfileCard,
  defaultTierList,
  slideContentImages,
  tierItemsInOrder,
  Ornament,
  PatternType,
  Slide,
  SlidePreset,
  Strength,
  TextAlign,
  TextPosition,
  isHexColor,
  isVideoSrc
} from '../types/slide'
import { fadeAt, layersAt, OverlayLayer, transformAt } from '../types/layer'
import { drawMotion, motionBox } from './motionFx'
import {
  animationFramesOf,
  getSlideAtFrame,
  transitionFramesOf
} from '../utils/timeline'
import { CaptionCue, CaptionStyle, captionAt } from '../utils/captions'
import { flagsForDrawnChars, parseHighlights, stripHighlights } from '../utils/textMarkup'
import {
  VideoPoolName,
  pauseVideosExcept,
  probeVideo,
  seekVideoExact,
  syncVideoLive,
  warmVideo
} from './videoPool'
import { clipFrame } from './clipReader'

/*
 * Frame-based renderer.
 *
 * Everything is a pure function of (slides, frame, fps): the preview and the exporter call the
 * same code, so what you see while scrubbing is exactly what ends up in the MP4. Loading
 * (fonts, images, video seeks) happens first in `prepareFrame`; the actual drawing is synchronous
 * so a canvas is never left half-painted.
 */

interface PresetTheme {
  bg: string
  text: string
  subtext: string
}

export const PRESET_THEMES: Record<SlidePreset, PresetTheme> = {
  black: { bg: '#000000', text: '#F4F4F4', subtext: '#9E9E9E' },
  red: { bg: '#B50A0A', text: '#FFFFFF', subtext: '#F2C6C6' },
  white: { bg: '#F7F6F2', text: '#0A0A0A', subtext: '#555555' },
  scene: { bg: '#0A0A0A', text: '#FFFFFF', subtext: '#E0E0E0' }
}

interface FontSpec {
  family: string
  weight: number
  subWeight: number
  /** Bundled webfont family to load before drawing (system fonts need none) */
  load?: string
  label: string
}

/** How a font choice is set in CSS, for showing its name in its own face */
export const fontFace = (choice: FontChoice): { family: string; weight: number; label: string } => FONTS[choice] ?? FONTS.mincho

const FONTS: Record<FontChoice, FontSpec> = {
  mincho: {
    family: '"Shippori Mincho", "Source Han Serif JP", "Noto Serif JP", "Yu Mincho", Georgia, serif',
    weight: 700,
    subWeight: 600,
    load: 'Shippori Mincho',
    label: 'Mincho (serif)'
  },
  yuji: {
    family: '"Yuji Mai", "Shippori Mincho", "Yu Mincho", serif',
    weight: 400,
    subWeight: 400,
    load: 'Yuji Mai',
    label: 'Yuji Mai (brush)'
  },
  gothic: {
    family:
      '"Yu Gothic UI", "Yu Gothic", "Hiragino Sans", "Noto Sans JP", Meiryo, "Segoe UI", Arial, sans-serif',
    weight: 700,
    subWeight: 600,
    label: 'Gothic (sans)'
  },
  display: {
    family: '"Noto Serif Display", "Shippori Mincho", Georgia, serif',
    weight: 700,
    subWeight: 600,
    load: 'Noto Serif Display',
    label: 'Serif Display'
  },
  charm: {
    family: 'Charm, "Shippori Mincho", cursive',
    weight: 700,
    subWeight: 400,
    load: 'Charm',
    label: 'Charm (script)'
  },
  impact: {
    family: 'Impact, Haettenschweiler, "Arial Black", "Yu Gothic", "Noto Sans JP", sans-serif',
    weight: 400,
    subWeight: 400,
    label: 'Impact (heavy)'
  },
  pixel: {
    family: 'Silkscreen, "DotGothic16", "MS Gothic", monospace',
    weight: 400,
    subWeight: 400,
    load: 'Silkscreen',
    label: 'Silkscreen (pixel)'
  },
  handjet: {
    family: 'Handjet, "Yu Gothic", sans-serif',
    weight: 600,
    subWeight: 400,
    load: 'Handjet',
    label: 'Handjet (dot-matrix)'
  },
  mono: {
    family: '"Cascadia Mono", Consolas, "BIZ UDGothic", "MS Gothic", "DejaVu Sans Mono", "Courier New", monospace',
    weight: 700,
    subWeight: 400,
    label: 'Mono (system)'
  }
}

export const FONT_LABELS: Record<FontChoice, string> = Object.fromEntries(
  Object.entries(FONTS).map(([k, v]) => [k, v.label])
) as Record<FontChoice, string>

export function fontSpecFor(slide: Slide): FontSpec {
  return FONTS[slide.font ?? 'mincho'] ?? FONTS.mincho
}

function smallFontSpecFor(slide: Slide): FontSpec {
  return FONTS[slide.smallFont ?? slide.font ?? 'mincho'] ?? FONTS.mincho
}

/* ------------------------------------------------------------------ */
/* Small math helpers                                                   */
/* ------------------------------------------------------------------ */

const clamp01 = (n: number): number => Math.max(0, Math.min(1, n))
const easeOutCubic = (t: number): number => 1 - Math.pow(1 - t, 3)
const easeInOutCubic = (t: number): number =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
const easeInOutSine = (t: number): number => -(Math.cos(Math.PI * t) - 1) / 2
const easeOutBack = (t: number): number => {
  const c1 = 1.70158
  const c3 = c1 + 1
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2)
}

function hashString(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** Deterministic pseudo-random in [0,1) for (seed, n) — preview and export see the same jitter. */
function rand(seed: number, n: number): number {
  let t = (seed ^ Math.imul(n + 1, 0x9e3779b1)) >>> 0
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const srand = (seed: number, n: number): number => rand(seed, n) * 2 - 1

/* ------------------------------------------------------------------ */
/* Fonts                                                                */
/* ------------------------------------------------------------------ */

const loadedFontKeys = new Set<string>()

/**
 * Canvas text never triggers @font-face downloads on its own (only DOM usage does), and the
 * bundled font is split into unicode-range slices. Explicitly load the weight + glyphs a slide
 * needs, otherwise the first render silently falls back to a system font.
 */
/** Loads `weight` glyphs of a bundled font for `text` (no-op for system fonts / already loaded). */
function loadFontText(choice: FontChoice, weight: number, text: string): Promise<unknown> | null {
  const spec = FONTS[choice] ?? FONTS.mincho
  if (!spec.load) return null
  const sample = Array.from(new Set(Array.from(text.replace(/\s+/g, '')))).join('')
  if (!sample) return null
  const key = `${spec.load}:${weight}:${sample}`
  if (loadedFontKeys.has(key)) return null
  return document.fonts
    .load(`${weight} 48px "${spec.load}"`, sample)
    .then(() => loadedFontKeys.add(key))
    .catch(() => loadedFontKeys.add(key))
}

/** Slides whose glyphs are all loaded. A slide is replaced, never changed, so the object is enough to know it. */
const fontsLoadedFor = new WeakSet<Slide>()

async function ensureFonts(slide: Slide): Promise<void> {
  if (fontsLoadedFor.has(slide)) return
  const jobs: Promise<unknown>[] = []

  const want = (spec: FontSpec, weight: number, text: string) => {
    if (!spec.load) return // system fonts need no loading
    const sample = Array.from(new Set(Array.from(text.replace(/\s+/g, '')))).join('')
    if (!sample) return
    const key = `${spec.load}:${weight}:${sample}`
    if (loadedFontKeys.has(key)) return
    jobs.push(
      document.fonts
        .load(`${weight} 48px "${spec.load}"`, sample)
        .then(() => loadedFontKeys.add(key))
        .catch(() => loadedFontKeys.add(key))
    )
  }

  const main = fontSpecFor(slide)
  const small = smallFontSpecFor(slide)
  const titles = [slide.text, ...(slide.panels ?? []).map((p) => p.text)].join('')
  want(main, main.weight, titles)
  const smallText = [
    slide.subtext,
    slide.topText,
    slide.aboveText,
    slide.belowText,
    slide.footerText,
    slide.sideLeftText,
    slide.sideRightText,
    ...(slide.panels ?? []).flatMap((p) => [p.top, p.bottom])
  ]
    .filter(Boolean)
    .join('')
  want(small, small.subWeight, smallText)
  if (slide.layout === 'profile' && slide.profile) {
    const p = slide.profile
    want(small, small.subWeight, [p.title?.toUpperCase(), p.bio, ...(p.stats ?? []).map((s) => s.label)].filter(Boolean).join(''))
    want(small, 700, [p.rank, ...(p.stats ?? []).map((s) => s.text ?? '0123456789')].filter(Boolean).join(''))
  }
  if (slide.layout === 'tierlist' && slide.tiers) {
    const t = slide.tiers
    want(main, main.weight, t.rows.map((r) => r.label + r.items.filter((i) => !i.src).map((i) => i.label ?? '').join('')).join(''))
    want(small, small.subWeight, t.rows.flatMap((r) => r.items.filter((i) => i.src).map((i) => i.label ?? '')).join(''))
  }
  // The corner subtext is drawn in the title font (at its lighter weight)
  if (slide.subtext) want(main, main.subWeight, slide.subtext)
  if (jobs.length) await Promise.all(jobs)
  fontsLoadedFor.add(slide)
}

/* ------------------------------------------------------------------ */
/* Images                                                               */
/* ------------------------------------------------------------------ */

const MAX_CACHED_IMAGES = 96
const imageCache = new Map<string, HTMLImageElement>()
const pendingImages = new Map<string, Promise<HTMLImageElement>>()
const failedImages = new Set<string>()

function loadImage(src: string): Promise<HTMLImageElement> {
  const cached = imageCache.get(src)
  if (cached) {
    imageCache.delete(src) // refresh LRU position
    imageCache.set(src, cached)
    return Promise.resolve(cached)
  }
  const pending = pendingImages.get(src)
  if (pending) return pending

  const promise = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.decoding = 'async'
    img.onload = () => {
      imageCache.set(src, img)
      if (imageCache.size > MAX_CACHED_IMAGES) {
        const oldest = imageCache.keys().next().value
        if (oldest !== undefined) imageCache.delete(oldest)
      }
      pendingImages.delete(src)
      failedImages.delete(src)
      resolve(img)
    }
    img.onerror = () => {
      pendingImages.delete(src)
      failedImages.add(src)
      reject(new Error(`Could not load image: ${src}`))
    }
    img.src = src
  })
  pendingImages.set(src, promise)
  return promise
}

/** Synchronous cache lookup used by the live preview so playback never waits on a decode. */
function cachedImage(src: string): HTMLImageElement | null {
  return imageCache.get(src) ?? null
}

const hasBackground = (s: Slide): s is Slide & { bgImageSrc: string } => Boolean(s.bgImageSrc)

/** Loads the glyphs every slide needs (cheap once loaded: already-loaded glyph sets are skipped). */
export function preloadSlideFonts(slides: Slide[]): Promise<void> {
  return Promise.all(slides.map((s) => ensureFonts(s))).then(() => undefined)
}

/** Every distinct image/video file the slides use, as a stable key (changes only when files change). */
export function mediaSourcesKey(slides: Slide[]): string {
  const set = new Set<string>()
  for (const s of slides) {
    if (s.bgImageSrc) set.add(s.bgImageSrc)
    if (s.overlaySrc) set.add(s.overlaySrc)
    for (const src of slideContentImages(s)) set.add(src)
  }
  return [...set].sort().join('\n')
}

/** Warm fonts, images and videos for a set of slides so playback never stalls on first display. */
export function preloadSlideAssets(slides: Slide[]): Promise<void> {
  const jobs: Promise<unknown>[] = slides.map((s) => ensureFonts(s))
  const seen = new Set<string>()
  for (const s of slides) {
    for (const src of [s.bgImageSrc, s.overlaySrc, ...slideContentImages(s)]) {
      if (!src || seen.has(src)) continue
      seen.add(src)
      if (isVideoSrc(src)) warmVideo(src)
      else jobs.push(loadImage(src).catch(() => {}))
    }
  }
  return Promise.all(jobs).then(() => undefined)
}

/** Verifies every background / top-layer file can be opened; returns the list of bad sources. */
export async function findBrokenImages(slides: Slide[], extra: string[] = []): Promise<string[]> {
  const bad: string[] = []
  const seen = new Set<string>()
  const all = [...slides.flatMap((s) => [s.bgImageSrc, s.overlaySrc, ...slideContentImages(s)]), ...extra]
  for (const src of all) {
    if (!src || seen.has(src)) continue
    seen.add(src)
    if (isVideoSrc(src)) {
      if (!(await probeVideo(src))) bad.push(src)
      continue
    }
    try {
      await loadImage(src)
    } catch {
      bad.push(src)
    }
  }
  return bad
}

/* ------------------------------------------------------------------ */
/* Background layers                                                    */
/* ------------------------------------------------------------------ */

type Media = HTMLImageElement | HTMLVideoElement | VideoFrame

const isVideoFrame = (m: Media): m is VideoFrame => typeof VideoFrame !== 'undefined' && m instanceof VideoFrame

function mediaSize(m: Media): { w: number; h: number } {
  if (isVideoFrame(m)) return { w: m.displayWidth, h: m.displayHeight }
  if (m instanceof HTMLVideoElement) return { w: m.videoWidth, h: m.videoHeight }
  return { w: m.naturalWidth, h: m.naturalHeight }
}

function mediaDrawable(m: Media | null): m is Media {
  if (!m) return false
  if (isVideoFrame(m)) return m.displayWidth > 0
  if (m instanceof HTMLVideoElement) return m.readyState >= 2 && m.videoWidth > 0
  return m.complete && m.naturalWidth > 0
}

function compositeOp(mode: BlendMode | undefined): GlobalCompositeOperation {
  return !mode || mode === 'normal' ? 'source-over' : (mode as GlobalCompositeOperation)
}

const BLUR_PX: Record<Strength, number> = { minimal: 0.004, moderate: 0.01, large: 0.022 }

interface LayerMotion {
  /** Extra zoom so motion never reveals an edge */
  scale: number
  dx: number
  dy: number
  sy: number
}

/** Background-only motion from kakaslides.com: a slow diagonal slide, or the Shaft jitter. */
function bgMotionFx(slide: Slide, localFrame: number, fps: number, width: number, height: number, seed: number, tile: boolean): LayerMotion {
  const short = Math.min(width, height)
  if (slide.bgMotion === 'slide') {
    const t = localFrame / fps
    if (tile) return { scale: 1, dx: t * short * 0.05, dy: t * short * 0.035, sy: 1 }
    // Non-tiled media: pan gently across a slightly enlarged frame
    const u = clamp01(localFrame / Math.max(1, slide.durationFrames - 1))
    return { scale: 1.12, dx: width * 0.05 * (0.5 - u), dy: height * 0.03 * (0.5 - u), sy: 1 }
  }
  if (slide.bgMotion === 'jitter') {
    const step = Math.floor(localFrame / 2)
    const px = Math.max(1, short / 540)
    return {
      scale: 1.03,
      dx: Math.round(srand(seed, step * 5) * 1.5) * px,
      dy: Math.round(srand(seed, step * 5 + 1) * 1.5) * px,
      sy: step % 2 ? 1 : 0.985
    }
  }
  return { scale: 1, dx: 0, dy: 0, sy: 1 }
}

function withMotion(ctx: CanvasRenderingContext2D, m: LayerMotion, width: number, height: number): void {
  if (m.scale === 1 && m.sy === 1 && !m.dx && !m.dy) return
  ctx.translate(width / 2 + m.dx, height / 2 + m.dy)
  ctx.scale(m.scale, m.scale * m.sy)
  ctx.translate(-width / 2, -height / 2)
}

/** Draws media like CSS `background-size: cover|contain` + `background-position: X% Y%`. */
function drawPositioned(
  ctx: CanvasRenderingContext2D,
  m: Media,
  width: number,
  height: number,
  mode: 'cover' | 'contain',
  offX = 0.5,
  offY = 0.5,
  overscan = 1
): void {
  const { w, h } = mediaSize(m)
  if (!w || !h) return
  const s = (mode === 'cover' ? Math.max(width / w, height / h) : Math.min(width / w, height / h)) * overscan
  const dw = w * s
  const dh = h * s
  ctx.drawImage(m, (width - dw) * offX, (height - dh) * offY, dw, dh)
}

function drawTiled(
  ctx: CanvasRenderingContext2D,
  m: CanvasImageSource,
  natW: number,
  width: number,
  height: number,
  offX: number,
  offY: number,
  shift: { dx: number; dy: number }
): void {
  const pattern = ctx.createPattern(m, 'repeat')
  if (!pattern) return
  // Tiles keep the same size relative to the frame at every export resolution
  const k = Math.min(width, height) / 1080
  const tw = natW * k
  pattern.setTransform(new DOMMatrix().translate(offX * tw + shift.dx, offY * tw + shift.dy).scale(k, k))
  ctx.fillStyle = pattern
  ctx.fillRect(-width, -height, width * 3, height * 3)
}

interface LayerSpec {
  fit: 'cover' | 'contain' | 'blur' | 'tile'
  offX: number
  offY: number
  blend?: BlendMode
  opacity: number
  blur?: Strength
}

function drawLayer(
  ctx: CanvasRenderingContext2D,
  m: Media,
  spec: LayerSpec,
  motion: LayerMotion,
  width: number,
  height: number
): void {
  ctx.save()
  ctx.globalCompositeOperation = compositeOp(spec.blend)
  ctx.globalAlpha = clamp01(spec.opacity)
  const short = Math.min(width, height)
  if (spec.blur) ctx.filter = `blur(${Math.max(1, Math.round(short * BLUR_PX[spec.blur]))}px)`
  if (spec.fit === 'tile') {
    drawTiled(ctx, m, mediaSize(m).w, width, height, spec.offX, spec.offY, motion)
  } else {
    withMotion(ctx, motion, width, height)
    // A blurred layer is drawn slightly larger so the soft edge stays off-frame
    const overscan = spec.blur ? 1.06 : 1
    if (spec.fit === 'blur') {
      ctx.save()
      ctx.filter = `blur(${Math.max(4, Math.round(short * 0.035))}px) brightness(0.55)`
      drawPositioned(ctx, m, width, height, 'cover', 0.5, 0.5, 1.12)
      ctx.restore()
      drawPositioned(ctx, m, width, height, 'contain', spec.offX, spec.offY, overscan)
    } else {
      drawPositioned(ctx, m, width, height, spec.fit, spec.offX, spec.offY, overscan)
    }
  }
  ctx.restore()
}

/* ------------------------------------------------------------------ */
/* Procedural patterns                                                  */
/* ------------------------------------------------------------------ */

const patternTiles = new Map<string, HTMLCanvasElement>()

function luminance(hex: string): number {
  const h = hex.length === 4 ? hex.replace(/^#(.)(.)(.)$/, '#$1$1$2$2$3$3') : hex
  const n = parseInt(h.slice(1), 16)
  const r = (n >> 16) & 255
  const g = (n >> 8) & 255
  const b = n & 255
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
}

function patternTile(type: PatternType, color: string, size: number): HTMLCanvasElement {
  const s = Math.max(8, Math.round(size))
  const key = `${type}:${color}:${s}`
  const hit = patternTiles.get(key)
  if (hit) return hit
  const c = document.createElement('canvas')
  c.width = s
  c.height = s
  const g = c.getContext('2d')!
  g.fillStyle = color
  g.strokeStyle = color
  const lw = Math.max(1, s / 48)
  switch (type) {
    case 'lines':
      for (let y = 0; y < s; y += s / 8) g.fillRect(0, Math.round(y), s, lw)
      break
    case 'diagonal':
      g.lineWidth = s * 0.14
      for (const o of [-s, 0, s]) {
        g.beginPath()
        g.moveTo(o, s)
        g.lineTo(o + s, 0)
        g.stroke()
      }
      break
    case 'dots':
      for (const [x, y] of [[s / 2, s / 2], [0, 0], [s, 0], [0, s], [s, s]]) {
        g.beginPath()
        g.arc(x, y, s * 0.11, 0, Math.PI * 2)
        g.fill()
      }
      break
    case 'grid':
      g.fillRect(0, 0, s, lw)
      g.fillRect(0, 0, lw, s)
      break
    case 'halftone':
      for (const [x, y, r] of [[s / 4, s / 4, 0.09], [(3 * s) / 4, (3 * s) / 4, 0.09], [(3 * s) / 4, s / 4, 0.045], [s / 4, (3 * s) / 4, 0.045]]) {
        g.beginPath()
        g.arc(x, y, s * r, 0, Math.PI * 2)
        g.fill()
      }
      break
    case 'rings':
      g.lineWidth = s * 0.13
      g.beginPath()
      g.arc(s / 2, s / 2, s * 0.26, 0, Math.PI * 2)
      g.stroke()
      break
    case 'stars': {
      const star = (x: number, y: number, r: number) => {
        g.beginPath()
        g.moveTo(x, y - r)
        g.quadraticCurveTo(x, y, x + r, y)
        g.quadraticCurveTo(x, y, x, y + r)
        g.quadraticCurveTo(x, y, x - r, y)
        g.quadraticCurveTo(x, y, x, y - r)
        g.fill()
      }
      star(s * 0.3, s * 0.3, s * 0.16)
      star(s * 0.78, s * 0.72, s * 0.08)
      for (const [x, y] of [[0.7, 0.2], [0.15, 0.8], [0.5, 0.6], [0.88, 0.45]]) g.fillRect(x * s, y * s, lw * 1.5, lw * 1.5)
      break
    }
    case 'checker':
      g.fillRect(0, 0, s / 2, s / 2)
      g.fillRect(s / 2, s / 2, s / 2, s / 2)
      break
    case 'paper':
      for (let i = 0; i < 70; i++) {
        const x = rand(91, i * 4) * s
        const y = rand(91, i * 4 + 1) * s
        const a = rand(91, i * 4 + 2) * Math.PI
        const l = s * (0.04 + rand(91, i * 4 + 3) * 0.12)
        g.globalAlpha = 0.5 + rand(93, i) * 0.5
        g.fillRect(x, y, lw, lw)
        g.beginPath()
        g.moveTo(x, y)
        g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l)
        g.lineWidth = lw * 0.6
        g.stroke()
      }
      break
  }
  if (patternTiles.size > 40) patternTiles.clear()
  patternTiles.set(key, c)
  return c
}

const PATTERN_SCALE: Partial<Record<PatternType, number>> = { lines: 0.09, grid: 0.08, paper: 0.25, checker: 0.12 }

function drawPattern(
  ctx: CanvasRenderingContext2D,
  slide: Slide,
  bgColor: string,
  motion: LayerMotion,
  width: number,
  height: number
): void {
  const type = slide.pattern
  if (!type || type === 'none') return
  const short = Math.min(width, height)
  const color = slide.patternColor ?? (luminance(bgColor) > 0.6 ? '#000000' : '#ffffff')
  const size = short * (PATTERN_SCALE[type] ?? 0.11)
  const tile = patternTile(type, color, size)
  const pattern = ctx.createPattern(tile, 'repeat')
  if (!pattern) return
  ctx.save()
  ctx.globalAlpha = 0.2
  pattern.setTransform(new DOMMatrix().translate(motion.dx % size, motion.dy % size))
  if (motion.sy !== 1) {
    ctx.translate(width / 2, height / 2)
    ctx.scale(1, motion.sy)
    ctx.translate(-width / 2, -height / 2)
  }
  ctx.fillStyle = pattern
  ctx.fillRect(-width, -height, width * 3, height * 3)
  ctx.restore()
}

/* ------------------------------------------------------------------ */
/* Text layout                                                          */
/* ------------------------------------------------------------------ */

// Characters that must be rotated 90° clockwise in vertical writing
const ROTATE_CHARS = new Set([
  'ー', '「', '」', '『', '』', '（', '）', '(', ')', '［', '］', '[', ']', '【', '】',
  '〈', '〉', '《', '》', '…', '‥', '—', '―', '─', '～', '〜', '-', '~', '＝', '='
])
// Punctuation that sits in the upper-right of its cell in vertical writing
const CORNER_CHARS = new Set(['、', '。', '，', '．', ',', '.'])
// Never start a wrapped line with these (basic kinsoku shori)
const NO_LINE_START = new Set([
  '、', '。', '，', '．', ',', '.', '!', '?', '！', '？', '」', '』', '）', ')', '】', '〉', '》',
  'ー', '…', 'ゃ', 'ゅ', 'ょ', 'っ', 'ャ', 'ュ', 'ョ', 'ッ', 'ぁ', 'ぃ', 'ぅ', 'ぇ', 'ぉ'
])

function wrapHorizontalText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const lines: string[] = []

  for (const para of text.split('\n')) {
    if (!para) {
      lines.push('')
      continue
    }

    const hasSpaces = para.includes(' ')
    const tokens = hasSpaces ? para.split(' ') : Array.from(para)
    let currentLine = ''

    for (const token of tokens) {
      const separator = hasSpaces && currentLine ? ' ' : ''
      const testLine = currentLine + separator + token
      const tooWide = ctx.measureText(testLine).width > maxWidth
      if (tooWide && currentLine && !(!hasSpaces && NO_LINE_START.has(token))) {
        lines.push(currentLine)
        currentLine = token
      } else {
        currentLine = testLine
      }
    }
    if (currentLine) lines.push(currentLine)
  }

  return lines
}

interface Box {
  x: number
  y: number
  w: number
  h: number
}

interface HorizontalLayout {
  kind: 'h'
  font: string
  fontSize: number
  lines: string[]
  lineHeight: number
  /** Middle y of the first line */
  startY: number
  anchorY: number
  top: number
  bottom: number
  box: Box
  align: TextAlign
}

interface VerticalLayout {
  kind: 'v'
  font: string
  fontSize: number
  columns: string[][]
  colSpacing: number
  charSpacing: number
  startX: number
  centerY: number
  anchorY: number
  top: number
  bottom: number
  box: Box
  align: TextAlign
  /** Paragraph columns all start at the top; title columns are centred individually */
  topAligned: boolean
}

type TextLayout = HorizontalLayout | VerticalLayout

const layoutCache = new Map<string, TextLayout>()

function positionCenterY(pos: TextPosition, box: Box, blockH: number): number {
  const margin = box.h * 0.08
  if (pos === 'top') return Math.max(box.y + margin + blockH / 2, box.y + box.h * 0.26)
  if (pos === 'bottom') return Math.min(box.y + box.h - margin - blockH / 2, box.y + box.h * 0.76)
  return box.y + box.h / 2
}

interface LayoutRequest {
  text: string
  spec: FontSpec
  box: Box
  /** Base font size in px before fitting */
  base: number
  vertical: boolean
  paragraph: boolean
  position: TextPosition
  align: TextAlign
}

/** Wraps vertical text into columns of at most `perCol` characters. */
function wrapColumns(text: string, perCol: number): string[][] {
  const cols: string[][] = []
  for (const para of text.split('\n')) {
    const chars = Array.from(para)
    if (!chars.length) {
      cols.push([])
      continue
    }
    for (let i = 0; i < chars.length; i += perCol) cols.push(chars.slice(i, i + perCol))
  }
  return cols
}

function layoutText(ctx: CanvasRenderingContext2D, req: LayoutRequest): TextLayout {
  const { text, spec, box, base, vertical, paragraph, position, align } = req
  const key = JSON.stringify([text, spec.family, base, vertical, paragraph, position, align, box])
  const hit = layoutCache.get(key)
  if (hit) return hit

  let layout: TextLayout

  if (vertical) {
    let fontSize = base
    let columns: string[][] = []
    for (let i = 0; i < 40; i++) {
      const charSpacing = fontSize * 1.08
      const perCol = paragraph ? Math.max(1, Math.floor((box.h * 0.84 - fontSize) / charSpacing) + 1) : Infinity
      columns = paragraph ? wrapColumns(text, perCol) : text.split('\n').map((c) => Array.from(c))
      const maxChars = Math.max(1, ...columns.map((c) => c.length))
      const blockW = (columns.length - 1) * fontSize * 1.45 + fontSize
      const blockH = (maxChars - 1) * charSpacing + fontSize
      if ((blockW <= box.w * 0.9 && blockH <= box.h * 0.86) || fontSize <= 8) break
      fontSize *= paragraph ? 0.94 : Math.min(0.94, Math.sqrt((box.w * 0.9) / blockW), Math.sqrt((box.h * 0.86) / blockH))
    }
    const colSpacing = fontSize * 1.45
    const charSpacing = fontSize * 1.08
    const maxChars = Math.max(1, ...columns.map((c) => c.length))
    const blockH = (maxChars - 1) * charSpacing + fontSize
    const centerY = positionCenterY(position, box, blockH)
    const totalW = (columns.length - 1) * colSpacing
    const cx =
      align === 'left' ? box.x + box.w * 0.08 + totalW + fontSize / 2 : align === 'right' ? box.x + box.w * 0.92 - fontSize / 2 : box.x + box.w / 2 + totalW / 2
    layout = {
      kind: 'v',
      font: `${spec.weight} ${Math.round(fontSize)}px ${spec.family}`,
      fontSize,
      columns,
      colSpacing,
      charSpacing,
      startX: cx,
      centerY,
      anchorY: centerY,
      top: centerY - blockH / 2,
      bottom: centerY + blockH / 2,
      box,
      align,
      topAligned: paragraph
    }
  } else {
    const maxWidth = box.w * (paragraph ? 0.86 : 0.84)
    const maxHeight = box.h * (paragraph ? 0.86 : 0.84)
    const minFont = Math.max(8, Math.min(box.w, box.h) * 0.02)
    const paragraphs = text.split('\n').length
    const lineFactor = paragraph ? 1.5 : 1.32
    let fontSize = base
    let lines: string[] = []
    let font = ''
    for (let i = 0; i < 40; i++) {
      font = `${spec.weight} ${Math.round(fontSize)}px ${spec.family}`
      ctx.font = font
      lines = wrapHorizontalText(ctx, text, maxWidth)
      const blockHeight = (lines.length - 1) * fontSize * lineFactor + fontSize
      const widest = Math.max(0, ...lines.map((l) => ctx.measureText(l).width))
      // Titles look better a little smaller than broken mid-phrase ("[ SKILL ACQUIRED" / "]"),
      // so shrink up to ~30% before letting a line the user typed wrap.
      const wrapped = lines.length > paragraphs
      const preferShrink = !paragraph && wrapped && fontSize > base * 0.7
      if ((blockHeight <= maxHeight && widest <= maxWidth && !preferShrink) || fontSize <= minFont) break
      fontSize *= 0.93
    }
    const lineHeight = fontSize * lineFactor
    const blockH = (lines.length - 1) * lineHeight + fontSize
    const anchorY = positionCenterY(position, box, blockH)
    layout = {
      kind: 'h',
      font,
      fontSize,
      lines,
      lineHeight,
      startY: anchorY - ((lines.length - 1) * lineHeight) / 2,
      anchorY,
      top: anchorY - blockH / 2,
      bottom: anchorY + blockH / 2,
      box,
      align
    }
  }

  if (layoutCache.size > 400) layoutCache.clear()
  layoutCache.set(key, layout)
  return layout
}

function lineX(layout: HorizontalLayout, w: number): number {
  const { box, align } = layout
  if (align === 'left') return box.x + box.w * 0.08
  if (align === 'right') return box.x + box.w * 0.92 - w
  return box.x + box.w / 2 - w / 2
}

/** How to paint text beyond a flat fill: outline, gradient, highlighted words */
interface TextPaint {
  fill: string | CanvasGradient
  stroke: { width: number; color: string } | null
  highlight: string | CanvasGradient | null
  /** One flag per drawn character (drawing order) */
  flags: boolean[] | null
  style: TextStyle
}

/** Every drawn character of a layout, in drawing order */
function drawnChars(layout: TextLayout): string[] {
  return layout.kind === 'h' ? layout.lines.flatMap((l) => Array.from(l)) : layout.columns.flat()
}

/** Gold leaf for starred words: bands of bright and deep gold down the height of the text */
function goldLeaf(ctx: CanvasRenderingContext2D, top: number, bottom: number): CanvasGradient {
  const g = ctx.createLinearGradient(0, top, 0, bottom)
  g.addColorStop(0, '#fff3b4')
  g.addColorStop(0.28, '#f1c549')
  g.addColorStop(0.5, '#a9741b')
  g.addColorStop(0.56, '#ffe68c')
  g.addColorStop(0.82, '#dfa72c')
  g.addColorStop(1, '#8c5c13')
  return g
}

/** Draws one run of text: outline first (carrying the shadow), then the fill on top */
function paintRun(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, paint: TextPaint, highlighted: boolean): void {
  if (paint.stroke && paint.stroke.width > 0) {
    ctx.save()
    ctx.strokeStyle = paint.stroke.color
    ctx.lineWidth = paint.stroke.width
    ctx.lineJoin = 'round'
    ctx.miterLimit = 2
    ctx.strokeText(text, x, y)
    ctx.restore()
    ctx.save()
    ctx.shadowColor = 'transparent'
    ctx.fillStyle = highlighted && paint.highlight ? paint.highlight : paint.fill
    ctx.fillText(text, x, y)
    ctx.restore()
    return
  }
  if (highlighted && paint.highlight) {
    const prev = ctx.fillStyle
    ctx.fillStyle = paint.highlight
    ctx.fillText(text, x, y)
    ctx.fillStyle = prev
  } else {
    if (ctx.fillStyle !== paint.fill) ctx.fillStyle = paint.fill
    ctx.fillText(text, x, y)
  }
}

/**
 * Draws the text, revealing only the first `visible` characters (typewriter). Without `paint` the
 * current fill style is used (the coloured glitch copies).
 */
function paintText(ctx: CanvasRenderingContext2D, layout: TextLayout, visible: number, spacingPx: number, paint?: TextPaint): void {
  ctx.font = layout.font
  ctx.textBaseline = 'middle'
  const c = ctx as CanvasRenderingContext2D & { letterSpacing?: string }
  if ('letterSpacing' in c) c.letterSpacing = `${spacingPx.toFixed(2)}px`
  let remaining = visible
  const fancy = Boolean(paint && (paint.stroke || (paint.highlight && paint.flags) || typeof paint.fill !== 'string'))
  if (paint && !fancy) ctx.fillStyle = paint.fill
  let charIndex = 0

  if (layout.kind === 'h') {
    ctx.textAlign = 'left'
    layout.lines.forEach((line, i) => {
      if (remaining <= 0) return
      const chars = Array.from(line)
      // Lay out on the full line so revealed text never shifts horizontally
      const w = ctx.measureText(line).width - (spacingPx > 0 ? spacingPx : 0)
      const x0 = lineX(layout, w)
      const y = layout.startY + i * layout.lineHeight
      const shownCount = Math.min(chars.length, remaining)
      if (!fancy || !paint) {
        ctx.fillText(remaining >= chars.length ? line : chars.slice(0, remaining).join(''), x0, y)
      } else {
        // Split into runs of highlighted / plain characters
        let start = 0
        while (start < shownCount) {
          const on = paint.flags?.[charIndex + start] ?? false
          let end = start + 1
          while (end < shownCount && (paint.flags?.[charIndex + end] ?? false) === on) end++
          const x = x0 + (start ? ctx.measureText(chars.slice(0, start).join('')).width : 0)
          paintRun(ctx, chars.slice(start, end).join(''), x, y, paint, on)
          start = end
        }
      }
      charIndex += chars.length
      remaining -= chars.length
    })
  } else {
    ctx.textAlign = 'center'
    const { fontSize } = layout
    const maxChars = Math.max(1, ...layout.columns.map((col) => col.length))
    layout.columns.forEach((chars, colIdx) => {
      const x = layout.startX - colIdx * layout.colSpacing
      const totalColHeight = ((layout.topAligned ? maxChars : chars.length) - 1) * layout.charSpacing
      const startY = layout.centerY - totalColHeight / 2
      chars.forEach((ch, charIdx) => {
        if (remaining <= 0) return
        remaining--
        const y = startY + charIdx * layout.charSpacing
        const on = paint?.flags?.[charIndex] ?? false
        charIndex++
        const draw = (t: string, px: number, py: number) => (fancy && paint ? paintRun(ctx, t, px, py, paint, on) : ctx.fillText(t, px, py))
        if (ROTATE_CHARS.has(ch)) {
          ctx.save()
          ctx.translate(x, y)
          ctx.rotate(Math.PI / 2)
          draw(ch, 0, 0)
          ctx.restore()
        } else if (CORNER_CHARS.has(ch)) {
          draw(ch, x + fontSize * 0.55, y - fontSize * 0.5)
        } else {
          draw(ch, x, y)
        }
      })
    })
  }
  if ('letterSpacing' in c) c.letterSpacing = '0px'
}

function charCount(layout: TextLayout): number {
  if (layout.kind === 'h') return layout.lines.reduce((n, l) => n + Array.from(l).length, 0)
  return layout.columns.reduce((n, c) => n + c.length, 0)
}

/* ------------------------------------------------------------------ */
/* Animation, camera                                                    */
/* ------------------------------------------------------------------ */

interface TextFx {
  alpha: number
  scale: number
  dx: number
  dy: number
  blur: number
  /** 0..1 fraction of characters shown, 1 = all */
  reveal: number
  glitch: number
  spacingEm: number
}

const IDENTITY_FX: TextFx = { alpha: 1, scale: 1, dx: 0, dy: 0, blur: 0, reveal: 1, glitch: 0, spacingEm: 0 }

function textFx(slide: Slide, localFrame: number, width: number, height: number, seed: number): TextFx {
  const n = animationFramesOf(slide)
  if (!n || localFrame >= n) return IDENTITY_FX
  const t = clamp01(localFrame / n)
  const s = Math.min(width, height)
  const fx: TextFx = { ...IDENTITY_FX }
  switch (slide.animation) {
    case 'fade':
      fx.alpha = easeOutCubic(t)
      break
    case 'typewriter':
      fx.reveal = (localFrame + 1) / n
      break
    case 'punch':
      fx.scale = 1 + 0.38 * (1 - easeOutCubic(t))
      fx.alpha = clamp01(t * 3 + 0.15)
      break
    case 'rise':
      fx.dy = s * 0.09 * (1 - easeOutCubic(t))
      fx.alpha = easeOutCubic(t)
      break
    case 'drop':
      fx.dy = -s * 0.14 * (1 - easeOutBack(t))
      fx.alpha = clamp01(t * 2.5)
      break
    case 'shake': {
      const amp = s * 0.025 * (1 - t)
      fx.dx = srand(seed, localFrame * 2) * amp
      fx.dy = srand(seed, localFrame * 2 + 1) * amp
      break
    }
    case 'glitch': {
      const burst = rand(seed, localFrame * 3) < 0.35 ? 1 : 1 - t
      fx.glitch = burst
      fx.dx = srand(seed, localFrame * 3 + 1) * s * 0.03 * burst
      fx.alpha = rand(seed, localFrame * 3 + 2) < 0.12 * (1 - t) ? 0.25 : 1
      break
    }
    case 'blur':
      fx.blur = s * 0.035 * (1 - easeOutCubic(t))
      fx.alpha = easeOutCubic(t)
      fx.scale = 1 + 0.06 * (1 - easeOutCubic(t))
      break
    case 'spread':
      fx.spacingEm = 0.55 * (1 - easeOutCubic(t))
      fx.alpha = easeOutCubic(t)
      break
    case 'brush':
      // written on: the characters arrive in order, each one settling out of a soft edge
      fx.reveal = easeOutCubic(t) + 1 / Math.max(1, n)
      fx.blur = s * 0.008 * (1 - t)
      break
    case 'stamp': {
      // a seal coming down: large and faint, then on the page with a jolt
      const fall = clamp01(t / 0.45)
      fx.scale = 1 + 1.6 * (1 - fall * fall * fall)
      fx.alpha = clamp01(fall * 1.6)
      if (fall >= 1) {
        const jolt = s * 0.02 * (1 - (t - 0.45) / 0.55)
        fx.dx = srand(seed, localFrame * 2) * jolt
        fx.dy = srand(seed, localFrame * 2 + 1) * jolt
      }
      break
    }
    case 'ember':
      // burnt in: it catches in flickers, glowing wide at first and tightening
      fx.alpha = clamp01(t * 1.15 + srand(seed, localFrame) * 0.45 * (1 - t))
      fx.blur = s * 0.02 * (1 - easeOutCubic(t))
      fx.scale = 1 + 0.03 * (1 - t)
      break
    case 'shimmer':
      // jade catching the light: it gathers from a little apart and glints twice as it settles
      fx.spacingEm = 0.12 * (1 - easeOutCubic(t))
      fx.alpha = clamp01(0.55 + 0.45 * easeOutCubic(t) + 0.3 * Math.sin(t * Math.PI * 4) * (1 - t))
      fx.scale = 1 + 0.025 * Math.sin(t * Math.PI * 2) * (1 - t)
      break
    case 'pulse':
      // a pulse of qi: two beats, the second smaller
      fx.scale = 1 + 0.16 * Math.pow(Math.sin(clamp01(t / 0.5) * Math.PI), 2) + 0.08 * Math.pow(Math.sin(clamp01((t - 0.5) / 0.5) * Math.PI), 2)
      break
  }
  return fx
}

interface CameraFx {
  scale: number
  dx: number
  dy: number
}

const IDENTITY_CAM: CameraFx = { scale: 1, dx: 0, dy: 0 }

function cameraFx(slide: Slide, localFrame: number, width: number, height: number, seed: number): CameraFx {
  const cam = slide.camera
  if (!cam || cam === 'none') return IDENTITY_CAM
  const dur = Math.max(1, slide.durationFrames)
  const u = easeInOutSine(clamp01(dur > 1 ? localFrame / (dur - 1) : 0))
  switch (cam) {
    case 'zoom-in':
      return { scale: 1 + 0.14 * u, dx: 0, dy: 0 }
    case 'zoom-out':
      return { scale: 1.14 - 0.14 * u, dx: 0, dy: 0 }
    case 'pan-left':
      return { scale: 1.12, dx: width * 0.05 * (1 - 2 * u), dy: 0 }
    case 'pan-right':
      return { scale: 1.12, dx: -width * 0.05 * (1 - 2 * u), dy: 0 }
    case 'drift':
      return { scale: 1.04 + 0.07 * u, dx: width * 0.02 * (u - 0.5), dy: -height * 0.012 * (u - 0.5) }
    case 'shake': {
      const amp = Math.min(width, height) * 0.006
      // Smooth-ish handheld wobble: blend two neighbouring random targets
      const f = localFrame / 2
      const i = Math.floor(f)
      const k = f - i
      const nx = srand(seed, i * 2) * (1 - k) + srand(seed, (i + 1) * 2) * k
      const ny = srand(seed, i * 2 + 1) * (1 - k) + srand(seed, (i + 1) * 2 + 1) * k
      return { scale: 1.04, dx: nx * amp, dy: ny * amp }
    }
    case 'slam': {
      // a punch-in on the cut: in over three frames with a jolt, then easing most of the way back
      const hit = clamp01(localFrame / 3)
      const settle = easeOutCubic(clamp01((localFrame - 3) / 14))
      const jolt = Math.min(width, height) * 0.012 * (1 - clamp01(localFrame / 10))
      return { scale: 1.03 + 0.2 * hit - 0.13 * settle, dx: srand(seed, localFrame * 2) * jolt, dy: srand(seed, localFrame * 2 + 1) * jolt }
    }
    case 'descent':
      // a slow tilt down from the sky: the top of the picture first, the foot of it last
      return { scale: 1.2, dx: 0, dy: height * 0.085 * (1 - 2 * u) }
  }
  return IDENTITY_CAM
}

/* ------------------------------------------------------------------ */
/* Overlays                                                             */
/* ------------------------------------------------------------------ */

const grainTiles: HTMLCanvasElement[] = []

function grainTile(variant: number): HTMLCanvasElement {
  if (!grainTiles.length) {
    for (let v = 0; v < 6; v++) {
      const c = document.createElement('canvas')
      c.width = 192
      c.height = 192
      const g = c.getContext('2d')!
      const img = g.createImageData(c.width, c.height)
      for (let i = 0; i < img.data.length; i += 4) {
        const val = Math.floor(rand(0xbeef + v, i) * 255)
        img.data[i] = val
        img.data[i + 1] = val
        img.data[i + 2] = val
        img.data[i + 3] = 255
      }
      g.putImageData(img, 0, 0)
      grainTiles.push(c)
    }
  }
  return grainTiles[variant % grainTiles.length]
}

const VIGNETTE: Record<Strength, [number, number]> = {
  minimal: [0.6, 0.38],
  moderate: [0.45, 0.62],
  large: [0.22, 0.85]
}

/** Letterbox bar height in px (0 when off). */
function barHeight(slide: Slide, width: number, height: number): number {
  if (!slide.letterbox) return 0
  const frac = slide.letterboxSize ?? (width >= height ? 0.12 : 0.08)
  return Math.round(height * frac)
}

/** Darkens the edges of the picture. Drawn under the text so titles stay crisp. */
function drawVignette(ctx: CanvasRenderingContext2D, slide: Slide, width: number, height: number): void {
  if (!slide.vignette) return
  const [inner, alpha] = VIGNETTE[slide.vignetteSize ?? 'moderate']
  const r = Math.hypot(width, height) / 2
  const g = ctx.createRadialGradient(width / 2, height / 2, r * inner, width / 2, height / 2, r)
  g.addColorStop(0, 'rgba(0,0,0,0)')
  g.addColorStop(1, `rgba(0,0,0,${alpha})`)
  ctx.fillStyle = g
  ctx.fillRect(0, 0, width, height)
}

/**
 * Ink-wash grade: drains the picture's colour and lays it on warm paper, the way an ink painting
 * sits on silk. Drawn under the text. Skipped on a see-through slide, which has no picture to grade.
 */
function drawInkWash(ctx: CanvasRenderingContext2D, slide: Slide, width: number, height: number): void {
  if (!slide.inkWash || slide.transparentBg) return
  ctx.save()
  ctx.globalCompositeOperation = 'saturation'
  ctx.globalAlpha = 0.86
  ctx.fillStyle = '#808080'
  ctx.fillRect(0, 0, width, height)
  ctx.globalCompositeOperation = 'screen' // lift the darks: ink on paper is never black all over
  ctx.globalAlpha = 0.22
  ctx.fillStyle = '#cfc3a4'
  ctx.fillRect(0, 0, width, height)
  ctx.globalCompositeOperation = 'multiply' // the paper
  ctx.globalAlpha = 0.6
  ctx.fillStyle = '#f0e2c2'
  ctx.fillRect(0, 0, width, height)
  ctx.globalCompositeOperation = 'soft-light' // ink pools toward the edges
  ctx.globalAlpha = 0.4
  const r = Math.hypot(width, height) / 2
  const g = ctx.createRadialGradient(width / 2, height / 2, r * 0.2, width / 2, height / 2, r)
  g.addColorStop(0, '#fff6e0')
  g.addColorStop(1, '#4a4338')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, width, height)
  ctx.restore()
}

/** Hanging-scroll border: brocade strips down both sides, a wooden roller across the top and bottom */
function drawScrollBorder(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const short = Math.min(width, height)
  const side = Math.round(short * 0.085)
  const rod = Math.round(short * 0.035)
  const line = Math.max(1, Math.round(short * 0.003))
  ctx.save()
  for (const x of [0, width - side]) {
    ctx.fillStyle = '#3b2a4a' // brocade
    ctx.fillRect(x, 0, side, height)
    // a woven diamond repeat in the brocade
    ctx.strokeStyle = 'rgba(214, 178, 94, 0.3)'
    ctx.lineWidth = line
    const step = side * 0.5
    ctx.save()
    ctx.beginPath()
    ctx.rect(x, 0, side, height)
    ctx.clip()
    ctx.beginPath()
    for (let y = -side; y < height + side; y += step) {
      ctx.moveTo(x, y)
      ctx.lineTo(x + side, y + side)
      ctx.moveTo(x + side, y)
      ctx.lineTo(x, y + side)
    }
    ctx.stroke()
    ctx.restore()
    ctx.fillStyle = '#d6b25e' // a gold thread along the inner edge
    ctx.fillRect(x === 0 ? side - line * 2 : x, 0, line * 2, height)
  }
  for (const y of [0, height - rod]) {
    const wood = ctx.createLinearGradient(0, y, 0, y + rod)
    wood.addColorStop(0, '#2a1a10')
    wood.addColorStop(0.4, '#7a5230')
    wood.addColorStop(1, '#22140c')
    ctx.fillStyle = wood
    ctx.fillRect(0, y, width, rod)
    ctx.fillStyle = '#d6b25e' // the roller's caps
    ctx.fillRect(0, y, rod * 0.6, rod)
    ctx.fillRect(width - rod * 0.6, y, rod * 0.6, rod)
  }
  ctx.restore()
}

function drawOverlays(ctx: CanvasRenderingContext2D, slide: Slide, localFrame: number, width: number, height: number): void {
  // Grain is blended into the pixels underneath; on a see-through slide it would just be speckles
  if (slide.grain && !slide.transparentBg) {
    const tile = grainTile(Math.floor(localFrame / 2))
    const pattern = ctx.createPattern(tile, 'repeat')
    if (pattern) {
      ctx.save()
      // Scale grain with resolution so 4K grain looks like 1080p grain
      const k = Math.max(1, Math.min(width, height) / 720)
      pattern.setTransform(new DOMMatrix().scale(k, k))
      ctx.globalCompositeOperation = 'overlay'
      ctx.globalAlpha = 0.22
      ctx.fillStyle = pattern
      ctx.fillRect(0, 0, width, height)
      ctx.restore()
    }
  }
  if (slide.scrollBorder) drawScrollBorder(ctx, width, height)
  const bar = barHeight(slide, width, height)
  if (bar > 0) {
    ctx.fillStyle = slide.letterboxColor ?? '#000'
    ctx.fillRect(0, 0, width, bar)
    ctx.fillRect(0, height - bar, width, bar)
  }
}

/* ------------------------------------------------------------------ */
/* Text blocks                                                          */
/* ------------------------------------------------------------------ */

/** Constant small-amplitude shake of all text (kakaslides "text motion"). */
const JITTER_STEPS: [number, number][] = [
  [0, 0],
  [1, 1],
  [1, 0],
  [0, -1]
]

function textJitterOffset(slide: Slide, localFrame: number, short: number): [number, number] {
  const mode = slide.textJitter
  if (!mode || mode === 'none') return [0, 0]
  const step = mode === 'fast' ? localFrame : Math.floor(localFrame / 3)
  const [x, y] = JITTER_STEPS[step % JITTER_STEPS.length]
  const px = Math.max(1, short / 600)
  return [x * px, y * px]
}

function panelBoxes(slide: Slide, width: number, height: number): Box[] {
  const bar = barHeight(slide, width, height)
  const area: Box = { x: 0, y: bar, w: width, h: height - bar * 2 }
  const layout = slide.layout ?? 'single'
  const n = layout === 'cols-2' || layout === 'rows-2' ? 2 : layout === 'cols-3' || layout === 'rows-3' ? 3 : 1
  if (n === 1) return [area]
  const boxes: Box[] = []
  for (let i = 0; i < n; i++) {
    if (layout.startsWith('cols')) boxes.push({ x: area.x + (area.w / n) * i, y: area.y, w: area.w / n, h: area.h })
    else boxes.push({ x: area.x, y: area.y + (area.h / n) * i, w: area.w, h: area.h / n })
  }
  return boxes
}

interface BlockText {
  title: string
  above?: string
  below?: string
}

function blockTexts(slide: Slide, count: number): BlockText[] {
  const out: BlockText[] = [{ title: slide.text, above: slide.aboveText, below: slide.belowText }]
  for (let i = 1; i < count; i++) {
    const p = slide.panels?.[i - 1]
    out.push({ title: p?.text ?? '', above: p?.top, below: p?.bottom })
  }
  return out
}

interface TextStyle {
  color: string
  shadow: { color: string; blur: number; offsetY: number } | null
}

function applyShadow(ctx: CanvasRenderingContext2D, style: TextStyle): void {
  if (style.shadow) {
    ctx.shadowColor = style.shadow.color
    ctx.shadowBlur = style.shadow.blur
    ctx.shadowOffsetY = style.shadow.offsetY
  } else {
    ctx.shadowColor = 'transparent'
    ctx.shadowBlur = 0
    ctx.shadowOffsetY = 0
  }
}

function hexWithAlpha(hex: string, a: number): string {
  const h = hex.length === 4 ? hex.replace(/^#(.)(.)(.)$/, '#$1$1$2$2$3$3') : hex
  const n = parseInt(h.slice(1, 7), 16)
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`
}

function smallLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  spec: FontSpec,
  size: number,
  x: number,
  y: number,
  align: CanvasTextAlign = 'center'
): void {
  ctx.font = `${spec.subWeight} ${Math.round(size)}px ${spec.family}`
  ctx.textAlign = align
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x, y)
}

/** Title + optional small line above and below, inside one panel, with the intro animation. */
function drawBlock(
  ctx: CanvasRenderingContext2D,
  slide: Slide,
  block: BlockText,
  box: Box,
  localFrame: number,
  style: TextStyle,
  bgColor: string,
  seed: number,
  panelCount: number
): void {
  const { width, height } = ctx.canvas
  const short = Math.min(width, height)
  const spec = fontSpecFor(slide)
  const small = smallFontSpecFor(slide)
  const paragraph = slide.layout === 'paragraph'
  const scale = slide.fontSizeScale ?? 1
  const panelShrink = panelCount === 1 ? 1 : slide.layout?.startsWith('cols') ? 0.8 : 0.85
  const base = Math.round(short * (paragraph ? 0.042 : 0.1) * scale * panelShrink)
  const smallSize = short * 0.032 * Math.max(0.6, Math.min(1.4, Math.sqrt(scale)))
  const align = slide.textAlign ?? 'center'

  const marked = parseHighlights(block.title)
  const layout = marked.clean
    ? layoutText(ctx, {
        text: marked.clean,
        spec,
        box,
        base,
        vertical: Boolean(slide.vertical),
        paragraph,
        position: slide.textPosition ?? 'center',
        align
      })
    : null

  const fx = textFx(slide, localFrame, width, height, seed)
  if (fx.alpha <= 0) return
  const total = layout ? charCount(layout) : 0
  const visible = fx.reveal >= 1 ? total : Math.floor(total * clamp01(fx.reveal))

  const anchorX = box.x + box.w / 2
  const anchorY = layout ? layout.anchorY : box.y + box.h / 2
  ctx.save()
  ctx.translate(anchorX + fx.dx, anchorY + fx.dy)
  if (fx.scale !== 1) ctx.scale(fx.scale, fx.scale)
  ctx.translate(-anchorX, -anchorY)
  ctx.globalAlpha = fx.alpha
  if (fx.blur > 0.2) ctx.filter = `blur(${fx.blur.toFixed(1)}px)`
  applyShadow(ctx, style)
  ctx.fillStyle = style.color

  // Small lines above / below the title
  const gap = smallSize * 1.1
  const top = layout ? layout.top : anchorY
  const bottom = layout ? layout.bottom : anchorY
  const smallX = align === 'left' ? box.x + box.w * 0.08 : align === 'right' ? box.x + box.w * 0.92 : box.x + box.w / 2
  const smallAlign: CanvasTextAlign = align === 'left' ? 'left' : align === 'right' ? 'right' : 'center'
  const smallAlpha = fx.reveal < 1 ? Math.min(1, fx.reveal * 2) : 1
  if (block.above || block.below) {
    ctx.save()
    ctx.globalAlpha *= smallAlpha
    if (block.above) smallLine(ctx, block.above, small, smallSize, smallX, top - gap, smallAlign)
    if (block.below) smallLine(ctx, block.below, small, smallSize, smallX, bottom + gap, smallAlign)
    ctx.restore()
  }

  let paint: TextPaint | undefined
  if (layout) {
    let fill: string | CanvasGradient = style.color
    if (slide.textGradient && isHexColor(slide.textGradient)) {
      const g = ctx.createLinearGradient(0, layout.top, 0, layout.bottom)
      g.addColorStop(0, style.color)
      g.addColorStop(1, slide.textGradient)
      fill = g
    }
    const strokeW = (slide.textStroke ?? 0) * layout.fontSize * 2
    paint = {
      fill,
      stroke: strokeW > 0.3 ? { width: strokeW, color: slide.textStrokeColor ?? '#000000' } : null,
      highlight: marked.any ? (slide.goldLeaf ? goldLeaf(ctx, layout.top, layout.bottom) : (slide.highlightColor ?? '#FFD400')) : null,
      flags: marked.any ? flagsForDrawnChars(drawnChars(layout), marked) : null,
      style
    }
  }

  if (layout && visible > 0) {
    const spacingPx = fx.spacingEm * layout.fontSize
    if (fx.glitch > 0) {
      const off = short * 0.012 * fx.glitch
      ctx.save()
      ctx.shadowColor = 'transparent'
      ctx.globalAlpha = fx.alpha * 0.85
      ctx.fillStyle = '#ff1a3c'
      ctx.translate(-off, 0)
      paintText(ctx, layout, visible, spacingPx)
      ctx.fillStyle = '#18e6ff'
      ctx.translate(off * 2, off * 0.3)
      paintText(ctx, layout, visible, spacingPx)
      ctx.restore()
    }
    paintText(ctx, layout, visible, spacingPx, paint)

    if (fx.glitch > 0.3) {
      // Tear a couple of horizontal bands sideways
      for (let b = 0; b < 3; b++) {
        const y = box.y + rand(seed, localFrame * 11 + b) * box.h
        const h = short * (0.01 + rand(seed, localFrame * 13 + b) * 0.03)
        const shift = srand(seed, localFrame * 17 + b) * short * 0.06 * fx.glitch
        ctx.save()
        ctx.beginPath()
        ctx.rect(box.x, y, box.w, h)
        ctx.clip()
        ctx.globalAlpha = 1
        ctx.shadowColor = 'transparent'
        if (!slide.bgImageSrc && (!slide.pattern || slide.pattern === 'none')) {
          ctx.fillStyle = bgColor
          ctx.fillRect(box.x, y, box.w, h)
        }
        ctx.translate(shift, 0)
        ctx.fillStyle = style.color
        paintText(ctx, layout, visible, spacingPx, paint)
        ctx.restore()
      }
    }
  }
  ctx.restore()
}

const ORNAMENT_GLYPHS: Record<Exclude<Ornament, 'none'>, [string, string | null]> = {
  arrow: ['▼', null],
  sparkle: ['—  ·  ✦  ·  —', '—  ·  ✦  ·  —'],
  diamond: ['────  ◆  ────', '────  ◆  ────'],
  line: ['─────────────', '─────────────'],
  dots: ['·   ·   ·', '·   ·   ·']
}

/** Frame-level text: top line, ornaments, footer, vertical side text, corner subtext. */
function drawHud(ctx: CanvasRenderingContext2D, slide: Slide, style: TextStyle, theme: PresetTheme): void {
  const { width, height } = ctx.canvas
  const short = Math.min(width, height)
  const small = smallFontSpecFor(slide)
  const size = short * 0.027
  const bar = barHeight(slide, width, height)
  const edge = Math.max(height * 0.05, bar + height * 0.035)
  ctx.save()
  applyShadow(ctx, style)
  ctx.fillStyle = style.color

  let topY = edge + size / 2
  if (slide.topText) {
    smallLine(ctx, slide.topText, small, size, width / 2, topY)
    topY += size * 1.9
  }
  let bottomY = height - edge - size / 2
  if (slide.footerText) {
    const lines = slide.footerText.split('\n')
    for (let i = lines.length - 1; i >= 0; i--) {
      smallLine(ctx, lines[i], small, size, width / 2, bottomY)
      bottomY -= size * 1.9
    }
  }
  if (slide.ornament && slide.ornament !== 'none') {
    const [topGlyph, bottomGlyph] = ORNAMENT_GLYPHS[slide.ornament]
    ctx.font = `${Math.round(size * 0.9)}px "Segoe UI Symbol", "Noto Sans Symbols 2", system-ui, sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillText(topGlyph, width / 2, topY)
    if (bottomGlyph) ctx.fillText(bottomGlyph, width / 2, bottomY)
  }

  // Vertical side text, reading upwards on the left and downwards on the right
  const sideX = width * 0.03 + size / 2
  const sideBottom = height - Math.max(height * 0.08, bar + height * 0.04)
  ctx.font = `${small.subWeight} ${Math.round(size)}px ${small.family}`
  ctx.textBaseline = 'middle'
  if (slide.sideLeftText) {
    ctx.save()
    ctx.translate(sideX, sideBottom)
    ctx.rotate(-Math.PI / 2)
    ctx.textAlign = 'left'
    ctx.fillText(slide.sideLeftText, 0, 0)
    ctx.restore()
  }
  if (slide.sideRightText) {
    ctx.save()
    ctx.translate(width - sideX, sideBottom)
    ctx.rotate(Math.PI / 2)
    ctx.textAlign = 'right'
    ctx.fillText(slide.sideRightText, 0, 0)
    ctx.restore()
  }

  // Corner subtext
  if (slide.subtext) {
    const spec = fontSpecFor(slide)
    const subSize = Math.round(short * 0.028)
    const marginX = width * 0.05
    const marginY = Math.max(height * 0.06, bar + height * 0.025)
    const pos = slide.subtextPosition ?? 'bottom-right'
    ctx.shadowColor = 'transparent'
    ctx.fillStyle = slide.customTextColor ? hexWithAlpha(slide.customTextColor, 0.75) : bar ? '#d4d4d4' : theme.subtext
    ctx.font = `${spec.subWeight} ${subSize}px ${spec.family}`
    const isLeft = pos.endsWith('left')
    const isTop = pos.startsWith('top')
    ctx.textAlign = isLeft ? 'left' : 'right'
    if (bar) {
      // Sit the subtext inside the bar
      ctx.fillStyle = slide.letterboxColor && luminance(slide.letterboxColor) > 0.6 ? '#333' : '#d4d4d4'
      ctx.textBaseline = 'middle'
      ctx.fillText(slide.subtext, isLeft ? marginX : width - marginX, isTop ? bar / 2 : height - bar / 2)
    } else {
      ctx.textBaseline = isTop ? 'top' : 'bottom'
      ctx.fillText(slide.subtext, isLeft ? marginX : width - marginX, isTop ? marginY : height - marginY)
    }
  }
  ctx.restore()
}

/* ------------------------------------------------------------------ */
/* One slide at one local frame                                          */
/* ------------------------------------------------------------------ */

interface SlideMedia {
  bg: Media | null
  overlay: Media | null
  /** Character portrait and tier-list pictures, by source */
  images: Map<string, CanvasImageSource>
}

function drawSlide(
  ctx: CanvasRenderingContext2D,
  slide: Slide,
  localFrame: number,
  media: SlideMedia,
  fps: number,
  hints = false
): void {
  const { width, height } = ctx.canvas
  const theme = PRESET_THEMES[slide.preset]
  const bgColor = slide.customBgColor ?? theme.bg
  const textColor = slide.customTextColor ?? theme.text
  const seed = hashString(slide.id)
  const short = Math.min(width, height)

  ctx.save()
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'
  ctx.filter = 'none'
  ctx.shadowColor = 'transparent'
  if (slide.transparentBg) {
    // Leave the colour out so the slide can go over other footage (.mov / .webm keep the alpha)
    ctx.clearRect(0, 0, width, height)
  } else {
    ctx.fillStyle = bgColor
    ctx.fillRect(0, 0, width, height)
  }

  // Everything except the frame HUD (top/footer/side text, bars) moves with the camera
  const cam = cameraFx(slide, localFrame, width, height, seed)
  const applyCamera = () => {
    if (cam === IDENTITY_CAM) return
    ctx.translate(width / 2 + cam.dx, height / 2 + cam.dy)
    ctx.scale(cam.scale, cam.scale)
    ctx.translate(-width / 2, -height / 2)
  }
  ctx.save()
  applyCamera()

  const bgFit = slide.bgFit ?? 'cover'
  const motion = bgMotionFx(slide, localFrame, fps, width, height, seed, bgFit === 'tile')
  if (!slide.transparentBg) drawPattern(ctx, slide, bgColor, bgMotionFx(slide, localFrame, fps, width, height, seed, true), width, height)

  const showBg = hasBackground(slide) && mediaDrawable(media.bg)
  if (showBg && media.bg) {
    drawLayer(
      ctx,
      media.bg,
      {
        fit: bgFit,
        offX: slide.bgOffsetX ?? 0.5,
        offY: slide.bgOffsetY ?? 0.5,
        blend: slide.bgBlend,
        opacity: slide.bgOpacity ?? 1,
        blur: slide.bgBlur
      },
      motion,
      width,
      height
    )
  }
  const showOverlay = Boolean(slide.overlaySrc) && mediaDrawable(media.overlay)
  if (showOverlay && media.overlay) {
    drawLayer(
      ctx,
      media.overlay,
      {
        fit: slide.overlayFit ?? 'cover',
        offX: slide.overlayOffsetX ?? 0.5,
        offY: slide.overlayOffsetY ?? 0.5,
        blend: slide.overlayBlend,
        opacity: slide.overlayOpacity ?? 1
      },
      { scale: 1, dx: 0, dy: 0, sy: 1 },
      width,
      height
    )
  }
  if (showBg || showOverlay) {
    const dim = slide.bgDim ?? (slide.preset === 'scene' ? 0.35 : 0)
    if (dim > 0) {
      ctx.fillStyle = `rgba(0, 0, 0, ${dim})`
      ctx.fillRect(-width, -height, width * 3, height * 3)
    }
  }

  if (hints && slide.preset === 'scene' && !slide.bgImageSrc) {
    // Editor-only reminder; never drawn into exports
    ctx.save()
    ctx.strokeStyle = 'rgba(255,255,255,0.18)'
    ctx.setLineDash([short * 0.02, short * 0.015])
    ctx.lineWidth = Math.max(1, short * 0.003)
    ctx.strokeRect(width * 0.04, height * 0.04, width * 0.92, height * 0.92)
    ctx.fillStyle = 'rgba(255,255,255,0.35)'
    ctx.font = `500 ${Math.round(short * 0.028)}px system-ui, sans-serif`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    ctx.fillText('Scene: pick or drop an image / video clip', width / 2, height * 0.08)
    ctx.restore()
  }

  ctx.restore() // camera (background)
  drawInkWash(ctx, slide, width, height)
  drawVignette(ctx, slide, width, height)
  ctx.save()
  applyCamera()

  // Text style: optional glow (kakaslides "text shadow"), else a dark drop shadow over media
  const style: TextStyle = {
    color: textColor,
    shadow: slide.textGlow
      ? { color: hexWithAlpha(isHexColor(textColor) ? textColor : '#ffffff', 0.65), blur: short * 0.01, offsetY: 0 }
      : slide.preset === 'scene' || showBg || showOverlay
        ? { color: 'rgba(0, 0, 0, 0.85)', blur: short * 0.015, offsetY: short * 0.004 }
        : null
  }
  const [jx, jy] = textJitterOffset(slide, localFrame, short)

  ctx.save()
  ctx.translate(jx, jy)
  if (slide.layout === 'profile') {
    drawProfile(ctx, slide, localFrame, media.images, textColor)
  } else if (slide.layout === 'tierlist') {
    drawTierList(ctx, slide, localFrame, media.images, textColor)
  } else {
    const boxes = panelBoxes(slide, width, height)
    const blocks = blockTexts(slide, boxes.length)
    const animFrames = animationFramesOf(slide)
    const stagger = boxes.length > 1 ? Math.max(2, Math.round(animFrames / 3)) : 0
    boxes.forEach((box, i) => {
      // Split layouts reveal one panel after another
      const local = localFrame - i * stagger
      if (local < 0 && animFrames > 0) return
      drawBlock(ctx, slide, blocks[i], box, Math.max(0, local), style, bgColor, seed + i, boxes.length)
    })
  }
  ctx.restore()
  ctx.restore() // camera (text)

  ctx.shadowColor = 'transparent'
  ctx.filter = 'none'
  drawOverlays(ctx, slide, localFrame, width, height)
  ctx.save()
  ctx.translate(jx, jy)
  drawHud(ctx, slide, style, theme)
  ctx.restore()

  ctx.restore()
}

/* ------------------------------------------------------------------ */
/* Transitions                                                          */
/* ------------------------------------------------------------------ */

const scratch = new Map<string, [HTMLCanvasElement, HTMLCanvasElement]>()

function scratchPair(
  width: number,
  height: number,
  pool: string
): [CanvasRenderingContext2D, CanvasRenderingContext2D] {
  // Separate scratch canvases per pool: a preview render must never draw into the exporter's
  const key = `${pool}:${width}x${height}`
  let pair = scratch.get(key)
  if (!pair) {
    if (scratch.size > 4) scratch.clear()
    const mk = () => {
      const c = document.createElement('canvas')
      c.width = width
      c.height = height
      return c
    }
    pair = [mk(), mk()]
    scratch.set(key, pair)
  }
  return [pair[0].getContext('2d')!, pair[1].getContext('2d')!]
}

/** One frame of a transition between two pictures, for anything outside this file that wants to show one (a thumbnail) */
export function drawTransition(ctx: CanvasRenderingContext2D, type: string, p: number, prev: CanvasImageSource, cur: CanvasImageSource, seed: number, frame: number): void {
  if (type === 'cut' || p >= 1) {
    ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height)
    ctx.drawImage(p >= 1 ? cur : prev, 0, 0)
    return
  }
  composite(ctx, type as NonNullable<Slide['transition']>, Math.max(0, p), prev, cur, seed, frame)
}

function composite(
  ctx: CanvasRenderingContext2D,
  type: NonNullable<Slide['transition']>,
  p: number,
  prev: CanvasImageSource,
  cur: CanvasImageSource,
  seed: number,
  frame: number,
  /** Either half is see-through: blend so neither half shows through the other */
  alpha = false
): void {
  const { width: W, height: H } = ctx.canvas
  const e = easeInOutCubic(p)
  ctx.save()
  ctx.globalAlpha = 1
  ctx.filter = 'none'
  ctx.shadowColor = 'transparent'
  ctx.globalCompositeOperation = 'source-over'
  ctx.clearRect(0, 0, W, H)
  switch (type) {
    case 'fade':
      if (alpha) {
        // prev·(1−e) + cur·e, alpha included: a true cross-fade over whatever is underneath
        ctx.globalAlpha = 1 - e
        ctx.drawImage(prev, 0, 0)
        ctx.globalCompositeOperation = 'lighter'
        ctx.globalAlpha = e
        ctx.drawImage(cur, 0, 0)
        break
      }
      ctx.drawImage(prev, 0, 0)
      ctx.globalAlpha = e
      ctx.drawImage(cur, 0, 0)
      break
    case 'flash':
      ctx.drawImage(cur, 0, 0)
      ctx.fillStyle = '#ffffff'
      ctx.globalAlpha = Math.pow(1 - p, 1.6)
      ctx.fillRect(0, 0, W, H)
      break
    case 'dip':
      if (p < 0.5) {
        ctx.drawImage(prev, 0, 0)
        ctx.globalAlpha = Math.min(1, p * 2)
      } else {
        ctx.drawImage(cur, 0, 0)
        ctx.globalAlpha = Math.min(1, (1 - p) * 2)
      }
      ctx.fillStyle = '#000'
      ctx.fillRect(0, 0, W, H)
      break
    case 'wipe-left':
    case 'wipe-right': {
      ctx.drawImage(prev, 0, 0)
      const edge = W * e
      ctx.beginPath()
      if (type === 'wipe-left') ctx.rect(W - edge, 0, edge, H)
      else ctx.rect(0, 0, edge, H)
      ctx.clip()
      ctx.clearRect(0, 0, W, H) // the revealed part shows only the new slide
      ctx.drawImage(cur, 0, 0)
      break
    }
    case 'push-left':
      ctx.drawImage(prev, -W * e, 0)
      ctx.drawImage(cur, W * (1 - e), 0)
      break
    case 'push-up':
      ctx.drawImage(prev, 0, -H * e)
      ctx.drawImage(cur, 0, H * (1 - e))
      break
    case 'zoom': {
      if (!alpha) ctx.drawImage(prev, 0, 0)
      const s1 = 1 + 0.35 * e
      ctx.save()
      ctx.globalAlpha = 1 - e
      ctx.translate(W / 2, H / 2)
      ctx.scale(s1, s1)
      ctx.drawImage(prev, -W / 2, -H / 2)
      ctx.restore()
      const s2 = 0.82 + 0.18 * e
      ctx.save()
      ctx.globalAlpha = e
      ctx.translate(W / 2, H / 2)
      ctx.scale(s2, s2)
      ctx.drawImage(cur, -W / 2, -H / 2)
      ctx.restore()
      break
    }
    case 'glitch': {
      const strips = 14
      const stripH = Math.ceil(H / strips)
      const intensity = Math.sin(Math.PI * p)
      for (let i = 0; i < strips; i++) {
        const useCur = rand(seed, frame * 31 + i) < p
        const dx = srand(seed, frame * 37 + i) * W * 0.12 * intensity
        ctx.save()
        ctx.beginPath()
        ctx.rect(0, i * stripH, W, stripH)
        ctx.clip()
        ctx.clearRect(0, 0, W, H)
        ctx.drawImage(useCur ? cur : prev, dx, 0)
        if (intensity > 0.2 && rand(seed, frame * 41 + i) < 0.3) {
          ctx.globalCompositeOperation = 'screen'
          ctx.globalAlpha = 0.5 * intensity
          ctx.fillStyle = rand(seed, frame * 43 + i) < 0.5 ? '#ff0040' : '#00e5ff'
          ctx.fillRect(0, i * stripH, W, stripH)
        }
        ctx.restore()
      }
      break
    }
    case 'slice': {
      ctx.drawImage(prev, 0, 0)
      const cols = 7
      const colW = Math.ceil(W / cols)
      for (let i = 0; i < cols; i++) {
        const local = clamp01(p * 1.7 - (i / cols) * 0.7)
        if (local <= 0) continue
        const h = H * easeOutCubic(local)
        ctx.save()
        ctx.beginPath()
        if (i % 2 === 0) ctx.rect(i * colW, 0, colW + 1, h)
        else ctx.rect(i * colW, H - h, colW + 1, h)
        ctx.clip()
        ctx.clearRect(0, 0, W, H)
        ctx.drawImage(cur, 0, 0)
        ctx.restore()
      }
      break
    }
    default:
      if (!fantasyComposite(ctx, type, p, prev, cur, seed, frame)) ctx.drawImage(cur, 0, 0)
  }
  ctx.restore()
}

/* ------------------------------------------------------------------ */
/* Captions                                                             */
/* ------------------------------------------------------------------ */

export interface CaptionRenderInput {
  cues: CaptionCue[]
  style: CaptionStyle
  /** Timeline second where the voice file starts */
  offsetSec: number
}

const CAPTION_POP_SEC = 0.12

interface CaptionView {
  key: string
  words: { text: string; current: boolean }[]
  /** 0..1 pop-in progress of the current word (1 = settled) */
  pop: number
}

export function captionView(input: CaptionRenderInput, frame: number, fps: number): CaptionView | null {
  const { style } = input
  if (!style.enabled || !input.cues.length) return null
  const t = frame / fps - input.offsetSec
  const active = captionAt(input.cues, t)
  if (!active) return null
  const { cue, words, wordIndex } = active
  const fix = (w: string) => (style.uppercase ? w.toLocaleUpperCase() : w)
  const sinceWord = t - (words[wordIndex]?.start ?? cue.start)
  // A cue can start before its first word does (script matching, imported subtitles): never below 0, or the word is drawn many times too large
  const pop = clamp01(sinceWord / CAPTION_POP_SEC)
  if (style.mode === 'line' || !words.length) {
    return { key: `l:${cue.id}`, words: cue.text.split(/(\s+)/).filter((w) => w.trim()).map((w) => ({ text: fix(w), current: false })), pop: 1 }
  }
  if (style.mode === 'word') {
    const w = words[wordIndex]
    return { key: `w:${cue.id}:${wordIndex}`, words: [{ text: fix(w.text), current: true }], pop }
  }
  // karaoke: fixed groups of maxWords so the line doesn't scroll on every word
  const n = Math.max(1, style.maxWords)
  const group = Math.floor(wordIndex / n)
  const slice = words.slice(group * n, group * n + n)
  return {
    key: `k:${cue.id}:${wordIndex}`,
    words: slice.map((w, i) => ({ text: fix(w.text), current: group * n + i === wordIndex })),
    pop: 1
  }
}

/** Key of what the caption looks like at this frame ('' = none), or null while it animates. */
export function captionStateKey(input: CaptionRenderInput | undefined, frame: number, fps: number): string | null {
  if (!input) return ''
  const v = captionView(input, frame, fps)
  if (!v) return ''
  return v.pop < 1 ? null : v.key
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

function drawCaptions(ctx: CanvasRenderingContext2D, input: CaptionRenderInput, frame: number, fps: number, bar: number): void {
  const view = captionView(input, frame, fps)
  if (!view) return
  const { style } = input
  const { width, height } = ctx.canvas
  const short = Math.min(width, height)
  const spec = FONTS[style.font] ?? FONTS.gothic
  const big = style.mode === 'word'
  let size = short * (big ? 0.085 : 0.056) * style.size
  const maxW = width * 0.86

  ctx.save()
  ctx.globalAlpha = 1
  ctx.globalCompositeOperation = 'source-over'
  ctx.filter = 'none'
  ctx.shadowColor = 'transparent'
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'

  // Lay the words out in lines, shrinking if a single word is wider than the frame
  type Placed = { text: string; current: boolean; w: number }
  let lines: Placed[][] = []
  let space = 0
  for (let attempt = 0; attempt < 12; attempt++) {
    ctx.font = `${spec.weight} ${Math.round(size)}px ${spec.family}`
    space = ctx.measureText(' ').width
    lines = [[]]
    let lineW = 0
    let tooWide = false
    for (const w of view.words) {
      const ww = ctx.measureText(w.text).width
      if (ww > maxW) tooWide = true
      const add = (lines[lines.length - 1].length ? space : 0) + ww
      if (lineW + add > maxW && lines[lines.length - 1].length) {
        lines.push([])
        lineW = 0
      }
      lines[lines.length - 1].push({ ...w, w: ww })
      lineW += (lines[lines.length - 1].length > 1 ? space : 0) + ww
    }
    if (!tooWide && lines.length <= 3) break
    size *= 0.9
  }

  const lineH = size * 1.25
  const blockH = lines.length * lineH
  const margin = Math.max(height * 0.06, bar + height * 0.03)
  const centerY =
    style.position === 'top' ? margin + blockH / 2 : style.position === 'center' ? height / 2 : height - margin - blockH / 2

  // Pop-in for word-by-word mode
  const k = 1 + 0.25 * (1 - easeOutCubic(view.pop))
  ctx.translate(width / 2, centerY)
  ctx.scale(k, k)
  ctx.translate(-width / 2, -centerY)

  lines.forEach((line, li) => {
    const lw = line.reduce((n, w, i) => n + w.w + (i ? space : 0), 0)
    let x = width / 2 - lw / 2
    const y = centerY - blockH / 2 + lineH * (li + 0.5)
    if (style.box) {
      const padX = size * 0.35
      const padY = size * 0.14
      ctx.fillStyle = 'rgba(0, 0, 0, 0.62)'
      roundRect(ctx, x - padX, y - lineH / 2 + padY * 0.2, lw + padX * 2, lineH - padY * 0.4, size * 0.22)
      ctx.fill()
    }
    for (const w of line) {
      if (style.outline) {
        ctx.lineJoin = 'round'
        ctx.miterLimit = 2
        ctx.lineWidth = Math.max(2, size * 0.16)
        ctx.strokeStyle = 'rgba(0, 0, 0, 0.92)'
        ctx.strokeText(w.text, x, y)
      } else if (!style.box) {
        ctx.shadowColor = 'rgba(0, 0, 0, 0.85)'
        ctx.shadowBlur = size * 0.18
      }
      ctx.fillStyle = w.current && style.mode === 'karaoke' ? style.highlight : style.mode === 'word' ? style.highlight : style.color
      ctx.fillText(w.text, x, y)
      ctx.shadowColor = 'transparent'
      x += w.w + space
    }
  })
  ctx.restore()
}

/* ------------------------------------------------------------------ */
/* Public API                                                           */
/* ------------------------------------------------------------------ */

export type RenderMode = 'exact' | 'live'

interface Part {
  slide: Slide
  localFrame: number
}

interface FramePlan {
  cur: Part
  prev: Part | null
  /** 0..1 progress of the incoming transition, when one is running */
  progress: number
}

function planFrame(slides: Slide[], frame: number): FramePlan | null {
  const info = getSlideAtFrame(slides, frame)
  if (!info) return null
  const trFrames = transitionFramesOf(info.slide)
  if (info.index > 0 && trFrames > 0 && info.localFrame < trFrames) {
    const prevSlide = slides[info.index - 1]
    return {
      cur: { slide: info.slide, localFrame: info.localFrame },
      // The outgoing slide keeps "running" past its end so motion stays continuous
      prev: { slide: prevSlide, localFrame: Math.max(1, prevSlide.durationFrames) + info.localFrame },
      progress: (info.localFrame + 1) / (trFrames + 1)
    }
  }
  return { cur: { slide: info.slide, localFrame: info.localFrame }, prev: null, progress: 1 }
}

function videoTimeFor(part: Part, fps: number): number {
  return (part.slide.bgVideoStart ?? 0) + part.localFrame / fps
}

async function resolveMedia(part: Part, fps: number, mode: RenderMode, pool: VideoPoolName): Promise<SlideMedia> {
  const s = part.slide
  const loadStill = async (src: string): Promise<Media | null> => {
    if (mode === 'live') {
      const hit = cachedImage(src)
      if (hit) return hit
    }
    try {
      return await loadImage(src)
    } catch {
      return null
    }
  }
  let bg: Media | null = null
  if (hasBackground(s)) {
    if (isVideoSrc(s.bgImageSrc)) {
      const t = videoTimeFor(part, fps)
      bg =
        mode === 'live'
          ? syncVideoLive(s.bgImageSrc, t)
          : pool === 'export'
            ? await clipFrame(s.bgImageSrc, s.id, t, fps)
            : await seekVideoExact(s.bgImageSrc, t, pool)
    } else bg = await loadStill(s.bgImageSrc)
  }
  const overlay = s.overlaySrc && !isVideoSrc(s.overlaySrc) ? await loadStill(s.overlaySrc) : null
  const images = new Map<string, CanvasImageSource>()
  const content = slideContentImages(s).filter((src) => !isVideoSrc(src))
  if (content.length) {
    const loaded = await Promise.all(
      content.map(async (src) => {
        if (mode === 'live') {
          const hit = cachedImage(src)
          if (hit) return [src, hit] as const
          void loadImage(src).catch(() => {}) // shows up on a later frame instead of stalling playback
          return [src, null] as const
        }
        return [src, await loadImage(src).catch(() => null)] as const
      })
    )
    for (const [src, img] of loaded) if (img) images.set(src, img)
  }
  return { bg, overlay, images }
}

export interface RenderFrameOptions {
  /** 'live' = preview during playback (no blocking video seeks). Default 'exact'. */
  mode?: RenderMode
  /** Return false to abandon this render (a newer one superseded it). Checked after async loads. */
  shouldPaint?: () => boolean
  /** Draw editor-only hints (e.g. "pick a background"). Never set for exports. */
  hints?: boolean
  /** Which set of video players to use. Exports pass 'export'. Default 'preview'. */
  pool?: VideoPoolName
  /** Voiceover captions drawn on top of everything */
  captions?: CaptionRenderInput
  /** Overlay layers (text / images) drawn above the slides, below the captions */
  layers?: OverlayLayer[]
}

/**
 * Renders timeline frame `frame` into `ctx` at the canvas's own resolution.
 * Resolves true if it painted.
 */
export async function renderFrame(
  ctx: CanvasRenderingContext2D,
  slides: Slide[],
  frame: number,
  fps: number,
  opts: RenderFrameOptions = {}
): Promise<boolean> {
  const mode = opts.mode ?? 'exact'
  const pool: VideoPoolName = opts.pool ?? 'preview'
  const stale = () => Boolean(opts.shouldPaint && !opts.shouldPaint())
  const plan = planFrame(slides, frame)
  if (!plan) return false

  const parts = plan.prev ? [plan.prev, plan.cur] : [plan.cur]
  await Promise.all(parts.map((p) => ensureFonts(p.slide)))
  const capView = opts.captions ? captionView(opts.captions, frame, fps) : null
  if (capView && opts.captions) {
    const spec = FONTS[opts.captions.style.font] ?? FONTS.gothic
    await loadFontText(opts.captions.style.font, spec.weight, capView.words.map((w) => w.text).join(''))
  }
  const activeLayers = opts.layers ? layersAt(opts.layers, frame) : []
  if (activeLayers.length) await ensureLayerAssets(activeLayers, mode)
  const bar = barHeight(plan.cur.slide, ctx.canvas.width, ctx.canvas.height)
  const paintCaptions = () => {
    if (activeLayers.length) drawOverlayLayers(ctx, activeLayers, frame, fps)
    if (opts.captions) drawCaptions(ctx, opts.captions, frame, fps, bar)
  }

  const used = new Set<string>()
  for (const p of parts) if (hasBackground(p.slide) && isVideoSrc(p.slide.bgImageSrc)) used.add(p.slide.bgImageSrc)
  if (pool === 'preview') pauseVideosExcept(used, 'preview')

  const { width, height } = ctx.canvas
  if (!plan.prev) {
    const media = await resolveMedia(plan.cur, fps, mode, pool)
    if (stale()) return false
    drawSlide(ctx, plan.cur.slide, plan.cur.localFrame, media, fps, opts.hints)
    paintCaptions()
    return true
  }

  // Transition: both halves may use the same video file, which has a single player per pool.
  // So seek → draw the outgoing half, then seek → draw the incoming half, one after the other.
  const [a, b] = scratchPair(width, height, pool)
  const prevSrc = plan.prev.slide.bgImageSrc
  const sameVideo = isVideoSrc(prevSrc) && prevSrc === plan.cur.slide.bgImageSrc
  if (mode === 'live' && sameVideo) {
    // Live preview: one playing element can't be at two times; show the incoming time on both
    // halves rather than seeking back and forth every frame (which stutters).
    const curMedia = await resolveMedia(plan.cur, fps, mode, pool)
    const prevMedia = { ...(await resolveMedia({ ...plan.prev, slide: { ...plan.prev.slide, bgImageSrc: undefined } }, fps, mode, pool)), bg: curMedia.bg }
    if (stale()) return false
    drawSlide(a, plan.prev.slide, plan.prev.localFrame, prevMedia, fps, opts.hints)
    drawSlide(b, plan.cur.slide, plan.cur.localFrame, curMedia, fps, opts.hints)
  } else {
    const prevMedia = await resolveMedia(plan.prev, fps, mode, pool)
    if (stale()) return false
    drawSlide(a, plan.prev.slide, plan.prev.localFrame, prevMedia, fps, opts.hints)
    const curMedia = await resolveMedia(plan.cur, fps, mode, pool)
    if (stale()) return false
    drawSlide(b, plan.cur.slide, plan.cur.localFrame, curMedia, fps, opts.hints)
  }
  composite(
    ctx,
    plan.cur.slide.transition ?? 'cut',
    plan.progress,
    a.canvas,
    b.canvas,
    hashString(plan.cur.slide.id),
    plan.cur.localFrame,
    Boolean(plan.prev.slide.transparentBg || plan.cur.slide.transparentBg)
  )
  paintCaptions()
  return true
}

/** Back-compat helper: render a single slide's first fully-settled frame. */
export async function renderSlideToCanvas(
  ctx: CanvasRenderingContext2D,
  slide: Slide,
  shouldPaint: () => boolean = () => true,
  fps = 30
): Promise<void> {
  const settled = { ...slide, transition: undefined }
  const local = Math.min(Math.max(0, slide.durationFrames - 1), animatedUntil(slide))
  await renderFrame(ctx, [settled], local, fps, { shouldPaint })
}

/** Last local frame (exclusive) at which the intro animation is still moving, incl. panel stagger. */
function animatedUntil(slide: Slide): number {
  if (slide.layout === 'profile') return profileSettledFrames(slide)
  if (slide.layout === 'tierlist') return tierRevealUntil(slide)
  const n = animationFramesOf(slide)
  if (!n) return 0
  const layout = slide.layout ?? 'single'
  const panels = layout === 'cols-2' || layout === 'rows-2' ? 2 : layout === 'cols-3' || layout === 'rows-3' ? 3 : 1
  return n + (panels - 1) * Math.max(2, Math.round(n / 3))
}

const NON_VISUAL_KEYS = new Set([
  'id',
  'durationFrames',
  'sfx',
  'transition',
  'transitionFrames',
  'animation',
  'animationFrames',
  'camera',
  'bgVideoStart'
])

/**
 * Stable key of everything that affects a static slide's pixels (excludes id, duration, sfx,
 * motion). Used to render identical frames once during export.
 */
export function slideRenderKey(slide: Slide): string {
  const visual = Object.entries(slide)
    .filter(([k, v]) => !NON_VISUAL_KEYS.has(k) && v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b))
  return JSON.stringify(visual)
}

/**
 * If timeline frame `frame` looks identical to every other frame with the same key, returns that
 * key; returns null for frames that are unique (animation, camera, video, grain, transitions,
 * background/text motion).
 */
export function frameCacheKey(slides: Slide[], frame: number): string | null {
  const plan = planFrame(slides, frame)
  if (!plan || plan.prev) return null
  const { slide, localFrame } = plan.cur
  if (slide.camera && slide.camera !== 'none') return null
  if (slide.grain) return null
  if (slide.bgMotion && slide.bgMotion !== 'none') return null
  if (slide.textJitter && slide.textJitter !== 'none') return null
  if (hasBackground(slide) && isVideoSrc(slide.bgImageSrc)) return null
  if (localFrame < animatedUntil(slide)) return null
  return slideRenderKey(slide)
}

/* ------------------------------------------------------------------ */
/* Character card and tier list layouts                                 */
/* ------------------------------------------------------------------ */

/** A card draws at most this many stat rows */
const PROFILE_MAX_STATS = 8

/** Frames the card intro runs (portrait and name; the stat bars go on a little longer, see profileSettledFrames) */
function profileIntroFrames(slide: Slide): number {
  const n = animationFramesOf(slide)
  return n ? Math.round(n * 1.6) : 0
}

/** How far stat bar `i` of a card has grown at this frame (0..1); each bar starts a little after the one above */
export function profileStatGrow(slide: Slide, i: number, localFrame: number): number {
  const intro = profileIntroFrames(slide)
  return intro ? easeOutCubic(clamp01((localFrame - (0.45 + i * 0.08) * intro) / (0.7 * intro))) : 1
}

/** First frame at which nothing on the card moves any more: the last stat bar starts latest, so it finishes last */
function profileSettledFrames(slide: Slide): number {
  const intro = profileIntroFrames(slide)
  const stats = Math.min(PROFILE_MAX_STATS, slide.profile?.stats?.length ?? 0)
  return stats ? Math.ceil((1.15 + (stats - 1) * 0.08) * intro) : intro
}

/** Last frame at which a tier list is still revealing an item */
function tierRevealUntil(slide: Slide): number {
  const t = slide.tiers
  if (!t || !t.reveal) return 0
  return tierItemsInOrder(t).length * t.reveal + TIER_POP
}

const TIER_POP = 7
const EMPTY_TIERS = defaultTierList()

/** Draws `img` to fill the box, cropped (like CSS object-fit: cover), anchored a little above centre for faces */
function drawCoverInBox(ctx: CanvasRenderingContext2D, img: CanvasImageSource, x: number, y: number, w: number, h: number): void {
  const iw = (img as HTMLImageElement).naturalWidth || (img as HTMLCanvasElement).width || 1
  const ih = (img as HTMLImageElement).naturalHeight || (img as HTMLCanvasElement).height || 1
  const k = Math.max(w / iw, h / ih)
  const dw = iw * k
  const dh = ih * k
  ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) * 0.3, dw, dh)
}

function readableOn(hex: string): string {
  return luminance(isHexColor(hex) ? hex : '#888888') > 0.55 ? '#111111' : '#ffffff'
}

function fitFontSize(ctx: CanvasRenderingContext2D, text: string, font: (px: number) => string, start: number, maxW: number, min: number): number {
  let size = start
  for (let i = 0; i < 30 && size > min; i++) {
    ctx.font = font(size)
    if (ctx.measureText(text).width <= maxW) break
    size *= 0.92
  }
  return Math.max(min, size)
}

function drawProfile(
  ctx: CanvasRenderingContext2D,
  slide: Slide,
  localFrame: number,
  images: Map<string, CanvasImageSource>,
  color: string
): void {
  const { width: W, height: H } = ctx.canvas
  const p: ProfileCard = slide.profile ?? {}
  const short = Math.min(W, H)
  const accent = p.accent && isHexColor(p.accent) ? p.accent : '#E0B84A'
  const ink = isHexColor(color) ? color : '#ffffff'
  const main = fontSpecFor(slide)
  const small = smallFontSpecFor(slide)
  const intro = profileIntroFrames(slide)
  const at = (from: number, len: number) => (intro ? easeOutCubic(clamp01((localFrame - from * intro) / Math.max(1, len * intro))) : 1)
  const vertical = H > W * 1.15
  const pad = short * 0.07

  // ---- boxes ----
  let px: number, py: number, pw: number, ph: number, tx: number, ty: number, tw: number, th: number
  if (vertical) {
    pw = W - pad * 2
    ph = H * 0.44
    px = pad
    py = pad * 1.3
    tx = pad
    ty = py + ph + pad * 0.7
    tw = W - pad * 2
    th = H - ty - pad
  } else {
    ph = H - pad * 2.4
    pw = Math.min(W * 0.38, ph * 0.8)
    const left = (p.side ?? 'left') === 'left'
    px = left ? pad * 1.5 : W - pad * 1.5 - pw
    py = (H - ph) / 2
    tw = W - pw - pad * 4
    tx = left ? px + pw + pad : pad * 1.5
    ty = py
    th = ph
  }

  // ---- portrait ----
  const pa = at(0, 0.45)
  ctx.save()
  ctx.globalAlpha *= pa
  ctx.translate(0, (1 - pa) * short * 0.04)
  const r = short * 0.018
  // offset accent frame behind the picture
  ctx.strokeStyle = hexWithAlpha(accent, 0.85)
  ctx.lineWidth = Math.max(2, short * 0.004)
  roundRect(ctx, px + short * 0.018, py + short * 0.018, pw, ph, r)
  ctx.stroke()
  ctx.save()
  roundRect(ctx, px, py, pw, ph, r)
  ctx.clip()
  ctx.fillStyle = hexWithAlpha(ink, 0.07)
  ctx.fillRect(px, py, pw, ph)
  const img = p.portraitSrc ? images.get(p.portraitSrc) : undefined
  if (img) drawCoverInBox(ctx, img, px, py, pw, ph)
  else {
    // silhouette placeholder
    ctx.fillStyle = hexWithAlpha(ink, 0.13)
    ctx.beginPath()
    ctx.arc(px + pw / 2, py + ph * 0.38, Math.min(pw, ph) * 0.17, 0, Math.PI * 2)
    ctx.fill()
    ctx.beginPath()
    ctx.ellipse(px + pw / 2, py + ph * 0.92, pw * 0.38, ph * 0.34, 0, Math.PI, 0)
    ctx.fill()
  }
  ctx.restore()
  ctx.strokeStyle = hexWithAlpha(ink, 0.22)
  ctx.lineWidth = Math.max(1, short * 0.002)
  roundRect(ctx, px, py, pw, ph, r)
  ctx.stroke()
  ctx.restore()

  // ---- text block: measure, then centre it in the column ----
  const name = stripHighlights(slide.text).replace(/\s*\n\s*/g, ' ').trim()
  const titleSize = short * 0.034
  const nameFont = (s: number) => `${main.weight} ${Math.round(s)}px ${main.family}`
  ctx.save()
  const nameSize = fitFontSize(ctx, name || ' ', nameFont, short * (vertical ? 0.1 : 0.115), tw, short * 0.04)
  const rankSize = short * 0.03
  const bioSize = short * 0.03
  const statSize = short * 0.028
  const stats = (p.stats ?? []).slice(0, PROFILE_MAX_STATS)
  ctx.font = `${small.subWeight} ${Math.round(bioSize)}px ${small.family}`
  const bioLines = p.bio ? wrapHorizontalText(ctx, p.bio, tw).slice(0, 3) : []
  const statRow = statSize * 2.05
  const gap = short * 0.022
  const parts: number[] = []
  if (p.title) parts.push(titleSize * 1.2)
  parts.push(nameSize * 1.12)
  if (p.rank) parts.push(rankSize * 1.9)
  if (bioLines.length) parts.push(bioLines.length * bioSize * 1.4)
  if (stats.length) parts.push(stats.length * statRow)
  const blockH = parts.reduce((a, b) => a + b, 0) + gap * (parts.length - 1)
  let y = vertical ? ty : ty + Math.max(0, (th - blockH) / 2)
  ctx.textBaseline = 'top'
  ctx.textAlign = 'left'
  const c = ctx as CanvasRenderingContext2D & { letterSpacing?: string }

  const slideIn = (k: number) => {
    const a = at(0.15 + k * 0.12, 0.45)
    ctx.globalAlpha = a
    return (1 - a) * short * 0.05
  }
  let k = 0
  if (p.title) {
    const dx = slideIn(k++)
    ctx.font = `${small.subWeight} ${Math.round(titleSize)}px ${small.family}`
    c.letterSpacing = `${Math.round(titleSize * 0.18)}px`
    ctx.fillStyle = accent
    ctx.fillText(p.title.toUpperCase(), tx + dx, y)
    c.letterSpacing = '0px'
    y += titleSize * 1.2 + gap
  }
  {
    const dx = slideIn(k++)
    ctx.font = nameFont(nameSize)
    ctx.fillStyle = ink
    ctx.fillText(name, tx + dx, y)
    y += nameSize * 1.12 + gap
  }
  if (p.rank) {
    const dx = slideIn(k++)
    ctx.font = `700 ${Math.round(rankSize)}px ${small.family}`
    const w = ctx.measureText(p.rank).width + rankSize * 1.4
    const h = rankSize * 1.75
    ctx.fillStyle = accent
    roundRect(ctx, tx + dx, y, w, h, h / 2)
    ctx.fill()
    ctx.fillStyle = readableOn(accent)
    ctx.textBaseline = 'middle'
    ctx.fillText(p.rank, tx + dx + rankSize * 0.7, y + h / 2 + 1)
    ctx.textBaseline = 'top'
    y += rankSize * 1.9 + gap
  }
  if (bioLines.length) {
    const dx = slideIn(k++)
    ctx.font = `${small.subWeight} ${Math.round(bioSize)}px ${small.family}`
    ctx.fillStyle = hexWithAlpha(ink, 0.78)
    bioLines.forEach((line, i) => ctx.fillText(line, tx + dx, y + i * bioSize * 1.4))
    y += bioLines.length * bioSize * 1.4 + gap
  }
  if (stats.length) {
    ctx.globalAlpha = at(0.35, 0.3)
    const labelW = Math.min(tw * 0.32, short * 0.24)
    const valueW = statSize * 3.2
    const barX = tx + labelW
    const barW = Math.max(10, tw - labelW - valueW)
    const barH = Math.max(3, statSize * 0.5)
    stats.forEach((st, i) => {
      const rowY = y + i * statRow
      const grow = profileStatGrow(slide, i, localFrame)
      ctx.font = `${small.subWeight} ${Math.round(statSize)}px ${small.family}`
      ctx.fillStyle = hexWithAlpha(ink, 0.82)
      ctx.textBaseline = 'middle'
      ctx.fillText(st.label, tx, rowY + statRow / 2)
      ctx.fillStyle = hexWithAlpha(ink, 0.14)
      roundRect(ctx, barX, rowY + (statRow - barH) / 2, barW, barH, barH / 2)
      ctx.fill()
      const fillW = (barW * clamp01(st.value / 100)) * grow
      if (fillW > 1) {
        ctx.fillStyle = accent
        roundRect(ctx, barX, rowY + (statRow - barH) / 2, Math.max(barH, fillW), barH, barH / 2)
        ctx.fill()
      }
      ctx.textAlign = 'right'
      ctx.font = `700 ${Math.round(statSize)}px ${small.family}`
      ctx.fillStyle = ink
      ctx.fillText(st.text ?? String(Math.round(st.value * grow)), tx + tw, rowY + statRow / 2)
      ctx.textAlign = 'left'
    })
  }
  ctx.restore()
}

function drawTierList(
  ctx: CanvasRenderingContext2D,
  slide: Slide,
  localFrame: number,
  images: Map<string, CanvasImageSource>,
  color: string
): void {
  const { width: W, height: H } = ctx.canvas
  const t = slide.tiers ?? EMPTY_TIERS
  if (!t.rows.length) return
  const short = Math.min(W, H)
  const ink = isHexColor(color) ? color : '#ffffff'
  const main = fontSpecFor(slide)
  const small = smallFontSpecFor(slide)
  const pad = short * 0.045
  let top = pad
  const title = stripHighlights(slide.text).replace(/\s*\n\s*/g, ' ').trim()
  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  if (title) {
    const tFont = (s: number) => `${main.weight} ${Math.round(s)}px ${main.family}`
    const size = fitFontSize(ctx, title, tFont, short * 0.065, W - pad * 2, short * 0.03)
    ctx.font = tFont(size)
    ctx.fillStyle = ink
    ctx.fillText(title, W / 2, top + size * 0.55)
    top += size * 1.45
  }
  const n = t.rows.length
  const gap = Math.max(2, short * 0.007)
  const areaH = H - top - pad
  const rowH = (areaH - gap * (n - 1)) / n
  const x0 = pad
  const areaW = W - pad * 2
  const labelW = Math.min(rowH * 1.15, areaW * 0.16)
  const order = new Map(tierItemsInOrder(t).map((o, i) => [o.item.id, i]))
  const reveal = t.reveal ?? 0
  const r = Math.min(rowH * 0.08, short * 0.01)

  t.rows.forEach((row, i) => {
    const y = top + i * (rowH + gap)
    // label block
    ctx.fillStyle = isHexColor(row.color) ? row.color : '#BFBFBF'
    roundRect(ctx, x0, y, labelW, rowH, r)
    ctx.fill()
    if (row.label) {
      const lFont = (s: number) => `${main.weight} ${Math.round(s)}px ${main.family}`
      const ls = fitFontSize(ctx, row.label, lFont, rowH * 0.46, labelW * 0.8, rowH * 0.12)
      ctx.font = lFont(ls)
      ctx.fillStyle = readableOn(row.color)
      ctx.fillText(row.label, x0 + labelW / 2, y + rowH / 2)
    }
    // track
    const trackX = x0 + labelW + gap
    const trackW = areaW - labelW - gap
    ctx.fillStyle = hexWithAlpha(ink, 0.07)
    roundRect(ctx, trackX, y, trackW, rowH, r)
    ctx.fill()
    const inner = Math.max(2, rowH * 0.07)
    const m = row.items.length
    if (!m) return
    // Wrap onto several lines when that gives bigger tiles (tall tiers, many items)
    let tile = 0
    let cols = m
    for (let lines = 1; lines <= m; lines++) {
      const c = Math.ceil(m / lines)
      const size = Math.min((rowH - inner * (lines + 1)) / lines, (trackW - inner * (c + 1)) / c)
      if (size > tile) {
        tile = size
        cols = c
      }
    }
    tile = Math.max(4, tile)
    const lineCount = Math.ceil(m / cols)
    const gridTop = y + (rowH - (lineCount * tile + (lineCount - 1) * inner)) / 2
    row.items.forEach((item, j) => {
      const k = order.get(item.id) ?? 0
      const appear = reveal > 0 ? k * reveal : 0
      if (reveal > 0 && localFrame < appear) return
      const prog = reveal > 0 ? clamp01((localFrame - appear) / TIER_POP) : 1
      const s = reveal > 0 ? 0.55 + 0.45 * easeOutBack(prog) : 1
      const tx = trackX + inner + (j % cols) * (tile + inner)
      const ty = gridTop + Math.floor(j / cols) * (tile + inner)
      ctx.save()
      ctx.globalAlpha *= Math.min(1, prog * 1.6)
      ctx.translate(tx + tile / 2, ty + tile / 2)
      ctx.scale(s, s)
      ctx.translate(-tile / 2, -tile / 2)
      const tr = Math.min(tile * 0.1, short * 0.008)
      roundRect(ctx, 0, 0, tile, tile, tr)
      ctx.save()
      ctx.clip()
      const img = item.src ? images.get(item.src) : undefined
      if (img) {
        drawCoverInBox(ctx, img, 0, 0, tile, tile)
        if (item.label) {
          const capH = tile * 0.24
          ctx.fillStyle = 'rgba(0,0,0,0.62)'
          ctx.fillRect(0, tile - capH, tile, capH)
          const cf = (px: number) => `${small.subWeight} ${Math.round(px)}px ${small.family}`
          const cs = fitFontSize(ctx, item.label, cf, capH * 0.62, tile * 0.9, capH * 0.3)
          ctx.font = cf(cs)
          ctx.fillStyle = '#ffffff'
          ctx.fillText(item.label, tile / 2, tile - capH / 2)
        }
      } else {
        ctx.fillStyle = hexWithAlpha(ink, 0.14)
        ctx.fillRect(0, 0, tile, tile)
        const label = item.label ?? ''
        const cf = (px: number) => `${main.weight} ${Math.round(px)}px ${main.family}`
        let size = tile * 0.26
        let lines: string[] = [label]
        for (let it = 0; it < 20; it++) {
          ctx.font = cf(size)
          lines = wrapHorizontalText(ctx, label, tile * 0.86)
          const widest = Math.max(0, ...lines.map((l) => ctx.measureText(l).width))
          if ((lines.length * size * 1.15 <= tile * 0.86 && widest <= tile * 0.86) || size < tile * 0.08) break
          size *= 0.9
        }
        ctx.fillStyle = ink
        lines.forEach((l, li) => ctx.fillText(l, tile / 2, tile / 2 + (li - (lines.length - 1) / 2) * size * 1.15))
      }
      ctx.restore()
      ctx.strokeStyle = hexWithAlpha(ink, 0.18)
      ctx.lineWidth = Math.max(1, short * 0.0015)
      roundRect(ctx, 0, 0, tile, tile, tr)
      ctx.stroke()
      ctx.restore()
    })
  })
  ctx.restore()
}

/* ------------------------------------------------------------------ */
/* Overlay layers                                                       */
/* ------------------------------------------------------------------ */

const LAYER_LINE_HEIGHT = 1.22

/** Where a layer sits at `frame`: centre, unrotated size (canvas px) and rotation (degrees) */
export interface LayerBox {
  cx: number
  cy: number
  w: number
  h: number
  rotation: number
}

let measureCtx: CanvasRenderingContext2D | null = null
function measurer(): CanvasRenderingContext2D {
  if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d')!
  return measureCtx
}

/** Text size is relative to the frame's short side, so a layer keeps its proportions in 9:16 */
function layerFontPx(layer: OverlayLayer, scale: number, shortSide: number): number {
  return Math.max(1, (layer.size ?? 0.08) * shortSide * scale)
}

/** Font size of a text layer in pixels, shrunk when the layer has `fitWidth` and a line is too wide */
function layerTextPx(layer: OverlayLayer, scale: number, width: number, height: number): number {
  const px = layerFontPx(layer, scale, Math.min(width, height))
  if (!layer.fitWidth) return px
  const m = measurer()
  m.font = layerFontCss(layer, px)
  const w = Math.max(1, ...layerLines(layer).map((l) => m.measureText(l).width))
  const max = layer.fitWidth * width
  return w > max ? Math.max(1, (px * max) / w) : px
}

function layerFontCss(layer: OverlayLayer, px: number): string {
  const spec = FONTS[layer.font ?? 'gothic'] ?? FONTS.gothic
  return `${spec.weight} ${px}px ${spec.family}`
}

function layerLines(layer: OverlayLayer): string[] {
  const lines = (layer.text ?? '').split('\n')
  return lines.length ? lines : ['']
}

/** Layout box of `layer` at timeline `frame` on a width×height frame (null when not visible). */
export function layerBox(layer: OverlayLayer, frame: number, width: number, height: number): LayerBox | null {
  const local = frame - layer.start
  if (local < 0 || local >= layer.duration) return null
  const t = transformAt(layer, local)
  const cx = t.x * width
  const cy = t.y * height
  if (layer.kind === 'motion') return { ...motionBox(layer, t, width, height), rotation: t.rotation }
  if (layer.kind === 'text') {
    const px = layerTextPx(layer, t.scale, width, height)
    const m = measurer()
    m.font = layerFontCss(layer, px)
    const lines = layerLines(layer)
    const w = Math.max(px * 0.5, ...lines.map((l) => m.measureText(l).width))
    const pad = layer.boxColor ? px * 0.35 : px * 0.08
    return { cx, cy, w: w + pad * 2, h: lines.length * px * LAYER_LINE_HEIGHT + pad * 2 * (layer.boxColor ? 0.6 : 1), rotation: t.rotation }
  }
  const img = layer.src ? cachedImage(layer.src) : null
  const w = (layer.width ?? 0.35) * width * t.scale
  const aspect = img && img.naturalWidth ? img.naturalHeight / img.naturalWidth : 1
  return { cx, cy, w, h: w * aspect, rotation: t.rotation }
}

/** Loads the fonts / images of these layers. Exact renders wait; live playback never blocks. */
async function ensureLayerAssets(layers: OverlayLayer[], mode: RenderMode): Promise<void> {
  const jobs: Promise<unknown>[] = []
  for (const l of layers) {
    if (l.kind === 'motion') {
      const job = l.text ? loadFontText('mincho', 600, l.text + '0123456789,') : null
      if (job) jobs.push(job)
    } else if (l.kind === 'text') {
      const spec = FONTS[l.font ?? 'gothic'] ?? FONTS.gothic
      const job = loadFontText(l.font ?? 'gothic', spec.weight, l.text ?? '')
      if (job) jobs.push(job)
    } else if (l.src && !cachedImage(l.src) && !failedImages.has(l.src)) {
      jobs.push(loadImage(l.src).catch(() => {}))
    }
  }
  if (mode === 'exact' && jobs.length) await Promise.all(jobs)
}

/** Warms layer fonts and images (preview), so the first paint already has them. */
export function preloadLayerAssets(layers: OverlayLayer[]): Promise<void> {
  return ensureLayerAssets(layers, 'exact')
}

interface StickerSprite {
  canvas: HTMLCanvasElement
  /** Outline width in sprite pixels (the margin around the image) */
  pad: number
  /** Width of the image inside the sprite, in sprite pixels */
  innerW: number
}
const stickerCache = new Map<string, StickerSprite>()
const STICKER_MAX_SIDE = 1400

/**
 * An image with an outline that follows its see-through edge (a "sticker" cut-out). Built once per
 * image / width / colour and reused: the silhouette is stamped around a circle, then the image
 * goes on top. `stroke` is the outline width as a fraction of the image width.
 */
function stickerSprite(img: HTMLImageElement, src: string, stroke: number, color: string): StickerSprite | null {
  const key = `${src}|${stroke}|${color}`
  const hit = stickerCache.get(key)
  if (hit) return hit
  const iw = img.naturalWidth
  const ih = img.naturalHeight
  if (!iw || !ih) return null
  const k = Math.min(1, STICKER_MAX_SIDE / Math.max(iw, ih))
  const w = Math.max(1, Math.round(iw * k))
  const h = Math.max(1, Math.round(ih * k))
  const pad = Math.max(1, Math.round(w * Math.min(0.2, stroke)))
  const make = () => {
    const c = document.createElement('canvas')
    c.width = w + pad * 2
    c.height = h + pad * 2
    return c
  }
  // 1. The image's shape, filled with the outline colour
  const shape = make()
  const sg = shape.getContext('2d')
  if (!sg) return null
  sg.drawImage(img, pad, pad, w, h)
  sg.globalCompositeOperation = 'source-in'
  sg.fillStyle = color
  sg.fillRect(0, 0, shape.width, shape.height)
  // 2. Stamped around a circle (and a half-size ring, so thick outlines have no gaps), image on top
  const canvas = make()
  const g = canvas.getContext('2d')
  if (!g) return null
  const steps = Math.max(16, Math.min(48, Math.round(pad * 2)))
  for (const r of pad > 6 ? [pad, pad / 2] : [pad]) {
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2
      g.drawImage(shape, Math.cos(a) * r, Math.sin(a) * r)
    }
  }
  g.drawImage(img, pad, pad, w, h)
  const sprite = { canvas, pad, innerW: w }
  if (stickerCache.size >= 12) stickerCache.delete(stickerCache.keys().next().value as string)
  stickerCache.set(key, sprite)
  return sprite
}

function drawOverlayLayers(ctx: CanvasRenderingContext2D, layers: OverlayLayer[], frame: number, fps: number): void {
  const { width, height } = ctx.canvas
  for (const layer of layers) {
    const local = frame - layer.start
    const t = transformAt(layer, local)
    const alpha = t.opacity * fadeAt(layer, local)
    if (alpha <= 0.001) continue
    if (layer.kind === 'motion') {
      ctx.save()
      ctx.globalAlpha = alpha
      drawMotion(ctx, layer, local, fps, t, FONTS.mincho.family)
      ctx.restore()
      continue
    }
    const box = layerBox(layer, frame, width, height)
    if (!box) continue
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.translate(box.cx, box.cy)
    if (box.rotation) ctx.rotate((box.rotation * Math.PI) / 180)
    if (layer.kind === 'image') {
      const img = layer.src ? cachedImage(layer.src) : null
      if (img) {
        if (layer.shadow) {
          ctx.shadowColor = 'rgba(0,0,0,0.6)'
          ctx.shadowBlur = box.w * 0.05
          ctx.shadowOffsetY = box.w * 0.015
        }
        const sticker = layer.stroke && layer.src ? stickerSprite(img, layer.src, layer.stroke, layer.strokeColor ?? '#FFFFFF') : null
        if (sticker) {
          // The sprite is the image plus `pad` of outline on every side, at its own resolution
          const k = box.w / sticker.innerW
          ctx.drawImage(sticker.canvas, -box.w / 2 - sticker.pad * k, -box.h / 2 - sticker.pad * k, sticker.canvas.width * k, sticker.canvas.height * k)
        } else ctx.drawImage(img, -box.w / 2, -box.h / 2, box.w, box.h)
      }
      ctx.restore()
      continue
    }
    const px = layerTextPx(layer, t.scale, width, height)
    const lines = layerLines(layer)
    if (layer.boxColor) {
      ctx.fillStyle = layer.boxColor
      roundRect(ctx, -box.w / 2, -box.h / 2, box.w, box.h, px * 0.22)
      ctx.fill()
    }
    ctx.font = layerFontCss(layer, px)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.lineJoin = 'round'
    ctx.miterLimit = 2
    const lh = px * LAYER_LINE_HEIGHT
    const y0 = (-(lines.length - 1) * lh) / 2
    const shadow = () => {
      ctx.shadowColor = 'rgba(0,0,0,0.65)'
      ctx.shadowBlur = px * 0.22
      ctx.shadowOffsetY = px * 0.05
    }
    const noShadow = () => {
      ctx.shadowColor = 'transparent'
      ctx.shadowBlur = 0
      ctx.shadowOffsetY = 0
    }
    lines.forEach((line, i) => {
      const y = y0 + i * lh
      if (layer.stroke) {
        if (layer.shadow) shadow()
        ctx.lineWidth = layer.stroke * px * 2
        ctx.strokeStyle = layer.strokeColor ?? '#000000'
        ctx.strokeText(line, 0, y)
        noShadow()
      } else if (layer.shadow) shadow()
      ctx.fillStyle = layer.color ?? '#FFFFFF'
      ctx.fillText(line, 0, y)
      noShadow()
    })
    ctx.restore()
  }
}
