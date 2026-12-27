import { useSettingsStore } from '../store/useSettingsStore'
import { themeOf, type ThemeName } from '../../../shared/theme'

export { THEMES, themeOf, type ThemeName } from '../../../shared/theme'

/** The theme in use. Anything that paints with theme colours itself (a canvas) redraws when this changes. */
export function useThemeName(): ThemeName {
  return useSettingsStore((s) => themeOf(s.values['theme']))
}

/**
 * One of the theme's values (a CSS variable from assets/main.css or assets/themes.css), for code
 * that draws on a canvas and cannot write var(--x). Read it while drawing, not once at start-up.
 */
export function themeValue(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim()
}
