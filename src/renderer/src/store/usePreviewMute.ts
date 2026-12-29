import { create } from 'zustand'

/*
 * Lanes silenced while you edit (the speaker buttons at the left of the timeline). This is for
 * your ears only: it is not saved with the project and exports are not affected (Export → Sound
 * in the file decides what goes into a video).
 */
export type MutableLane = 'music' | 'voice'

interface PreviewMute extends Record<MutableLane, boolean> {
  toggle: (lane: MutableLane) => void
}

export const usePreviewMute = create<PreviewMute>((set) => ({
  music: false,
  voice: false,
  toggle: (lane) => set((s) => (lane === 'music' ? { music: !s.music } : { voice: !s.voice }))
}))
