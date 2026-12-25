import { create } from 'zustand'

/** Editor UI state shared between panels (not saved, not undoable) */
interface UiState {
  /** Slide whose tier list is open on the tier board (wide left drawer), or null */
  tierBoardSlideId: string | null
  openTierBoard: (slideId: string) => void
  closeTierBoard: () => void
}

export const useUiStore = create<UiState>((set) => ({
  tierBoardSlideId: null,
  openTierBoard: (slideId) => set({ tierBoardSlideId: slideId }),
  closeTierBoard: () => set({ tierBoardSlideId: null })
}))
