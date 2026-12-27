import { Slide } from '../types/slide'
import { lookOf } from './narrationSync'

/*
 * Chapter cards from a list: paste chapter titles (one per line, or a CSV from a spreadsheet)
 * and get one card per chapter.
 */

export interface ChapterEntry {
  /** "12", "12.5", "IV"; undefined for a prologue, an epilogue or a bare title */
  number?: string
  /** Empty when the line is only a number ("Chapter 12") */
  title: string
}

/** Splits one CSV / TSV line into cells ("a","b, with comma",c) */
function splitCells(line: string): string[] {
  const sep = line.includes('\t') ? '\t' : ','
  const cells: string[] = []
  let cur = ''
  let quoted = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"'
        i++
      } else if (ch === '"') quoted = false
      else cur += ch
    } else if (ch === '"' && cur.trim() === '') quoted = true
    else if (ch === sep) {
      cells.push(cur.trim())
      cur = ''
    } else cur += ch
  }
  cells.push(cur.trim())
  return cells
}

/** The words a chapter heading starts with, as people shorten them */
const HEAD = String.raw`chapter|chap\.?|ch\.?|episode|ep\.?|part`
// "Chapter 12: Title", "Ch. 12 - Title", "Episode 3 Title", "Part IV — Title", "Vol. 2 Title"
const HEAD_WORD = new RegExp(String.raw`^(${HEAD}|volume|vol\.?|book|arc)(\s*)`, 'i')
// What follows the heading word. Roman numerals are capitals only and end at a non-letter, so a title that
// merely starts like a heading ("Child of Light", "Part Mix Tape") is left alone.
const NUM_AFTER_WORD = /^(\d+(?:\.\d+)?|[IVXLCDM]+(?![A-Za-z]))\s*(?:[:：.\-–—|)]+\s*|\s+|$)(.*)$/

function wordFirst(line: string): { number: string; title: string } | null {
  const head = HEAD_WORD.exec(line)
  if (!head) return null
  const m = NUM_AFTER_WORD.exec(line.slice(head[0].length))
  if (!m) return null
  // "Ch12" is fine, "ChIV" is not: a roman numeral needs a space or the abbreviation's dot before it
  if (!/^\d/.test(m[1]) && !head[2] && !head[1].endsWith('.')) return null
  return { number: m[1], title: m[2].trim() }
}
// "12. Title", "12) Title", "12 - Title", "12: Title", "#12 Title"
const NUM_FIRST = /^#?(\d+(?:\.\d+)?)\s*(?:[.)\]:：\-–—|]+\s*|\s{2,})(.*)$/
// "第12章 タイトル", "第十二話"
const CJK = /^第\s*([0-9０-９一二三四五六七八九十百千零〇两兩]+)\s*[章話话回节節卷巻]\s*[:：、\-–—]?\s*(.*)$/

/** Reads a pasted list. Lines that are empty, or a spreadsheet header row, are skipped. */
export function parseChapterList(text: string): ChapterEntry[] {
  const lines = text
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)
  // A spreadsheet export: every line has the same separator and at least two cells
  const tabbed = lines.length > 0 && lines.every((l) => l.includes('\t'))
  // ...or commas, where every first cell is a chapter number (or the header's "Chapter" / "No.")
  const numberCell = new RegExp(String.raw`^(?:#|no\.?|number|${HEAD})?\s*#?(?:\d+(?:\.\d+)?)?\.?$`, 'i')
  const csv =
    !tabbed &&
    lines.length > 1 &&
    lines.every((l) => {
      const cells = splitCells(l)
      return cells.length >= 2 && cells[0] !== '' && numberCell.test(cells[0])
    })
  const out: ChapterEntry[] = []
  lines.forEach((raw, i) => {
    let line = raw
    if (tabbed || csv) {
      const cells = splitCells(raw).filter((c, idx) => c || idx < 2)
      // Header row: "Chapter,Title" / "No.\tName"
      if (i === 0 && cells.length >= 2 && !/\d/.test(cells[0]) && new RegExp(String.raw`^(#|no\.?|number|${HEAD})$`, 'i').test(cells[0])) return
      const [first, ...rest] = cells
      const title = rest.join(tabbed ? ' ' : ', ').trim()
      const m = new RegExp(String.raw`^(?:${HEAD})?\s*#?(\d+(?:\.\d+)?)\.?$`, 'i').exec(first)
      if (m) {
        out.push({ number: m[1], title })
        return
      }
      line = [first, title].filter(Boolean).join(' ')
    }
    line = line.replace(/^[-*•·]\s+/, '') // a bulleted list
    const worded = wordFirst(line)
    if (worded) {
      out.push(worded)
      return
    }
    let m = CJK.exec(line)
    if (m) {
      out.push({ number: m[1], title: m[2].trim() })
      return
    }
    m = NUM_FIRST.exec(line)
    if (m) {
      out.push({ number: m[1], title: m[2].trim() })
      return
    }
    out.push({ title: line })
  })
  return out.slice(0, MAX_CHAPTER_CARDS)
}

export const MAX_CHAPTER_CARDS = 500

export interface ChapterCardOptions {
  fps: number
  /** How long each card stays up */
  seconds: number
  /** Word in front of the number: "Chapter" → "Chapter 12". Empty shows the number alone. */
  label: string
  /** Number the chapters 1, 2, 3… ourselves instead of using the numbers in the list */
  renumber?: boolean
  /** Copy the look of this slide (colours, font, effects); otherwise the built-in chapter card look */
  lookFrom?: Slide
}

/** The small line and the big line of a card: ["Chapter 12", "The Awakening"] */
export function chapterCardText(entry: ChapterEntry, index: number, opts: Pick<ChapterCardOptions, 'label' | 'renumber'>): { small?: string; big: string } {
  const number = opts.renumber ? String(index + 1) : entry.number
  const heading = number ? [opts.label.trim(), number].filter(Boolean).join(' ') : undefined
  if (heading && entry.title) return { small: heading, big: entry.title }
  return { big: entry.title || heading || '' }
}

/** One card per chapter, ready to insert */
export function buildChapterCards(entries: ChapterEntry[], opts: ChapterCardOptions): Slide[] {
  const frames = Math.max(1, Math.round(opts.seconds * opts.fps))
  const look: Omit<Slide, 'id' | 'durationFrames' | 'text'> = opts.lookFrom
    ? lookOf(opts.lookFrom)
    : {
        preset: 'black',
        animation: 'rise',
        animationFrames: Math.round(opts.fps * 0.5),
        transition: 'dip',
        transitionFrames: Math.round(opts.fps * 0.33),
        camera: 'zoom-in',
        sfx: 'ding',
        vignette: true
      }
  let n = 0
  return entries
    .map((e) => {
      const counted = opts.renumber ? e.number !== undefined || entries.every((x) => x.number === undefined) : false
      const t = chapterCardText(e, n, { label: opts.label, renumber: opts.renumber && counted })
      if (counted) n++
      return t
    })
    .filter((t) => t.big)
    .map((t) => ({
      ...look,
      id: crypto.randomUUID(),
      durationFrames: frames,
      text: t.big,
      ...(t.small ? { aboveText: t.small } : null)
    }))
}
