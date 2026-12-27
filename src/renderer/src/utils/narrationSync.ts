import { Slide, isVideoSrc } from '../types/slide'
import { CaptionCue, wordsOf } from './captions'
import { getSlideStartFrame } from './timeline'

/*
 * Timing slides to the narration.
 *
 * Captions are in voice-file seconds; everything here works in TIMELINE seconds
 * (voice time + voiceOffsetSec), because that is where slides live.
 *
 * - segmentNarration: the narration split into slide-sized pieces (per line, sentence or pause)
 * - slidesFromSegments: one new slide per piece, cut just before its first word
 * - fitSlidesToNarration: keep the user's slides, move the cuts onto pauses; a slide whose text
 *   is actually spoken starts on those words; quick flash slides keep their length
 */

export type SplitMode = 'line' | 'sentence' | 'pause'

export interface SegmentOptions {
  split: SplitMode
  /** Pause mode: a silence at least this long starts a new slide */
  pauseSec?: number
  /** Slides shorter than this are merged into a neighbour */
  minSec?: number
  /** Sentence and pause modes: break at the next line end once a slide gets this long */
  maxSec?: number
}

export interface NarrationSegment {
  start: number
  end: number
  text: string
}

/** Cut this long before the first word of a slide, so the picture changes as the words begin */
export const LEAD_SEC = 0.12
/** The last slide stays up this long after the last word */
export const TAIL_SEC = 0.6
/** Slides shorter than this are "flashes" and keep their length when fitting */
export const FLASH_SEC = 0.5
/** Shortest a stretched slide may become when fitting */
const MIN_HOLD_SEC = 0.25

export interface TimedWord {
  text: string
  start: number
  end: number
  /** Last word of its caption line */
  cueEnd: boolean
}

const SENTENCE_END = /[.!?。！？…‼⁉]["'”’)\]」』]*$/
const CJK_CLASS = '\\u3040-\\u30ff\\u3400-\\u9fff\\uac00-\\ud7af\\uf900-\\ufaff'
const CJK = new RegExp(`[${CJK_CLASS}]`)

export const isSentenceEnd = (word: string): boolean => SENTENCE_END.test(word.trim())

/** All caption words on the timeline, sorted; words before the timeline start are dropped. */
export function narrationWords(cues: CaptionCue[], offsetSec: number): TimedWord[] {
  const sorted = [...cues].sort((a, b) => a.start - b.start)
  const out: TimedWord[] = []
  for (const cue of sorted) {
    const ws = wordsOf(cue)
    ws.forEach((w, i) => {
      const start = w.start + offsetSec
      const end = Math.max(start, w.end + offsetSec)
      if (end <= 0 || !w.text.trim()) return
      out.push({ text: w.text.trim(), start: Math.max(0, start), end, cueEnd: i === ws.length - 1 })
    })
  }
  return out.sort((a, b) => a.start - b.start)
}

/** Join words or lines, without spaces between CJK characters */
function joinText(a: string, b: string): string {
  if (!a) return b
  if (!b) return a
  return CJK.test(a[a.length - 1]) && CJK.test(b[0]) ? a + b : `${a} ${b}`
}

/** Where to cut between a piece that ends at `prevEnd` and one whose words start at `start` */
function cutBefore(prevEnd: number, start: number): number {
  return Math.min(start, Math.max(prevEnd, start - LEAD_SEC))
}

/** The narration split into slide-sized pieces. */
export function segmentNarration(cues: CaptionCue[], offsetSec: number, opts: SegmentOptions): NarrationSegment[] {
  const words = narrationWords(cues, offsetSec)
  const pauseSec = opts.pauseSec ?? 0.6
  const maxSec = opts.maxSec ?? 12
  const groups: TimedWord[][] = []
  let cur: TimedWord[] = []
  for (let i = 0; i < words.length; i++) {
    const w = words[i]
    cur.push(w)
    const next = words[i + 1]
    if (!next) break
    const gap = next.start - w.end
    const long = w.end - cur[0].start >= maxSec
    let cut: boolean
    if (opts.split === 'line') cut = w.cueEnd
    // Whisper sometimes drops punctuation, so a line end followed by a real pause also counts
    else if (opts.split === 'sentence') cut = isSentenceEnd(w.text) || (w.cueEnd && (gap >= 1 || long))
    else cut = gap >= pauseSec || (long && (w.cueEnd || isSentenceEnd(w.text)))
    if (cut) {
      groups.push(cur)
      cur = []
    }
  }
  if (cur.length) groups.push(cur)
  const segs = groups.map((g) => ({
    start: g[0].start,
    end: g[g.length - 1].end,
    text: g.reduce((s, w) => joinText(s, w.text), '')
  }))
  return mergeShort(segs, opts.minSec ?? 1)
}

/** Merge pieces whose slide would be shorter than `minSec` into the neighbour they are closest to. */
function mergeShort(input: NarrationSegment[], minSec: number): NarrationSegment[] {
  const s = input.slice()
  const slot = (i: number) => (i + 1 < s.length ? s[i + 1].start : s[i].end + TAIL_SEC) - s[i].start
  const merge = (a: NarrationSegment, b: NarrationSegment): NarrationSegment => ({
    start: a.start,
    end: Math.max(a.end, b.end),
    text: joinText(a.text, b.text)
  })
  let i = 0
  while (s.length > 1 && i < s.length) {
    if (slot(i) >= minSec) {
      i++
      continue
    }
    const gapPrev = i > 0 ? s[i].start - s[i - 1].end : Infinity
    const gapNext = i + 1 < s.length ? s[i + 1].start - s[i].end : Infinity
    if (gapNext <= gapPrev) s.splice(i, 2, merge(s[i], s[i + 1]))
    else {
      s.splice(i - 1, 2, merge(s[i - 1], s[i]))
      i--
    }
  }
  return s
}

/* ------------------------------------------------------------------ */
/* New slides                                                          */
/* ------------------------------------------------------------------ */

/** The small lines and panel text of a slide (its words besides `text`); shared with utils/looks.ts */
export const TEXT_FIELDS = [
  'subtext',
  'topText',
  'aboveText',
  'belowText',
  'footerText',
  'sideLeftText',
  'sideRightText',
  'panels'
] as const

/** A slide's look without its words, for stamping onto new slides */
export function lookOf(base: Slide | undefined): Omit<Slide, 'id' | 'durationFrames' | 'text'> {
  if (!base) return { preset: 'black', animation: 'fade', animationFrames: 8 }
  const look: Partial<Slide> & Pick<Slide, 'preset'> = { ...base }
  delete look.id
  delete look.durationFrames
  delete look.text
  for (const k of TEXT_FIELDS) delete look[k]
  // Being the YouTube thumbnail is what a slide is, not how it looks: copies of it belong in the video
  delete look.thumbnail
  // A sound on every line of narration gets old fast; split layouts need panel text we don't have
  look.sfx = 'none'
  if (look.layout && look.layout !== 'single' && look.layout !== 'paragraph') look.layout = 'single'
  return look
}

export interface MakeSlidesOptions {
  fps: number
  /** Put the spoken words on the slides (otherwise the slides are blank and captions carry the words) */
  showText: boolean
  /** Timeline second where the first new slide starts (pieces heard before it are folded into it) */
  startSec?: number
}

/** One slide per piece of narration, each lasting until the next piece begins. */
export function slidesFromSegments(segs: NarrationSegment[], base: Slide | undefined, opts: MakeSlidesOptions): Slide[] {
  const start = Math.max(0, opts.startSec ?? 0)
  const kept = segs.filter((s) => s.end > start + 0.05)
  if (!kept.length) return []
  const bounds = [start]
  for (let k = 1; k < kept.length; k++) bounds.push(Math.max(start, cutBefore(kept[k - 1].end, kept[k].start)))
  bounds.push(Math.max(start, kept[kept.length - 1].end) + TAIL_SEC)
  const frames = bounds.map((b) => Math.round(b * opts.fps))
  for (let k = 1; k < frames.length; k++) frames[k] = Math.max(frames[k], frames[k - 1] + 1)
  const look = lookOf(base)
  const video = isVideoSrc(look.bgImageSrc)
  return kept.map((seg, k) => {
    const slide: Slide = {
      ...look,
      id: crypto.randomUUID(),
      durationFrames: frames[k + 1] - frames[k],
      text: opts.showText ? seg.text : ''
    }
    // One background clip keeps playing underneath instead of restarting on every slide
    if (video) slide.bgVideoStart = Math.max(0, (look.bgVideoStart ?? 0) + (frames[k] - frames[0]) / opts.fps)
    return slide
  })
}

/* ------------------------------------------------------------------ */
/* Fitting existing slides                                             */
/* ------------------------------------------------------------------ */

interface Tok {
  t: string
  start: number
}

const TOKEN_RE = new RegExp(`([${CJK_CLASS}])|((?:(?![${CJK_CLASS}])[\\p{L}\\p{N}])+)`, 'gu')

/** Lower-case words (and single CJK characters) for matching slide text against the narration */
export function tokenize(text: string): string[] {
  const clean = text.normalize('NFKC').toLowerCase().replace(/['’]/g, '')
  return Array.from(clean.matchAll(TOKEN_RE), (m) => m[0])
}

function narrationTokens(words: TimedWord[]): Tok[] {
  const out: Tok[] = []
  for (const w of words) {
    const toks = tokenize(w.text)
    toks.forEach((t, j) => out.push({ t, start: w.start + ((w.end - w.start) * j) / toks.length }))
  }
  return out
}

/** Same word, allowing small endings ("tremble" / "trembles") */
function same(a: string, b: string): boolean {
  if (a === b) return true
  if (a.length < 4 || b.length < 4 || Math.abs(a.length - b.length) > 2) return false
  return a.startsWith(b) || b.startsWith(a)
}

const MATCH_WINDOW = 6000

/** Where the first words of `query` are spoken, at or after token `from`. */
function findSpoken(query: string[], toks: Tok[], from: number): { pos: number; start: number } | null {
  const q = query.slice(0, 6)
  const n = q.length
  if (n === 0) return null
  if (n === 1 && (q[0].length < 4 || CJK.test(q[0]))) return null // one short word is too ambiguous
  const need = n === 1 ? 1 : Math.max(2, Math.ceil(n * 0.6))
  let best: { pos: number; start: number; score: number } | null = null
  const stop = Math.min(toks.length, from + MATCH_WINDOW)
  for (let p = from; p < stop; p++) {
    // Only start where one of the first two words is spoken
    if (!same(toks[p].t, q[0]) && !(n > 1 && same(toks[p].t, q[1]))) continue
    let qi = same(toks[p].t, q[0]) ? 1 : 2
    let score = 1
    for (let j = p + 1; j < Math.min(stop, p + n + 3) && qi < n; j++) {
      for (let k = qi; k < Math.min(n, qi + 2); k++) {
        if (same(toks[j].t, q[k])) {
          score++
          qi = k + 1
          break
        }
      }
    }
    if (score === n) return { pos: p, start: toks[p].start }
    if (score >= need && (!best || score > best.score)) best = { pos: p, start: toks[p].start, score }
  }
  return best
}

/** Words on a slide used to find it in the narration */
function slideWords(s: Slide): string {
  return [s.text, ...(s.panels ?? []).map((p) => p.text)].filter(Boolean).join(' ')
}

interface Unit {
  /** Absolute slide indices in this unit, in order */
  indices: number[]
  /** The slide that stretches; the others are flashes that keep their length */
  stretch: number
  /** Frames of flashes before / after the stretching slide */
  fixedBefore: number
  fixedAfter: number
  /** Relative weight when sharing out time */
  weight: number
}

export interface FitOptions {
  fps: number
  /** Leave the slides before this one alone; this slide keeps its start */
  fromIndex?: number
  /** Start slides whose text is spoken on those words (default on) */
  matchText?: boolean
}

export interface FitResult {
  slides: Slide[]
  /** Slides placed on their spoken words */
  matched: number
  /** Cuts moved onto a pause or sentence end */
  snapped: number
  /** Cuts that were free to move */
  cuts: number
  changed: number
  endSec: number
}

/**
 * Retime slides from `fromIndex` so they span the narration: matched slides start on their words,
 * every other cut moves to the nearest pause (keeping roughly the old proportions), flash slides keep
 * their length, and the last slide ends just after the last word.
 */
export function fitSlidesToNarration(slides: Slide[], cues: CaptionCue[], offsetSec: number, opts: FitOptions): FitResult | null {
  const fps = opts.fps
  const from = Math.max(0, Math.min(slides.length - 1, opts.fromIndex ?? 0))
  if (!slides.length) return null
  const startF = getSlideStartFrame(slides, from)
  const A = startF / fps
  const words = narrationWords(cues, offsetSec).filter((w) => w.end > A + 0.05)
  if (!words.length) return null

  /* ---- units: each stretching slide with the flashes just before it ---- */
  const flashF = FLASH_SEC * fps
  const range: number[] = []
  for (let i = from; i < slides.length; i++) range.push(i)
  const anyLong = range.some((i) => slides[i].durationFrames >= flashF)
  const units: Unit[] = []
  let pending: number[] = []
  for (const i of range) {
    const d = Math.max(1, slides[i].durationFrames)
    if (anyLong && d < flashF) {
      pending.push(i)
      continue
    }
    const fixedBefore = pending.reduce((n, j) => n + Math.max(1, slides[j].durationFrames), 0)
    units.push({ indices: [...pending, i], stretch: i, fixedBefore, fixedAfter: 0, weight: d })
    pending = []
  }
  if (pending.length) {
    const last = units[units.length - 1]
    last.indices.push(...pending)
    last.fixedAfter = pending.reduce((n, j) => n + Math.max(1, slides[j].durationFrames), 0)
  }
  const U = units.length
  const minLen = units.map((u) => (u.fixedBefore + u.fixedAfter) / fps + Math.max(MIN_HOLD_SEC, 1 / fps))
  const suffixMin: number[] = new Array(U + 1).fill(0)
  for (let u = U - 1; u >= 0; u--) suffixMin[u] = suffixMin[u + 1] + minLen[u]
  const E = Math.max(words[words.length - 1].end + TAIL_SEC, A + suffixMin[0])

  /* ---- anchors: slides whose words are spoken ---- */
  const fixed = new Map<number, number>([[0, A]])
  let matched = 0
  if (opts.matchText !== false) {
    const toks = narrationTokens(words)
    let cursor = 0
    let lastU = 0
    let lastT = A
    for (let u = 1; u < U; u++) {
      let offsetF = 0
      for (const i of units[u].indices) {
        const q = tokenize(slideWords(slides[i]))
        const hit = q.length ? findSpoken(q, toks, cursor) : null
        if (hit) {
          const t = hit.start - LEAD_SEC - offsetF / fps
          let between = 0
          for (let k = lastU; k < u; k++) between += minLen[k]
          if (t >= lastT + between - 1e-6 && t <= E - suffixMin[u] + 1e-6) {
            fixed.set(u, t)
            matched++
            cursor = hit.pos + 1
            lastU = u
            lastT = t
            break
          }
        }
        offsetF += i === units[u].stretch ? 0 : Math.max(1, slides[i].durationFrames)
        if (i === units[u].stretch) break // only the flashes before it shift the start
      }
    }
  }
  fixed.set(U, E)

  /* ---- places a cut may snap to ---- */
  type Cand = { t: number; pen: number }
  const cands: Cand[] = [{ t: cutBefore(A, words[0].start), pen: 0 }]
  for (let i = 0; i + 1 < words.length; i++) {
    const w = words[i]
    const gap = words[i + 1].start - w.end
    const pen = isSentenceEnd(w.text) ? 0 : w.cueEnd ? 0.35 : gap >= 0.3 ? 0.6 : -1
    if (pen >= 0) cands.push({ t: cutBefore(w.end, words[i + 1].start), pen })
  }

  /* ---- share out time between fixed points and snap ---- */
  const starts: number[] = new Array(U + 1)
  starts[0] = A
  starts[U] = E
  let snapped = 0
  let cuts = 0
  const keys = [...fixed.keys()].sort((a, b) => a - b)
  for (let f = 0; f + 1 < keys.length; f++) {
    const ua = keys[f]
    const ub = keys[f + 1]
    const ta = fixed.get(ua)!
    const tb = fixed.get(ub)!
    starts[ua] = ta
    if (ub - ua < 2) continue
    let mins = 0
    let weight = 0
    for (let u = ua; u < ub; u++) {
      mins += minLen[u]
      weight += units[u].weight
    }
    const extra = Math.max(0, tb - ta - mins)
    const desired: number[] = []
    let t = ta
    for (let u = ua; u < ub - 1; u++) {
      t += minLen[u] + (extra * units[u].weight) / weight
      desired.push(t)
    }
    const rawPen = Math.min(4, Math.max(0.8, (0.4 * (tb - ta)) / (ub - ua)))
    const chosen = snapCuts(
      desired,
      minLen.slice(ua, ub),
      ta,
      tb,
      cands.filter((c) => c.t > ta && c.t < tb),
      rawPen
    )
    chosen.forEach((c, k) => {
      starts[ua + 1 + k] = c.t
      cuts++
      if (c.snapped) snapped++
    })
  }

  /* ---- back to frames ---- */
  const out = slides.slice()
  const uf: number[] = starts.map((s) => Math.round(s * fps))
  uf[0] = startF
  for (let u = 1; u <= U; u++) {
    const need = units[u - 1].fixedBefore + units[u - 1].fixedAfter + 1
    uf[u] = Math.max(uf[u], uf[u - 1] + need)
  }
  let changed = 0
  for (let u = 0; u < U; u++) {
    const unit = units[u]
    const stretchF = uf[u + 1] - uf[u] - unit.fixedBefore - unit.fixedAfter
    const i = unit.stretch
    if (out[i].durationFrames !== stretchF) {
      out[i] = { ...out[i], durationFrames: stretchF }
      changed++
    }
  }
  return { slides: out, matched, snapped, cuts, changed, endSec: uf[U] / fps }
}

/**
 * Pick one cut per entry of `desired` (strictly in order, each at least the previous unit's minimum
 * length after the one before), from the candidate pauses or the desired time itself, minimising
 * distance from the desired times plus a penalty for weak pauses and for not snapping at all.
 */
function snapCuts(
  desired: number[],
  minLens: number[],
  ta: number,
  tb: number,
  cands: { t: number; pen: number }[],
  rawPen: number
): { t: number; snapped: boolean }[] {
  const pool = [...cands.map((c) => ({ t: c.t, pen: c.pen, snapped: true })), ...desired.map((t) => ({ t, pen: rawPen, snapped: false }))]
  pool.sort((a, b) => a.t - b.t || a.pen - b.pen)
  const m = pool.length
  const K = desired.length
  const EPS = 1e-6
  let prev = new Float64Array(m).fill(Infinity)
  const back: Int32Array[] = []
  for (let k = 0; k < K; k++) {
    const cur = new Float64Array(m).fill(Infinity)
    const bk = new Int32Array(m).fill(-1)
    const gap = minLens[k]
    let p = 0
    let bestCost = Infinity
    let bestIdx = -1
    for (let q = 0; q < m; q++) {
      const tq = pool[q].t
      let base: number
      let from: number
      if (k === 0) {
        if (tq - ta < gap - EPS) continue
        base = 0
        from = -1
      } else {
        while (p < m && pool[p].t <= tq - gap + EPS) {
          if (prev[p] < bestCost) {
            bestCost = prev[p]
            bestIdx = p
          }
          p++
        }
        if (bestIdx < 0) continue
        base = bestCost
        from = bestIdx
      }
      cur[q] = base + Math.abs(tq - desired[k]) + pool[q].pen
      bk[q] = from
    }
    back.push(bk)
    prev = cur
  }
  const lastGap = minLens[K]
  let end = -1
  for (let q = 0; q < m; q++) {
    if (tb - pool[q].t < lastGap - EPS) continue
    if (end < 0 || prev[q] < prev[end]) end = q
  }
  if (end < 0 || !Number.isFinite(prev[end])) return desired.map((t) => ({ t, snapped: false }))
  const out: { t: number; snapped: boolean }[] = new Array(K)
  for (let k = K - 1, q = end; k >= 0; k--) {
    out[k] = { t: pool[q].t, snapped: pool[q].snapped }
    q = back[k][q]
  }
  return out
}
