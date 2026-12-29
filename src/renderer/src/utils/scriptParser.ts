import {
  MAX_SLIDE_FRAMES,
  BG_MOTIONS,
  BLEND_MODES,
  LAYER_FITS,
  ORNAMENTS,
  Panel,
  PATTERNS,
  SLIDE_LAYOUTS,
  STRENGTHS,
  TEXT_ALIGNS,
  TEXT_JITTERS,
  BG_FITS,
  BgFit,
  CAMERA_MOVES,
  CameraMove,
  FONT_CHOICES,
  FontChoice,
  TEXT_ANIMATIONS,
  TEXT_POSITIONS,
  TRANSITIONS,
  TextAnimation,
  TextPosition,
  TransitionType,
  SFX_TYPES,
  migrateSfx,
  SLIDE_PRESETS,
  SUBTEXT_POSITIONS,
  SfxType,
  Slide,
  SlidePreset,
  SubtextPosition,
  isHexColor
} from '../types/slide'
import { assetRefToText, resolveAssetRef } from './mediaUrl'

export interface ParseResult {
  slides: Slide[]
  warnings: string[]
}

export interface ParseOptions {
  /** Directory of the current project file, used to resolve relative `bg:` paths. */
  projectDir?: string
}

export interface SerializeOptions {
  projectDir?: string
}

const VALID_PRESETS = new Set<string>(SLIDE_PRESETS)
const VALID_POSITIONS = new Set<string>(SUBTEXT_POSITIONS)
const VALID_SFX = new Set<string>(SFX_TYPES)
const FLAG_TOKENS = new Set(['vignette', 'letterbox', 'grain', 'glow', 'transparent', 'thumbnail', 'inkwash', 'scrollborder', 'goldleaf'])

/** Text options: `top:(12012023)`, `footer:line one\nline two` … */
const TEXT_KEYS: Record<string, keyof Slide> = {
  top: 'topText',
  above: 'aboveText',
  below: 'belowText',
  footer: 'footerText',
  left: 'sideLeftText',
  right: 'sideRightText'
}
/** Enumerated options: field, accepted values, and the default (dropped when parsing/saving). */
const ENUM_KEYS: Record<string, [keyof Slide, readonly string[], string | undefined]> = {
  orn: ['ornament', ORNAMENTS, 'none'],
  smallfont: ['smallFont', FONT_CHOICES, undefined],
  align: ['textAlign', TEXT_ALIGNS, 'center'],
  layout: ['layout', SLIDE_LAYOUTS, 'single'],
  blend: ['bgBlend', BLEND_MODES, 'normal'],
  blur: ['bgBlur', STRENGTHS, undefined],
  bgmove: ['bgMotion', BG_MOTIONS, 'none'],
  pattern: ['pattern', PATTERNS, 'none'],
  oblend: ['overlayBlend', BLEND_MODES, 'normal'],
  ofit: ['overlayFit', LAYER_FITS, 'cover'],
  jitter: ['textJitter', TEXT_JITTERS, 'none']
}
/** Numeric 0..1 options */
const NUM_KEYS: Record<string, keyof Slide> = {
  opacity: 'bgOpacity',
  bgx: 'bgOffsetX',
  bgy: 'bgOffsetY',
  oopacity: 'overlayOpacity',
  ox: 'overlayOffsetX',
  oy: 'overlayOffsetY',
  outline: 'textStroke'
}
/** Numeric options with their own range */
const RANGE_KEYS: Record<string, [keyof Slide, number, number]> = {
  sfxvol: ['sfxGain', 0, 2],
  sfxat: ['sfxOffset', -3, 3]
}
const COLOR_KEYS: Record<string, keyof Slide> = {
  patcolor: 'patternColor',
  barcolor: 'letterboxColor',
  outlinecolor: 'textStrokeColor',
  grad: 'textGradient',
  hl: 'highlightColor'
}

const unescapeLines = (v: string) => v.replace(/\\n/g, '\n')
const escapeLines = (v: string) => v.replace(/\n/g, '\\n')

/** Parses `name` or `name/12f` (duration in f, s or ms). */
function parseNamedDuration<T extends string>(
  val: string,
  allowed: readonly T[],
  fps: number
): { name: T; frames?: number } | null {
  const [rawName, rawDur] = val.split('/')
  const name = rawName.trim().toLowerCase() as T
  if (!allowed.includes(name)) return null
  if (rawDur === undefined) return { name }
  const frames = parseDurationToFrames(rawDur, fps)
  return frames === null ? null : { name, frames }
}

function parseDurationToFrames(token: string, fps: number): number | null {
  const match = token.trim().toLowerCase().match(/^(\d+(?:\.\d+)?)(f|s|ms)$/)
  if (!match) return null

  const value = parseFloat(match[1])
  const unit = match[2]

  if (unit === 'f') return Math.max(1, Math.round(value))
  if (unit === 's') return Math.max(1, Math.round(value * fps))
  return Math.max(1, Math.round((value / 1000) * fps))
}

/** Escapes characters that would break the `[a | b | c]` header grammar. */
function escapeHeaderValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/\|/g, '\\|').replace(/\]/g, '\\]')
}

/**
 * Splits a header line `[ tokens ] inline text` honouring `\|`, `\]` and `\\` escapes.
 * Returns null if the line is not a header.
 */
function parseHeaderLine(line: string): { tokens: string[]; rest: string } | null {
  const start = line.search(/\S/)
  if (start === -1 || line[start] !== '[') return null

  const tokens: string[] = []
  let current = ''
  let i = start + 1

  for (; i < line.length; i++) {
    const ch = line[i]
    if (ch === '\\' && i + 1 < line.length && '|]\\'.includes(line[i + 1])) {
      current += line[i + 1]
      i++
    } else if (ch === '|') {
      tokens.push(current.trim())
      current = ''
    } else if (ch === ']') {
      tokens.push(current.trim())
      return { tokens: tokens.filter(Boolean), rest: line.slice(i + 1).replace(/^\s+/, '') }
    } else {
      current += ch
    }
  }
  return null // unterminated header: treat as plain text
}

export function parseScriptToSlides(
  script: string,
  fps = 30,
  options: ParseOptions = {}
): ParseResult {
  const projectDir = options.projectDir ?? ''
  const lines = script.replace(/\r\n/g, '\n').split('\n')
  const slides: Slide[] = []
  const warnings: string[] = []

  let currentSlide: Slide | null = null

  lines.forEach((rawLine, idx) => {
    const lineNum = idx + 1
    const trimmed = rawLine.trim()

    if (trimmed.startsWith('#') || trimmed.startsWith('//')) return

    if (trimmed === '') {
      currentSlide = null
      return
    }

    const header = parseHeaderLine(rawLine)

    if (header) {
      const inlineText = header.rest.replace(/\\n/g, '\n')

      let preset: SlidePreset | null = null
      let durationFrames: number | null = null
      let vertical = false
      let subtext: string | undefined
      let subtextPosition: SubtextPosition | undefined
      let bgImageSrc: string | undefined
      let bgDim: number | undefined
      let fontSizeScale: number | undefined
      let sfx: SfxType | undefined
      let customBgColor: string | undefined
      let customTextColor: string | undefined
      let animation: TextAnimation | undefined
      let animationFrames: number | undefined
      let transition: TransitionType | undefined
      let transitionFrames: number | undefined
      let camera: CameraMove | undefined
      let bgFit: BgFit | undefined
      let font: FontChoice | undefined
      let textPosition: TextPosition | undefined
      let bgVideoStart: number | undefined
      const flags = new Set<string>()
      const extra: Partial<Record<keyof Slide, unknown>> = {}
      const panels: Panel[] = []

      for (const token of header.tokens) {
        const lower = token.toLowerCase()

        if (VALID_PRESETS.has(lower)) {
          preset = lower as SlidePreset
          continue
        }

        const parsedFrames = parseDurationToFrames(token, fps)
        if (parsedFrames !== null) {
          if (parsedFrames > MAX_SLIDE_FRAMES) {
            warnings.push(`Line ${lineNum}: "${token}" is longer than one slide can be (${Math.round(MAX_SLIDE_FRAMES / fps / 60)} minutes); using that instead`)
          }
          durationFrames = Math.min(MAX_SLIDE_FRAMES, parsedFrames)
          continue
        }

        if (lower === 'v' || lower === 'vertical') {
          vertical = true
          continue
        }

        if (FLAG_TOKENS.has(lower)) {
          flags.add(lower)
          continue
        }

        const colonIdx = token.indexOf(':')
        if (colonIdx === -1) {
          warnings.push(`Line ${lineNum}: Unrecognized token "${token}"`)
          continue
        }

        const key = token.slice(0, colonIdx).trim().toLowerCase()
        const val = token.slice(colonIdx + 1).trim()

        switch (key) {
          case 'sub':
          case 'subtext':
            subtext = val
            break
          case 'pos':
            if (VALID_POSITIONS.has(val)) subtextPosition = val as SubtextPosition
            else
              warnings.push(
                `Line ${lineNum}: pos must be one of ${SUBTEXT_POSITIONS.join(', ')} (got "${val}")`
              )
            break
          case 'bg':
          case 'vid':
          case 'video':
            bgImageSrc = resolveAssetRef(val, projectDir)
            break
          case 'anim':
          case 'in': {
            const r = parseNamedDuration(val, TEXT_ANIMATIONS, fps)
            if (!r) warnings.push(`Line ${lineNum}: anim must be one of ${TEXT_ANIMATIONS.join(', ')} (optionally /12f)`)
            else {
              animation = r.name
              animationFrames = r.frames
            }
            break
          }
          case 'tr':
          case 'transition': {
            const r = parseNamedDuration(val, TRANSITIONS, fps)
            if (!r) warnings.push(`Line ${lineNum}: tr must be one of ${TRANSITIONS.join(', ')} (optionally /6f)`)
            else {
              transition = r.name
              transitionFrames = r.frames
            }
            break
          }
          case 'cam':
          case 'camera':
            if ((CAMERA_MOVES as readonly string[]).includes(val.toLowerCase())) camera = val.toLowerCase() as CameraMove
            else warnings.push(`Line ${lineNum}: cam must be one of ${CAMERA_MOVES.join(', ')}`)
            break
          case 'fit':
            if ((BG_FITS as readonly string[]).includes(val.toLowerCase())) bgFit = val.toLowerCase() as BgFit
            else warnings.push(`Line ${lineNum}: fit must be one of ${BG_FITS.join(', ')}`)
            break
          case 'font':
            if ((FONT_CHOICES as readonly string[]).includes(val.toLowerCase())) font = val.toLowerCase() as FontChoice
            else warnings.push(`Line ${lineNum}: font must be one of ${FONT_CHOICES.join(', ')}`)
            break
          case 'at':
            if ((TEXT_POSITIONS as readonly string[]).includes(val.toLowerCase()))
              textPosition = val.toLowerCase() as TextPosition
            else warnings.push(`Line ${lineNum}: at must be one of ${TEXT_POSITIONS.join(', ')}`)
            break
          case 'start': {
            const n = parseFloat(val.replace(/s$/i, ''))
            if (Number.isNaN(n) || n < 0) warnings.push(`Line ${lineNum}: start needs seconds, e.g. start:12.5s`)
            else bgVideoStart = n
            break
          }
          case 'dim': {
            const n = parseFloat(val)
            if (Number.isNaN(n)) warnings.push(`Line ${lineNum}: dim needs a number 0–1`)
            else bgDim = Math.max(0, Math.min(1, n))
            break
          }
          case 'scale': {
            const n = parseFloat(val)
            if (Number.isNaN(n)) warnings.push(`Line ${lineNum}: scale needs a number`)
            else fontSizeScale = Math.max(0.2, Math.min(5, n))
            break
          }
          case 'sfx':
            if (VALID_SFX.has(String(migrateSfx(val.toLowerCase())))) sfx = migrateSfx(val.toLowerCase()) as SfxType
            else warnings.push(`Line ${lineNum}: Unknown sfx "${val}"`)
            break
          case 'bgcolor':
            if (isHexColor(val)) customBgColor = val
            else warnings.push(`Line ${lineNum}: bgcolor must be a hex colour like #B50A0A`)
            break
          case 'fg':
          case 'color':
            if (isHexColor(val)) customTextColor = val
            else warnings.push(`Line ${lineNum}: ${key} must be a hex colour like #FFFFFF`)
            break
          case 'overlay':
            extra.overlaySrc = resolveAssetRef(val, projectDir)
            break
          case 'panel': {
            const [title, top, bottom] = val.split('::').map((x) => unescapeLines(x.trim()))
            if (panels.length >= 2) warnings.push(`Line ${lineNum}: at most 2 extra panels`)
            else panels.push({ text: title ?? '', ...(top && { top }), ...(bottom && { bottom }) })
            break
          }
          case 'vignette':
            if ((STRENGTHS as readonly string[]).includes(val.toLowerCase())) {
              flags.add('vignette')
              extra.vignetteSize = val.toLowerCase()
            } else warnings.push(`Line ${lineNum}: vignette must be one of ${STRENGTHS.join(', ')}`)
            break
          case 'letterbox': {
            const n = parseFloat(val)
            if (Number.isNaN(n) || n <= 0 || n > 0.3) warnings.push(`Line ${lineNum}: letterbox needs a bar height 0.01–0.3`)
            else {
              flags.add('letterbox')
              extra.letterboxSize = n
            }
            break
          }
          default:
            if (key in TEXT_KEYS) {
              extra[TEXT_KEYS[key]] = unescapeLines(val)
            } else if (key in ENUM_KEYS) {
              const [field, list] = ENUM_KEYS[key]
              if (list.includes(val.toLowerCase())) extra[field] = val.toLowerCase()
              else warnings.push(`Line ${lineNum}: ${key} must be one of ${list.join(', ')}`)
            } else if (key in NUM_KEYS) {
              const n = parseFloat(val)
              if (Number.isNaN(n)) warnings.push(`Line ${lineNum}: ${key} needs a number 0–1`)
              else extra[NUM_KEYS[key]] = Math.max(0, Math.min(1, n))
            } else if (key in RANGE_KEYS) {
              const [field, lo, hi] = RANGE_KEYS[key]
              const n = parseFloat(val)
              if (Number.isNaN(n)) warnings.push(`Line ${lineNum}: ${key} needs a number ${lo} to ${hi}`)
              else extra[field] = Math.max(lo, Math.min(hi, n))
            } else if (key in COLOR_KEYS) {
              if (isHexColor(val)) extra[COLOR_KEYS[key]] = val
              else warnings.push(`Line ${lineNum}: ${key} must be a hex colour like #FFFFFF`)
            } else warnings.push(`Line ${lineNum}: Unknown option "${token}"`)
        }
      }

      const resolvedPreset: SlidePreset = preset ?? (bgImageSrc ? 'scene' : 'black')
      const resolvedDuration = durationFrames ?? (resolvedPreset === 'red' ? 4 : 30)

      currentSlide = {
        id: crypto.randomUUID(),
        preset: resolvedPreset,
        durationFrames: resolvedDuration,
        text: inlineText,
        ...(vertical && { vertical }),
        ...(subtext && { subtext }),
        ...(subtextPosition && { subtextPosition }),
        ...(bgImageSrc && { bgImageSrc }),
        ...(bgDim !== undefined && { bgDim }),
        ...(fontSizeScale !== undefined && { fontSizeScale }),
        ...(customBgColor && { customBgColor }),
        ...(customTextColor && { customTextColor }),
        ...(sfx && { sfx }),
        ...(animation && animation !== 'none' && { animation }),
        ...(animation && animation !== 'none' && animationFrames !== undefined && { animationFrames }),
        ...(transition && transition !== 'cut' && { transition }),
        ...(transition && transition !== 'cut' && transitionFrames !== undefined && { transitionFrames }),
        ...(camera && camera !== 'none' && { camera }),
        ...(bgFit && { bgFit }),
        ...(font && font !== 'mincho' && { font }),
        ...(textPosition && textPosition !== 'center' && { textPosition }),
        ...(bgVideoStart !== undefined && bgVideoStart > 0 && { bgVideoStart }),
        ...(flags.has('vignette') && { vignette: true }),
        ...(flags.has('letterbox') && { letterbox: true }),
        ...(flags.has('grain') && { grain: true }),
        ...(flags.has('inkwash') && { inkWash: true }),
        ...(flags.has('scrollborder') && { scrollBorder: true }),
        ...(flags.has('goldleaf') && { goldLeaf: true }),
        ...(flags.has('glow') && { textGlow: true }),
        ...(flags.has('transparent') && { transparentBg: true }),
        ...(flags.has('thumbnail') && { thumbnail: true }),
        ...(panels.length > 0 && { panels })
      }
      for (const [k, v] of Object.entries(extra)) {
        const field = k as keyof Slide
        const enumEntry = Object.values(ENUM_KEYS).find(([f]) => f === field)
        // Default enum values (e.g. layout:single) are the same as leaving the option out
        if (enumEntry && v === enumEntry[2]) continue
        if (field === 'vignetteSize' && v === 'moderate') continue
        ;(currentSlide as unknown as Record<string, unknown>)[field] = v
      }

      slides.push(currentSlide)
    } else if (currentSlide) {
      currentSlide.text = currentSlide.text ? `${currentSlide.text}\n${rawLine}` : rawLine
    } else {
      currentSlide = {
        id: crypto.randomUUID(),
        preset: 'black',
        durationFrames: 30,
        text: rawLine
      }
      slides.push(currentSlide)
    }
  })

  return { slides, warnings }
}

/** Text bodies containing blank lines or lines that look like syntax must be written inline with \n. */
function needsInlineEscape(text: string): boolean {
  return text
    .split('\n')
    .some((l) => l.trim() === '' || /^\s*(\[|#|\/\/)/.test(l))
}

export function serializeSlidesToScript(slides: Slide[], options: SerializeOptions = {}): string {
  const projectDir = options.projectDir ?? ''

  return slides
    .map((s) => {
      const tokens: string[] = [s.preset.toUpperCase(), `${s.durationFrames}f`]
      if (s.vertical) tokens.push('v')
      if (s.sfx && s.sfx !== 'none') tokens.push(`sfx:${s.sfx}`)
      if (s.subtext) tokens.push(`sub:${escapeHeaderValue(s.subtext)}`)
      if (s.subtextPosition) tokens.push(`pos:${s.subtextPosition}`)
      if (s.bgImageSrc) tokens.push(`bg:${escapeHeaderValue(assetRefToText(s.bgImageSrc, projectDir))}`)
      if (s.bgDim !== undefined) tokens.push(`dim:${s.bgDim}`)
      if (s.fontSizeScale !== undefined) tokens.push(`scale:${s.fontSizeScale}`)
      if (s.customBgColor) tokens.push(`bgcolor:${s.customBgColor}`)
      if (s.customTextColor) tokens.push(`fg:${s.customTextColor}`)
      if (s.animation && s.animation !== 'none')
        tokens.push(`anim:${s.animation}${s.animationFrames !== undefined ? `/${s.animationFrames}f` : ''}`)
      if (s.transition && s.transition !== 'cut')
        tokens.push(`tr:${s.transition}${s.transitionFrames !== undefined ? `/${s.transitionFrames}f` : ''}`)
      if (s.camera && s.camera !== 'none') tokens.push(`cam:${s.camera}`)
      if (s.bgFit) tokens.push(`fit:${s.bgFit}`)
      if (s.bgVideoStart) tokens.push(`start:${+s.bgVideoStart.toFixed(3)}s`)
      if (s.font && s.font !== 'mincho') tokens.push(`font:${s.font}`)
      if (s.textPosition && s.textPosition !== 'center') tokens.push(`at:${s.textPosition}`)
      if (s.vignette) tokens.push('vignette')
      if (s.letterbox) tokens.push('letterbox')
      if (s.grain) tokens.push('grain')
      if (s.inkWash) tokens.push('inkwash')
      if (s.scrollBorder) tokens.push('scrollborder')
      if (s.goldLeaf) tokens.push('goldleaf')
      if (s.textGlow) tokens.push('glow')
      if (s.transparentBg) tokens.push('transparent')
      if (s.thumbnail) tokens.push('thumbnail')
      for (const [key, field] of Object.entries(TEXT_KEYS)) {
        const v = s[field]
        if (typeof v === 'string' && v) tokens.push(`${key}:${escapeHeaderValue(escapeLines(v))}`)
      }
      for (const [key, [field]] of Object.entries(ENUM_KEYS)) {
        const v = s[field]
        if (typeof v === 'string' && v) tokens.push(`${key}:${v}`)
      }
      for (const [key, field] of Object.entries(NUM_KEYS)) {
        const v = s[field]
        if (typeof v === 'number') tokens.push(`${key}:${+v.toFixed(3)}`)
      }
      for (const [key, [field]] of Object.entries(RANGE_KEYS)) {
        const v = s[field]
        if (typeof v === 'number') tokens.push(`${key}:${+v.toFixed(3)}`)
      }
      for (const [key, field] of Object.entries(COLOR_KEYS)) {
        const v = s[field]
        if (typeof v === 'string' && v) tokens.push(`${key}:${v}`)
      }
      if (s.overlaySrc) tokens.push(`overlay:${escapeHeaderValue(assetRefToText(s.overlaySrc, projectDir))}`)
      if (s.vignette && s.vignetteSize) tokens.push(`vignette:${s.vignetteSize}`)
      if (s.letterbox && s.letterboxSize !== undefined) tokens.push(`letterbox:${+s.letterboxSize.toFixed(3)}`)
      for (const p of s.panels ?? []) {
        const parts = [p.text, p.top ?? '', p.bottom ?? ''].map((x) => escapeHeaderValue(escapeLines(x)))
        while (parts.length > 1 && !parts[parts.length - 1]) parts.pop()
        tokens.push(`panel:${parts.join('::')}`)
      }

      const header = `[${tokens.join(' | ')}]`
      if (!s.text.includes('\n')) return `${header} ${s.text}`.trimEnd()
      if (needsInlineEscape(s.text)) return `${header} ${s.text.replace(/\n/g, '\\n')}`
      return `${header}\n${s.text}`
    })
    .join('\n\n')
}

/**
 * Slides read back from an edited script, with what the script has no way to write carried over from
 * the slide that was at the same place: its id, a character card's or tier list's content (while it
 * still uses that layout), and the file of its own sound (while it still plays its own sound).
 */
export function keepWhatScriptCannotSpell(parsed: Slide[], old: Slide[]): Slide[] {
  return parsed.map((p, i) => {
    const o = old[i]
    if (!o) return p
    const next: Slide = { ...p, id: o.id }
    if (p.layout === 'profile' && o.profile) next.profile = o.profile
    if (p.layout === 'tierlist' && o.tiers) next.tiers = o.tiers
    if (p.sfx === 'custom' && o.sfx === 'custom' && o.sfxSrc) next.sfxSrc = o.sfxSrc
    return next
  })
}
