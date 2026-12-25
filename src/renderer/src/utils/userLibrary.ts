import { Slide, normalizeSlides } from '../types/slide'
import { mediaUrlToPath } from './mediaUrl'
import { BrandKit, DEFAULT_BRAND, isDefaultBrand, localMediaUrl, normalizeBrand, sameBrand } from './brandKit'
import { SlideLook, savedLookOf } from './looks'

/*
 * The user's own library: templates (copies of slides), saved looks and the channel brand kit.
 * It belongs to the person, not to a project, and lives in one JSON file in the app's data folder
 * (written by src/main/userLibrary.ts). Everything here is plain data in, plain data out, so it can
 * be tested without the app: reading a file (`normalizeLibrary`, which trusts nothing in it),
 * writing one (`libraryForDisk`) and merging someone else's file into yours (`mergeLibrary`).
 *
 * In memory, pictures and sounds are media:// URLs like everywhere else in the editor; in the file
 * they are absolute paths, like project media outside the project folder.
 */

export const LIBRARY_KIND = 'kakaslides-library'
export const LIBRARY_VERSION = 1
export const MAX_TEMPLATES = 200
export const MAX_TEMPLATE_SLIDES = 300
export const MAX_LOOKS = 200
export const MAX_NAME = 60

export interface UserTemplate {
  id: string
  name: string
  /** Frame rate the slides were saved at; lengths are rescaled when inserted into another project */
  fps: number
  slides: Slide[]
}

export interface SavedLook {
  id: string
  name: string
  look: SlideLook
}

export interface UserLibrary {
  templates: UserTemplate[]
  looks: SavedLook[]
  brand: BrandKit
}

export const emptyLibrary = (): UserLibrary => ({ templates: [], looks: [], brand: { ...DEFAULT_BRAND } })

const newId = (): string => crypto.randomUUID()
const FPS_CHOICES = [24, 25, 30, 50, 60]

/** A tidy one-line name (or `fallback` when there is nothing usable) */
export function cleanName(v: unknown, fallback: string): string {
  const s = typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME).trim() : ''
  return s || fallback
}

/** `name`, or "name (2)", "name (3)"… when it is already taken (case does not matter) */
export function uniqueName(name: string, taken: readonly string[]): string {
  const used = new Set(taken.map((t) => t.toLowerCase()))
  if (!used.has(name.toLowerCase())) return name
  const base = name.replace(/ \(\d+\)$/, '')
  for (let n = 2; n < 10000; n++) {
    const suffix = ` (${n})`
    const candidate = `${base.slice(0, MAX_NAME - suffix.length)}${suffix}`
    if (!used.has(candidate.toLowerCase())) return candidate
  }
  return `${base.slice(0, MAX_NAME - 9)} ${newId().slice(0, 8)}`
}

/* ------------------------------------------------------------------ */
/* Media inside slides                                                  */
/* ------------------------------------------------------------------ */

const MEDIA_KEYS = ['bgImageSrc', 'overlaySrc', 'sfxSrc'] as const

/** A copy of `slide` with every picture / clip / sound reference passed through `map` (undefined drops it) */
function mapSlideMedia<T extends Partial<Slide>>(slide: T, map: (src: string) => string | undefined): T {
  const out: T = { ...slide }
  for (const k of MEDIA_KEYS) {
    const src = out[k]
    if (typeof src !== 'string') continue
    const next = map(src)
    if (next) out[k] = next
    else delete out[k]
  }
  if (out.profile?.portraitSrc) {
    const profile = { ...out.profile }
    const next = map(out.profile.portraitSrc)
    if (next) profile.portraitSrc = next
    else delete profile.portraitSrc
    out.profile = profile
  }
  if (out.tiers) {
    const items = (list: NonNullable<Slide['tiers']>['rows'][number]['items']) =>
      list.flatMap((it) => {
        if (!it.src) return [it]
        const next = map(it.src)
        if (next) return [{ ...it, src: next }]
        const { src: _src, ...rest } = it
        return rest.label ? [rest] : []
      })
    out.tiers = {
      ...out.tiers,
      rows: out.tiers.rows.map((r) => ({ ...r, items: items(r.items) })),
      ...(out.tiers.unranked ? { unranked: items(out.tiers.unranked) } : null)
    }
  }
  return out
}

/** Every file a set of slides needs (media:// URLs, each once) */
export function slidesMedia(slides: readonly Partial<Slide>[]): string[] {
  const set = new Set<string>()
  for (const s of slides)
    mapSlideMedia(s, (src) => {
      set.add(src)
      return src
    })
  return [...set]
}

/** Every file the library needs, as absolute paths (for asking the main process which are missing) */
export function libraryMediaPaths(lib: UserLibrary): string[] {
  const urls = [...lib.templates.flatMap((t) => slidesMedia(t.slides)), ...slidesMedia(lib.looks.map((l) => l.look)), ...(lib.brand.logoSrc ? [lib.brand.logoSrc] : [])]
  return [...new Set(urls.map((u) => mediaUrlToPath(u)).filter((p): p is string => Boolean(p)))]
}

/* ------------------------------------------------------------------ */
/* Making and using entries                                             */
/* ------------------------------------------------------------------ */

/** A template holding copies of `slides` (in the order given) */
export function makeTemplate(name: string, slides: readonly Slide[], fps: number, taken: readonly string[] = []): UserTemplate {
  // Checked the same way as when the library is read back, so what is saved now is what a restart gives
  const copies = normalizeSlides(JSON.parse(JSON.stringify(slides.slice(0, MAX_TEMPLATE_SLIDES)))).map((s) => mapSlideMedia({ ...s, id: newId() }, localMediaUrl))
  return { id: newId(), name: uniqueName(cleanName(name, 'My template'), taken), fps: FPS_CHOICES.includes(fps) ? fps : 30, slides: copies }
}

/** Fresh slides (new ids, lengths at the project's frame rate) for one of the user's templates */
export function buildUserTemplate(t: UserTemplate, fps: number): Slide[] {
  const rescale = (n: number | undefined): number | undefined => (n === undefined ? undefined : Math.max(1, Math.round((n * fps) / t.fps)))
  return t.slides.map((s) => {
    const slide: Slide = { ...(JSON.parse(JSON.stringify(s)) as Slide), id: newId(), durationFrames: rescale(s.durationFrames) ?? 30 }
    if (s.animationFrames !== undefined) slide.animationFrames = rescale(s.animationFrames)
    if (s.transitionFrames !== undefined) slide.transitionFrames = rescale(s.transitionFrames)
    return slide
  })
}

/** A saved look taken from `slide` */
export function makeLook(name: string, slide: Slide, taken: readonly string[] = []): SavedLook {
  return { id: newId(), name: uniqueName(cleanName(name, 'My look'), taken), look: normalizeLook(savedLookOf(slide)) ?? { preset: slide.preset } }
}

/* ------------------------------------------------------------------ */
/* Reading a library file (untrusted) and writing one                   */
/* ------------------------------------------------------------------ */

function normalizeLook(v: unknown): SlideLook | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null
  // The same checks as a slide from a project file, then only the look part is kept
  const [slide] = normalizeSlides([{ ...(v as Record<string, unknown>), id: 'look', durationFrames: 30, text: '' }])
  if (!slide) return null
  return savedLookOf(mapSlideMedia(slide, localMediaUrl))
}

export interface NormalizedLibrary {
  library: UserLibrary
  /** Entries left out because they were not usable (wrong shape, no slides, over the limits) */
  dropped: number
}

/**
 * Validates a library read from disk or picked with Import. Never throws: anything that is not a
 * usable template or look is left out and counted, bad values inside a slide fall back to defaults
 * (see `normalizeSlides`), and pictures must be files on this computer (no web addresses).
 */
export function normalizeLibrary(input: unknown): NormalizedLibrary {
  const lib = emptyLibrary()
  if (!input || typeof input !== 'object' || Array.isArray(input)) return { library: lib, dropped: 0 }
  const r = input as Record<string, unknown>
  let dropped = 0
  const ids = new Set<string>()
  const idOf = (v: unknown): string => {
    let id = typeof v === 'string' && v && v.length <= 100 ? v : newId()
    if (ids.has(id)) id = newId()
    ids.add(id)
    return id
  }
  const names = (list: { name: string }[]) => list.map((x) => x.name)

  for (const raw of Array.isArray(r.templates) ? r.templates : []) {
    const t = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
    const slides = Array.isArray(t.slides) ? normalizeSlides(t.slides.slice(0, MAX_TEMPLATE_SLIDES)).map((s) => mapSlideMedia(s, localMediaUrl)) : []
    if (!slides.length || lib.templates.length >= MAX_TEMPLATES) {
      dropped++
      continue
    }
    lib.templates.push({
      id: idOf(t.id),
      name: uniqueName(cleanName(t.name, 'Untitled template'), names(lib.templates)),
      fps: FPS_CHOICES.includes(t.fps as number) ? (t.fps as number) : 30,
      slides
    })
  }
  for (const raw of Array.isArray(r.looks) ? r.looks : []) {
    const l = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
    const look = normalizeLook(l.look)
    if (!look || lib.looks.length >= MAX_LOOKS) {
      dropped++
      continue
    }
    lib.looks.push({ id: idOf(l.id), name: uniqueName(cleanName(l.name, 'Untitled look'), names(lib.looks)), look })
  }
  lib.brand = normalizeBrand(r.brand)
  return { library: lib, dropped }
}

/** The library as it is written to a file: marked with its kind and version, media as absolute paths */
export function libraryForDisk(lib: UserLibrary): Record<string, unknown> {
  const toPath = (src: string): string | undefined => mediaUrlToPath(src) ?? undefined
  const { logoSrc, ...brand } = lib.brand
  const logoPath = logoSrc ? toPath(logoSrc) : undefined
  return {
    kind: LIBRARY_KIND,
    version: LIBRARY_VERSION,
    brand: { ...brand, ...(logoPath ? { logoSrc: logoPath } : null) },
    looks: lib.looks.map((l) => ({ id: l.id, name: l.name, look: mapSlideMedia(l.look, toPath) })),
    templates: lib.templates.map((t) => ({ id: t.id, name: t.name, fps: t.fps, slides: t.slides.map((s) => mapSlideMedia(s, toPath)) }))
  }
}

/* ------------------------------------------------------------------ */
/* Merging an imported library into yours                               */
/* ------------------------------------------------------------------ */

/** JSON with object keys in a fixed order, so equal content always gives the same text */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`
  if (v && typeof v === 'object') {
    const o = v as Record<string, unknown>
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable(o[k])}`)
      .join(',')}}`
  }
  return JSON.stringify(v) ?? 'null'
}

/** What a template is, apart from its name and ids */
export const templateContent = (t: UserTemplate): string => stable({ fps: t.fps, slides: t.slides.map(({ id: _id, ...rest }) => rest) })
export const lookContent = (l: SavedLook): string => stable(l.look)

export interface MergeResult {
  library: UserLibrary
  templatesAdded: number
  looksAdded: number
  /** Entries that were already in the library (same content): left out, so importing twice adds nothing */
  duplicates: number
  /** New names given to entries whose name was taken by something different, e.g. "Intro (2)" */
  renamed: string[]
  /** Entries that did not fit (the library is full) */
  full: number
  /**
   * 'same': nothing to do. 'adopted': your kit was still untouched, so the file's kit is now yours.
   * 'different': your kit was kept; the file's kit is in `incomingBrand` for the user to choose.
   */
  brand: 'same' | 'adopted' | 'different'
  incomingBrand?: BrandKit
}

/**
 * Adds everything from `theirs` to `mine` without ever replacing or losing something of mine.
 * Both must already be normalized.
 */
export function mergeLibrary(mine: UserLibrary, theirs: UserLibrary): MergeResult {
  const out: MergeResult = {
    library: { templates: [...mine.templates], looks: [...mine.looks], brand: mine.brand },
    templatesAdded: 0,
    looksAdded: 0,
    duplicates: 0,
    renamed: [],
    full: 0,
    brand: 'same'
  }
  const add = <T extends { id: string; name: string }>(list: T[], incoming: readonly T[], content: (x: T) => string, max: number): number => {
    const have = new Set(list.map(content))
    const ids = new Set(list.map((x) => x.id))
    let added = 0
    for (const item of incoming) {
      const c = content(item)
      if (have.has(c)) {
        out.duplicates++
        continue
      }
      if (list.length >= max) {
        out.full++
        continue
      }
      const name = uniqueName(item.name, list.map((x) => x.name))
      if (name !== item.name) out.renamed.push(name)
      const id = ids.has(item.id) ? newId() : item.id
      list.push({ ...item, id, name })
      have.add(c)
      ids.add(id)
      added++
    }
    return added
  }
  out.templatesAdded = add(out.library.templates, theirs.templates, templateContent, MAX_TEMPLATES)
  out.looksAdded = add(out.library.looks, theirs.looks, lookContent, MAX_LOOKS)

  if (!isDefaultBrand(theirs.brand) && !sameBrand(mine.brand, theirs.brand)) {
    if (isDefaultBrand(mine.brand)) {
      // "Use my brand for new slides" is this person's setting, not part of the shared kit
      out.library.brand = { ...theirs.brand, useForNewSlides: mine.brand.useForNewSlides }
      out.brand = 'adopted'
    } else {
      out.brand = 'different'
      out.incomingBrand = theirs.brand
    }
  }
  return out
}

/** One sentence for the notice bar after an import */
export function describeMerge(m: MergeResult): string {
  const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`
  const parts: string[] = []
  const added = m.templatesAdded + m.looksAdded
  if (added) parts.push(`Added ${[m.templatesAdded && n(m.templatesAdded, 'template', 'templates'), m.looksAdded && n(m.looksAdded, 'look', 'looks')].filter(Boolean).join(' and ')}.`)
  else if (m.brand !== 'adopted') parts.push('Nothing new to add.')
  if (m.duplicates) parts.push(`${n(m.duplicates, 'was', 'were')} already in your library.`)
  if (m.renamed.length) parts.push(`Renamed to keep both: ${m.renamed.join(', ')}.`)
  if (m.full) parts.push(`${n(m.full, 'entry', 'entries')} did not fit: the library is full. Delete some and import again.`)
  if (m.brand === 'adopted') parts.push('The brand kit from the file is now yours.')
  if (m.brand === 'different') parts.push('The file has a different brand kit: choose in the Brand panel whether to use it.')
  return parts.join(' ')
}
