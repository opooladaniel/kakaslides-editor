/*
 * What the timeline's shortcuts and its right-click menu do to slides: copy, cut, paste, trim to
 * the playhead and growing a selection. Each is one undo step at most.
 */
import { Slide } from '../types/slide'
import { useEditorStore, getSlideStartFrame } from '../store/useEditorStore'
import { getSlideAtFrame } from './timeline'
import { dropHeldClip } from './clipActions'

const st = () => useEditorStore.getState()

/** Copied slides. Kept in this window only: a project's slides can hold file paths, which have no place on the system clipboard. */
let held: Slide[] = []

/** The slides a command applies to, in timeline order: the multi-selection, or the one selected slide */
export function selectedSlides(): Slide[] {
  const s = st()
  const ids = new Set(s.selectedIds.length ? s.selectedIds : s.selectedSlideId ? [s.selectedSlideId] : [])
  return s.slides.filter((x) => ids.has(x.id))
}

export const heldSlideCount = (): number => held.length

/** Copies the selected slides. Returns how many. */
export function copySelectedSlides(): number {
  const picked = selectedSlides()
  if (picked.length) {
    held = picked.map((x) => structuredClone(x))
    dropHeldClip()
  }
  return picked.length
}

/** Copies the selected slides and removes them (the last slide of a project stays). Returns how many were copied. */
export function cutSelectedSlides(): number {
  const picked = selectedSlides()
  if (!picked.length) return 0
  held = picked.map((x) => structuredClone(x))
  dropHeldClip()
  st().deleteSlides(picked.map((x) => x.id))
  return picked.length
}

/** Puts the copied slides in after the selected slide, with new ids, and selects them. Returns how many. */
export function pasteSlides(): number {
  if (!held.length) return 0
  const fresh = held.map((x) => {
    const copy = structuredClone(x)
    copy.id = crypto.randomUUID()
    delete copy.thumbnail // a project has one thumbnail slide; a copy of it is an ordinary slide
    return copy
  })
  st().insertSlides(fresh)
  if (fresh.length > 1) useEditorStore.setState({ selectedIds: fresh.map((x) => x.id) })
  return fresh.length
}

/**
 * Cuts the slide under the playhead back to the playhead: 'before' removes the part of it that has
 * already played, 'after' the part still to come. Nothing happens on a slide's first frame.
 */
export function trimSlideAtPlayhead(side: 'before' | 'after'): boolean {
  const s = st()
  const info = getSlideAtFrame(s.slides, s.currentFrame)
  if (!info) return false
  const dur = Math.max(1, info.slide.durationFrames)
  const local = s.currentFrame - info.startFrame
  if (local <= 0 || local >= dur) return false
  s.updateSlide(info.slide.id, { durationFrames: side === 'before' ? dur - local : local })
  s.selectSlide(info.slide.id)
  s.setCurrentFrame(side === 'before' ? info.startFrame : info.startFrame + local - 1)
  return true
}

/** Selects these slides (in timeline order). One slide is an ordinary selection; none clears a multi-selection. */
export function selectSlides(ids: string[], focusId?: string): void {
  const s = st()
  const want = new Set(ids)
  const ordered = s.slides.filter((x) => want.has(x.id)).map((x) => x.id)
  if (!ordered.length) {
    if (s.selectedIds.length) useEditorStore.setState({ selectedIds: [] })
    return
  }
  useEditorStore.setState({
    selectedIds: ordered.length > 1 ? ordered : [],
    selectedSlideId: focusId && want.has(focusId) ? focusId : ordered[ordered.length - 1],
    selectedLayerId: null,
    selectedMusicId: null
  })
}

/**
 * Moves to the slide before or after the selected one and puts the playhead at its start. With
 * `extend`, the selection grows (or shrinks back) to it, the way Shift+arrows do in a list.
 */
export function stepSlide(dir: -1 | 1, extend: boolean): void {
  const s = st()
  const focus = s.slides.findIndex((x) => x.id === s.selectedSlideId)
  const to = Math.max(0, Math.min(s.slides.length - 1, (focus === -1 ? (dir === 1 ? -1 : s.slides.length) : focus) + dir))
  if (!s.slides[to] || to === focus) return
  if (extend && focus !== -1) {
    const idx = (s.selectedIds.length ? s.selectedIds : [s.slides[focus].id]).map((id) => s.slides.findIndex((x) => x.id === id)).filter((i) => i !== -1)
    const lo = Math.min(...idx)
    const hi = Math.max(...idx)
    const anchor = focus === hi ? lo : hi // the end of the range that is not moving
    selectSlides(s.slides.slice(Math.min(anchor, to), Math.max(anchor, to) + 1).map((x) => x.id), s.slides[to].id)
  } else s.selectSlide(s.slides[to].id)
  s.setCurrentFrame(getSlideStartFrame(s.slides, to))
}

/** Selects from the selected slide to the first ('start') or the last ('end') slide */
export function selectToEdge(edge: 'start' | 'end'): void {
  const s = st()
  const focus = s.slides.findIndex((x) => x.id === s.selectedSlideId)
  if (focus === -1) return
  const range = edge === 'start' ? s.slides.slice(0, focus + 1) : s.slides.slice(focus)
  selectSlides(range.map((x) => x.id), s.selectedSlideId ?? undefined)
}
