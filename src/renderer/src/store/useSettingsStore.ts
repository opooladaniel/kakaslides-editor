import { create } from 'zustand'

/**
 * What the app remembers between launches on this computer: last export settings, your own export
 * presets, the interface size… Kept by the main process in one file (see main/settings.ts).
 * Everything read from it is checked by whoever uses it; a missing or odd value means "the default".
 */
interface SettingsState {
  /** False until the file has been read (a moment after launch) */
  loaded: boolean
  values: Record<string, unknown>
  load: () => Promise<void>
  /** Remember a value (null forgets it) */
  put: (key: string, value: unknown) => void
}

export const useSettingsStore = create<SettingsState>((set, get) => ({
  loaded: false,
  values: {},
  load: async () => {
    if (get().loaded) return
    let values: Record<string, unknown> = {}
    try {
      values = (await window.appApi.getSettings?.()) ?? {}
    } catch {
      /* no settings: defaults */
    }
    set({ loaded: true, values })
  },
  put: (key, value) => {
    const values = { ...get().values }
    if (value === null || value === undefined) delete values[key]
    else values[key] = value
    set({ values })
    void window.appApi.setSetting?.(key, value)?.catch(() => {})
  }
}))

/** A remembered value, or the fallback when it is missing or fails the check */
export function readSetting<T>(values: Record<string, unknown>, key: string, check: (v: unknown) => v is T, fallback: T): T {
  const v = values[key]
  return check(v) ? v : fallback
}
