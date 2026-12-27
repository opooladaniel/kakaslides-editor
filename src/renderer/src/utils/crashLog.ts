/*
 * The window's side of the error log (see src/main/crashLog.ts): reports errors, and keeps a
 * trail of what was just done so a report says how to get there.
 *
 * The trail holds names of things clicked and shortcuts pressed. It never holds what was typed into
 * a field or file contents, and file paths and file names in a label are blanked (see describe).
 * A button that shows a name you gave something (a saved look, a template) is noted by that name.
 */
import { withoutFiles } from '../../../shared/logScrub'

const pending: string[] = []
let lastCrumb = ''
let timer: ReturnType<typeof setTimeout> | undefined

function flush(): void {
  timer = undefined
  if (!pending.length) return
  try {
    window.appApi?.logCrumbs?.(pending.splice(0, pending.length))
  } catch {
    pending.length = 0
  }
}

/** Adds a step to the trail ("click Export", "key Ctrl+Z") */
export function crumb(what: string): void {
  if (!what || what === lastCrumb) return
  lastCrumb = what
  pending.push(what.slice(0, 160))
  if (pending.length > 50) pending.shift()
  timer ??= setTimeout(flush, 500)
}

const seen = new Map<string, number>()

/** Writes an error to the log (the same message at most once every 5 s) */
export function reportError(kind: string, err: unknown, where?: string): void {
  const e = err as { message?: unknown; stack?: unknown } | undefined
  const message = String(e?.message ?? err ?? 'Unknown error')
  const now = Date.now()
  const key = `${kind}:${message}`
  if (now - (seen.get(key) ?? 0) < 5000) return
  seen.set(key, now)
  if (seen.size > 200) seen.clear()
  flush()
  try {
    window.appApi?.logError?.({ kind, message, stack: typeof e?.stack === 'string' ? e.stack : undefined, where })
  } catch {
    /* no log available (tests, a browser) */
  }
}

/** A short name for what was clicked: its test id, label or text. Never a field's contents. */
function describe(target: EventTarget | null): string {
  const el = target instanceof Element ? target.closest('[data-testid],button,a,select,input,textarea,label,[role=button],[data-rail],[data-tab]') : null
  if (!el) return target instanceof Element ? target.tagName.toLowerCase() : ''
  const tag = el.tagName.toLowerCase()
  const id = el.getAttribute('data-testid') ?? el.getAttribute('data-rail') ?? el.getAttribute('data-tab')
  const isField = tag === 'input' || tag === 'textarea' || tag === 'select'
  // Not the title attribute: tooltips are where full file paths are shown (recent projects, the logo, a sound file)
  const name =
    el.getAttribute('aria-label') ??
    (isField ? (el.closest('label')?.querySelector('.row-label')?.textContent ?? el.getAttribute('placeholder')) : el.textContent) ??
    ''
  const type = tag === 'input' ? `:${el.getAttribute('type') ?? 'text'}` : ''
  return `${tag}${type}${id ? `#${id}` : ''} "${withoutFiles(name.replace(/\s+/g, ' ').trim()).slice(0, 50)}"`
}

const NAMED_KEYS = new Set(['Enter', 'Escape', 'Delete', 'Tab', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown', ' ', 'F11'])

let installed = false

/** Starts recording the trail and catching errors. Call once at start-up. */
export function installCrashLog(): void {
  if (installed || typeof window === 'undefined') return
  installed = true
  window.addEventListener('click', (e) => crumb(`click ${describe(e.target)}`), true)
  window.addEventListener('change', (e) => crumb(`change ${describe(e.target)}`), true)
  window.addEventListener(
    'keydown',
    (e) => {
      const typing = e.target instanceof HTMLElement && (e.target.isContentEditable || /^(INPUT|TEXTAREA)$/.test(e.target.tagName))
      const mod = e.ctrlKey || e.metaKey || e.altKey
      // Shortcuts and named keys only. While typing, only shortcuts: letters are private.
      if (!mod && (typing || !(NAMED_KEYS.has(e.key) || /^[a-z0-9[\]]$/i.test(e.key)))) {
        if (typing) crumb(`type in ${describe(e.target)}`)
        return
      }
      if (['Control', 'Meta', 'Alt', 'Shift'].includes(e.key)) return
      const combo = [e.ctrlKey && 'Ctrl', e.metaKey && 'Cmd', e.altKey && 'Alt', e.shiftKey && 'Shift', e.key === ' ' ? 'Space' : e.key].filter(Boolean).join('+')
      crumb(`key ${combo}${typing ? ` in ${describe(e.target)}` : ''}`)
    },
    true
  )
  window.addEventListener('drop', () => crumb('drop files on the window'), true)
  window.addEventListener('error', (e) => reportError('error', e.error ?? e.message, e.filename ? `${e.filename.split('/').pop()}:${e.lineno}` : undefined))
  window.addEventListener('unhandledrejection', (e) => reportError('rejection', e.reason))
}
