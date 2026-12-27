/**
 * The interface themes. They colour the app around your slides and nothing else: the preview,
 * the thumbnails and every exported file are drawn from the slides alone and never read these.
 *
 * The colours themselves are in renderer/src/assets/themes.css; `windowBg` repeats each theme's
 * stage colour so the window is already that colour before the page has loaded.
 */
export const THEMES = [
  { id: 'dark', label: 'Dark', windowBg: '#161616' },
  { id: 'light', label: 'Light', windowBg: '#dadada' },
  { id: 'rose', label: 'Rose', windowBg: '#e2d6ee' }
] as const

export type ThemeName = (typeof THEMES)[number]['id']

export const DEFAULT_THEME: ThemeName = 'dark'

/** A remembered value as a theme name: anything unknown is the default */
export function themeOf(value: unknown): ThemeName {
  return THEMES.find((t) => t.id === value)?.id ?? DEFAULT_THEME
}

export function themeWindowBg(name: ThemeName): string {
  return THEMES.find((t) => t.id === name)?.windowBg ?? THEMES[0].windowBg
}
