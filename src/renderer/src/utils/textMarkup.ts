/*
 * Highlighted words: wrap words in *stars* in a slide's text to draw them in the highlight colour.
 * "The MC *finally* snaps" → clean "The MC finally snaps", with "finally" flagged.
 * A lone * (no closing star on the same line) is left as typed.
 */

export interface Highlighted {
  /** Text without the marker stars */
  clean: string
  /** One flag per code point of `clean` */
  flags: boolean[]
  /** True if anything is highlighted */
  any: boolean
}

const MARK = /\*([^*\n]+)\*/g

export function parseHighlights(text: string): Highlighted {
  let clean = ''
  const flags: boolean[] = []
  let last = 0
  let any = false
  const push = (s: string, on: boolean) => {
    clean += s
    for (const _ of s) flags.push(on)
  }
  for (const m of text.matchAll(MARK)) {
    push(text.slice(last, m.index), false)
    push(m[1], true)
    any = true
    last = (m.index ?? 0) + m[0].length
  }
  push(text.slice(last), false)
  return { clean, flags, any }
}

/** Text with the highlight stars removed (for labels and measuring) */
export const stripHighlights = (text: string): string => (text.includes('*') ? parseHighlights(text).clean : text)

/**
 * Flags for the characters of a laid-out text, in drawing order. The layout drops some spaces and
 * line breaks when it wraps, so walk the source and match each drawn character to the next equal one.
 */
export function flagsForDrawnChars(drawn: string[], h: Highlighted): boolean[] {
  const src = Array.from(h.clean)
  const out: boolean[] = []
  let p = 0
  for (const ch of drawn) {
    while (p < src.length && src[p] !== ch) p++
    out.push(p < src.length ? h.flags[p] : false)
    p++
  }
  return out
}
