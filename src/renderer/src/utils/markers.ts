import type { Marker } from '../store/useEditorStore'

/** h:mm:ss or m:ss, as YouTube expects in a description */
export function chapterTime(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`
}

/**
 * Markers as a YouTube chapter list ("0:00 Intro" per line). YouTube needs the first chapter at
 * 0:00, so an "Intro" line is added when no marker sits on the first second.
 */
export function markersToChapters(markers: Marker[], fps: number): string {
  const sorted = [...markers].sort((a, b) => a.frame - b.frame)
  const lines = sorted.map((m) => `${chapterTime(m.frame / fps)} ${m.label.trim() || 'Chapter'}`)
  if (!sorted.length || sorted[0].frame / fps >= 1) lines.unshift('0:00 Intro')
  // Two markers in the same second would give YouTube duplicate timestamps: keep the first
  const seen = new Set<string>()
  return lines.filter((l) => {
    const t = l.split(' ')[0]
    if (seen.has(t)) return false
    seen.add(t)
    return true
  }).join('\n')
}
