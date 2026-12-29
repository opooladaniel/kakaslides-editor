/*
 * Copy, cut, paste and duplicate for the things on the timeline that are not slides: a layer
 * (text, picture or motion graphic) and a music clip. Each is one undo step at most.
 */
import { OverlayLayer } from '../types/layer'
import { MusicClip, musicClipEnd } from './musicClips'
import { useEditorStore, getTotalFrames } from '../store/useEditorStore'

const st = () => useEditorStore.getState()

/** What was copied last. Kept in this window only, like copied slides: clips hold file paths. */
let held: { kind: 'layer'; layer: OverlayLayer } | { kind: 'music'; clip: MusicClip } | null = null

export const heldClipKind = (): 'layer' | 'music' | null => held?.kind ?? null
/** Forget the copied clip (copying slides replaces it, so Ctrl+V pastes what was copied last) */
export const dropHeldClip = (): void => {
  held = null
}

/** Copies the selected layer or music clip. Returns what it was, or null when neither is selected. */
export function copySelectedClip(): 'layer' | 'music' | null {
  const s = st()
  const layer = s.layers.find((l) => l.id === s.selectedLayerId)
  if (layer) {
    held = { kind: 'layer', layer: structuredClone(layer) }
    return 'layer'
  }
  const clip = s.musicClips.find((c) => c.id === s.selectedMusicId)
  if (clip) {
    held = { kind: 'music', clip: structuredClone(clip) }
    return 'music'
  }
  return null
}

/** Copies the selected layer or music clip and removes it */
export function cutSelectedClip(): 'layer' | 'music' | null {
  const s = st()
  const kind = copySelectedClip()
  if (kind === 'layer' && s.selectedLayerId) s.deleteLayer(s.selectedLayerId)
  else if (kind === 'music' && s.selectedMusicId) s.deleteMusicClip(s.selectedMusicId)
  return kind
}

/** Puts the copied layer or music clip in at `atFrame` (the playhead by default), with a new id, and selects it */
export function pasteClip(atFrame?: number): 'layer' | 'music' | null {
  if (!held) return null
  const s = st()
  const last = Math.max(0, getTotalFrames(s.slides) - 1)
  const start = Math.max(0, Math.min(last, Math.round(atFrame ?? s.currentFrame)))
  if (held.kind === 'layer') {
    s.addLayer({ ...structuredClone(held.layer), id: crypto.randomUUID(), start })
    return 'layer'
  }
  const before = s.musicClips.length
  s.addMusicClips([{ ...structuredClone(held.clip), id: crypto.randomUUID(), start }])
  return st().musicClips.length > before ? 'music' : null
}

/** A second copy of the selected layer (just offset, as before) or music clip (straight after the first) */
export function duplicateSelectedClip(): 'layer' | 'music' | null {
  const s = st()
  if (s.selectedLayerId && s.layers.some((l) => l.id === s.selectedLayerId)) {
    s.duplicateLayer(s.selectedLayerId)
    return 'layer'
  }
  const clip = s.musicClips.find((c) => c.id === s.selectedMusicId)
  if (!clip) return null
  const before = s.musicClips.length
  s.addMusicClips([{ ...structuredClone(clip), id: crypto.randomUUID(), start: musicClipEnd(clip) }])
  return st().musicClips.length > before ? 'music' : null
}
