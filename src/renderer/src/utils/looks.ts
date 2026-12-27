import { Slide, SlidePreset } from '../types/slide'
import { TEXT_FIELDS } from './narrationSync'

/*
 * A slide's "look": everything about how it appears, without what it says or how long it lasts.
 *
 * There is one list of what is NOT look (below); every other slide field counts as look, so a field
 * added to slides later is picked up without touching this file. Two things use it:
 *   - "Match the look of slide N" (several slides selected): `lookFields`
 *   - Saved looks in your library ("Save this look", "Apply look"): `savedLookOf` / `lookPatch`
 */

/** Never part of a look: the slide's words, its length, its sound, its card content, and being the thumbnail */
export const NOT_LOOK_FIELDS: readonly (keyof Slide)[] = [
  'id',
  'durationFrames',
  'text',
  ...TEXT_FIELDS,
  'profile',
  'tiers',
  'bgVideoStart',
  'sfx',
  'sfxSrc',
  'sfxGain',
  'sfxOffset',
  'thumbnail'
]

/**
 * A saved look also leaves these alone, so it can go onto any slide without surprises: how the slide
 * comes in (its transition), how its text is split into panels, and its own picture or clip.
 */
export const SAVED_LOOK_SKIPS: readonly (keyof Slide)[] = ['transition', 'transitionFrames', 'layout', 'bgImageSrc']

const NOT_LOOK = new Set<string>(NOT_LOOK_FIELDS)
const NOT_SAVED_LOOK = new Set<string>([...NOT_LOOK_FIELDS, ...SAVED_LOOK_SKIPS])

/** Colours, fonts, background, motion and transition of a slide (not its words or timing) */
export function lookFields(s: Slide): Partial<Slide> {
  const out: Partial<Slide> = {}
  for (const [k, v] of Object.entries(s)) if (!NOT_LOOK.has(k)) (out as Record<string, unknown>)[k] = v
  return out
}

/** A look kept in the library: colours, fonts, sizes, position, effects and background treatment */
export type SlideLook = Partial<Omit<Slide, 'id' | 'durationFrames' | 'text'>> & { preset: SlidePreset }

/** The part of `slide` that a saved look keeps */
export function savedLookOf(slide: Slide): SlideLook {
  const look: Record<string, unknown> = { preset: slide.preset }
  for (const [k, v] of Object.entries(slide)) if (!NOT_SAVED_LOOK.has(k) && v !== undefined) look[k] = v
  return look as SlideLook
}

/**
 * The change that puts `look` on `slide`: every look field of the slide ends up exactly as in the
 * look (fields the look doesn't have are cleared), and its text, length, sound, transition, layout
 * and picture are not in the patch at all.
 */
export function lookPatch(slide: Slide, look: SlideLook): Partial<Slide> {
  const patch: Record<string, unknown> = {}
  for (const k of Object.keys(slide)) if (!NOT_SAVED_LOOK.has(k) && !(k in look)) patch[k] = undefined
  for (const [k, v] of Object.entries(look)) if (!NOT_SAVED_LOOK.has(k)) patch[k] = v
  return patch as Partial<Slide>
}

/** `slide` wearing `look` (a clean copy with no empty fields) */
export function applyLook(slide: Slide, look: SlideLook): Slide {
  const next: Record<string, unknown> = { ...slide, ...lookPatch(slide, look) }
  for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k]
  return next as unknown as Slide
}

/** True when the slide already looks like `look` */
export function hasLook(slide: Slide, look: SlideLook): boolean {
  const patch = lookPatch(slide, look) as Record<string, unknown>
  const cur = slide as unknown as Record<string, unknown>
  return Object.keys(patch).every((k) => JSON.stringify(cur[k]) === JSON.stringify(patch[k]))
}
