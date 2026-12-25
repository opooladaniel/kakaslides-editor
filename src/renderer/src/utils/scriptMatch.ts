import { CaptionCue, CaptionWord, wordsOf } from './captions'

/*
 * Fix captions from a script.
 *
 * Speech recognition gets the timing right but misspells names ("Chin Row Wen" for "Qin Rowen").
 * When the narration was read from a script, the script has the right words. This lines the two
 * up word by word and puts the script's spelling and punctuation onto the captions' timings.
 *
 * Rules that keep it safe:
 *   - what was heard is never thrown away: speech that isn't in the script stays as transcribed
 *   - script passages that were never spoken are not added
 *   - if the two don't look like the same text, nothing is changed
 */

export interface ScriptMatchResult {
  cues: CaptionCue[]
  /** Captions whose text changed */
  changedCues: number
  /** Captions with at least one respelled word (the other changed ones only get capitals and punctuation) */
  respelledCues: number
  /** Words whose spelling changed (punctuation and capitals alone don't count) */
  changedWords: number
  /** A few before → after examples, biggest differences first */
  examples: { from: string; to: string }[]
  /** Share of the spoken words found in the script, 0..1 */
  coverage: number
  /** Why nothing was changed (cues is then the input) */
  problem?: string
}

const norm = (w: string): string =>
  w
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/[^\p{L}\p{N}']+/gu, '')
    .replace(/^'+|'+$/g, '')

/** Small edit distance, capped: returns `cap + 1` as soon as it is exceeded */
function editDistance(a: string, b: string, cap: number): number {
  if (Math.abs(a.length - b.length) > cap) return cap + 1
  let prev = new Array<number>(b.length + 1)
  let cur = new Array<number>(b.length + 1)
  for (let j = 0; j <= b.length; j++) prev[j] = j
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i
    let best = cur[0]
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1))
      if (cur[j] < best) best = cur[j]
    }
    if (best > cap) return cap + 1
    ;[prev, cur] = [cur, prev]
  }
  return prev[b.length]
}

/** Close enough to be the same word heard slightly differently ("villains" / "villain's") */
function similar(a: string, b: string): boolean {
  if (!a || !b || a[0] !== b[0]) return false
  const cap = Math.max(1, Math.floor(Math.max(a.length, b.length) / 4))
  return editDistance(a, b, cap) <= cap
}

interface Tok {
  text: string
  key: string
}

/** Script words in reading order. Punctuation-only tokens ("—", "***") join the word before them. */
export function scriptWords(script: string): Tok[] {
  const out: Tok[] = []
  const cleaned = script
    .replace(/^\s{0,3}#{1,6}\s+/gm, '') // markdown headings
    .replace(/[*_`]{1,3}(\S(?:.*?\S)?)[*_`]{1,3}/g, '$1') // *emphasis*
  for (const raw of cleaned.split(/\s+/)) {
    if (!raw) continue
    const key = norm(raw)
    if (!key) {
      if (out.length && /^[—–\-…,.;:!?]+$/.test(raw)) out[out.length - 1].text += raw === '—' || raw === '–' ? ` ${raw}` : raw
      continue
    }
    out.push({ text: raw, key })
  }
  return out
}

type Op = 0 | 1 | 2 // 0 = pair (match or substitution), 1 = spoken word only, 2 = script word only

/**
 * Global alignment of two word lists inside a band around the diagonal (so a 3-hour audiobook
 * doesn't need a 30,000 × 30,000 table). Returns the ops from the start.
 */
function align(a: string[], b: string[]): Op[] | null {
  const n = a.length
  const m = b.length
  const MAX_CELLS = 60_000_000
  const want = Math.max(250, Math.abs(n - m) + Math.round(0.12 * Math.max(n, m)))
  const half = Math.min(want, Math.max(50, Math.floor(MAX_CELLS / (n + 1) / 2)))
  if (half < Math.abs(n - m) + 20) return null // too different in length to line up within budget
  const width = half * 2 + 1
  const lo = (i: number) => Math.round((i * m) / Math.max(1, n)) - half
  const NEG = -1e9
  const back = new Uint8Array((n + 1) * width)
  let prev = new Float64Array(width).fill(NEG)
  let cur = new Float64Array(width).fill(NEG)
  // row 0
  {
    const l = lo(0)
    for (let j = Math.max(0, l); j <= Math.min(m, l + width - 1); j++) {
      prev[j - l] = -2 * j
      back[j - l] = 2
    }
  }
  for (let i = 1; i <= n; i++) {
    const l = lo(i)
    const pl = lo(i - 1)
    cur.fill(NEG)
    const ai = a[i - 1]
    for (let j = Math.max(0, l); j <= Math.min(m, l + width - 1); j++) {
      let best = NEG
      let op: Op = 1
      // spoken word only (from the row above, same column)
      const up = j - pl
      if (up >= 0 && up < width && prev[up] > NEG) {
        best = prev[up] - 2
        op = 1
      }
      if (j > 0) {
        // pair
        const d = j - 1 - pl
        if (d >= 0 && d < width && prev[d] > NEG) {
          const bj = b[j - 1]
          const s = prev[d] + (ai === bj ? 3 : similar(ai, bj) ? 1 : -1)
          if (s > best) {
            best = s
            op = 0
          }
        }
        // script word only (from the left, same row)
        const left = j - 1 - l
        if (left >= 0 && cur[left] > NEG) {
          const s = cur[left] - 2
          if (s > best) {
            best = s
            op = 2
          }
        }
      }
      cur[j - l] = best
      back[i * width + (j - l)] = op
    }
    ;[prev, cur] = [cur, prev]
  }
  // Walk back from (n, m)
  const ops: Op[] = []
  let i = n
  let j = m
  while (i > 0 || j > 0) {
    const col = j - lo(i)
    if (col < 0 || col >= width) return null
    const op = (i === 0 ? 2 : back[i * width + col]) as Op
    ops.push(op)
    if (op === 0) {
      i--
      j--
    } else if (op === 1) i--
    else j--
    if (i < 0 || j < 0) return null
  }
  return ops.reverse()
}

interface Spoken extends CaptionWord {
  cue: number
  key: string
}

/**
 * Puts the script's words onto the captions' timings. `cues` are not modified; the result has new
 * cue objects (same ids and line breaks) with word timings.
 */
export function matchCaptionsToScript(cues: CaptionCue[], script: string): ScriptMatchResult {
  const none = (problem: string, coverage = 0): ScriptMatchResult => ({ cues, changedCues: 0, respelledCues: 0, changedWords: 0, examples: [], coverage, problem })
  const spoken: Spoken[] = []
  cues.forEach((c, ci) => {
    for (const w of wordsOf(c)) {
      const key = norm(w.text)
      if (key) spoken.push({ ...w, cue: ci, key })
      else if (spoken.length && spoken[spoken.length - 1].cue === ci) spoken[spoken.length - 1].text += w.text
    }
  })
  const words = scriptWords(script)
  if (!spoken.length) return none('There are no captions to fix yet. Transcribe the voiceover or import its .srt first.')
  if (words.length < 3) return none('Paste the script the voice reads (at least a sentence).')

  const ops = align(
    spoken.map((s) => s.key),
    words.map((w) => w.key)
  )
  if (!ops) return none('The script and the captions are too different in length to line up. Paste only the part of the script that this voiceover reads.')

  // Blocks: runs of exact matches are kept word for word; everything between two exact matches is
  // one block of "what was heard" vs "what the script says".
  interface Out extends CaptionWord {
    cue: number
  }
  const out: Out[] = []
  const examples: { from: string; to: string; weight: number }[] = []
  const respelled = new Set<number>()
  let changedWords = 0
  let exact = 0
  let si = 0
  let wi = 0
  let k = 0
  const flushBlock = (heard: Spoken[], said: Tok[], anchored: boolean) => {
    if (!heard.length && !said.length) return
    // Heard but not in the script: keep it as transcribed
    if (!said.length) {
      out.push(...heard)
      return
    }
    // In the script but never spoken: a missed small word is added, a passage is not
    if (!heard.length) {
      if (said.length > 3 || !out.length) return
      const prev = out[out.length - 1]
      const dur = prev.end - prev.start
      const start = prev.end - dur * 0.4
      prev.end = start
      const each = (dur * 0.4) / said.length
      said.forEach((w, i) => out.push({ text: w.text, start: start + i * each, end: start + (i + 1) * each, cue: prev.cue }))
      changedWords += said.length
      return
    }
    // Too lopsided to be the same words (a spoken aside against a skipped paragraph): keep what was heard
    if (said.length > heard.length * 3 + 3 || heard.length > said.length * 3 + 3) {
      out.push(...heard)
      return
    }
    // Different words altogether (an ad-libbed intro against a chapter heading) are not a mishearing:
    // a mishearing still sounds like the script ("Chin Row Wen" / "Qin Rowen")
    const heardKey = heard.map((h) => h.key).join('')
    const saidKey = said.map((w) => w.key).join('')
    const longest = Math.max(heardKey.length, saidKey.length)
    const allowed = Math.max(2, Math.floor(longest * 0.6))
    if (!anchored && editDistance(heardKey, saidKey, allowed) > allowed) {
      out.push(...heard)
      return
    }
    // Same stretch of time, the script's words: share the time by word length
    const t0 = heard[0].start
    const t1 = Math.max(heard[heard.length - 1].end, t0 + 0.01)
    const weights = said.map((w) => Math.max(2, w.key.length))
    const total = weights.reduce((x, y) => x + y, 0)
    let t = t0
    said.forEach((w, i) => {
      const d = ((t1 - t0) * weights[i]) / total
      // The caption line of the heard word at the same position along the block
      const h = heard[Math.min(heard.length - 1, Math.floor((i * heard.length) / said.length))]
      out.push({ text: w.text, start: t, end: t + d, cue: h.cue })
      t += d
    })
    const from = heard.map((h) => h.text).join(' ')
    const to = said.map((w) => w.text).join(' ')
    if (heard.map((h) => h.key).join(' ') !== said.map((w) => w.key).join(' ')) {
      changedWords += said.length
      for (const h of heard) respelled.add(h.cue)
      examples.push({ from, to, weight: Math.abs(from.length - to.length) + editDistance(norm(from), norm(to), 40) })
    }
  }
  // Segments: runs of words both sides agree on, and the blocks between them
  type Seg = { exact: true; heard: Spoken[]; said: Tok[] } | { exact: false; heard: Spoken[]; said: Tok[] }
  let segs: Seg[] = []
  const last = (isExact: boolean): Seg => {
    const l = segs[segs.length - 1]
    if (l && l.exact === isExact) return l
    const seg: Seg = { exact: isExact, heard: [], said: [] }
    segs.push(seg)
    return seg
  }
  while (k < ops.length) {
    const op = ops[k++]
    if (op === 0) {
      const s = spoken[si++]
      const w = words[wi++]
      const seg = last(s.key === w.key)
      seg.heard.push(s)
      seg.said.push(w)
    } else if (op === 1) last(false).heard.push(spoken[si++])
    else last(false).said.push(words[wi++])
  }
  // One short word that happens to agree in the middle of a disagreement ("the", "a") is a
  // coincidence, not an anchor: fold it into the blocks around it
  const merged: Seg[] = []
  segs.forEach((seg, i) => {
    const lonely = seg.exact && seg.heard.length === 1 && seg.heard[0].key.length <= 3 && (i === 0 || i === segs.length - 1 ? segs.length > 1 : true)
    const prev = merged[merged.length - 1]
    if ((lonely || !seg.exact) && prev && !prev.exact) {
      prev.heard.push(...seg.heard)
      prev.said.push(...seg.said)
    } else merged.push(lonely ? { exact: false, heard: [...seg.heard], said: [...seg.said] } : seg)
  })
  segs = merged
  segs.forEach((seg, i) => {
    if (seg.exact) {
      exact += seg.heard.length
      seg.heard.forEach((s, n) => out.push({ text: seg.said[n].text, start: s.start, end: s.end, cue: s.cue }))
      return
    }
    // Agreement on both sides of a small block means the voice was reading this part of the script:
    // what is in between is the script's words, however oddly they were heard
    const before = segs[i - 1]
    const after = segs[i + 1]
    const anchored =
      !!before && !!after && before.heard.length >= 2 && after.heard.length >= 2 && seg.heard.length <= 6 && seg.said.length <= 6 && Math.abs(seg.heard.length - seg.said.length) <= 2
    flushBlock(seg.heard, seg.said, anchored)
  })

  const coverage = exact / spoken.length
  if (coverage < 0.5)
    return none(
      `This doesn't look like the script for this voiceover: only ${Math.round(coverage * 100)}% of the spoken words are in it. Nothing was changed.`,
      coverage
    )

  // Back into the original caption lines
  const byCue = new Map<number, Out[]>()
  for (const w of out) {
    const list = byCue.get(w.cue)
    if (list) list.push(w)
    else byCue.set(w.cue, [w])
  }
  let changedCues = 0
  const result: CaptionCue[] = []
  cues.forEach((c, ci) => {
    const ws = byCue.get(ci)
    if (!ws?.length) {
      // Every word of this line moved to its neighbours (rare): keep the line as it was
      result.push(c)
      return
    }
    const text = ws.map((w) => w.text).join(' ')
    if (text !== c.text) changedCues++
    result.push({ ...c, text, words: ws.map(({ text: t, start, end }) => ({ text: t, start, end })) })
  })
  examples.sort((x, y) => y.weight - x.weight)
  const seen = new Set<string>()
  return {
    cues: result,
    changedCues,
    respelledCues: respelled.size,
    changedWords,
    examples: examples
      .filter((e) => {
        const key = `${e.from}→${e.to}`.toLowerCase()
        if (seen.has(key)) return false
        seen.add(key)
        return true
      })
      .slice(0, 8)
      .map(({ from, to }) => ({ from, to })),
    coverage
  }
}
