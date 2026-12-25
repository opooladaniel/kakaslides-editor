import {
  DEFAULT_TRANSITION_FRAMES,
  Slide,
  defaultAnimationFrames
} from '../types/slide'

export interface ActiveSlideInfo {
  slide: Slide
  index: number
  startFrame: number
  localFrame: number
}

export function getTotalFrames(slides: Slide[]): number {
  return slides.reduce((sum, s) => sum + Math.max(1, s.durationFrames), 0)
}

/**
 * Where the video ends: thumbnail slides at the end of the timeline are for the YouTube thumbnail
 * only and are not part of exported videos. (The store keeps thumbnail slides last.)
 */
export function videoEndFrame(slides: Slide[]): number {
  let end = slides.length
  while (end > 0 && slides[end - 1].thumbnail) end--
  // A project that is nothing but a thumbnail still exports something
  if (end === 0) return getTotalFrames(slides)
  return getTotalFrames(slides.slice(0, end))
}

/**
 * The change that makes the video at least `neededFrames` long by lengthening its last slide
 * (the last one before a thumbnail slide), or null when it is already long enough.
 */
export function extendVideoPatch(slides: Slide[], neededFrames: number): { id: string; durationFrames: number; added: number } | null {
  const end = videoEndFrame(slides)
  const video = slides.filter((s) => !s.thumbnail)
  const last = video[video.length - 1] ?? slides[slides.length - 1]
  if (!last || neededFrames <= end) return null
  return { id: last.id, durationFrames: last.durationFrames + (neededFrames - end), added: neededFrames - end }
}

/** Thumbnail slides last, everything else in its order (returns the same array when already so) */
export function thumbnailsLast(slides: Slide[]): Slide[] {
  let seenThumb = false
  let ok = true
  for (const s of slides) {
    if (s.thumbnail) seenThumb = true
    else if (seenThumb) {
      ok = false
      break
    }
  }
  return ok ? slides : [...slides.filter((s) => !s.thumbnail), ...slides.filter((s) => s.thumbnail)]
}

export function getSlideStartFrame(slides: Slide[], index: number): number {
  let cursor = 0
  for (let i = 0; i < index && i < slides.length; i++) cursor += Math.max(1, slides[i].durationFrames)
  return cursor
}

export function getSlideAtFrame(slides: Slide[], frame: number): ActiveSlideInfo | null {
  let cursor = 0
  for (let i = 0; i < slides.length; i++) {
    const dur = Math.max(1, slides[i].durationFrames)
    if (frame < cursor + dur) {
      return { slide: slides[i], index: i, startFrame: cursor, localFrame: Math.max(0, frame - cursor) }
    }
    cursor += dur
  }
  if (slides.length === 0) return null
  const lastDur = Math.max(1, slides[slides.length - 1].durationFrames)
  return {
    slide: slides[slides.length - 1],
    index: slides.length - 1,
    startFrame: Math.max(0, cursor - lastDur),
    localFrame: lastDur - 1
  }
}

/** Number of frames the incoming transition of `slide` occupies (0 for a hard cut). */
export function transitionFramesOf(slide: Slide): number {
  if (!slide.transition || slide.transition === 'cut') return 0
  const n = slide.transitionFrames ?? DEFAULT_TRANSITION_FRAMES
  return Math.max(1, Math.min(n, Math.max(1, slide.durationFrames)))
}

/** Number of frames the text intro animation of `slide` runs for (0 when there is none). */
export function animationFramesOf(slide: Slide): number {
  if (!slide.animation || slide.animation === 'none') return 0
  return Math.max(1, slide.animationFrames ?? defaultAnimationFrames(slide.animation, slide.durationFrames))
}
