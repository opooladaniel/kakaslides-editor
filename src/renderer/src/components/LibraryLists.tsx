import { useEffect, useRef, useState } from 'react'
import { useEditorStore } from '../store/useEditorStore'
import { applyLookToSelection, insertUserTemplate, say as notify, selectedSlides, useLibraryStore } from '../store/useLibraryStore'
import { PRESET_THEMES } from '../renderer/renderSlide'
import { Slide, frameSize } from '../types/slide'
import { basename, mediaUrlToPath } from '../utils/mediaUrl'
import { MAX_LOOKS, MAX_NAME, MAX_TEMPLATES, SavedLook, UserTemplate, slidesMedia } from '../utils/userLibrary'
import { Icon } from './Icon'
import { SlideThumb } from './SlideThumb'

/*
 * The lists of the user's own templates and saved looks, with their Save, Rename and Delete
 * controls. The same two lists are shown wherever they are useful (Templates flyout, the slide
 * inspector, the Brand panel), so there is one way to do each thing.
 */

const THUMB_H = 36
const plural = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`

/** A one-line name box with Save and Cancel (Enter saves, Esc cancels) */
export function NameForm({
  initial,
  label,
  cta = 'Save',
  onSubmit,
  onCancel
}: {
  initial: string
  /** What is being named, for screen readers: "Template name" */
  label: string
  cta?: string
  onSubmit: (name: string) => void
  onCancel: () => void
}): JSX.Element {
  const [value, setValue] = useState(initial)
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => {
    ref.current?.focus()
    ref.current?.select()
  }, [])
  const name = value.replace(/\s+/g, ' ').trim()
  return (
    <form
      style={styles.nameForm}
      data-testid="name-form"
      onSubmit={(e) => {
        e.preventDefault()
        if (name) onSubmit(name)
      }}
    >
      <input
        ref={ref}
        type="text"
        value={value}
        maxLength={MAX_NAME}
        placeholder="Name"
        aria-label={label}
        data-testid="name-input"
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            // Only this box closes, not the menu around it
            e.stopPropagation()
            e.nativeEvent.stopImmediatePropagation()
            onCancel()
          }
        }}
      />
      <button type="submit" className="btn btn-sm" disabled={!name} data-testid="name-save">
        {cta}
      </button>
      <button type="button" className="btn btn-sm btn-ghost" onClick={onCancel}>
        Cancel
      </button>
    </form>
  )
}

/** One saved thing: picture, name, and Rename / Delete beside it */
function EntryRow({
  kind,
  name,
  detail,
  warning,
  thumb,
  useTitle,
  onUse,
  onRename,
  onDelete
}: {
  kind: 'template' | 'look'
  name: string
  detail?: string
  /** Shown in place of `detail`, e.g. "Missing: cover.png" */
  warning?: { text: string; title: string }
  thumb: JSX.Element
  useTitle: string
  onUse: () => void
  onRename: (name: string) => void
  onDelete: () => void
}): JSX.Element {
  const [mode, setMode] = useState<'idle' | 'rename' | 'delete'>('idle')
  if (mode === 'rename') {
    return (
      <div data-testid={`${kind}-row`} data-name={name}>
        <NameForm
          initial={name}
          label={`New name for ${name}`}
          cta="Rename"
          onSubmit={(n) => {
            onRename(n)
            setMode('idle')
          }}
          onCancel={() => setMode('idle')}
        />
      </div>
    )
  }
  if (mode === 'delete') {
    return (
      <div style={styles.confirm} data-testid={`${kind}-row`} data-name={name} role="group" aria-label={`Delete ${name}?`}>
        <span style={styles.confirmText} title={name}>
          Delete “{name}”?
        </span>
        <button className="btn btn-sm btn-danger" onClick={onDelete} data-testid={`${kind}-delete-yes`}>
          Delete
        </button>
        <button className="btn btn-sm btn-ghost" onClick={() => setMode('idle')} autoFocus>
          Keep
        </button>
      </div>
    )
  }
  return (
    <div style={styles.entry} data-testid={`${kind}-row`} data-name={name}>
      <button className="menu-item" style={styles.entryMain} onClick={onUse} title={useTitle} data-testid={`${kind}-use`}>
        {thumb}
        <span style={styles.entryText}>
          <span style={styles.entryName}>{name}</span>
          {warning ? (
            <span style={styles.entryWarn} title={warning.title}>
              <Icon name="alert" size={11} />
              <span style={styles.ellipsis}>{warning.text}</span>
            </span>
          ) : (
            detail && (
              <span className="hint" style={styles.ellipsis}>
                {detail}
              </span>
            )
          )}
        </span>
      </button>
      <button className="icon-btn" style={styles.smallIcon} onClick={() => setMode('rename')} title="Rename" aria-label={`Rename ${name}`} data-testid={`${kind}-rename`}>
        <Icon name="pencil" size={13} />
      </button>
      <button className="icon-btn" style={styles.smallIcon} onClick={() => setMode('delete')} title="Delete" aria-label={`Delete ${name}`} data-testid={`${kind}-delete`}>
        <Icon name="trash" size={13} />
      </button>
    </div>
  )
}

/** A small picture of a slide, drawn by the real renderer (its colour shows until that is ready) */
function Thumb({ slide }: { slide: Slide }): JSX.Element {
  const aspect = useEditorStore((s) => s.aspect)
  const size = frameSize(aspect, 360)
  const width = Math.round((THUMB_H * size.width) / size.height)
  return (
    <span style={{ ...styles.thumb, width, background: slide.transparentBg ? 'var(--bg-3)' : (slide.customBgColor ?? PRESET_THEMES[slide.preset].bg) }}>
      <SlideThumb slide={slide} aspect={aspect} height={THUMB_H} />
    </span>
  )
}

/** File names of the media a set of slides needs that are not on disk */
function missingIn(slides: readonly Partial<Slide>[], missing: readonly string[]): string[] {
  if (!missing.length) return []
  const gone = new Set(missing)
  return slidesMedia(slides)
    .map((u) => mediaUrlToPath(u))
    .filter((p): p is string => Boolean(p) && gone.has(p as string))
}

const missingWarning = (paths: string[]): { text: string; title: string } | undefined =>
  paths.length ? { text: `Missing: ${paths.map(basename).join(', ')}`, title: `Not found on this computer:\n${paths.join('\n')}` } : undefined

/* ------------------------------------------------------------------ */
/* Templates                                                            */
/* ------------------------------------------------------------------ */

/** "Intro card" from the first words of the first slide */
function suggestTemplateName(slides: Slide[]): string {
  const words = slides[0]?.text.replace(/[*_]/g, '').replace(/\s+/g, ' ').trim() ?? ''
  return words ? words.slice(0, 30).trim() : 'My template'
}

/** "Save as template…": a button that turns into a name box; saves copies of the selected slides */
export function SaveTemplateButton({ block = true }: { block?: boolean }): JSX.Element {
  const [naming, setNaming] = useState(false)
  const count = useEditorStore((s) => (s.selectedIds.length ? s.selectedIds.length : s.selectedSlideId ? 1 : 0))
  const full = useLibraryStore((s) => s.library.templates.length >= MAX_TEMPLATES)
  if (naming) {
    return (
      <NameForm
        initial={suggestTemplateName(selectedSlides())}
        label="Template name"
        onSubmit={(name) => {
          const slides = selectedSlides()
          const t = slides.length ? useLibraryStore.getState().addTemplate(name, slides, useEditorStore.getState().fps) : null
          setNaming(false)
          if (t) notify('info', `Saved “${t.name}” (${plural(t.slides.length, 'slide', 'slides')}) to your templates. Find it under Add, Templates.`)
          else notify('error', slides.length ? `Your library already holds ${MAX_TEMPLATES} templates. Delete one, then save again.` : 'Select a slide on the timeline first, then save it as a template.')
        }}
        onCancel={() => setNaming(false)}
      />
    )
  }
  return (
    <button
      className={`btn btn-sm${block ? ' btn-block' : ''}`}
      style={block ? undefined : { alignSelf: 'flex-start' }}
      disabled={count === 0 || full}
      onClick={() => setNaming(true)}
      title={full ? `Your library is full (${MAX_TEMPLATES} templates). Delete one first.` : 'Keep copies of the selected slides (words, timing, look and sound) to insert into any project'}
      data-testid="save-template"
    >
      <Icon name="plus" size={13} />
      {count > 1 ? `Save ${count} slides as a template…` : 'Save slide as a template…'}
    </button>
  )
}

/** The user's templates: click one to insert it after the selected slide */
export function TemplateList({ onInserted }: { onInserted?: () => void }): JSX.Element {
  const templates = useLibraryStore((s) => s.library.templates)
  const missing = useLibraryStore((s) => s.missing)
  const fps = useEditorStore((s) => s.fps)
  const lib = useLibraryStore.getState

  const insert = async (t: UserTemplate) => {
    onInserted?.()
    const gone = await insertUserTemplate(t)
    if (gone.length) {
      notify('warn', `Inserted “${t.name}”, but ${gone.length === 1 ? 'a file it uses is' : 'files it uses are'} missing: ${gone.join(', ')}. Pick ${gone.length === 1 ? 'it' : 'them'} again in the slide's Look tab.`)
      void lib().checkMissing()
    }
  }

  if (!templates.length) {
    return (
      <span className="hint" data-testid="templates-empty">
        No templates yet. Select slides and save them here to reuse them.
      </span>
    )
  }
  return (
    <div style={styles.list} data-testid="template-list">
      {templates.map((t) => {
        const frames = t.slides.reduce((n, s) => n + s.durationFrames, 0)
        return (
          <EntryRow
            key={t.id}
            kind="template"
            name={t.name}
            detail={`${plural(t.slides.length, 'slide', 'slides')}, ${(frames / t.fps).toFixed(1)} s`}
            warning={missingWarning(missingIn(t.slides, missing))}
            thumb={<Thumb slide={t.slides[0]} />}
            useTitle={`Insert after the selected slide${t.fps !== fps ? ` (timing adapts to ${fps} fps)` : ''}`}
            onUse={() => void insert(t)}
            onRename={(name) => lib().renameTemplate(t.id, name)}
            onDelete={() => lib().deleteTemplate(t.id)}
          />
        )
      })}
    </div>
  )
}

/* ------------------------------------------------------------------ */
/* Saved looks                                                          */
/* ------------------------------------------------------------------ */

/** "Save this look…": a button that turns into a name box; keeps how the selected slide looks */
export function SaveLookButton(): JSX.Element {
  const [naming, setNaming] = useState(false)
  const hasSlide = useEditorStore((s) => s.selectedSlideId !== null)
  const count = useLibraryStore((s) => s.library.looks.length)
  const full = count >= MAX_LOOKS
  const source = (): Slide | undefined => {
    const st = useEditorStore.getState()
    return st.slides.find((s) => s.id === st.selectedSlideId)
  }
  if (naming) {
    return (
      <NameForm
        initial={`Look ${count + 1}`}
        label="Look name"
        onSubmit={(name) => {
          const slide = source()
          const look = slide ? useLibraryStore.getState().addLook(name, slide) : null
          setNaming(false)
          if (look) notify('info', `Saved the look “${look.name}”. Select other slides and click it to give them the same look.`)
          else notify('error', slide ? `Your library already holds ${MAX_LOOKS} looks. Delete one, then save again.` : 'Select a slide on the timeline first, then save its look.')
        }}
        onCancel={() => setNaming(false)}
      />
    )
  }
  return (
    <button
      className="btn btn-sm btn-block"
      disabled={!hasSlide || full}
      onClick={() => setNaming(true)}
      title={full ? `Your library is full (${MAX_LOOKS} looks). Delete one first.` : 'Keep this slide\u2019s colours, fonts, sizes, position, effects and background treatment. Not its words, length, sound or transition.'}
      data-testid="save-look"
    >
      <Icon name="plus" size={13} />
      Save this look…
    </button>
  )
}

/** The slide a saved look is shown on in the list */
const lookSample = (l: SavedLook): Slide => ({ ...l.look, id: `look-${l.id}`, durationFrames: 30, text: 'Aa', animation: undefined, camera: undefined })

/** The user's saved looks: click one to put it on the selected slide(s) */
export function LookList(): JSX.Element {
  const looks = useLibraryStore((s) => s.library.looks)
  const missing = useLibraryStore((s) => s.missing)
  const count = useEditorStore((s) => (s.selectedIds.length ? s.selectedIds.length : s.selectedSlideId ? 1 : 0))
  const lib = useLibraryStore.getState

  const apply = (l: SavedLook) => {
    const r = applyLookToSelection(l)
    if (!r.selected) notify('warn', 'Select a slide on the timeline first, then click the look.')
    else if (!r.changed) notify('info', r.selected === 1 ? `This slide already has the look “${l.name}”.` : `Those ${r.selected} slides already have the look “${l.name}”.`)
    else notify('info', `Put the look “${l.name}” on ${plural(r.changed, 'slide', 'slides')}. Their words, length, sound and transition were not touched. Ctrl+Z undoes it.`)
  }

  if (!looks.length) {
    return (
      <span className="hint" data-testid="looks-empty">
        No saved looks yet. Style a slide the way you like, then save its look to use it on other slides.
      </span>
    )
  }
  return (
    <div style={styles.list} data-testid="look-list">
      {looks.map((l) => (
        <EntryRow
          key={l.id}
          kind="look"
          name={l.name}
          warning={missingWarning(missingIn([l.look], missing))}
          thumb={<Thumb slide={lookSample(l)} />}
          useTitle={count > 1 ? `Put this look on the ${count} selected slides` : 'Put this look on the selected slide'}
          onUse={() => apply(l)}
          onRename={(name) => lib().renameLook(l.id, name)}
          onDelete={() => lib().deleteLook(l.id)}
        />
      ))}
    </div>
  )
}

const styles: Record<string, React.CSSProperties> = {
  list: { display: 'flex', flexDirection: 'column', gap: 2 },
  entry: { display: 'flex', alignItems: 'center', gap: 2, minWidth: 0 },
  entryMain: {
    flex: 1,
    minWidth: 0,
    display: 'flex',
    alignItems: 'center',
    gap: 8,
    padding: '4px 6px 4px 4px',
    border: 'none',
    borderRadius: 'var(--radius)',
    background: 'transparent',
    color: 'var(--text)',
    textAlign: 'left',
    cursor: 'pointer'
  },
  entryText: { display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0, flex: 1 },
  entryName: { fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  entryWarn: { display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: 'var(--warn)', minWidth: 0 },
  ellipsis: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 },
  smallIcon: { width: 24, height: 24 },
  thumb: {
    position: 'relative',
    flex: 'none',
    height: THUMB_H,
    borderRadius: 2,
    overflow: 'hidden',
    boxShadow: 'inset 0 0 0 1px rgba(var(--tint), 0.12)'
  },
  nameForm: { display: 'flex', alignItems: 'center', gap: 4, minWidth: 0, padding: '2px 0' },
  confirm: { display: 'flex', alignItems: 'center', gap: 4, minHeight: 44, padding: '0 0 0 6px', minWidth: 0 },
  confirmText: { flex: 1, minWidth: 0, fontSize: 12, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
}
