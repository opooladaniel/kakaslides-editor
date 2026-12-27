import { useEffect, useRef, useState } from 'react'
import { useEditorStore } from '../store/useEditorStore'
import { addBrandLogoToProject, applyBrandToProject, plainError, removeBrandLogoFromProject, say as notify, useLibraryStore } from '../store/useLibraryStore'
import { FONT_LABELS, renderFrame } from '../renderer/renderSlide'
import { FONT_CHOICES, FontChoice, SUBTEXT_POSITIONS, Slide, frameSize, isVideoSrc } from '../types/slide'
import { BRAND_LOGO_ROLE, BRAND_NAME_MAX, BrandKit, CORNER_LABELS, LOGO_OPACITY_MIN, LOGO_SIZE_MAX, LOGO_SIZE_MIN, LogoCorner, NameSide, brandLogoLayer, brandSlidePatch } from '../utils/brandKit'
import { basename, mediaUrlToPath } from '../utils/mediaUrl'
import { describeMerge } from '../utils/userLibrary'
import { ColorField, Slider } from './fields'
import { Icon } from './Icon'
import { LookList, SaveLookButton, SaveTemplateButton, TemplateList } from './LibraryLists'
import { Section } from './Section'

/*
 * The Brand drawer: the channel's name, colours, fonts and corner logo in one place, the buttons
 * that put them on the open video, and the rest of the user's library (saved looks, templates,
 * export / import). Everything set here is kept for every project, on this computer.
 */

const NAME_SIDE_LABELS: Record<NameSide, string> = { none: 'Not shown', left: 'Along the left edge', right: 'Along the right edge' }
const PREVIEW_H = 132

function useImageSize(src: string | undefined): { width: number; height: number } | 'loading' | 'broken' | null {
  const [state, setState] = useState<{ src: string; size: { width: number; height: number } | 'broken' } | null>(null)
  useEffect(() => {
    if (!src) return
    let live = true
    const img = new Image()
    img.onload = () => live && setState({ src, size: img.naturalWidth ? { width: img.naturalWidth, height: img.naturalHeight } : 'broken' })
    img.onerror = () => live && setState({ src, size: 'broken' })
    img.src = src
    return () => {
      live = false
    }
  }, [src])
  if (!src) return null
  return state?.src === src ? state.size : 'loading'
}

/** A sample card in the brand's colours and fonts with the logo in its corner, drawn by the real renderer */
function BrandPreview({ brand, logoSize }: { brand: BrandKit; logoSize: { width: number; height: number } | null }): JSX.Element {
  const aspect = useEditorStore((s) => s.aspect)
  const ref = useRef<HTMLCanvasElement>(null)
  const turn = useRef(0)
  const frame = frameSize(aspect, 360)
  const height = PREVIEW_H
  const width = Math.round((height * frame.width) / frame.height)
  const key = JSON.stringify([brand, logoSize, aspect])
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx) return
    const mine = ++turn.current
    const base: Slide = { id: 'brand-preview', preset: 'black', durationFrames: 30, text: 'Chapter 12\n*The return*', belowText: brand.name.trim() || 'your channel' }
    const slide: Slide = { ...base, ...brandSlidePatch({ ...brand, name: brand.name.trim() || '@yourchannel' }, base) }
    const logo = logoSize ? brandLogoLayer(brand, { totalFrames: 30, frameWidth: frame.width, frameHeight: frame.height, imageWidth: logoSize.width, imageHeight: logoSize.height }, 'brand-preview-logo') : null
    const t = window.setTimeout(() => {
      void renderFrame(ctx, [slide], 29, 30, { layers: logo ? [logo] : undefined, shouldPaint: () => mine === turn.current }).catch(() => {
        /* a missing logo: the card is still drawn next time */
      })
    }, 40)
    return () => window.clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])
  return (
    <div style={styles.previewWrap}>
      <canvas ref={ref} width={frame.width} height={frame.height} style={{ width, maxWidth: '100%', height: 'auto', borderRadius: 3, background: brand.bgColor, display: 'block' }} data-testid="brand-preview" aria-label="Preview of your brand on a slide" role="img" />
    </div>
  )
}

export function BrandPanel(): JSX.Element {
  const brand = useLibraryStore((s) => s.library.brand)
  const looksCount = useLibraryStore((s) => s.library.looks.length)
  const templatesCount = useLibraryStore((s) => s.library.templates.length)
  const problem = useLibraryStore((s) => s.problem)
  const saveError = useLibraryStore((s) => s.saveError)
  const missing = useLibraryStore((s) => s.missing)
  const incoming = useLibraryStore((s) => s.incomingBrand)
  const lib = useLibraryStore.getState
  const selectedCount = useEditorStore((s) => (s.selectedIds.length ? s.selectedIds.length : s.selectedSlideId ? 1 : 0))
  const logoInVideo = useEditorStore((s) => s.layers.some((l) => l.role === BRAND_LOGO_ROLE))
  const [busy, setBusy] = useState(false)

  const set = (patch: Partial<BrandKit>) => lib().setBrand(patch)
  const logoPath = brand.logoSrc ? mediaUrlToPath(brand.logoSrc) : null
  const logoSize = useImageSize(brand.logoSrc)
  const logoGone = Boolean(logoPath && (missing.includes(logoPath) || logoSize === 'broken'))
  const logoOk = Boolean(brand.logoSrc) && !logoGone

  const pickLogo = async () => {
    const picked = await window.projectApi.pickImage()
    if (!picked) return
    if (isVideoSrc(picked.mediaUrl)) {
      notify('error', 'A logo has to be a picture (PNG, JPG, WebP…), not a video. Choose an image file.')
      return
    }
    set({ logoSrc: picked.mediaUrl })
  }

  const applyBrand = (scope: 'all' | 'selected') => {
    const r = applyBrandToProject(scope)
    if (!r.of) notify('warn', 'Select a slide on the timeline first.')
    else if (!r.changed) notify('info', r.of === 1 ? 'That slide already uses your brand colours and fonts.' : `All ${r.of} of those slides already use your brand colours and fonts.`)
    else notify('info', `Brand colours and fonts put on ${r.changed} ${r.changed === 1 ? 'slide' : 'slides'}${r.changed < r.of ? ` (${r.of - r.changed} already had them)` : ''}. Ctrl+Z undoes it.`)
  }

  const addLogo = async () => {
    try {
      const what = await addBrandLogoToProject()
      notify('info', what === 'updated' ? 'Updated the logo already in this video (still one logo layer).' : 'Logo added over the whole video. It is on the layer row of the timeline if you want to move it.')
    } catch (err) {
      notify('error', plainError(err))
    }
  }

  const exportLibrary = async () => {
    setBusy(true)
    try {
      const r = await lib().exportToFile()
      if (r) {
        const inside = r.embedded ? ` Its ${r.embedded === 1 ? 'picture is' : `${r.embedded} pictures and sounds are`} inside the file, so it works on another computer.` : ''
        const outside = r.left ? ` ${r.left} large file${r.left === 1 ? ' is' : 's are'} not inside (video, or over 20 MB): send ${r.left === 1 ? 'it' : 'them'} along.` : ''
        notify('info', `Saved your templates, looks and brand kit to ${r.filePath}.${inside}${outside}`)
      }
    } catch (err) {
      notify('error', plainError(err))
    } finally {
      setBusy(false)
    }
  }

  const importLibrary = async () => {
    setBusy(true)
    try {
      const r = await lib().importFromFile()
      if (!r) return
      const skipped = r.dropped ? ` ${r.dropped} ${r.dropped === 1 ? 'entry in the file was' : 'entries in the file were'} not usable and left out.` : ''
      const gone = await lib().checkMissing()
      const files = gone.length ? ` Some pictures are not on this computer (${gone.slice(0, 3).map(basename).join(', ')}${gone.length > 3 ? '…' : ''}): the entries that need them are marked.` : ''
      notify(gone.length || r.dropped ? 'warn' : 'info', `${r.fileName}: ${describeMerge(r)}${skipped}${files}`)
    } catch (err) {
      notify('error', plainError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={styles.panel} data-testid="brand-panel">
      {problem && (
        <div style={styles.warnBox} role="alert" data-testid="library-problem">
          <span style={{ flex: 1 }}>{problem}</span>
          <button className="icon-btn" style={{ width: 22, height: 22 }} onClick={() => lib().dismissProblem()} aria-label="Dismiss">
            <Icon name="x" size={12} />
          </button>
        </div>
      )}
      {saveError && (
        <div style={styles.warnBox} role="alert">
          <span style={{ flex: 1 }}>{saveError}</span>
        </div>
      )}
      {incoming && (
        <div style={styles.askBox} data-testid="incoming-brand">
          <span>
            The imported file has its own brand kit{incoming.name ? ` (${incoming.name})` : ''}. Use it instead of yours?
          </span>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <span style={{ display: 'inline-flex', gap: 3, marginRight: 'auto' }} aria-hidden="true">
              {[incoming.bgColor, incoming.textColor, incoming.accentColor].map((c, i) => (
                <span key={i} style={{ ...styles.chip, background: c }} />
              ))}
            </span>
            <button className="btn btn-sm" onClick={() => lib().resolveIncomingBrand(true)} data-testid="incoming-brand-use">
              Use theirs
            </button>
            <button className="btn btn-sm btn-ghost" onClick={() => lib().resolveIncomingBrand(false)} data-testid="incoming-brand-keep">
              Keep mine
            </button>
          </div>
        </div>
      )}

      <BrandPreview brand={brand} logoSize={logoOk && logoSize && typeof logoSize === 'object' ? logoSize : null} />
      <span className="hint">Set your channel's look once. It is kept for every project on this computer.</span>

      <Section title="Channel">
        <label className="row">
          <span className="row-label">Name</span>
          <input type="text" value={brand.name} maxLength={BRAND_NAME_MAX} placeholder="@yourchannel" onChange={(e) => set({ name: e.target.value })} aria-label="Channel name or handle" data-testid="brand-name" />
        </label>
        <label className="row" title="Writes the name as the small text running along one edge of each slide when you apply the brand">
          <span className="row-label">On slides</span>
          <select value={brand.nameSide} onChange={(e) => set({ nameSide: e.target.value as NameSide })} data-testid="brand-name-side">
            {(Object.keys(NAME_SIDE_LABELS) as NameSide[]).map((v) => (
              <option key={v} value={v}>
                {NAME_SIDE_LABELS[v]}
              </option>
            ))}
          </select>
        </label>
      </Section>

      <Section title="Colours and fonts">
        <div style={styles.group}>
          <ColorField label="Background" value={undefined} fallback={brand.bgColor} onChange={(v) => v && set({ bgColor: v })} />
          <ColorField label="Text" value={undefined} fallback={brand.textColor} onChange={(v) => v && set({ textColor: v })} />
          <div title="Words you mark with *stars* and the highlights of character cards">
            <ColorField label="Accent" value={undefined} fallback={brand.accentColor} onChange={(v) => v && set({ accentColor: v })} />
          </div>
          <label className="row">
            <span className="row-label">Title font</span>
            <select value={brand.titleFont} onChange={(e) => set({ titleFont: e.target.value as FontChoice })} data-testid="brand-title-font">
              {FONT_CHOICES.map((f) => (
                <option key={f} value={f}>
                  {FONT_LABELS[f]}
                </option>
              ))}
            </select>
          </label>
          <label className="row" title="The small lines above and below the title, the footer and the side text">
            <span className="row-label">Small text</span>
            <select value={brand.smallFont} onChange={(e) => set({ smallFont: e.target.value as FontChoice })} data-testid="brand-small-font">
              {FONT_CHOICES.map((f) => (
                <option key={f} value={f}>
                  {FONT_LABELS[f]}
                </option>
              ))}
            </select>
          </label>
        </div>
      </Section>

      <Section title="Logo" aside={logoPath ? basename(logoPath) : 'none yet'}>
        {!brand.logoSrc ? (
          <>
            <button className="btn btn-block" onClick={() => void pickLogo()} data-testid="brand-pick-logo">
              <Icon name="image" size={14} />
              Choose a logo image…
            </button>
            <span className="hint">A PNG with a see-through background works best.</span>
          </>
        ) : (
          <>
            <div style={styles.logoRow}>
              <span style={styles.logoThumb}>{!logoGone && <img src={brand.logoSrc} alt="" style={{ maxWidth: '100%', maxHeight: '100%', display: 'block' }} draggable={false} />}</span>
              <span style={styles.fileName} title={logoPath ?? undefined} data-testid="brand-logo-file">
                {basename(logoPath)}
              </span>
              <button className="btn btn-sm" onClick={() => void pickLogo()} data-testid="brand-pick-logo">
                Replace…
              </button>
              <button className="icon-btn" style={{ width: 24, height: 24 }} onClick={() => set({ logoSrc: undefined })} title="Take the logo out of your brand kit" aria-label="Remove the logo from your brand kit">
                <Icon name="x" size={13} />
              </button>
            </div>
            {logoGone && (
              <span style={styles.warnText} role="alert" data-testid="brand-logo-missing">
                Can't find {basename(logoPath)}. It was at {logoPath}. Put it back there or press Replace to choose it again.
              </span>
            )}
            <label className="row">
              <span className="row-label">Corner</span>
              <select value={brand.logoCorner} onChange={(e) => set({ logoCorner: e.target.value as LogoCorner })} data-testid="brand-corner">
                {SUBTEXT_POSITIONS.map((c) => (
                  <option key={c} value={c}>
                    {CORNER_LABELS[c]}
                  </option>
                ))}
              </select>
            </label>
            <Slider label="Size" value={brand.logoSize} min={LOGO_SIZE_MIN} max={LOGO_SIZE_MAX} step={0.01} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => set({ logoSize: v })} />
            <Slider label="Opacity" value={brand.logoOpacity} min={LOGO_OPACITY_MIN} max={1} step={0.05} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => set({ logoOpacity: v })} />
          </>
        )}
      </Section>

      <Section title="Use it in this video">
        <button className="btn btn-block" onClick={() => applyBrand('all')} data-testid="brand-apply-all" title="Puts your colours and fonts on every slide of this video. Words, timing and effects stay as they are.">
          Apply to all slides
        </button>
        <button className="btn btn-block" onClick={() => applyBrand('selected')} disabled={selectedCount === 0} data-testid="brand-apply-selected" title="Puts your colours and fonts on the slides selected on the timeline">
          {selectedCount > 1 ? `Apply to ${selectedCount} selected slides` : 'Apply to the selected slide'}
        </button>
        <div style={{ display: 'flex', gap: 6 }}>
          <button
            className="btn"
            style={{ flex: 1, minWidth: 0 }}
            onClick={() => void addLogo()}
            disabled={!logoOk}
            data-testid="brand-add-logo"
            title={
              !brand.logoSrc
                ? 'Choose a logo image above first'
                : logoGone
                  ? 'The logo file is missing: choose it again above'
                  : logoInVideo
                    ? 'Moves the logo already in this video to the corner, size and opacity set above'
                    : 'Puts the logo in its corner for the whole video, as an image layer'
            }
          >
            {logoInVideo ? 'Update logo' : 'Add logo'}
          </button>
          {logoInVideo && (
            <button
              className="btn btn-ghost"
              onClick={() => {
                if (removeBrandLogoFromProject()) notify('info', 'Logo taken out of this video. It is still in your brand kit.')
              }}
              data-testid="brand-remove-logo"
              title="Takes the logo layer out of this video (your brand kit keeps the logo)"
            >
              Remove logo
            </button>
          )}
        </div>
        {!brand.logoSrc && <span className="hint">Choose a logo above to add it to the video.</span>}
        <label className="check" title="Black, White and Scene slides you add start with your colours and fonts. A red flash stays red and takes the fonts.">
          <input type="checkbox" checked={brand.useForNewSlides} onChange={(e) => set({ useForNewSlides: e.target.checked })} data-testid="brand-new-slides" />
          Use my brand for new slides
        </label>
      </Section>

      <Section title="Saved looks" collapsible aside={looksCount ? String(looksCount) : undefined}>
        <LookList />
        <SaveLookButton />
      </Section>

      <Section title="Your templates" collapsible aside={templatesCount ? String(templatesCount) : undefined}>
        <TemplateList />
        <SaveTemplateButton />
      </Section>

      <Section title="Share" collapsible>
        <div style={{ display: 'flex', gap: 6 }}>
          <button className="btn" style={{ flex: 1 }} onClick={() => void exportLibrary()} disabled={busy} data-testid="library-export">
            <Icon name="upload" size={14} />
            Export…
          </button>
          <button className="btn" style={{ flex: 1 }} onClick={() => void importLibrary()} disabled={busy} data-testid="library-import">
            <Icon name="download" size={14} />
            Import…
          </button>
        </div>
        <span className="hint">
          Export saves your templates, looks and brand kit as one file for another computer or another person. Import adds a file like that to what you
          have; nothing of yours is replaced.
        </span>
      </Section>
    </div>
  )
}

const styles: Record<string, React.CSSProperties> = {
  panel: { flex: 1, minHeight: 0, color: 'var(--text)', padding: '4px 14px 14px', display: 'flex', flexDirection: 'column', gap: 8, overflowY: 'auto' },
  group: { display: 'flex', flexDirection: 'column', gap: 6 },
  previewWrap: { display: 'flex', justifyContent: 'center', padding: 8, minWidth: 0, borderRadius: 'var(--radius-lg)', background: 'var(--bg-0)', flex: 'none' },
  logoRow: { display: 'flex', alignItems: 'center', gap: 6, minHeight: 'var(--h)', minWidth: 0 },
  logoThumb: { width: 28, height: 28, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 3, background: 'var(--bg-3)', overflow: 'hidden' },
  fileName: { flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12, color: 'var(--text-2)' },
  warnText: { fontSize: 11, color: 'var(--warn)', lineHeight: 1.45, overflowWrap: 'anywhere' },
  warnBox: { display: 'flex', gap: 8, alignItems: 'flex-start', padding: '8px 10px', borderRadius: 'var(--radius-lg)', background: 'var(--warn-weak)', color: 'var(--warn)', fontSize: 11, lineHeight: 1.45, overflowWrap: 'anywhere', flex: 'none' },
  askBox: { display: 'flex', flexDirection: 'column', gap: 8, padding: 10, borderRadius: 'var(--radius-lg)', background: 'var(--bg-2)', fontSize: 12, lineHeight: 1.45, flex: 'none' },
  chip: { width: 14, height: 14, borderRadius: 7, boxShadow: 'inset 0 0 0 1px rgba(var(--tint), 0.15)' }
}
