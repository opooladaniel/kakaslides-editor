import { FONT_CHOICES, FontChoice, isHexColor } from '../types/slide'

/*
 * Captions for the voiceover track.
 *
 * Times are in seconds of the VOICE FILE (as an .srt made from that file would have them).
 * The timeline maps to voice time with `voiceTime = timelineSec - voiceOffsetSec`.
 */

export interface CaptionWord {
  text: string
  start: number
  end: number
}

export interface CaptionCue {
  id: string
  start: number
  end: number
  text: string
  /** Real word timings (from a word-timed .vtt or transcription). Missing = estimated from the text. */
  words?: CaptionWord[]
}

export type CaptionMode = 'word' | 'karaoke' | 'line'
export type CaptionPosition = 'bottom' | 'center' | 'top'

export interface CaptionStyle {
  enabled: boolean
  mode: CaptionMode
  position: CaptionPosition
  font: FontChoice
  /** 1 = default size */
  size: number
  color: string
  highlight: string
  /** Dark rounded box behind the text */
  box: boolean
  /** Thick dark outline around the letters */
  outline: boolean
  uppercase: boolean
  /** Karaoke mode: words shown at once */
  maxWords: number
}

export const CAPTION_MODES: readonly CaptionMode[] = ['word', 'karaoke', 'line']
export const CAPTION_POSITIONS: readonly CaptionPosition[] = ['bottom', 'center', 'top']

export const DEFAULT_CAPTION_STYLE: CaptionStyle = {
  enabled: true,
  mode: 'karaoke',
  position: 'bottom',
  font: 'gothic',
  size: 1,
  color: '#FFFFFF',
  highlight: '#FFD400',
  box: false,
  outline: true,
  uppercase: false,
  maxWords: 5
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n))

/* ------------------------------------------------------------------ */
/* SRT / VTT                                                            */
/* ------------------------------------------------------------------ */

const TIME_RE = /(?:(\d+):)?(\d{1,2}):(\d{2})(?:[.,](\d{1,3}))?/

function parseTime(s: string): number | null {
  const m = TIME_RE.exec(s.trim())
  if (!m) return null
  const h = m[1] ? Number(m[1]) : 0
  const ms = m[4] ? Number(m[4].padEnd(3, '0')) : 0
  return h * 3600 + Number(m[2]) * 60 + Number(m[3]) + ms / 1000
}

function formatSrtTime(sec: number): string {
  const total = Math.max(0, Math.round(sec * 1000))
  const h = Math.floor(total / 3600000)
  const m = Math.floor((total % 3600000) / 60000)
  const s = Math.floor((total % 60000) / 1000)
  const ms = total % 1000
  const p = (n: number, w = 2) => String(n).padStart(w, '0')
  return `${p(h)}:${p(m)}:${p(s)},${p(ms, 3)}`
}

const decodeEntities = (s: string) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')

let idCounter = 0
const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `cue-${Date.now()}-${idCounter++}`

/**
 * Parses SubRip (.srt) or WebVTT (.vtt). VTT inline word timestamps
 * (`<00:00:01.200><c>word</c>`, as YouTube/Whisper produce) become real word timings.
 */
export function parseSubtitles(input: string): CaptionCue[] {
  const text = input.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const blocks = text.split(/\n{2,}/)
  const cues: CaptionCue[] = []
  for (const block of blocks) {
    const lines = block.split('\n').filter((l) => l.trim() !== '')
    const timeIdx = lines.findIndex((l) => l.includes('-->'))
    if (timeIdx === -1) continue // header, NOTE, STYLE, index-only junk
    const [a, b] = lines[timeIdx].split('-->')
    const start = parseTime(a)
    const end = parseTime(b ?? '')
    if (start === null || end === null) continue
    const raw = lines.slice(timeIdx + 1).join('\n')
    if (!raw.trim()) continue

    // Word timestamps: <00:00:01.200> markers split the text into timed runs
    let words: CaptionWord[] | undefined
    if (/<\d{1,2}:\d{2}(?::\d{2})?[.,]\d{1,3}>/.test(raw)) {
      words = []
      const parts = raw.split(/(<\d{1,2}:\d{2}(?::\d{2})?[.,]\d{1,3}>)/)
      let t = start
      for (const part of parts) {
        const stamp = /^<(.+)>$/.exec(part)
        const ts = stamp ? parseTime(stamp[1]) : null
        if (ts !== null) {
          t = ts
          continue
        }
        const clean = decodeEntities(part.replace(/<[^>]+>/g, ''))
        for (const w of clean.split(/\s+/).filter(Boolean)) words.push({ text: w, start: t, end: t })
      }
      // Each word lasts until the next one starts
      for (let i = 0; i < words.length; i++) words[i].end = i + 1 < words.length ? Math.max(words[i].start, words[i + 1].start) : end
      if (!words.length) words = undefined
    }
    const clean = decodeEntities(raw.replace(/<[^>]+>/g, '')).replace(/[ \t]+/g, ' ').trim()
    if (!clean) continue
    cues.push({ id: newId(), start, end: Math.max(end, start + 0.05), text: clean, ...(words && { words }) })
  }
  // YouTube auto-captions repeat the previous line inside the next cue; collapse exact repeats
  cues.sort((x, y) => x.start - y.start)
  return cues.filter((c, i) => i === 0 || !(c.text === cues[i - 1].text && Math.abs(c.start - cues[i - 1].start) < 0.01))
}

export function serializeSrt(cues: CaptionCue[]): string {
  return cues
    .map((c, i) => `${i + 1}\n${formatSrtTime(c.start)} --> ${formatSrtTime(c.end)}\n${c.text}\n`)
    .join('\n')
}

/* ------------------------------------------------------------------ */
/* Word timing                                                          */
/* ------------------------------------------------------------------ */

const wordCache = new WeakMap<CaptionCue, CaptionWord[]>()

/**
 * Words of a cue with timings. Uses real timings when present; otherwise spreads the cue's
 * duration over its words by length (long words and commas take longer), which is close
 * enough for karaoke-style highlighting of narration.
 */
export function wordsOf(cue: CaptionCue): CaptionWord[] {
  if (cue.words?.length) return cue.words
  const hit = wordCache.get(cue)
  if (hit) return hit
  const tokens = cue.text.split(/\s+/).filter(Boolean)
  const weight = (w: string) => Math.max(2, Array.from(w).length) + (/[,.;:!?…、。！？]$/.test(w) ? 3 : 0)
  const total = tokens.reduce((n, w) => n + weight(w), 0) || 1
  const dur = Math.max(0.01, cue.end - cue.start)
  let t = cue.start
  const out = tokens.map((w) => {
    const d = (dur * weight(w)) / total
    const word = { text: w, start: t, end: t + d }
    t += d
    return word
  })
  wordCache.set(cue, out)
  return out
}

export interface ActiveCaption {
  cue: CaptionCue
  words: CaptionWord[]
  /** Index of the word being spoken (the last one that has started) */
  wordIndex: number
}

/** The cue on screen at voice time `t` (cues must be sorted by start). */
export function captionAt(cues: CaptionCue[], t: number): ActiveCaption | null {
  let lo = 0
  let hi = cues.length - 1
  let found = -1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (cues[mid].start <= t) {
      found = mid
      lo = mid + 1
    } else hi = mid - 1
  }
  // Overlapping cues: walk back to one that still covers t
  for (let i = found; i >= 0 && i > found - 4; i--) {
    const cue = cues[i]
    if (t < cue.end) {
      const words = wordsOf(cue)
      let wordIndex = 0
      for (let w = 0; w < words.length; w++) if (words[w].start <= t) wordIndex = w
      return { cue, words, wordIndex }
    }
  }
  return null
}

/* ------------------------------------------------------------------ */
/* Validation                                                           */
/* ------------------------------------------------------------------ */

export function normalizeCaptions(input: unknown): CaptionCue[] {
  if (!Array.isArray(input)) return []
  const out: CaptionCue[] = []
  const seen = new Set<string>()
  for (const raw of input.slice(0, 20000)) {
    if (!raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    const start = Number(r.start)
    const end = Number(r.end)
    if (!Number.isFinite(start) || !Number.isFinite(end) || typeof r.text !== 'string') continue
    let id = typeof r.id === 'string' && r.id ? r.id : newId()
    if (seen.has(id)) id = newId()
    seen.add(id)
    const cue: CaptionCue = { id, start: Math.max(0, start), end: Math.max(start + 0.05, end), text: r.text.slice(0, 1000) }
    if (Array.isArray(r.words)) {
      const words: CaptionWord[] = []
      for (const w of r.words.slice(0, 500)) {
        const wr = w as Record<string, unknown>
        if (!wr || typeof wr.text !== 'string') continue
        const ws = Number(wr.start)
        const we = Number(wr.end)
        if (!Number.isFinite(ws) || !Number.isFinite(we)) continue
        words.push({ text: wr.text.slice(0, 100), start: ws, end: Math.max(ws, we) })
      }
      if (words.length) cue.words = words
    }
    out.push(cue)
  }
  return out.sort((a, b) => a.start - b.start)
}

export function normalizeCaptionStyle(input: unknown): CaptionStyle {
  const r = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const d = DEFAULT_CAPTION_STYLE
  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : d.enabled,
    mode: CAPTION_MODES.includes(r.mode as CaptionMode) ? (r.mode as CaptionMode) : d.mode,
    position: CAPTION_POSITIONS.includes(r.position as CaptionPosition) ? (r.position as CaptionPosition) : d.position,
    font: FONT_CHOICES.includes(r.font as FontChoice) ? (r.font as FontChoice) : d.font,
    size: typeof r.size === 'number' && Number.isFinite(r.size) ? clamp(r.size, 0.4, 3) : d.size,
    color: isHexColor(r.color) ? r.color : d.color,
    highlight: isHexColor(r.highlight) ? r.highlight : d.highlight,
    box: typeof r.box === 'boolean' ? r.box : d.box,
    outline: typeof r.outline === 'boolean' ? r.outline : d.outline,
    uppercase: typeof r.uppercase === 'boolean' ? r.uppercase : d.uppercase,
    maxWords: typeof r.maxWords === 'number' && Number.isFinite(r.maxWords) ? clamp(Math.round(r.maxWords), 1, 20) : d.maxWords
  }
}

/** Moves every cue (and word) by `dt` seconds, dropping anything pushed before 0. */
export function shiftCaptions(cues: CaptionCue[], dt: number): CaptionCue[] {
  return cues
    .map((c) => ({
      ...c,
      start: c.start + dt,
      end: c.end + dt,
      ...(c.words && { words: c.words.map((w) => ({ ...w, start: w.start + dt, end: w.end + dt })) })
    }))
    .filter((c) => c.end > 0)
    .map((c) => ({ ...c, start: Math.max(0, c.start) }))
}

export function formatCueTime(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = sec - m * 60
  return `${m}:${s.toFixed(2).padStart(5, '0')}`
}

/* ------------------------------------------------------------------ */
/* Transcription → cues                                                 */
/* ------------------------------------------------------------------ */

const CJK = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uff66-\uff9f]/
const SENTENCE_END = /[.!?…。！？]["'”’)]?$/
const CLAUSE_END = /[,;:、，；：—]["'”’)]?$/

/**
 * Groups timed words (from Whisper) into readable caption cues: a new cue starts after a
 * sentence ends, after a pause, or when the line gets too long to read comfortably.
 */
export function wordsToCues(
  words: CaptionWord[],
  opts: { maxChars?: number; maxSec?: number; pauseSec?: number } = {}
): CaptionCue[] {
  const maxChars = opts.maxChars ?? 42
  const maxSec = opts.maxSec ?? 6
  const pauseSec = opts.pauseSec ?? 0.7
  const cues: CaptionCue[] = []
  let cur: CaptionWord[] = []
  let chars = 0

  const join = (ws: CaptionWord[]) =>
    ws.reduce((acc, w, i) => {
      if (i === 0) return w.text
      const tight = CJK.test(acc.slice(-1)) && CJK.test(w.text[0] ?? '')
      return acc + (tight || /^[,.!?;:…、。！？]/.test(w.text) ? '' : ' ') + w.text
    }, '')
  const flush = () => {
    if (!cur.length) return
    cues.push({ id: newId(), start: cur[0].start, end: Math.max(cur[cur.length - 1].end, cur[0].start + 0.2), text: join(cur), words: cur })
    cur = []
    chars = 0
  }

  for (const raw of words) {
    const text = raw.text.trim()
    if (!text) continue
    const w = { text, start: raw.start, end: Math.max(raw.start, raw.end) }
    const prev = cur[cur.length - 1]
    if (prev) {
      const gap = w.start - prev.end
      const tooLong = chars + 1 + text.length > maxChars || w.end - cur[0].start > maxSec
      if (gap > pauseSec || SENTENCE_END.test(prev.text)) flush()
      else if (tooLong) {
        // Prefer breaking after a comma so lines follow the phrasing (no lone "coming." line)
        let k = -1
        for (let i = cur.length - 1; i >= 1; i--) {
          if (CLAUSE_END.test(cur[i].text)) {
            k = i
            break
          }
        }
        if (k >= 1 && k < cur.length - 1) {
          const rest = cur.slice(k + 1)
          cur = cur.slice(0, k + 1)
          flush()
          cur = rest
          chars = join(rest).length
        } else flush()
      }
    }
    cur.push(w)
    chars += (cur.length > 1 ? 1 : 0) + text.length
  }
  flush()
  return cues
}
