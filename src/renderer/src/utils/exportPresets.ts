import type { AspectRatio } from '../types/slide'
import type { ExportSettings } from './exportSlides'

/** The shape of the exported picture: the project's own, or another one for this export only */
export type ExportShape = 'project' | AspectRatio

/** A named set of export settings ("YouTube 1080p", "Shorts 9:16", one of your own) */
export interface ExportPreset {
  id: string
  name: string
  format: ExportSettings['format']
  shortSide: number
  crf: number
  preset: ExportSettings['preset']
  gifOptimize: boolean
  shape: ExportShape
  /** Shown under the list when this preset is picked */
  note?: string
}

export const BUILT_IN_PRESETS: ExportPreset[] = [
  { id: 'youtube-1080', name: 'YouTube 1080p', format: 'mp4', shortSide: 1080, crf: 20, preset: 'fast', gifOptimize: true, shape: 'project', note: 'MP4 at 1080p, the usual upload.' },
  { id: 'youtube-4k', name: 'YouTube 4K', format: 'mp4', shortSide: 2160, crf: 20, preset: 'fast', gifOptimize: true, shape: 'project', note: 'MP4 at 4K. YouTube gives 4K uploads a better-looking 1080p too. Four times the work.' },
  { id: 'shorts', name: 'Shorts, Reels, TikTok (9:16)', format: 'mp4', shortSide: 1080, crf: 20, preset: 'fast', gifOptimize: true, shape: '9:16', note: 'Vertical 1080×1920. Slides are laid out again for the tall shape; pick "Selected slides" under Range for a cut of part of the video.' },
  { id: 'draft', name: 'Draft (fast, 720p)', format: 'mp4', shortSide: 720, crf: 26, preset: 'veryfast', gifOptimize: true, shape: 'project', note: 'Small and quick, to check timing and sound.' },
  { id: 'best', name: 'Best quality (large file)', format: 'mp4', shortSide: 1080, crf: 12, preset: 'slow', gifOptimize: true, shape: 'project', note: 'MP4 at Archive quality, encoded in software. Slow, and several times larger.' },
  { id: 'overlay', name: 'Transparent overlay (WebM)', format: 'webm', shortSide: 1080, crf: 20, preset: 'fast', gifOptimize: true, shape: 'project', note: 'Keeps see-through slides see-through, for OBS or another editor.' }
]

const FORMATS = new Set(['mp4', 'mov', 'webm', 'gif'])
const SPEEDS = new Set(['veryfast', 'fast', 'medium', 'slow'])
const SHAPES = new Set(['project', '16:9', '9:16', '1:1'])
export const MAX_OWN_PRESETS = 20

/** One preset from the settings file, or null when it is not usable */
function cleanPreset(v: unknown): ExportPreset | null {
  if (!v || typeof v !== 'object') return null
  const p = v as Record<string, unknown>
  const name = typeof p.name === 'string' ? p.name.trim().slice(0, 60) : ''
  if (!name || typeof p.id !== 'string' || !p.id || p.id.length > 40) return null
  if (!FORMATS.has(p.format as string) || !SPEEDS.has(p.preset as string) || !SHAPES.has(p.shape as string)) return null
  const shortSide = Number(p.shortSide)
  const crf = Number(p.crf)
  if (!(shortSide >= 144 && shortSide <= 4320) || !(crf >= 0 && crf <= 51)) return null
  return {
    id: p.id,
    name,
    format: p.format as ExportPreset['format'],
    shortSide: Math.round(shortSide),
    crf: Math.round(crf),
    preset: p.preset as ExportPreset['preset'],
    gifOptimize: p.gifOptimize !== false,
    shape: p.shape as ExportShape
  }
}

/** Your own presets as remembered on this computer (bad entries dropped, built-in ids never reused) */
export function ownPresets(v: unknown): ExportPreset[] {
  if (!Array.isArray(v)) return []
  const seen = new Set(BUILT_IN_PRESETS.map((p) => p.id))
  const out: ExportPreset[] = []
  for (const raw of v) {
    const p = cleanPreset(raw)
    if (!p || seen.has(p.id)) continue
    seen.add(p.id)
    out.push(p)
    if (out.length >= MAX_OWN_PRESETS) break
  }
  return out
}

/** The remembered "last used" export settings laid over the defaults */
export function rememberedSettings(v: unknown, defaults: ExportSettings): ExportSettings {
  const p = cleanPreset({ id: 'last', name: 'last', shape: 'project', ...(v && typeof v === 'object' ? v : {}) })
  if (!p) return defaults
  const enc = (v as Record<string, unknown>).encoder
  return { ...defaults, format: p.format, shortSide: p.shortSide, crf: p.crf, preset: p.preset, gifOptimize: p.gifOptimize, encoder: enc === 'software' ? 'software' : 'auto' }
}

/** Does the preset describe exactly these settings? (The encoder is the computer's business, not a preset's.) */
export function presetMatches(p: ExportPreset, s: ExportSettings, shape: ExportShape): boolean {
  if (p.format !== s.format || p.shortSide !== s.shortSide || p.shape !== shape) return false
  if (p.format === 'gif') return p.gifOptimize === s.gifOptimize
  if (p.format === 'mov') return true
  return p.crf === s.crf && p.preset === s.preset
}

/** The id of the preset the current settings are, or '' for "Custom" */
export function matchingPreset(list: ExportPreset[], s: ExportSettings, shape: ExportShape): string {
  return list.find((p) => presetMatches(p, s, shape))?.id ?? ''
}

export function presetFrom(name: string, s: ExportSettings, shape: ExportShape): ExportPreset {
  return {
    id: `own-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    name: name.trim().slice(0, 60),
    format: s.format,
    shortSide: s.shortSide,
    crf: s.crf,
    preset: s.preset,
    gifOptimize: s.gifOptimize,
    shape
  }
}

/** "about 2 min 30 s", from how fast the last export of this kind went on this computer */
export function estimateSeconds(pxFrames: number, pxFramesPerSec: unknown): number | null {
  const v = Number(pxFramesPerSec)
  if (!(v > 1000) || !(pxFrames > 0)) return null
  return pxFrames / v
}
