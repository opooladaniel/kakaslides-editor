import { FONT_CHOICES, FontChoice, SUBTEXT_POSITIONS, Slide, SlidePreset, SubtextPosition, isHexColor } from '../types/slide'
import { OverlayLayer, retimeLayer } from '../types/layer'
import { isAbsolutePath, isMediaUrl, mediaUrlToPath, pathToMediaUrl } from './mediaUrl'

/*
 * The channel brand kit: a name, three colours, two fonts and a corner logo, kept in the user's
 * library (not in a project). Applying it copies plain values onto slides and adds an ordinary image
 * layer, so a project never needs the library to open or export.
 */

export type LogoCorner = SubtextPosition
/** Where the channel name is written on slides (the vertical text along an edge), if anywhere */
export type NameSide = 'none' | 'left' | 'right'

export interface BrandKit {
  /** Channel name or handle, e.g. "@yourchannel" */
  name: string
  bgColor: string
  textColor: string
  /** Highlighted (*starred*) words and the accents of character cards */
  accentColor: string
  titleFont: FontChoice
  smallFont: FontChoice
  /** Logo image (media:// URL in memory, absolute path in the library file) */
  logoSrc?: string
  logoCorner: LogoCorner
  /** Logo width as a fraction of the frame width */
  logoSize: number
  logoOpacity: number
  nameSide: NameSide
  /** New blank slides start with the brand colours and fonts */
  useForNewSlides: boolean
}

export const LOGO_SIZE_MIN = 0.03
export const LOGO_SIZE_MAX = 0.4
export const LOGO_OPACITY_MIN = 0.05
/** Gap between the logo and the frame edges, as a fraction of the frame's short side */
export const LOGO_MARGIN = 0.03
export const BRAND_NAME_MAX = 60
export const NAME_SIDES: readonly NameSide[] = ['none', 'left', 'right']
export const CORNER_LABELS: Record<LogoCorner, string> = {
  'top-left': 'Top left',
  'top-right': 'Top right',
  'bottom-left': 'Bottom left',
  'bottom-right': 'Bottom right'
}

/** A new kit looks like a new slide does, so applying an untouched kit changes little */
export const DEFAULT_BRAND: BrandKit = {
  name: '',
  bgColor: '#000000',
  textColor: '#F4F4F4',
  accentColor: '#FFD400',
  titleFont: 'mincho',
  smallFont: 'mincho',
  logoCorner: 'top-right',
  logoSize: 0.1,
  logoOpacity: 1,
  nameSide: 'none',
  useForNewSlides: false
}

const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n))

/** #abc / #aabbcc as #AABBCC */
export function fullHex(v: string): string {
  const h = v.length === 4 ? `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}` : v
  return h.toUpperCase()
}

/**
 * A media reference from a library file as a media:// URL, or undefined when it is not a file on
 * this computer (web addresses, relative paths, data: URLs are all refused).
 */
export function localMediaUrl(v: unknown): string | undefined {
  if (typeof v !== 'string' || !v || v.length > 4000) return undefined
  const p = isMediaUrl(v) ? mediaUrlToPath(v) : v
  if (!p || !isAbsolutePath(p) || p.includes('\0')) return undefined
  return pathToMediaUrl(p)
}

/** Validates a brand kit from disk or from someone else's file (never throws; bad values become defaults) */
export function normalizeBrand(input: unknown): BrandKit {
  const r = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const color = (v: unknown, dflt: string) => (isHexColor(v) ? fullHex(v) : dflt)
  const font = (v: unknown, dflt: FontChoice) => (FONT_CHOICES.includes(v as FontChoice) ? (v as FontChoice) : dflt)
  const num = (v: unknown, lo: number, hi: number, dflt: number) => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : dflt)
  const brand: BrandKit = {
    name: typeof r.name === 'string' ? r.name.replace(/\s+/g, ' ').trim().slice(0, BRAND_NAME_MAX) : '',
    bgColor: color(r.bgColor, DEFAULT_BRAND.bgColor),
    textColor: color(r.textColor, DEFAULT_BRAND.textColor),
    accentColor: color(r.accentColor, DEFAULT_BRAND.accentColor),
    titleFont: font(r.titleFont, DEFAULT_BRAND.titleFont),
    smallFont: font(r.smallFont, DEFAULT_BRAND.smallFont),
    logoCorner: SUBTEXT_POSITIONS.includes(r.logoCorner as LogoCorner) ? (r.logoCorner as LogoCorner) : DEFAULT_BRAND.logoCorner,
    logoSize: num(r.logoSize, LOGO_SIZE_MIN, LOGO_SIZE_MAX, DEFAULT_BRAND.logoSize),
    logoOpacity: num(r.logoOpacity, LOGO_OPACITY_MIN, 1, DEFAULT_BRAND.logoOpacity),
    nameSide: NAME_SIDES.includes(r.nameSide as NameSide) ? (r.nameSide as NameSide) : 'none',
    useForNewSlides: r.useForNewSlides === true
  }
  const logo = localMediaUrl(r.logoSrc)
  // Image layers take pictures only
  if (logo && !/\.(mp4|webm|mov|m4v|mkv)$/i.test(mediaUrlToPath(logo) ?? '')) brand.logoSrc = logo
  return brand
}

/** True while nothing in the kit has been set */
export function isDefaultBrand(b: BrandKit): boolean {
  return sameBrand(b, DEFAULT_BRAND)
}

/** Same kit, ignoring the "use for new slides" switch (a setting of the app, not part of the brand) */
export function sameBrand(a: BrandKit, b: BrandKit): boolean {
  const strip = (x: BrandKit) => JSON.stringify(Object.entries({ ...x, useForNewSlides: false }).filter(([, v]) => v !== undefined).sort(([p], [q]) => p.localeCompare(q)))
  return strip(a) === strip(b)
}

/* ------------------------------------------------------------------ */
/* Colours and fonts onto slides                                        */
/* ------------------------------------------------------------------ */

/** The change that puts the brand's colours and fonts on `slide` (its words, timing and effects stay) */
export function brandSlidePatch(brand: BrandKit, slide: Slide): Partial<Slide> {
  const patch: Partial<Slide> = {
    customBgColor: brand.bgColor,
    customTextColor: brand.textColor,
    highlightColor: brand.accentColor,
    // Mincho is the font of a slide with no font set; the small lines follow the title unless they differ
    font: brand.titleFont === 'mincho' ? undefined : brand.titleFont,
    smallFont: brand.smallFont === brand.titleFont ? undefined : brand.smallFont
  }
  if (slide.profile && slide.profile.accent !== brand.accentColor) patch.profile = { ...slide.profile, accent: brand.accentColor }
  const name = brand.name.trim()
  if (name && brand.nameSide === 'left') patch.sideLeftText = name
  if (name && brand.nameSide === 'right') patch.sideRightText = name
  return patch
}

/** True when applying the brand would change nothing on this slide */
export function hasBrand(brand: BrandKit, slide: Slide): boolean {
  const patch = brandSlidePatch(brand, slide) as Record<string, unknown>
  const cur = slide as unknown as Record<string, unknown>
  return Object.keys(patch).every((k) => (k === 'profile' ? false : cur[k] === patch[k]))
}

/** The brand on every slide (or only those in `ids`); `changed` counts the slides that were different */
export function applyBrandToSlides(slides: Slide[], brand: BrandKit, ids?: readonly string[]): { slides: Slide[]; changed: number } {
  const only = ids ? new Set(ids) : null
  let changed = 0
  const next = slides.map((s) => {
    if ((only && !only.has(s.id)) || hasBrand(brand, s)) return s
    changed++
    return { ...s, ...brandSlidePatch(brand, s) }
  })
  return { slides: changed ? next : slides, changed }
}

/**
 * Extra fields for a new blank slide while "Use my brand for new slides" is on (null when it is off).
 * A red flash keeps its red (it is an effect, not a card) and only takes the fonts.
 */
export function brandNewSlidePatch(brand: BrandKit, preset: SlidePreset): Partial<Slide> | null {
  if (!brand.useForNewSlides) return null
  const base: Slide = { id: '', preset, durationFrames: 1, text: '' }
  const patch = brandSlidePatch(brand, base)
  if (preset === 'red') {
    delete patch.customBgColor
    delete patch.customTextColor
  }
  for (const k of Object.keys(patch) as (keyof Slide)[]) if (patch[k] === undefined) delete patch[k]
  return patch
}

/* ------------------------------------------------------------------ */
/* The corner logo                                                      */
/* ------------------------------------------------------------------ */

export const BRAND_LOGO_ROLE = 'brand-logo' as const

export interface LogoPlacement {
  /** Length of the video in frames: the logo runs from the first frame to the last */
  totalFrames: number
  frameWidth: number
  frameHeight: number
  /** Pixel size of the logo image (only the proportions matter) */
  imageWidth: number
  imageHeight: number
}

/** Centre (x, y as fractions of the frame) of a logo of this size sitting in `corner` */
export function logoPosition(corner: LogoCorner, size: number, p: Omit<LogoPlacement, 'totalFrames'>): { x: number; y: number } {
  const short = Math.min(p.frameWidth, p.frameHeight)
  const mx = (LOGO_MARGIN * short) / p.frameWidth
  const my = (LOGO_MARGIN * short) / p.frameHeight
  const w = size
  const h = (size * p.frameWidth * (p.imageHeight / Math.max(1, p.imageWidth))) / p.frameHeight
  return {
    x: corner.endsWith('left') ? mx + w / 2 : 1 - mx - w / 2,
    y: corner.startsWith('top') ? my + h / 2 : 1 - my - h / 2
  }
}

/** The brand logo as an image layer over the whole video, in the chosen corner */
export function brandLogoLayer(brand: BrandKit, p: LogoPlacement, id: string = crypto.randomUUID()): OverlayLayer | null {
  if (!brand.logoSrc) return null
  const size = clamp(brand.logoSize, LOGO_SIZE_MIN, LOGO_SIZE_MAX)
  return {
    id,
    kind: 'image',
    role: BRAND_LOGO_ROLE,
    start: 0,
    duration: Math.max(1, Math.round(p.totalFrames)),
    ...logoPosition(brand.logoCorner, size, p),
    scale: 1,
    rotation: 0,
    opacity: clamp(brand.logoOpacity, LOGO_OPACITY_MIN, 1),
    src: brand.logoSrc,
    width: size
  }
}

export const findBrandLogo = (layers: readonly OverlayLayer[]): OverlayLayer | undefined => layers.find((l) => l.role === BRAND_LOGO_ROLE)

/**
 * `layers` with the brand logo in place: the layer added earlier is replaced where it is in the
 * stack (same id), otherwise the logo goes on top. Never leaves two brand logos.
 */
export function withBrandLogo(layers: readonly OverlayLayer[], logo: OverlayLayer): { layers: OverlayLayer[]; updated: boolean } {
  const old = findBrandLogo(layers)
  if (!old) return { layers: [...layers, logo], updated: false }
  const out: OverlayLayer[] = []
  for (const l of layers) {
    if (l === old) out.push({ ...logo, id: old.id })
    else if (l.role === BRAND_LOGO_ROLE) {
      // A copy the user made of the logo layer: it stays, as an ordinary image
      const { role: _role, ...plain } = l
      out.push(plain)
    } else out.push(l)
  }
  return { layers: out, updated: true }
}

export function withoutBrandLogo(layers: readonly OverlayLayer[]): OverlayLayer[] {
  return layers.filter((l) => l.role !== BRAND_LOGO_ROLE)
}

/**
 * Keeps a logo that covered the whole video covering it when the video gets longer or shorter.
 * Returns the same array when nothing needs to change.
 */
export function followVideoLength(layers: OverlayLayer[], prevTotal: number, total: number): OverlayLayer[] {
  if (prevTotal === total || total < 1) return layers
  const logo = findBrandLogo(layers)
  if (!logo || logo.start !== 0 || logo.duration !== prevTotal) return layers
  return layers.map((l) => (l === logo ? retimeLayer(l, 0, total, 'trim-end') : l))
}
