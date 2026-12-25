import { create } from 'zustand'

/*
 * Panel sizes the user dragged (Add/Music/Voice drawer width, inspector width, timeline height).
 * Remembered in localStorage between sessions; a bad or missing value falls back to the default.
 */

export interface LayoutLimits {
  min: number
  max: number
  dflt: number
}
export const LAYOUT_LIMITS = {
  drawerW: { min: 220, max: 560, dflt: 288 },
  inspectorW: { min: 260, max: 640, dflt: 316 },
  timelineH: { min: 150, max: 900, dflt: 236 }
} satisfies Record<string, LayoutLimits>
export type LayoutKey = keyof typeof LAYOUT_LIMITS

const STORAGE_KEY = 'kakaslides.layout.v1'

export const clampLayout = (key: LayoutKey, v: number): number => {
  const l = LAYOUT_LIMITS[key]
  return Number.isFinite(v) ? Math.round(Math.max(l.min, Math.min(l.max, v))) : l.dflt
}

function load(): Record<LayoutKey, number> {
  const out = { drawerW: LAYOUT_LIMITS.drawerW.dflt, inspectorW: LAYOUT_LIMITS.inspectorW.dflt, timelineH: LAYOUT_LIMITS.timelineH.dflt }
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}') as Record<string, unknown>
    for (const k of Object.keys(out) as LayoutKey[]) if (typeof raw[k] === 'number') out[k] = clampLayout(k, raw[k] as number)
  } catch {
    /* storage unavailable or corrupt: defaults */
  }
  return out
}

interface LayoutState extends Record<LayoutKey, number> {
  setSize: (key: LayoutKey, v: number) => void
  resetSize: (key: LayoutKey) => void
  /** Writes the current sizes to localStorage (call when a drag ends) */
  persist: () => void
}

export const useLayoutStore = create<LayoutState>((set, get) => ({
  ...load(),
  setSize: (key, v) => set({ [key]: clampLayout(key, v) } as Partial<LayoutState>),
  resetSize: (key) => {
    set({ [key]: LAYOUT_LIMITS[key].dflt } as Partial<LayoutState>)
    get().persist()
  },
  persist: () => {
    const { drawerW, inspectorW, timelineH } = get()
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ drawerW, inspectorW, timelineH }))
    } catch {
      /* ignore */
    }
  }
}))
