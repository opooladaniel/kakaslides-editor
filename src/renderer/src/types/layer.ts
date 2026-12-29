/*
 * Overlay layers: text and images that sit above the slides on their own timeline lane, can span
 * several slides, and move with keyframes (position, scale, rotation, opacity).
 *
 * Coordinates are resolution-independent: x/y are the layer's centre as a fraction of the frame,
 * text size is a fraction of the frame height, image width a fraction of the frame width.
 */
import { FONT_CHOICES, FontChoice, isHexColor } from './slide'

export type LayerKind = 'text' | 'image' | 'motion'
export type Ease = 'linear' | 'ease-in' | 'ease-out' | 'ease-in-out' | 'hold'
export const EASES: readonly Ease[] = ['ease-in-out', 'linear', 'ease-in', 'ease-out', 'hold']
export const EASE_LABELS: Record<Ease, string> = {
  'ease-in-out': 'Smooth',
  linear: 'Linear',
  'ease-in': 'Speed up',
  'ease-out': 'Slow down',
  hold: 'Jump (hold)'
}

/** The animatable properties */
export interface LayerTransform {
  x: number
  y: number
  scale: number
  /** degrees */
  rotation: number
  opacity: number
}
export const TRANSFORM_KEYS: readonly (keyof LayerTransform)[] = ['x', 'y', 'scale', 'rotation', 'opacity']

export interface Keyframe extends LayerTransform {
  /** Frame relative to the layer's start */
  frame: number
  /** How the move towards the next keyframe runs */
  ease?: Ease
}

export interface OverlayLayer extends LayerTransform {
  id: string
  kind: LayerKind
  /** Timeline frame the layer appears */
  start: number
  /** Length in frames */
  duration: number
  /** Sorted by frame. Empty / missing = the layer uses its own (static) transform. */
  keyframes?: Keyframe[]
  /** Fade in / out, in frames */
  fadeIn?: number
  fadeOut?: number
  /* text */
  text?: string
  font?: FontChoice
  color?: string
  /** Font size as a fraction of the frame's short side (at scale 1) */
  size?: number
  /** Outline width as a fraction of the font size (text) or of the image width (image: a sticker outline) */
  stroke?: number
  strokeColor?: string
  /** Drop shadow behind the text or the image */
  shadow?: boolean
  /** Text shrinks so its longest line is never wider than this fraction of the frame width */
  fitWidth?: number
  /** Box behind the text */
  boxColor?: string
  /* image */
  src?: string
  /** Width as a fraction of the frame width (at scale 1) */
  width?: number
  /** Set on the image layer the brand kit added ("Add logo"), so pressing it again updates this layer */
  role?: 'brand-logo'
  /* motion graphic (also uses color, size = radius as a fraction of the short side, text) */
  fx?: MotionFx
  color2?: string
  /** How much of it: particle count, number of lines, cracks… (0..1) */
  amount?: number
  /** Playback speed of the animation (1 = normal) */
  speed?: number
  /** Changes the random layout */
  seed?: number
  /** Counter: the number counted up to. Ladder: which step is highlighted (1 = bottom). Orbs: how many. */
  value?: number
}

/* ------------------------------------------------------------------ */
/* Motion graphics                                                      */
/* ------------------------------------------------------------------ */

export type MotionFx =
  | 'embers'
  | 'flames'
  | 'ash'
  | 'stars'
  | 'stars-out'
  | 'nebula'
  | 'planets'
  | 'orbs'
  | 'orbit'
  | 'burst'
  | 'rings'
  | 'focus'
  | 'path'
  | 'burnt-path'
  | 'shield'
  | 'pocket'
  | 'cracks'
  | 'void'
  | 'blades'
  | 'bars'
  | 'dominoes'
  | 'ladder'
  | 'counter'
  | 'bubble'
  | 'tendrils'
  | 'shards'
  | 'dark-orbs'
  | 'glint'
  | 'tribulation'
  | 'breakthrough'
  | 'formation'
  | 'swords'
  | 'aura'
  | 'crescents'
  | 'core'
  | 'talismans'
  | 'lotus'
  | 'inksplash'
  | 'dragon'
  | 'qi'
  | 'domain'
  | 'emblem'
  | 'route'
  | 'petals'
  | 'leaves'
  | 'rain'
  | 'snow'
  | 'fireflies'
  | 'lanterns'
  | 'steam'
  | 'sunbeams'

export interface MotionPreset {
  label: string
  group: 'Particles' | 'Energy' | 'Space' | 'Destruction' | 'Diagrams' | 'Cultivation' | 'Everyday'
  /** One-line description for the menu */
  hint: string
  color: string
  color2?: string
  /** Default radius as a fraction of the frame's short side */
  size: number
  amount: number
  /** Covers the whole frame (position/size don't apply) */
  fullFrame?: boolean
  /** Uses the text box: labels (one per line) */
  text?: string
  /** Uses `value`; its label in the inspector */
  valueLabel?: string
  value?: number
  /** Default length in seconds when added */
  seconds: number
}

export const MOTION_PRESETS: Record<MotionFx, MotionPreset> = {
  embers: { label: 'Embers', group: 'Particles', hint: 'Glowing sparks rising across the frame', color: '#FF7A2F', color2: '#FFD27A', size: 0.4, amount: 0.5, fullFrame: true, seconds: 4 },
  flames: { label: 'Flames', group: 'Particles', hint: 'A wall of fire along the bottom', color: '#FF5A1F', color2: '#FFC94A', size: 0.4, amount: 0.6, fullFrame: true, seconds: 4 },
  ash: { label: 'Falling ash', group: 'Particles', hint: 'Slow grey flakes drifting down', color: '#B9B4AE', size: 0.4, amount: 0.5, fullFrame: true, seconds: 4 },
  stars: { label: 'Starfield', group: 'Space', hint: 'Twinkling stars', color: '#FFFFFF', size: 0.4, amount: 0.5, fullFrame: true, seconds: 4 },
  'stars-out': { label: 'Stars blink out', group: 'Space', hint: 'Stars go out one by one until nothing is left', color: '#FFFFFF', size: 0.4, amount: 0.6, fullFrame: true, seconds: 4 },
  nebula: { label: 'Nebula', group: 'Space', hint: 'Clouds of coloured gas drifting over a starfield; the two colours set the cloud', color: '#6B4DFF', color2: '#FF4D8D', size: 0.4, amount: 0.5, fullFrame: true, seconds: 6 },
  planets: { label: 'Planets destroyed', group: 'Space', hint: 'Planets flash and break apart one after another', color: '#6F8FD8', color2: '#C9824F', size: 0.42, amount: 0.5, seconds: 4 },
  orbs: { label: 'Glowing orbs', group: 'Energy', hint: 'Orbs floating among drifting sparks', color: '#5AA8FF', color2: '#FF3B2F', size: 0.3, amount: 0.5, value: 2, valueLabel: 'Orbs', seconds: 4 },
  orbit: { label: 'Pulled into orbit', group: 'Energy', hint: 'One orb grows heavy and drags the sparks into its orbit', color: '#5AA8FF', color2: '#FF3B2F', size: 0.3, amount: 0.6, seconds: 4 },
  burst: { label: 'Spark burst', group: 'Energy', hint: 'A burst of sparks from the centre', color: '#FFFFFF', color2: '#FF3B2F', size: 0.45, amount: 0.5, seconds: 1.5 },
  rings: { label: 'Shockwave rings', group: 'Energy', hint: 'Rings pulsing out from the centre', color: '#FFFFFF', size: 0.45, amount: 0.5, seconds: 3 },
  focus: { label: 'Speed lines', group: 'Energy', hint: 'Anime focus lines closing in on the centre', color: '#FFFFFF', size: 0.28, amount: 0.6, fullFrame: true, seconds: 2 },
  path: { label: 'Path to target', group: 'Diagrams', hint: 'A line drawing itself from one point to another', color: '#FFFFFF', color2: '#E5322B', size: 0.42, amount: 0.5, text: 'Attacker\nTarget', seconds: 3 },
  'burnt-path': { label: 'Burnt paths', group: 'Energy', hint: 'Attacks streak in and burn away before they reach the centre', color: '#FFFFFF', color2: '#7B3FA0', size: 0.2, amount: 0.5, seconds: 4 },
  shield: { label: 'Distortion halo', group: 'Energy', hint: 'A dark, shimmering warp around the centre', color: '#7B3FA0', color2: '#FFFFFF', size: 0.22, amount: 0.5, seconds: 4 },
  pocket: { label: 'Pocket of space', group: 'Energy', hint: 'A bubble snaps open and the world outside goes dark', color: '#9FD3FF', size: 0.35, amount: 0.6, seconds: 3 },
  cracks: { label: 'Cracks', group: 'Destruction', hint: 'Cracks racing out from the centre', color: '#FFFFFF', color2: '#E5322B', size: 0.6, amount: 0.5, seconds: 2 },
  void: { label: 'Void', group: 'Destruction', hint: 'A hole of nothing that swallows the frame', color: '#E5322B', size: 0.8, amount: 0.5, seconds: 3 },
  blades: { label: 'Sky of blades', group: 'Destruction', hint: 'White blades raining down', color: '#FFFFFF', color2: '#FFE7C2', size: 0.4, amount: 0.5, fullFrame: true, seconds: 3 },
  bars: { label: 'Prison bars', group: 'Destruction', hint: 'Bars slam down over the frame', color: '#2A2A2E', size: 0.4, amount: 0.5, fullFrame: true, seconds: 3 },
  dominoes: { label: 'Dominoes', group: 'Diagrams', hint: 'A row of dominoes toppling', color: '#F2F0EA', color2: '#E5322B', size: 0.42, amount: 0.5, seconds: 3 },
  ladder: { label: 'Ladder of levels', group: 'Diagrams', hint: 'Steps stacking up, one highlighted (one label per line, bottom first)', color: '#E5322B', color2: '#FFFFFF', size: 0.34, amount: 0.5, text: 'First Realm\nSecond Realm\nThird Realm\nFourth Realm\nFifth Realm\nEarth Realm\nHeaven Realm', value: 7, valueLabel: 'Highlight', seconds: 4 },
  bubble: { label: 'Aura bubble', group: 'Energy', hint: 'A glassy sphere with black shards cracking out of it', color: '#FFE3EC', color2: '#0A0508', size: 0.45, amount: 0.5, seconds: 4 },
  tendrils: { label: 'Energy tendrils', group: 'Energy', hint: 'Smoky ribbons of energy curling up around the centre', color: '#D81E3C', color2: '#FF8296', size: 0.42, amount: 0.5, seconds: 4 },
  shards: { label: 'Floating shards', group: 'Destruction', hint: 'Black glass shards drifting and turning in the air', color: '#0A0508', color2: '#E5322B', size: 0.5, amount: 0.5, seconds: 4 },
  'dark-orbs': { label: 'Black fire orbs', group: 'Destruction', hint: 'Orbs of nothing with flaming rims, floating around the centre', color: '#FF2E55', color2: '#FFC2D0', size: 0.42, amount: 0.5, value: 3, valueLabel: 'Orbs', seconds: 4 },
  glint: { label: 'Eye glint', group: 'Energy', hint: 'A cold flare in an eye (place it on the eye)', color: '#CFF6FF', size: 0.06, amount: 0.5, seconds: 3 },
  tribulation: { label: 'Heavenly tribulation', group: 'Cultivation', hint: 'Black clouds along the top and lightning striking down; Amount sets how often', color: '#D9C2FF', color2: '#1B1230', size: 0.4, amount: 0.5, fullFrame: true, seconds: 5 },
  breakthrough: { label: 'Breakthrough beam', group: 'Cultivation', hint: 'A pillar of light rising from a point, with rings spreading at its foot', color: '#FFD98A', color2: '#FFF7E0', size: 0.3, amount: 0.5, seconds: 4 },
  formation: { label: 'Formation array', group: 'Cultivation', hint: 'A circle of trigrams that draws itself and turns; Tilt lays it flat on the ground', color: '#8AF0FF', color2: '#FFE9A8', size: 0.36, amount: 0.5, valueLabel: 'Tilt (0 faces you, 100 lies flat)', value: 60, seconds: 5 },
  swords: { label: 'Flying swords', group: 'Cultivation', hint: 'Swords circle a point, then turn and launch; Amount sets how many', color: '#CFE9FF', color2: '#6FB7FF', size: 0.3, amount: 0.4, seconds: 4 },
  aura: { label: 'Qi aura', group: 'Cultivation', hint: 'A flickering aura rising around a standing figure', color: '#FFC94D', color2: '#FF7A2F', size: 0.32, amount: 0.5, seconds: 4 },
  crescents: { label: 'Sword-qi crescents', group: 'Cultivation', hint: 'Crescents of sword light fly from a point; turn the layer to aim them', color: '#BFE9FF', color2: '#FFFFFF', size: 0.22, amount: 0.4, seconds: 3 },
  core: { label: 'Golden core', group: 'Cultivation', hint: 'A glowing core with rings turning round it; near the end it cracks and bursts into light', color: '#FFD466', color2: '#FFF4C2', size: 0.3, amount: 0.5, seconds: 5 },
  talismans: { label: 'Talismans', group: 'Cultivation', hint: 'Paper talismans tumbling across the frame', color: '#F2D675', color2: '#B3261E', size: 0.4, amount: 0.4, fullFrame: true, seconds: 5 },
  lotus: { label: 'Lotus bloom', group: 'Cultivation', hint: 'A lotus opens from a bud', color: '#F6B7D2', color2: '#FFFFFF', size: 0.3, amount: 0.5, seconds: 4 },
  inksplash: { label: 'Ink splash', group: 'Cultivation', hint: 'A blot of ink bursts from a point and throws drops', color: '#0B0B0F', size: 0.3, amount: 0.5, seconds: 3 },
  dragon: { label: 'Spirit dragon', group: 'Cultivation', hint: 'A serpent of light coiling round a point', color: '#7DF9D0', color2: '#E8FFF6', size: 0.34, amount: 0.5, seconds: 6 },
  qi: { label: 'Rising spirit qi', group: 'Cultivation', hint: 'Wisps of qi rising through the frame', color: '#9BE7FF', color2: '#FFFFFF', size: 0.4, amount: 0.5, fullFrame: true, seconds: 5 },
  domain: { label: 'Domain', group: 'Cultivation', hint: 'Everything outside a circle loses its colour as the domain opens', color: '#E8E4FF', size: 0.34, amount: 0.5, seconds: 4 },
  emblem: { label: 'Sect emblem', group: 'Cultivation', hint: 'A sect mark that draws itself: the character on the first line, the sect name on the second', color: '#E9C46A', color2: '#FFF6DC', size: 0.2, amount: 0.5, text: 'A\nAzure Cloud Sect', seconds: 4 },
  route: { label: 'Map with a route', group: 'Cultivation', hint: 'A paper map with a road inking itself from place to place (one place per line, up to six)', color: '#3A2A1A', color2: '#B3261E', size: 0.4, amount: 0.5, text: 'Green Willow Village\nBlack Wind Pass\nAzure Cloud Sect', seconds: 5 },
  petals: { label: 'Falling petals', group: 'Everyday', hint: 'Plum blossom petals tumbling down across the frame', color: '#F7B7C9', color2: '#FFFFFF', size: 0.4, amount: 0.4, fullFrame: true, seconds: 5 },
  leaves: { label: 'Falling leaves', group: 'Everyday', hint: 'Autumn leaves tumbling down across the frame', color: '#E07A2F', color2: '#F2C14E', size: 0.4, amount: 0.4, fullFrame: true, seconds: 5 },
  rain: { label: 'Rain', group: 'Everyday', hint: 'Slanting rain over the whole frame; Amount sets how heavy', color: '#C9DDEC', size: 0.4, amount: 0.5, fullFrame: true, seconds: 5 },
  snow: { label: 'Snow', group: 'Everyday', hint: 'Soft snow drifting down; Amount sets how heavy', color: '#FFFFFF', size: 0.4, amount: 0.5, fullFrame: true, seconds: 5 },
  fireflies: { label: 'Fireflies', group: 'Everyday', hint: 'Small lights wandering and blinking, for night scenes', color: '#E8FF8A', size: 0.4, amount: 0.4, fullFrame: true, seconds: 5 },
  lanterns: { label: 'Sky lanterns', group: 'Everyday', hint: 'Paper lanterns rising slowly into the sky', color: '#FFB45A', color2: '#E0562B', size: 0.4, amount: 0.4, fullFrame: true, seconds: 6 },
  steam: { label: 'Steam', group: 'Everyday', hint: 'Steam curling up from a point: a cup of tea, a bowl, a bath', color: '#FFFFFF', size: 0.16, amount: 0.5, seconds: 4 },
  sunbeams: { label: 'Sunbeams', group: 'Everyday', hint: 'Shafts of light from the upper left with dust turning in them', color: '#FFE9B8', size: 0.4, amount: 0.4, fullFrame: true, seconds: 5 },
  counter: { label: 'Counter', group: 'Diagrams', hint: 'A big number counting up, with a label', color: '#FFFFFF', color2: '#E5322B', size: 0.22, amount: 0.5, text: 'years', value: 300, valueLabel: 'Count to', seconds: 3 }
}
export const MOTION_FX = Object.keys(MOTION_PRESETS) as MotionFx[]

export const DEFAULT_TEXT_SIZE = 0.08
export const DEFAULT_IMAGE_WIDTH = 0.35

const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n))
const finite = (v: unknown, dflt: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : dflt)

function normalizeTransform(r: Record<string, unknown>, dflt: LayerTransform): LayerTransform {
  return {
    x: clamp(finite(r.x, dflt.x), -2, 3),
    y: clamp(finite(r.y, dflt.y), -2, 3),
    scale: clamp(finite(r.scale, dflt.scale), 0.01, 20),
    rotation: clamp(finite(r.rotation, dflt.rotation), -3600, 3600),
    opacity: clamp(finite(r.opacity, dflt.opacity), 0, 1)
  }
}

/** Validates layers from disk / autosave (drops anything malformed, never throws). */
export function normalizeLayers(input: unknown): OverlayLayer[] {
  if (!Array.isArray(input)) return []
  const out: OverlayLayer[] = []
  const ids = new Set<string>()
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    const kind: LayerKind | null = r.kind === 'text' || r.kind === 'image' || r.kind === 'motion' ? r.kind : null
    if (!kind) continue
    let id = typeof r.id === 'string' && r.id ? r.id : crypto.randomUUID()
    if (ids.has(id)) id = crypto.randomUUID()
    ids.add(id)
    const base = normalizeTransform(r, { x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1 })
    const layer: OverlayLayer = {
      id,
      kind,
      start: clamp(Math.round(finite(r.start, 0)), 0, 10_000_000),
      duration: clamp(Math.round(finite(r.duration, 60)), 1, 10_000_000),
      ...base
    }
    if (Array.isArray(r.keyframes)) {
      const seen = new Set<number>()
      const kfs: Keyframe[] = []
      for (const k of r.keyframes) {
        if (!k || typeof k !== 'object') continue
        const kr = k as Record<string, unknown>
        const frame = clamp(Math.round(finite(kr.frame, 0)), 0, layer.duration - 1)
        if (seen.has(frame)) continue
        seen.add(frame)
        const kf: Keyframe = { frame, ...normalizeTransform(kr, base) }
        if (typeof kr.ease === 'string' && (EASES as readonly string[]).includes(kr.ease) && kr.ease !== 'ease-in-out') kf.ease = kr.ease as Ease
        kfs.push(kf)
      }
      if (kfs.length) layer.keyframes = kfs.sort((a, b) => a.frame - b.frame)
    }
    const fi = Math.round(finite(r.fadeIn, 0))
    if (fi > 0) layer.fadeIn = Math.min(fi, layer.duration)
    const fo = Math.round(finite(r.fadeOut, 0))
    if (fo > 0) layer.fadeOut = Math.min(fo, layer.duration)
    if (kind === 'text') {
      layer.text = typeof r.text === 'string' ? r.text.slice(0, 2000) : 'Text'
      if (typeof r.font === 'string' && (FONT_CHOICES as readonly string[]).includes(r.font)) layer.font = r.font as FontChoice
      if (isHexColor(r.color)) layer.color = r.color
      layer.size = clamp(finite(r.size, DEFAULT_TEXT_SIZE), 0.005, 1)
      const st = finite(r.stroke, 0)
      if (st > 0) layer.stroke = clamp(st, 0, 0.3)
      if (isHexColor(r.strokeColor)) layer.strokeColor = r.strokeColor
      if (r.shadow === true) layer.shadow = true
      if (isHexColor(r.boxColor)) layer.boxColor = r.boxColor
      const fw = finite(r.fitWidth, 0)
      if (fw > 0) layer.fitWidth = clamp(fw, 0.05, 2)
    } else if (kind === 'motion') {
      const fx = typeof r.fx === 'string' && r.fx in MOTION_PRESETS ? (r.fx as MotionFx) : null
      if (!fx) continue
      const preset = MOTION_PRESETS[fx]
      layer.fx = fx
      layer.color = isHexColor(r.color) ? r.color : preset.color
      if (isHexColor(r.color2)) layer.color2 = r.color2
      else if (preset.color2) layer.color2 = preset.color2
      layer.size = clamp(finite(r.size, preset.size), 0.01, 3)
      layer.amount = clamp(finite(r.amount, preset.amount), 0, 1)
      layer.speed = clamp(finite(r.speed, 1), 0.1, 5)
      layer.seed = clamp(Math.round(finite(r.seed, 1)), 0, 1_000_000)
      if (typeof r.text === 'string') layer.text = r.text.slice(0, 2000)
      else if (preset.text !== undefined) layer.text = preset.text
      const v = finite(r.value, preset.value ?? 0)
      if (preset.valueLabel) layer.value = clamp(v, -1e9, 1e9)
    } else {
      // Local files only, like slide media: a shared project must not fetch from web hosts
      if (typeof r.src !== 'string' || !r.src || /^https?:/i.test(r.src.trim())) continue
      layer.src = r.src
      layer.width = clamp(finite(r.width, DEFAULT_IMAGE_WIDTH), 0.005, 5)
      // Sticker outline around a cut-out (a fraction of the image width) and a drop shadow
      const st = finite(r.stroke, 0)
      if (st > 0) layer.stroke = clamp(st, 0, 0.2)
      if (isHexColor(r.strokeColor)) layer.strokeColor = r.strokeColor
      if (r.shadow === true) layer.shadow = true
      if (r.role === 'brand-logo') layer.role = 'brand-logo'
    }
    out.push(layer)
  }
  return out
}

export function easeValue(ease: Ease | undefined, t: number): number {
  const u = clamp(t, 0, 1)
  switch (ease ?? 'ease-in-out') {
    case 'linear':
      return u
    case 'ease-in':
      return u * u * u
    case 'ease-out':
      return 1 - Math.pow(1 - u, 3)
    case 'hold':
      return u >= 1 ? 1 : 0
    default:
      return u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2
  }
}

const pickTransform = (t: LayerTransform): LayerTransform => ({ x: t.x, y: t.y, scale: t.scale, rotation: t.rotation, opacity: t.opacity })

/** The layer's transform at `local` frames after its start (keyframes interpolated, no fades). */
export function transformAt(layer: OverlayLayer, local: number): LayerTransform {
  const kfs = layer.keyframes
  if (!kfs || kfs.length === 0) return pickTransform(layer)
  if (local <= kfs[0].frame) return pickTransform(kfs[0])
  const last = kfs[kfs.length - 1]
  if (local >= last.frame) return pickTransform(last)
  let i = 0
  while (i + 1 < kfs.length && kfs[i + 1].frame <= local) i++
  const a = kfs[i]
  const b = kfs[i + 1]
  const k = easeValue(a.ease, (local - a.frame) / (b.frame - a.frame))
  const lerp = (p: number, q: number) => p + (q - p) * k
  return {
    x: lerp(a.x, b.x),
    y: lerp(a.y, b.y),
    scale: lerp(a.scale, b.scale),
    rotation: lerp(a.rotation, b.rotation),
    opacity: lerp(a.opacity, b.opacity)
  }
}

/** Fade envelope at `local` (0..1) */
export function fadeAt(layer: OverlayLayer, local: number): number {
  let f = 1
  if (layer.fadeIn && local < layer.fadeIn) f = Math.min(f, (local + 1) / (layer.fadeIn + 1))
  if (layer.fadeOut && local >= layer.duration - layer.fadeOut) f = Math.min(f, (layer.duration - local) / (layer.fadeOut + 1))
  return clamp(f, 0, 1)
}

export const isLayerActive = (layer: OverlayLayer, frame: number): boolean =>
  frame >= layer.start && frame < layer.start + layer.duration

/** Layers visible at `frame`, bottom first (array order is the stacking order). */
export function layersAt(layers: OverlayLayer[], frame: number): OverlayLayer[] {
  return layers.filter((l) => isLayerActive(l, frame))
}

/** True while a layer's look changes from frame to frame (moving keyframes or a fade) */
export function isLayerAnimating(layer: OverlayLayer, frame: number): boolean {
  if (layer.kind === 'motion') return true
  const local = frame - layer.start
  if (layer.fadeIn && local < layer.fadeIn) return true
  if (layer.fadeOut && local >= layer.duration - layer.fadeOut) return true
  const kfs = layer.keyframes
  if (!kfs || kfs.length < 2) return false
  if (local < kfs[0].frame || local >= kfs[kfs.length - 1].frame) return false
  // Between two keyframes: moving, unless they are identical (a deliberate pause)
  let i = 0
  while (i + 1 < kfs.length && kfs[i + 1].frame <= local) i++
  const a = kfs[i]
  const b = kfs[i + 1]
  return TRANSFORM_KEYS.some((k) => a[k] !== b[k])
}

/**
 * Extra cache key for export frame de-duplication: the layers drawn on `frame`, or null when one
 * of them is animating (so the frame must be rendered).
 */
export function layersStateKey(layers: OverlayLayer[], frame: number): string | null {
  const active = layersAt(layers, frame)
  if (active.length === 0) return ''
  if (active.some((l) => isLayerAnimating(l, frame))) return null
  return JSON.stringify(
    active.map((l) => {
      const { id: _id, start: _s, duration: _d, keyframes: _k, fadeIn: _fi, fadeOut: _fo, ...look } = l
      return { ...look, ...transformAt(l, frame - l.start) }
    })
  )
}

/** Keyframe sitting exactly at `local`, if any */
export function keyframeAt(layer: OverlayLayer, local: number): Keyframe | undefined {
  return layer.keyframes?.find((k) => k.frame === local)
}

/**
 * Changes transform properties "at" a frame, the way video editors auto-key: with no keyframes
 * the layer's own values change; with keyframes, the keyframe at that frame changes (one is added
 * there if needed, starting from the current in-between values).
 */
export function withTransformAt(layer: OverlayLayer, local: number, patch: Partial<LayerTransform>): OverlayLayer {
  if (!layer.keyframes || layer.keyframes.length === 0) return { ...layer, ...patch }
  const f = clamp(Math.round(local), 0, layer.duration - 1)
  const existing = keyframeAt(layer, f)
  const kfs = existing
    ? layer.keyframes.map((k) => (k.frame === f ? { ...k, ...patch } : k))
    : [...layer.keyframes, { frame: f, ...transformAt(layer, f), ...patch }].sort((a, b) => a.frame - b.frame)
  return { ...layer, keyframes: kfs }
}

/** Adds a keyframe holding the current values at `local` (no-op if one is already there). */
export function withKeyframe(layer: OverlayLayer, local: number): OverlayLayer {
  const f = clamp(Math.round(local), 0, layer.duration - 1)
  if (keyframeAt(layer, f)) return layer
  const kf: Keyframe = { frame: f, ...transformAt(layer, f) }
  return { ...layer, keyframes: [...(layer.keyframes ?? []), kf].sort((a, b) => a.frame - b.frame) }
}

/** Removes the keyframe at `local`. The last one leaves its values as the layer's own. */
export function withoutKeyframe(layer: OverlayLayer, local: number): OverlayLayer {
  const kf = keyframeAt(layer, local)
  if (!kf) return layer
  const rest = (layer.keyframes ?? []).filter((k) => k !== kf)
  if (rest.length) return { ...layer, keyframes: rest }
  const { keyframes: _k, ...plain } = layer
  return { ...plain, ...pickTransform(kf) }
}

/**
 * Moves or trims a layer on the timeline. Keyframes are stored relative to the start, so a move
 * carries them along; trimming the left edge keeps them where they are in time. Keyframes trimmed
 * away are dropped (the layer keeps the values it had at its new first frame).
 */
export function retimeLayer(layer: OverlayLayer, start: number, duration: number, mode: 'move' | 'trim-start' | 'trim-end'): OverlayLayer {
  const s = Math.max(0, Math.round(start))
  const d = Math.max(1, Math.round(duration))
  const next: OverlayLayer = { ...layer, start: s, duration: d }
  if (layer.keyframes) {
    const shift = mode === 'trim-start' ? s - layer.start : 0
    const kfs = layer.keyframes.map((k) => ({ ...k, frame: k.frame - shift })).filter((k) => k.frame >= 0 && k.frame < d)
    if (kfs.length && kfs.length < layer.keyframes.length) {
      // Keep the motion continuous at the cut: hold the in-between value there
      const cutBefore = layer.keyframes.filter((k) => k.frame - shift < 0)
      if (cutBefore.length && kfs[0].frame > 0)
        kfs.unshift({ frame: 0, ...transformAt(layer, shift), ...(cutBefore[cutBefore.length - 1].ease ? { ease: cutBefore[cutBefore.length - 1].ease } : {}) })
      if (layer.keyframes.some((k) => k.frame - shift >= d) && kfs[kfs.length - 1].frame < d - 1)
        kfs.push({ frame: d - 1, ...transformAt(layer, d - 1 + shift) })
    }
    if (kfs.length) next.keyframes = kfs
    else {
      delete next.keyframes
      Object.assign(next, transformAt(layer, Math.max(0, shift)))
    }
  }
  if (next.fadeIn) next.fadeIn = Math.min(next.fadeIn, d)
  if (next.fadeOut) next.fadeOut = Math.min(next.fadeOut, d)
  return next
}

/** Rows for drawing layers on the timeline: layers that overlap in time get separate rows. */
export function packLayerRows(layers: OverlayLayer[]): Map<string, number> {
  const rows: number[] = [] // end frame of each row
  const out = new Map<string, number>()
  for (const l of [...layers].sort((a, b) => a.start - b.start)) {
    let r = rows.findIndex((end) => end <= l.start)
    if (r === -1) {
      r = rows.length
      rows.push(0)
    }
    rows[r] = l.start + l.duration
    out.set(l.id, r)
  }
  return out
}

export function newTextLayer(start: number, duration: number, text = 'Your text'): OverlayLayer {
  return {
    id: crypto.randomUUID(),
    kind: 'text',
    start,
    duration,
    x: 0.5,
    y: 0.82,
    scale: 1,
    rotation: 0,
    opacity: 1,
    text,
    font: 'gothic',
    color: '#FFFFFF',
    size: DEFAULT_TEXT_SIZE,
    stroke: 0.08,
    strokeColor: '#000000',
    fadeIn: 6,
    fadeOut: 6
  }
}

export function newImageLayer(start: number, duration: number, src: string): OverlayLayer {
  return {
    id: crypto.randomUUID(),
    kind: 'image',
    start,
    duration,
    x: 0.5,
    y: 0.5,
    scale: 1,
    rotation: 0,
    opacity: 1,
    src,
    width: DEFAULT_IMAGE_WIDTH,
    fadeIn: 6,
    fadeOut: 6
  }
}

export function newMotionLayer(start: number, duration: number, fx: MotionFx): OverlayLayer {
  const p = MOTION_PRESETS[fx]
  const layer: OverlayLayer = {
    id: crypto.randomUUID(),
    kind: 'motion',
    start,
    duration,
    x: 0.5,
    y: 0.5,
    scale: 1,
    rotation: 0,
    opacity: 1,
    fx,
    color: p.color,
    size: p.size,
    amount: p.amount,
    speed: 1,
    seed: Math.floor(Math.random() * 100000),
    fadeIn: 4,
    fadeOut: 8
  }
  if (p.color2) layer.color2 = p.color2
  if (p.text !== undefined) layer.text = p.text
  if (p.value !== undefined) layer.value = p.value
  return layer
}
