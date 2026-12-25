import { create } from 'zustand'
import { videoEndFrame } from '../utils/timeline'
import { setNewSlideDefaults, useEditorStore } from './useEditorStore'
import { Slide, frameSize } from '../types/slide'
import { basename, mediaUrlToPath } from '../utils/mediaUrl'
import {
  BRAND_NAME_MAX,
  BrandKit,
  applyBrandToSlides,
  brandLogoLayer,
  brandNewSlidePatch,
  brandSlidePatch,
  findBrandLogo,
  followVideoLength,
  hasBrand,
  normalizeBrand,
  withBrandLogo,
  withoutBrandLogo
} from '../utils/brandKit'
import { hasLook, lookPatch } from '../utils/looks'
import {
  MAX_LOOKS,
  MAX_TEMPLATES,
  MergeResult,
  SavedLook,
  UserLibrary,
  UserTemplate,
  buildUserTemplate,
  cleanName,
  emptyLibrary,
  libraryForDisk,
  libraryMediaPaths,
  makeLook,
  makeTemplate,
  mergeLibrary,
  normalizeLibrary,
  slidesMedia,
  uniqueName
} from '../utils/userLibrary'

/*
 * The user's library in the running app: their templates, saved looks and brand kit. It is loaded
 * once from the app's data folder and written back a moment after every change. It is separate from
 * the editor store on purpose: nothing here is part of a project, is undoable or marks the project
 * as changed. Using something from the library copies it into the project (see the functions at the
 * bottom), so a project never needs the library afterwards.
 */

/** IPC errors arrive wrapped ("Error invoking remote method 'x': Error: …"); keep the part for people */
export const plainError = (err: unknown): string =>
  (err instanceof Error ? err.message : String(err)).replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '')

interface LibraryState {
  library: UserLibrary
  /** True once the file has been read (or found missing) */
  loaded: boolean
  /** Why the saved library could not be used at start-up, in plain words (null = all good) */
  problem: string | null
  /** Why the last change could not be written to disk (null = saved) */
  saveError: string | null
  /** Files the library refers to that are not on disk (absolute paths) */
  missing: string[]
  /** A different brand kit found in an imported file, waiting for the user to take or leave it */
  incomingBrand: BrandKit | null
  /** The latest thing to tell the user; the app shows it in its notice bar (a new object each time) */
  notice: { kind: 'info' | 'warn' | 'error'; text: string } | null

  load: () => Promise<void>
  /** Null when the library is full */
  addTemplate: (name: string, slides: readonly Slide[], fps: number) => UserTemplate | null
  renameTemplate: (id: string, name: string) => void
  deleteTemplate: (id: string) => void
  addLook: (name: string, slide: Slide) => SavedLook | null
  renameLook: (id: string, name: string) => void
  deleteLook: (id: string) => void
  setBrand: (patch: Partial<BrandKit>) => void
  /** Writes the library to a file the user picks; resolves to its path (null = cancelled). Throws with a plain message. */
  exportToFile: () => Promise<{ filePath: string; embedded: number; left: number } | null>
  /** Merges a file the user picks into the library (null = cancelled). Throws with a plain message. */
  importFromFile: () => Promise<(MergeResult & { fileName: string; dropped: number }) | null>
  /** Answer to "use the brand kit from the imported file?" */
  resolveIncomingBrand: (use: boolean) => void
  dismissProblem: () => void
  /** Asks the main process which library files are missing and remembers the answer */
  checkMissing: () => Promise<string[]>
  /** Writes pending changes now (normally they are written a moment after the last change) */
  flush: () => Promise<void>
}

let saveTimer: ReturnType<typeof setTimeout> | undefined
let canSave = true
let loading: Promise<void> | null = null
let changedBeforeLoad = false

export const useLibraryStore = create<LibraryState>((set, get) => {
  const persistSoon = (): void => {
    if (!get().loaded) {
      changedBeforeLoad = true
      return
    }
    if (saveTimer !== undefined) clearTimeout(saveTimer)
    saveTimer = setTimeout(() => void get().flush(), 250)
  }
  /** `now`: one-off actions (save, rename, delete) are written at once; typing and sliders a moment later */
  const change = (fn: (lib: UserLibrary) => UserLibrary, now = true): void => {
    set((s) => ({ library: fn(s.library) }))
    if (now && get().loaded) void get().flush()
    else persistSoon()
  }
  const rename = <T extends { id: string; name: string }>(list: T[], id: string, name: string): T[] => {
    const item = list.find((x) => x.id === id)
    if (!item) return list
    const next = uniqueName(cleanName(name, item.name), list.filter((x) => x.id !== id).map((x) => x.name))
    return next === item.name ? list : list.map((x) => (x.id === id ? { ...x, name: next } : x))
  }

  return {
    library: emptyLibrary(),
    loaded: false,
    problem: null,
    saveError: null,
    missing: [],
    incomingBrand: null,
    notice: null,

    load: () => {
      loading ??= (async () => {
        let loaded = emptyLibrary()
        let problem: string | null = null
        let tidy = false
        try {
          const res = await window.libraryApi.load()
          canSave = res.canSave
          problem = res.problem ?? null
          if (res.data) {
            const read = normalizeLibrary(res.data)
            loaded = read.library
            if (read.dropped > 0 && canSave) {
              // A hand-edited file with entries that can't be used: keep it as it was before tidying it
              const kept = await window.libraryApi.keepCopy().catch(() => null)
              const n = read.dropped
              problem = `${n} ${n === 1 ? 'entry' : 'entries'} in your library file could not be used and ${n === 1 ? 'was' : 'were'} left out.${kept ? ` The file as it was is kept as ${kept}, next to library.json.` : ''}`
              tidy = kept !== null
            }
          }
        } catch (err) {
          // Not being able to ask is not a reason to overwrite what may be on disk
          canSave = false
          problem = `Your saved templates, looks and brand kit could not be loaded (${plainError(err)}). Changes to them will not be kept this time.`
        }
        // Anything saved in the instant before the file was read is kept too
        const library = changedBeforeLoad ? mergeLibrary(loaded, get().library).library : loaded
        set({ library, loaded: true, problem })
        if (changedBeforeLoad || tidy) persistSoon()
        void get().checkMissing()
      })()
      return loading
    },

    addTemplate: (name, slides, fps) => {
      const lib = get().library
      if (!slides.length || lib.templates.length >= MAX_TEMPLATES) return null
      const t = makeTemplate(name, slides, fps, lib.templates.map((x) => x.name))
      change((l) => ({ ...l, templates: [...l.templates, t] }))
      return t
    },
    renameTemplate: (id, name) => change((l) => ({ ...l, templates: rename(l.templates, id, name) })),
    deleteTemplate: (id) => change((l) => ({ ...l, templates: l.templates.filter((t) => t.id !== id) })),

    addLook: (name, slide) => {
      const lib = get().library
      if (lib.looks.length >= MAX_LOOKS) return null
      const look = makeLook(name, slide, lib.looks.map((x) => x.name))
      change((l) => ({ ...l, looks: [...l.looks, look] }))
      return look
    },
    renameLook: (id, name) => change((l) => ({ ...l, looks: rename(l.looks, id, name) })),
    deleteLook: (id) => change((l) => ({ ...l, looks: l.looks.filter((x) => x.id !== id) })),

    setBrand: (patch) => {
      // The same checks as reading from disk, so what is in memory is always what a reload gives.
      // The name is kept as typed while typing (trimmed when written), or spaces could not be typed.
      change((l) => {
        const next = normalizeBrand({ ...l.brand, ...patch })
        if ('logoSrc' in patch && !patch.logoSrc) delete next.logoSrc
        if (typeof patch.name === 'string') next.name = patch.name.replace(/[\r\n]+/g, ' ').slice(0, BRAND_NAME_MAX)
        return { ...l, brand: next }
      }, false)
      if ('logoSrc' in patch) void get().checkMissing()
    },

    exportToFile: async () => {
      try {
        return await window.libraryApi.exportFile(libraryForDisk(get().library))
      } catch (err) {
        throw new Error(plainError(err))
      }
    },

    importFromFile: async () => {
      let picked: Awaited<ReturnType<typeof window.libraryApi.importFile>>
      try {
        picked = await window.libraryApi.importFile()
      } catch (err) {
        throw new Error(plainError(err))
      }
      if (!picked) return null
      const incoming = normalizeLibrary(picked.data)
      const merged = mergeLibrary(get().library, incoming.library)
      set({ library: merged.library, incomingBrand: merged.incomingBrand ?? null })
      void get().flush()
      void get().checkMissing()
      return { ...merged, fileName: basename(picked.filePath), dropped: incoming.dropped }
    },

    resolveIncomingBrand: (use) => {
      const theirs = get().incomingBrand
      set({ incomingBrand: null })
      if (!use || !theirs) return
      change((l) => ({ ...l, brand: { ...theirs, useForNewSlides: l.brand.useForNewSlides } }))
      void get().checkMissing()
    },

    dismissProblem: () => set({ problem: null }),

    checkMissing: async () => {
      try {
        const missing = await window.libraryApi.missingFiles(libraryMediaPaths(get().library))
        set({ missing })
        return missing
      } catch {
        return get().missing
      }
    },

    flush: async () => {
      if (saveTimer !== undefined) clearTimeout(saveTimer)
      saveTimer = undefined
      if (!canSave || !get().loaded) return
      try {
        await window.libraryApi.save(libraryForDisk(get().library))
        if (get().saveError) set({ saveError: null })
      } catch (err) {
        set({ saveError: plainError(err) })
      }
    }
  }
})

/** Tells the user something in the app's notice bar, from anywhere in the library UI */
export const say = (kind: 'info' | 'warn' | 'error', text: string): void => useLibraryStore.setState({ notice: { kind, text } })

if (typeof window !== 'undefined') {
  // Closing the window right after a change must not lose it
  window.addEventListener('beforeunload', () => {
    if (saveTimer !== undefined) void useLibraryStore.getState().flush()
  })
  // Exposed for automated tests (harmless in normal use)
  ;(window as unknown as Record<string, unknown>).__kakaLibrary = { useLibraryStore }
}

// "Use my brand for new slides": every new blank slide asks the kit as it is at that moment
setNewSlideDefaults((preset) => brandNewSlidePatch(useLibraryStore.getState().library.brand, preset))

// A brand logo that covers the whole video keeps covering it when slides are added, removed or
// re-timed. Like the playhead guard in the editor store, this is not an undo step of its own: undo
// puts back the slides and the layers of that moment together.
// (The video ends before a YouTube thumbnail slide: the logo does not sit on the thumbnail.)
let lastTotal = videoEndFrame(useEditorStore.getState().slides)
useEditorStore.subscribe((s) => {
  const total = videoEndFrame(s.slides)
  if (total === lastTotal) return
  const before = lastTotal
  lastTotal = total
  const layers = followVideoLength(s.layers, before, total)
  if (layers !== s.layers) useEditorStore.setState({ layers })
})

/* ------------------------------------------------------------------ */
/* Using the library in the open project                                */
/* ------------------------------------------------------------------ */

const editor = useEditorStore.getState

/** The slides an action applies to: the multi-selection, or the one selected slide (timeline order) */
export function selectedSlides(): Slide[] {
  const st = editor()
  const ids = st.selectedIds.length ? st.selectedIds : st.selectedSlideId ? [st.selectedSlideId] : []
  return st.slides.filter((s) => ids.includes(s.id))
}

/** File names (not paths) of the given media URLs that are missing on disk */
async function missingNames(urls: string[]): Promise<string[]> {
  const paths = urls.map((u) => mediaUrlToPath(u)).filter((p): p is string => Boolean(p))
  if (!paths.length) return []
  try {
    return (await window.libraryApi.missingFiles(paths)).map(basename)
  } catch {
    return []
  }
}

/** Inserts one of the user's templates after the selected slide (one undo step); resolves to the names of missing files */
export async function insertUserTemplate(t: UserTemplate): Promise<string[]> {
  const st = editor()
  st.insertSlides(buildUserTemplate(t, st.fps))
  return missingNames(slidesMedia(t.slides))
}

/** Puts a saved look on the selected slide(s) as one undo step; returns how many slides changed */
export function applyLookToSelection(look: SavedLook): { changed: number; selected: number } {
  const targets = selectedSlides()
  const ids = targets.filter((s) => !hasLook(s, look.look)).map((s) => s.id)
  if (ids.length) editor().updateSlides(ids, (s) => lookPatch(s, look.look))
  return { changed: ids.length, selected: targets.length }
}

/** Brand colours and fonts onto every slide or the selected ones, as one undo step */
export function applyBrandToProject(scope: 'all' | 'selected'): { changed: number; of: number } {
  const brand = useLibraryStore.getState().library.brand
  const st = editor()
  const targets = scope === 'all' ? st.slides : selectedSlides()
  const { changed } = applyBrandToSlides(targets, brand)
  if (changed) {
    const ids = targets.filter((s) => !hasBrand(brand, s)).map((s) => s.id)
    st.updateSlides(ids, (s) => brandSlidePatch(brand, s))
  }
  return { changed, of: targets.length }
}

function imageSize(src: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => (img.naturalWidth && img.naturalHeight ? resolve({ width: img.naturalWidth, height: img.naturalHeight }) : reject(new Error('empty image')))
    img.onerror = () => reject(new Error('could not be opened'))
    img.src = src
  })
}

/**
 * Adds the brand logo as an image layer over the whole video, or updates the one added earlier
 * (one undo step either way). Throws with a plain message when there is no usable logo.
 */
export async function addBrandLogoToProject(): Promise<'added' | 'updated'> {
  const brand = useLibraryStore.getState().library.brand
  if (!brand.logoSrc) throw new Error('Choose a logo image first.')
  const file = basename(mediaUrlToPath(brand.logoSrc))
  let size: { width: number; height: number }
  try {
    size = await imageSize(brand.logoSrc)
  } catch {
    void useLibraryStore.getState().checkMissing()
    throw new Error(`The logo file ${file} can't be opened. It may have been moved or deleted: choose the logo again.`)
  }
  const st = editor()
  const frame = frameSize(st.aspect, 1080)
  const logo = brandLogoLayer(brand, { totalFrames: videoEndFrame(st.slides), frameWidth: frame.width, frameHeight: frame.height, imageWidth: size.width, imageHeight: size.height })
  if (!logo) throw new Error('Choose a logo image first.')
  const { layers, updated } = withBrandLogo(st.layers, logo)
  st.setLayers(layers)
  return updated ? 'updated' : 'added'
}

/** Takes the brand logo layer out of the video (one undo step); false when there was none */
export function removeBrandLogoFromProject(): boolean {
  const st = editor()
  if (!findBrandLogo(st.layers)) return false
  st.setLayers(withoutBrandLogo(st.layers))
  return true
}
