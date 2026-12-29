export type SlidePreset = 'black' | 'red' | 'white' | 'scene'
export type SfxType =
  | 'none'
  | 'shutter'
  | 'film'
  | 'flash'
  | 'wind'
  | 'burst'
  | 'slide'
  | 'clapper'
  | 'typing'
  | 'tbell'
  | 'ding'
  | 'bell'
  | 'page'
  | 'tear'
  | 'whoosh'
  | 'swish'
  | 'drum'
  | 'gong'
  | 'temple'
  | 'unsheathe'
  | 'thunder'
  | 'chimes'
  | 'pluck'
  /** The slide's own audio file (`sfxSrc`) */
  | 'custom'
export type SubtextPosition = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'
/** How the main text enters. Runs over `animationFrames` from the slide's first frame. */
export type TextAnimation =
  | 'none'
  | 'fade'
  | 'typewriter'
  | 'punch'
  | 'rise'
  | 'drop'
  | 'shake'
  | 'glitch'
  | 'blur'
  | 'spread'
  | 'brush'
  | 'stamp'
  | 'ember'
  | 'shimmer'
  | 'pulse'
/** Whole-frame camera motion over the slide's full duration (Ken Burns etc.). */
export type CameraMove = 'none' | 'zoom-in' | 'zoom-out' | 'pan-left' | 'pan-right' | 'drift' | 'shake' | 'slam' | 'descent'
/** How this slide comes in from the previous one. Lives in this slide's first frames. */
export type TransitionType =
  | 'cut'
  | 'fade'
  | 'flash'
  | 'dip'
  | 'wipe-left'
  | 'wipe-right'
  | 'push-left'
  | 'push-up'
  | 'zoom'
  | 'glitch'
  | 'slice'
  | 'slash'
  | 'ink'
  | 'lightning'
  | 'mist'
  | 'formation'
  | 'burn'
  | 'shockwave'
  | 'scroll'
  | 'shatter'
  | 'petals'
export type BgFit = 'cover' | 'contain' | 'blur' | 'tile'
export type FontChoice =
  | 'mincho'
  | 'gothic'
  | 'impact'
  | 'mono'
  | 'yuji'
  | 'charm'
  | 'display'
  | 'pixel'
  | 'handjet'
export type TextPosition = 'center' | 'top' | 'bottom'
export type TextAlign = 'left' | 'center' | 'right'
/** Card layouts (from kakaslides.com): one block, split panels, or a wall of text. */
export type SlideLayout = 'single' | 'cols-2' | 'cols-3' | 'rows-2' | 'rows-3' | 'paragraph' | 'profile' | 'tierlist'
export type BlendMode =
  | 'normal'
  | 'multiply'
  | 'screen'
  | 'overlay'
  | 'darken'
  | 'lighten'
  | 'color-dodge'
  | 'color-burn'
  | 'hard-light'
  | 'soft-light'
  | 'difference'
  | 'exclusion'
  | 'hue'
  | 'saturation'
  | 'color'
  | 'luminosity'
export type Strength = 'minimal' | 'moderate' | 'large'
export type BgMotion = 'none' | 'slide' | 'jitter'
export type TextJitter = 'none' | 'slow' | 'fast'
export type Ornament = 'none' | 'arrow' | 'sparkle' | 'diamond' | 'line' | 'dots'
/** Procedural textures drawn over the slide colour (tileable, so they can slide forever). */
export type PatternType =
  | 'none'
  | 'lines'
  | 'diagonal'
  | 'dots'
  | 'grid'
  | 'halftone'
  | 'rings'
  | 'stars'
  | 'checker'
  | 'paper'
export type LayerFit = 'cover' | 'contain' | 'tile'

/** Extra panels for split layouts; panel 1 is the slide's own text / aboveText / belowText. */
export interface Panel {
  text: string
  top?: string
  bottom?: string
}
export type AspectRatio = '16:9' | '9:16' | '1:1'

/** How many text panels a layout shows side by side or stacked (1 for everything that isn't split) */
export function splitPanelCount(layout: SlideLayout | undefined): 1 | 2 | 3 {
  return layout === 'cols-2' || layout === 'rows-2' ? 2 : layout === 'cols-3' || layout === 'rows-3' ? 3 : 1
}

/**
 * The panels of a split slide as one list, first to last. Panel 1 is stored on the slide itself
 * (`text`, `aboveText`, `belowText`) because everything else (timeline labels, the script, narration
 * timing) reads the slide's text there; panels 2 and 3 live in `panels`. Editors should use this and
 * `setPanelText` / `swapPanels` so nobody has to remember that split.
 */
export function panelTexts(slide: Slide, count: number = splitPanelCount(slide.layout)): Panel[] {
  const out: Panel[] = [{ text: slide.text, top: slide.aboveText, bottom: slide.belowText }]
  for (let i = 1; i < count; i++) out.push({ text: '', ...slide.panels?.[i - 1] })
  return out
}

/** The slide fields that store this list of panels (the reverse of `panelTexts`) */
function panelsToSlideFields(list: Panel[], keep: Panel[] = []): Pick<Slide, 'text' | 'aboveText' | 'belowText' | 'panels'> {
  const clean = (p: Panel): Panel => ({ text: p.text ?? '', ...(p.top ? { top: p.top } : null), ...(p.bottom ? { bottom: p.bottom } : null) })
  // `keep`: stored panels beyond the ones on screen (a 3-panel slide switched to 2 keeps its third)
  const rest = [...list.slice(1), ...keep].map(clean)
  while (rest.length && !rest[rest.length - 1].text && !rest[rest.length - 1].top && !rest[rest.length - 1].bottom) rest.pop()
  return {
    text: list[0]?.text ?? '',
    aboveText: list[0]?.top || undefined,
    belowText: list[0]?.bottom || undefined,
    panels: rest.length ? rest : undefined
  }
}

/** A patch that changes panel `index` (0 = first) of a split slide */
export function setPanelText(slide: Slide, count: number, index: number, changes: Partial<Panel>): Partial<Slide> {
  const list = panelTexts(slide, count)
  if (index < 0 || index >= list.length) return {}
  list[index] = { ...list[index], ...changes }
  return panelsToSlideFields(list, (slide.panels ?? []).slice(count - 1))
}

/** A patch that swaps the contents of two panels */
export function swapPanels(slide: Slide, count: number, a: number, b: number): Partial<Slide> {
  const list = panelTexts(slide, count)
  if (a < 0 || b < 0 || a >= list.length || b >= list.length || a === b) return {}
  ;[list[a], list[b]] = [list[b], list[a]]
  return panelsToSlideFields(list, (slide.panels ?? []).slice(count - 1))
}

/* ----- Character profile card (layout 'profile'; the slide text is the name) ----- */
export interface ProfileStat {
  label: string
  /** 0..100, the length of the bar */
  value: number
  /** Shown instead of the number, e.g. "SSS" or "∞" */
  text?: string
}
export interface ProfileCard {
  portraitSrc?: string
  /** Epithet above the name, e.g. "The Sword Saint" */
  title?: string
  /** Badge next to the name, e.g. "S-rank" or "Lv. 99" */
  rank?: string
  /** One or two short lines under the name */
  bio?: string
  stats?: ProfileStat[]
  /** Which side the portrait sits on (16:9 / 1:1) */
  side?: 'left' | 'right'
  /** Colour of the rank badge and stat bars */
  accent?: string
}

/* ----- Tier list (layout 'tierlist'; the slide text is the title) ----- */
export interface TierItem {
  id: string
  label?: string
  /** Image (media:// URL) */
  src?: string
}
export interface TierRow {
  id: string
  label: string
  color: string
  items: TierItem[]
}
export interface TierList {
  rows: TierRow[]
  /** Items not placed yet: shown on the board, never in the video */
  unranked?: TierItem[]
  /** Frames between items appearing (0 = everything shows at once) */
  reveal?: number
}

export interface Slide {
  id: string
  preset: SlidePreset
  durationFrames: number
  text: string
  subtext?: string
  subtextPosition?: SubtextPosition
  vertical?: boolean
  fontSizeScale?: number
  /** Image or video file (media:// URL). Kept under this name for project compatibility. */
  bgImageSrc?: string
  bgDim?: number
  bgFit?: BgFit
  /** Seconds into a background video where this slide starts. */
  bgVideoStart?: number
  customBgColor?: string
  customTextColor?: string
  /** Leave the colour fill out so the slide can sit over other footage (keep with .mov / .webm export) */
  transparentBg?: boolean
  /**
   * A YouTube thumbnail designed in the project. Thumbnail slides always sit at the end of the
   * timeline and are left out of exported videos (see `videoEndFrame`).
   */
  thumbnail?: boolean
  /** Character card content (layout 'profile') */
  profile?: ProfileCard
  /** Tier list content (layout 'tierlist') */
  tiers?: TierList
  sfx?: SfxType
  /** Audio file for sfx 'custom' (media URL; saved relative to the project when possible) */
  sfxSrc?: string
  /** This slide's sound volume, multiplied with the master SFX volume (0–2, default 1) */
  sfxGain?: number
  /** Seconds to move the sound from the slide's first frame (negative = earlier, -3..3) */
  sfxOffset?: number
  font?: FontChoice
  textPosition?: TextPosition
  animation?: TextAnimation
  animationFrames?: number
  camera?: CameraMove
  transition?: TransitionType
  transitionFrames?: number
  vignette?: boolean
  letterbox?: boolean
  grain?: boolean
  /** Ink-wash grade: the picture drained toward ink on warm paper */
  inkWash?: boolean
  /** Hanging-scroll border: brocade strips down both sides and a roller at top and bottom */
  scrollBorder?: boolean

  /* ----- Card text (the kakaslides.com "message" card) ----- */
  /** Small line near the top edge, e.g. "(12012023)" */
  topText?: string
  /** Small line just above the title */
  aboveText?: string
  /** Small line just below the title */
  belowText?: string
  /** Bottom line(s) */
  footerText?: string
  /** Vertical text along the left / right edges */
  sideLeftText?: string
  sideRightText?: string
  ornament?: Ornament
  /** Font for the small lines (default: same as the title) */
  smallFont?: FontChoice
  textAlign?: TextAlign
  layout?: SlideLayout
  panels?: Panel[]

  /* ----- Background layer (image/video) ----- */
  bgBlend?: BlendMode
  bgOpacity?: number
  /** 0..1, 0.5 = centred (like CSS background-position) */
  bgOffsetX?: number
  bgOffsetY?: number
  bgBlur?: Strength
  bgMotion?: BgMotion
  pattern?: PatternType
  patternColor?: string

  /* ----- Top layer (image) ----- */
  overlaySrc?: string
  overlayBlend?: BlendMode
  overlayOpacity?: number
  overlayFit?: LayerFit
  overlayOffsetX?: number
  overlayOffsetY?: number

  /* ----- Text look ----- */
  /** Outline thickness as a fraction of the font size (0 = none) */
  textStroke?: number
  textStrokeColor?: string
  /** Second colour: the text fades from its colour (top) to this one (bottom) */
  textGradient?: string
  /** Colour of *starred* words */
  highlightColor?: string
  /** Starred words are drawn as gold leaf instead of the flat highlight colour */
  goldLeaf?: boolean
  textJitter?: TextJitter
  textGlow?: boolean
  vignetteSize?: Strength
  letterboxColor?: string
  /** Bar height as a fraction of the frame height */
  letterboxSize?: number
}

/** Longest a single slide may last (20 minutes at 30 fps). Saving, loading and every edit keep to it. */
export const MAX_SLIDE_FRAMES = 36000

export const SLIDE_PRESETS: readonly SlidePreset[] = ['black', 'red', 'white', 'scene']
export const SFX_TYPES: readonly SfxType[] = [
  'none',
  'shutter',
  'film',
  'flash',
  'wind',
  'burst',
  'slide',
  'clapper',
  'typing',
  'tbell',
  'ding',
  'bell',
  'page',
  'tear',
  'whoosh',
  'swish',
  'drum',
  'gong',
  'temple',
  'unsheathe',
  'thunder',
  'chimes',
  'pluck',
  'custom'
]
/** Names shown in sound menus (real recordings, CC0, see scripts/sfx/CREDITS.md) */
export const SFX_LABELS: Record<SfxType, string> = {
  none: 'None',
  shutter: 'Camera shutter',
  film: 'Film camera',
  flash: 'Flash',
  wind: 'Film wind',
  burst: 'Burst (six shots)',
  slide: 'Slide change',
  clapper: 'Clapper',
  typing: 'Typing',
  tbell: 'Typewriter bell',
  ding: 'Ding',
  bell: 'Small bell',
  page: 'Page turn',
  tear: 'Paper tear',
  whoosh: 'Whoosh',
  swish: 'Swish',
  drum: 'Drum hit',
  gong: 'Gong',
  temple: 'Temple bell (singing bowl)',
  unsheathe: 'Sword unsheathe',
  thunder: 'Thunder',
  chimes: 'Wind chimes',
  pluck: 'String pluck',
  custom: 'Your own sound…'
}
/** Sounds from before 2.9 (synthesised) and the recording that replaced each */
export const LEGACY_SFX: Record<string, SfxType> = {
  snap: 'clapper',
  thud: 'drum',
  flick: 'page',
  boom: 'drum',
  glitch: 'burst',
  riser: 'whoosh',
  hit: 'drum'
}
export function migrateSfx(v: unknown): unknown {
  return typeof v === 'string' && v in LEGACY_SFX ? LEGACY_SFX[v] : v
}
export const SUBTEXT_POSITIONS: readonly SubtextPosition[] = [
  'top-left',
  'top-right',
  'bottom-left',
  'bottom-right'
]
export const TEXT_ANIMATIONS: readonly TextAnimation[] = [
  'none',
  'fade',
  'typewriter',
  'punch',
  'rise',
  'drop',
  'shake',
  'glitch',
  'blur',
  'spread',
  'brush',
  'stamp',
  'ember',
  'shimmer',
  'pulse'
]
export const CAMERA_MOVES: readonly CameraMove[] = [
  'none',
  'zoom-in',
  'zoom-out',
  'pan-left',
  'pan-right',
  'drift',
  'shake',
  'slam',
  'descent'
]
export const TRANSITIONS: readonly TransitionType[] = [
  'cut',
  'fade',
  'flash',
  'dip',
  'wipe-left',
  'wipe-right',
  'push-left',
  'push-up',
  'zoom',
  'glitch',
  'slice',
  'slash',
  'ink',
  'lightning',
  'mist',
  'formation',
  'burn',
  'shockwave',
  'scroll',
  'shatter',
  'petals'
]
export const BG_FITS: readonly BgFit[] = ['cover', 'contain', 'blur', 'tile']
export const FONT_CHOICES: readonly FontChoice[] = [
  'mincho',
  'yuji',
  'gothic',
  'display',
  'charm',
  'impact',
  'pixel',
  'handjet',
  'mono'
]
export const TEXT_POSITIONS: readonly TextPosition[] = ['center', 'top', 'bottom']
export const TEXT_ALIGNS: readonly TextAlign[] = ['left', 'center', 'right']
export const SLIDE_LAYOUTS: readonly SlideLayout[] = ['single', 'cols-2', 'cols-3', 'rows-2', 'rows-3', 'paragraph', 'profile', 'tierlist']
export const BLEND_MODES: readonly BlendMode[] = [
  'normal',
  'multiply',
  'screen',
  'overlay',
  'darken',
  'lighten',
  'color-dodge',
  'color-burn',
  'hard-light',
  'soft-light',
  'difference',
  'exclusion',
  'hue',
  'saturation',
  'color',
  'luminosity'
]
export const STRENGTHS: readonly Strength[] = ['minimal', 'moderate', 'large']
export const BG_MOTIONS: readonly BgMotion[] = ['none', 'slide', 'jitter']
export const TEXT_JITTERS: readonly TextJitter[] = ['none', 'slow', 'fast']
export const ORNAMENTS: readonly Ornament[] = ['none', 'arrow', 'sparkle', 'diamond', 'line', 'dots']
export const PATTERNS: readonly PatternType[] = [
  'none',
  'lines',
  'diagonal',
  'dots',
  'grid',
  'halftone',
  'rings',
  'stars',
  'checker',
  'paper'
]
export const LAYER_FITS: readonly LayerFit[] = ['cover', 'contain', 'tile']

/** The kakaslides.com colour palette. */
export const KAKA_PALETTE: readonly { name: string; bg: string; text: string }[] = [
  { name: 'red', bg: '#DD0A0A', text: '#FFFFFF' },
  { name: 'lilac', bg: '#62608F', text: '#FFFFFF' },
  { name: 'peach', bg: '#FD7A71', text: '#FFFFFF' },
  { name: 'green', bg: '#9EC044', text: '#FFFFFF' },
  { name: 'purple', bg: '#811477', text: '#FFFFFF' },
  { name: 'brown', bg: '#413424', text: '#FFFFFF' },
  { name: 'off-white', bg: '#F9F4F8', text: '#1A1A1A' },
  { name: 'orange', bg: '#F28F18', text: '#FFFFFF' },
  { name: 'blue', bg: '#2674E0', text: '#FFFFFF' },
  { name: 'matcha', bg: '#D2D68A', text: '#FFFFFF' }
]
export const ASPECT_RATIOS: readonly AspectRatio[] = ['16:9', '9:16', '1:1']

/** Default frame counts used when a slide doesn't specify its own. */
export const DEFAULT_TRANSITION_FRAMES = 6
export function defaultAnimationFrames(anim: TextAnimation, slideFrames: number): number {
  if (anim === 'typewriter') return Math.max(1, Math.round(slideFrames * 0.6))
  if (anim === 'shake' || anim === 'glitch') return Math.max(1, Math.min(slideFrames, 12))
  return Math.max(1, Math.min(slideFrames, 10))
}

const VIDEO_EXT_RE = /\.(mp4|webm|mov|m4v|mkv)(?:$|[?#])/i

/** True if a background source refers to a video file (works on paths and media:// URLs). */
export function isVideoSrc(src: string | undefined): boolean {
  if (!src) return false
  let s = src
  try {
    s = decodeURIComponent(src)
  } catch {
    /* keep raw */
  }
  return VIDEO_EXT_RE.test(s)
}

/** Pixel size of the preview/export canvas for an aspect ratio, given its short side. */
export function frameSize(aspect: AspectRatio, shortSide: number): { width: number; height: number } {
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)
  if (aspect === '9:16') return { width: even(shortSide), height: even((shortSide * 16) / 9) }
  if (aspect === '1:1') return { width: even(shortSide), height: even(shortSide) }
  return { width: even((shortSide * 16) / 9), height: even(shortSide) }
}

const HEX_RE = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i

export function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && HEX_RE.test(value)
}

const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n))

function pick<T extends string>(list: readonly T[], v: unknown): T | undefined {
  return list.includes(v as T) ? (v as T) : undefined
}

/**
 * Validates untrusted slide data (project files, older versions) and returns clean slides.
 * Unknown fields are dropped, bad values fall back to defaults, ids are regenerated if missing
 * or duplicated.
 */
export function normalizeSlides(input: unknown): Slide[] {
  if (!Array.isArray(input)) return []
  const out: Slide[] = []
  const seenIds = new Set<string>()
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    const preset = pick(SLIDE_PRESETS, r.preset) ?? 'black'
    let id = typeof r.id === 'string' && r.id ? r.id : crypto.randomUUID()
    if (seenIds.has(id)) id = crypto.randomUUID()
    seenIds.add(id)
    const slide: Slide = {
      id,
      preset,
      durationFrames: clamp(Math.round(Number(r.durationFrames) || 30), 1, MAX_SLIDE_FRAMES),
      text: typeof r.text === 'string' ? r.text : ''
    }
    if (typeof r.subtext === 'string' && r.subtext) slide.subtext = r.subtext
    const pos = pick(SUBTEXT_POSITIONS, r.subtextPosition)
    if (pos) slide.subtextPosition = pos
    if (r.vertical === true) slide.vertical = true
    if (typeof r.fontSizeScale === 'number' && Number.isFinite(r.fontSizeScale))
      slide.fontSizeScale = clamp(r.fontSizeScale, 0.2, 5)
    // Local files only: a shared project must not make the app fetch from arbitrary web hosts
    const isRemote = (v: string) => /^https?:/i.test(v.trim())
    if (typeof r.bgImageSrc === 'string' && r.bgImageSrc && !isRemote(r.bgImageSrc)) slide.bgImageSrc = r.bgImageSrc
    if (typeof r.bgDim === 'number' && Number.isFinite(r.bgDim)) slide.bgDim = clamp(r.bgDim, 0, 1)
    const fit = pick(BG_FITS, r.bgFit)
    if (fit) slide.bgFit = fit
    if (typeof r.bgVideoStart === 'number' && Number.isFinite(r.bgVideoStart) && r.bgVideoStart > 0)
      slide.bgVideoStart = clamp(r.bgVideoStart, 0, 86400)
    if (isHexColor(r.customBgColor)) slide.customBgColor = r.customBgColor
    if (isHexColor(r.customTextColor)) slide.customTextColor = r.customTextColor
    const sfx = pick(SFX_TYPES, migrateSfx(r.sfx))
    if (sfx) slide.sfx = sfx
    if (typeof r.sfxSrc === 'string' && r.sfxSrc && !isRemote(r.sfxSrc)) slide.sfxSrc = r.sfxSrc
    if (typeof r.sfxGain === 'number' && Number.isFinite(r.sfxGain) && r.sfxGain !== 1) slide.sfxGain = clamp(r.sfxGain, 0, 2)
    if (typeof r.sfxOffset === 'number' && Number.isFinite(r.sfxOffset) && r.sfxOffset !== 0)
      slide.sfxOffset = clamp(r.sfxOffset, -3, 3)
    const font = pick(FONT_CHOICES, r.font)
    if (font && font !== 'mincho') slide.font = font
    const tpos = pick(TEXT_POSITIONS, r.textPosition)
    if (tpos && tpos !== 'center') slide.textPosition = tpos
    const anim = pick(TEXT_ANIMATIONS, r.animation)
    if (anim && anim !== 'none') slide.animation = anim
    if (typeof r.animationFrames === 'number' && Number.isFinite(r.animationFrames))
      slide.animationFrames = clamp(Math.round(r.animationFrames), 1, 36000)
    const cam = pick(CAMERA_MOVES, r.camera)
    if (cam && cam !== 'none') slide.camera = cam
    const tr = pick(TRANSITIONS, r.transition)
    if (tr && tr !== 'cut') slide.transition = tr
    if (typeof r.transitionFrames === 'number' && Number.isFinite(r.transitionFrames))
      slide.transitionFrames = clamp(Math.round(r.transitionFrames), 1, 600)
    if (r.vignette === true) slide.vignette = true
    if (r.letterbox === true) slide.letterbox = true
    if (r.grain === true) slide.grain = true
    if (r.inkWash === true) slide.inkWash = true
    if (r.scrollBorder === true) slide.scrollBorder = true
    if (r.goldLeaf === true) slide.goldLeaf = true
    if (r.transparentBg === true) slide.transparentBg = true
    if (r.thumbnail === true) slide.thumbnail = true

    const str = (k: keyof Slide) => {
      const v = r[k as string]
      if (typeof v === 'string' && v) (slide as unknown as Record<string, unknown>)[k as string] = v.slice(0, 2000)
    }
    const num = (k: keyof Slide, lo: number, hi: number) => {
      const v = r[k as string]
      if (typeof v === 'number' && Number.isFinite(v))
        (slide as unknown as Record<string, unknown>)[k as string] = clamp(v, lo, hi)
    }
    const en = <T extends string>(k: keyof Slide, list: readonly T[], skip?: T) => {
      const v = pick(list, r[k as string])
      if (v && v !== skip) (slide as unknown as Record<string, unknown>)[k as string] = v
    }
    for (const k of ['topText', 'aboveText', 'belowText', 'footerText', 'sideLeftText', 'sideRightText'] as const) str(k)
    if (typeof r.overlaySrc === 'string' && r.overlaySrc && !isRemote(r.overlaySrc)) slide.overlaySrc = r.overlaySrc
    en('ornament', ORNAMENTS, 'none')
    en('smallFont', FONT_CHOICES)
    en('textAlign', TEXT_ALIGNS, 'center')
    en('layout', SLIDE_LAYOUTS, 'single')
    // `blocks`: every panel in one list, first to last (clearer to write by hand or from a tool
    // than "panel 1 is the slide text, `panels` holds the rest"). Turned into the stored form here.
    if (Array.isArray(r.blocks) && r.blocks.length) {
      const list = r.blocks.slice(0, 3).map((b) => {
        const br = (b && typeof b === 'object' ? b : {}) as Record<string, unknown>
        const pickStr = (...keys: string[]) => {
          for (const k of keys) if (typeof br[k] === 'string') return br[k] as string
          return typeof b === 'string' && keys[0] === 'text' ? b : undefined
        }
        return { text: pickStr('text', 'title') ?? '', top: pickStr('top', 'above'), bottom: pickStr('bottom', 'below') }
      })
      slide.text = list[0].text.slice(0, 5000)
      if (list[0].top) slide.aboveText = list[0].top.slice(0, 500)
      else delete slide.aboveText
      if (list[0].bottom) slide.belowText = list[0].bottom.slice(0, 500)
      else delete slide.belowText
      r.panels = list.slice(1)
    }
    if (Array.isArray(r.panels)) {
      const panels: Panel[] = []
      for (const p of r.panels.slice(0, 2)) {
        if (!p || typeof p !== 'object') continue
        const pr = p as Record<string, unknown>
        const panel: Panel = { text: typeof pr.text === 'string' ? pr.text.slice(0, 2000) : '' }
        if (typeof pr.top === 'string' && pr.top) panel.top = pr.top.slice(0, 500)
        if (typeof pr.bottom === 'string' && pr.bottom) panel.bottom = pr.bottom.slice(0, 500)
        panels.push(panel)
      }
      if (panels.length) slide.panels = panels
    }
    en('bgBlend', BLEND_MODES, 'normal')
    num('bgOpacity', 0, 1)
    num('bgOffsetX', 0, 1)
    num('bgOffsetY', 0, 1)
    en('bgBlur', STRENGTHS)
    en('bgMotion', BG_MOTIONS, 'none')
    en('pattern', PATTERNS, 'none')
    if (isHexColor(r.patternColor)) slide.patternColor = r.patternColor
    en('overlayBlend', BLEND_MODES, 'normal')
    num('overlayOpacity', 0, 1)
    en('overlayFit', LAYER_FITS, 'cover')
    num('overlayOffsetX', 0, 1)
    num('overlayOffsetY', 0, 1)
    en('textJitter', TEXT_JITTERS, 'none')
    if (r.textGlow === true) slide.textGlow = true
    num('textStroke', 0, 0.3)
    if (isHexColor(r.textStrokeColor)) slide.textStrokeColor = r.textStrokeColor
    if (isHexColor(r.textGradient)) slide.textGradient = r.textGradient
    if (isHexColor(r.highlightColor)) slide.highlightColor = r.highlightColor
    en('vignetteSize', STRENGTHS, 'moderate')
    if (isHexColor(r.letterboxColor)) slide.letterboxColor = r.letterboxColor
    num('letterboxSize', 0.01, 0.3)
    const profile = normalizeProfile(r.profile, isRemote)
    if (profile) slide.profile = profile
    const tiers = normalizeTiers(r.tiers, isRemote)
    if (tiers) slide.tiers = tiers
    out.push(slide)
  }
  return out
}

/* ------------------------------------------------------------------ */
/* Character cards and tier lists                                       */
/* ------------------------------------------------------------------ */

/** Classic tier-list colours (S at the top) */
export const TIER_COLORS: Record<string, string> = {
  S: '#FF7F7F',
  A: '#FFBF7F',
  B: '#FFDF7F',
  C: '#FFFF7F',
  D: '#BFFF7F',
  E: '#7FFF7F',
  F: '#7FBFFF'
}

const newId = () => crypto.randomUUID()

export function defaultProfile(): ProfileCard {
  return {
    title: 'The Sword Saint',
    rank: 'S-rank',
    bio: 'Strongest disciple of the Azure Sect',
    stats: [
      { label: 'Strength', value: 92 },
      { label: 'Speed', value: 78 },
      { label: 'Qi', value: 85 },
      { label: 'Intellect', value: 64 }
    ],
    accent: '#E0B84A'
  }
}

export function defaultTierList(labels: string[] = ['S', 'A', 'B', 'C', 'D']): TierList {
  return {
    rows: labels.map((label) => ({ id: newId(), label, color: TIER_COLORS[label] ?? '#BFBFBF', items: [] })),
    unranked: []
  }
}

export function newTierItem(fields: { label?: string; src?: string }): TierItem {
  return { id: newId(), ...(fields.label ? { label: fields.label } : {}), ...(fields.src ? { src: fields.src } : {}) }
}

/** Every image file a slide's card / tier list uses (not the background layers) */
export function slideContentImages(s: Slide): string[] {
  const out: string[] = []
  if (s.layout === 'profile' && s.profile?.portraitSrc) out.push(s.profile.portraitSrc)
  if (s.layout === 'tierlist' && s.tiers) for (const r of s.tiers.rows) for (const it of r.items) if (it.src) out.push(it.src)
  return out
}

/** Items of a tier list in reveal order: top row first, left to right */
export function tierItemsInOrder(t: TierList): { item: TierItem; row: number; col: number }[] {
  const out: { item: TierItem; row: number; col: number }[] = []
  t.rows.forEach((r, row) => r.items.forEach((item, col) => out.push({ item, row, col })))
  return out
}

function normalizeProfile(v: unknown, isRemote: (s: string) => boolean): ProfileCard | undefined {
  if (!v || typeof v !== 'object') return undefined
  const r = v as Record<string, unknown>
  const p: ProfileCard = {}
  const s = (x: unknown, max: number) => (typeof x === 'string' && x ? x.slice(0, max) : undefined)
  const portrait = s(r.portraitSrc, 4000)
  if (portrait && !isRemote(portrait)) p.portraitSrc = portrait
  const title = s(r.title, 200)
  if (title) p.title = title
  const rank = s(r.rank, 60)
  if (rank) p.rank = rank
  const bio = s(r.bio, 400)
  if (bio) p.bio = bio
  if (r.side === 'left' || r.side === 'right') p.side = r.side
  if (isHexColor(r.accent)) p.accent = r.accent
  if (Array.isArray(r.stats)) {
    p.stats = r.stats
      .slice(0, 8)
      .filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object')
      .map((x) => {
        const st: ProfileStat = {
          label: s(x.label, 40) ?? '',
          value: clamp(typeof x.value === 'number' && Number.isFinite(x.value) ? x.value : 0, 0, 100)
        }
        const text = s(x.text, 20)
        if (text) st.text = text
        return st
      })
  }
  return p
}

function normalizeTiers(v: unknown, isRemote: (s: string) => boolean): TierList | undefined {
  if (!v || typeof v !== 'object') return undefined
  const r = v as Record<string, unknown>
  const seen = new Set<string>()
  const item = (x: unknown): TierItem | null => {
    if (!x || typeof x !== 'object') return null
    const o = x as Record<string, unknown>
    let id = typeof o.id === 'string' && o.id ? o.id : newId()
    if (seen.has(id)) id = newId()
    seen.add(id)
    const it: TierItem = { id }
    if (typeof o.label === 'string' && o.label) it.label = o.label.slice(0, 80)
    if (typeof o.src === 'string' && o.src && !isRemote(o.src)) it.src = o.src.slice(0, 4000)
    return it.label || it.src ? it : null
  }
  const items = (x: unknown) => (Array.isArray(x) ? x.slice(0, 60).map(item).filter((i): i is TierItem => i !== null) : [])
  const rows: TierRow[] = Array.isArray(r.rows)
    ? r.rows
        .slice(0, 10)
        .filter((x): x is Record<string, unknown> => Boolean(x) && typeof x === 'object')
        .map((x) => ({
          id: typeof x.id === 'string' && x.id ? x.id : newId(),
          label: typeof x.label === 'string' ? x.label.slice(0, 24) : '',
          color: isHexColor(x.color) ? x.color : '#BFBFBF',
          items: items(x.items)
        }))
    : []
  if (!rows.length) return undefined
  const t: TierList = { rows }
  const un = items(r.unranked)
  if (Array.isArray(r.unranked)) t.unranked = un
  if (typeof r.reveal === 'number' && Number.isFinite(r.reveal) && r.reveal > 0) t.reveal = clamp(Math.round(r.reveal), 1, 600)
  return t
}
