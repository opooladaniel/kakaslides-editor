/**
 * Helpers for the privileged `media://local?path=...` protocol.
 * Pure string functions — safe to use in the renderer (no Node `path`).
 */

export const MEDIA_PREFIX = 'media://local?path='

export function isMediaUrl(value: string): boolean {
  return value.startsWith(MEDIA_PREFIX)
}

export function pathToMediaUrl(filePath: string): string {
  // One spelling per file: Windows drive paths always use backslashes (C:/a/b and C:\\a\\b are the same file)
  const p = /^[A-Za-z]:[\\/]/.test(filePath) ? filePath.replace(/\//g, '\\') : filePath
  return `${MEDIA_PREFIX}${encodeURIComponent(p)}`
}

export function mediaUrlToPath(url: string): string | null {
  if (!isMediaUrl(url)) return null
  try {
    return decodeURIComponent(url.slice(MEDIA_PREFIX.length))
  } catch {
    return null
  }
}

/** Normalises Windows separators so values are stable inside the script format. */
export function toPosix(p: string): string {
  return p.replace(/\\/g, '/')
}

export function dirname(filePath: string | null | undefined): string {
  if (!filePath) return ''
  const p = toPosix(filePath)
  const idx = p.lastIndexOf('/')
  return idx === -1 ? '' : p.slice(0, idx)
}

export function basename(filePath: string | null | undefined): string {
  if (!filePath) return ''
  const p = toPosix(filePath)
  return p.slice(p.lastIndexOf('/') + 1)
}

export function isAbsolutePath(p: string): boolean {
  return p.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(p) || p.startsWith('\\\\')
}

/**
 * Resolves a script/project asset reference to something the renderer can load.
 *  - media:// and http(s):// / data: / blob: URLs pass through
 *  - absolute paths become media URLs
 *  - relative paths are resolved against the project directory (if known)
 */
export function resolveAssetRef(value: string, projectDir: string): string {
  const v = value.trim()
  if (!v) return v
  if (isMediaUrl(v) || /^(https?:|data:|blob:)/i.test(v)) return v
  if (isAbsolutePath(v)) return pathToMediaUrl(v)
  if (!projectDir) return v // cannot resolve yet; renderer will fall back to solid bg
  return pathToMediaUrl(`${projectDir}/${v.replace(/^\.\//, '')}`)
}

/** Inverse of resolveAssetRef, used when serialising to the text script. */
export function assetRefToText(src: string, projectDir: string): string {
  const raw = mediaUrlToPath(src)
  if (raw === null) return src
  const p = toPosix(raw)
  const base = toPosix(projectDir)
  if (base && p.toLowerCase().startsWith(base.toLowerCase() + '/')) {
    return p.slice(base.length + 1)
  }
  return p
}
