import { BrowserWindow, ipcMain, nativeTheme } from 'electron'
import { readFileSync } from 'fs'
import { settingsFile } from './settings'
import { themeOf, themeWindowBg, type ThemeName } from '../shared/theme'

/**
 * The interface theme, known before the window exists.
 *
 * The rest of the settings are read a moment after launch, which is too late for this one: the
 * window would open in the default colours and then change. So the theme is read here, once and
 * synchronously; the window is created in its colour and is told its name on the command line of
 * its page (themeArgument), where the preload script picks it up before anything is drawn.
 */
let current: ThemeName | null = null

function fromSettings(): ThemeName {
  try {
    const parsed: unknown = JSON.parse(readFileSync(settingsFile(), 'utf-8'))
    return themeOf(parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>)['theme'] : undefined)
  } catch {
    return themeOf(undefined) // no settings yet, or unreadable: the default
  }
}

/** System dialogs, menus and the title bar: light with the light theme, the system's choice with dark (as before) */
function applyToSystem(name: ThemeName): void {
  nativeTheme.themeSource = name === 'light' ? 'light' : name === 'blue' ? 'dark' : 'system'
}

export function currentTheme(): ThemeName {
  if (current === null) {
    current = fromSettings()
    applyToSystem(current)
  }
  return current
}

/** For webPreferences.additionalArguments: the preload script reads it (see preload/index.ts) */
export function themeArgument(): string {
  return `--kaka-theme=${currentTheme()}`
}

export function registerThemeHandlers(): void {
  // The page has already changed its colours and remembers the choice itself (settings:set);
  // this keeps the window behind it, and the next window, in step
  ipcMain.on('theme:set', (event, name: unknown) => {
    current = themeOf(name)
    applyToSystem(current)
    BrowserWindow.fromWebContents(event.sender)?.setBackgroundColor(themeWindowBg(current))
  })
}
