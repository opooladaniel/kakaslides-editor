import { isMediaUrl, mediaUrlToPath, pathToMediaUrl } from './mediaUrl'

/**
 * A project's files, wherever they are mentioned: slide backgrounds, portraits, tier-list pictures,
 * layers, songs… Each is a media:// address somewhere in the project's data, so instead of knowing
 * every field these walk all of it. A new kind of slide with pictures needs no change here.
 */

/** Every file path mentioned anywhere in `value`, each once, in the order met */
export function collectMediaPaths(value: unknown): string[] {
  const out = new Set<string>()
  const walk = (v: unknown): void => {
    if (typeof v === 'string') {
      if (isMediaUrl(v)) {
        const p = mediaUrlToPath(v)
        if (p) out.add(p)
      }
    } else if (Array.isArray(v)) v.forEach(walk)
    else if (v && typeof v === 'object') Object.values(v as Record<string, unknown>).forEach(walk)
  }
  walk(value)
  return [...out]
}

/** How many times each path is mentioned (a song used by three clips counts three) */
export function countMediaUses(value: unknown): Map<string, number> {
  const out = new Map<string, number>()
  const walk = (v: unknown): void => {
    if (typeof v === 'string') {
      const p = isMediaUrl(v) ? mediaUrlToPath(v) : null
      if (p) out.set(p, (out.get(p) ?? 0) + 1)
    } else if (Array.isArray(v)) v.forEach(walk)
    else if (v && typeof v === 'object') Object.values(v as Record<string, unknown>).forEach(walk)
  }
  walk(value)
  return out
}

/**
 * The same data with some files swapped for others (`moves`: old path → new path). Parts that do
 * not mention a moved file are returned as they are (same objects), so nothing is rebuilt for nothing.
 */
export function replaceMediaPaths<T>(value: T, moves: Record<string, string>): T {
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') {
      const p = isMediaUrl(v) ? mediaUrlToPath(v) : null
      return p && moves[p] ? pathToMediaUrl(moves[p]) : v
    }
    if (Array.isArray(v)) {
      let changed = false
      const next = v.map((x) => {
        const y = walk(x)
        if (y !== x) changed = true
        return y
      })
      return changed ? next : v
    }
    if (v && typeof v === 'object') {
      let changed = false
      const next: Record<string, unknown> = {}
      for (const [k, x] of Object.entries(v as Record<string, unknown>)) {
        const y = walk(x)
        if (y !== x) changed = true
        next[k] = y
      }
      return changed ? next : v
    }
    return v
  }
  return walk(value) as T
}
