import { useEffect, useState } from 'react'
import { useEditorStore, getSlideStartFrame } from '../store/useEditorStore'
import { FONT_LABELS, PRESET_THEMES, fontFace } from '../renderer/renderSlide'
import { Section } from './Section'
import { ColorField, Slider, NumberInput } from './fields'
import { LayerInspector } from './LayerInspector'
import { MultiSlidePanel } from './MultiSlidePanel'
import { LookList, SaveLookButton, SaveTemplateButton } from './LibraryLists'
import { ProfileEditor, TierEditor } from './CardEditors'
import { defaultProfile, defaultTierList, panelTexts, setPanelText, splitPanelCount, swapPanels } from '../types/slide'
import { Icon, IconName } from './Icon'

type InspectorTab = 'text' | 'look' | 'motion'
const TAB_KEY = 'kakaslides:inspector-tab'
import {
  BG_MOTIONS,
  BLEND_MODES,
  BgMotion,
  BlendMode,
  KAKA_PALETTE,
  LAYER_FITS,
  LayerFit,
  ORNAMENTS,
  Ornament,
  PATTERNS,
  PatternType,
  SLIDE_LAYOUTS,
  STRENGTHS,
  SlideLayout,
  Strength,
  SUBTEXT_POSITIONS as SUB_POS,
  TEXT_ALIGNS,
  TEXT_JITTERS,
  TextAlign,
  TextJitter,
  BG_FITS,
  BgFit,
  CAMERA_MOVES,
  CameraMove,
  DEFAULT_TRANSITION_FRAMES,
  FONT_CHOICES,
  FontChoice,
  SFX_TYPES,
  SFX_LABELS,
  SfxType,
  Slide,
  SlidePreset,
  SUBTEXT_POSITIONS,
  TEXT_ANIMATIONS,
  TEXT_POSITIONS,
  TRANSITIONS,
  TextAnimation,
  TextPosition,
  TransitionType,
  defaultAnimationFrames,
  isVideoSrc
} from '../types/slide'
import { loadBuiltInSfx, loadCustomSfx, playSlideSfx } from '../utils/sfxEngine'
import { ChoiceTiles, TransitionThumb } from './ChoiceTiles'
import { basename, mediaUrlToPath } from '../utils/mediaUrl'

const PRESETS: SlidePreset[] = ['black', 'red', 'white', 'scene']
const QUICK_FRAMES = [3, 4, 6, 12, 30, 60]

const LOOK_NAMES = { vignette: 'Vignette', letterbox: 'Bars', grain: 'Grain', inkWash: 'Ink wash', scrollBorder: 'Scroll border' } as const

const LABELS: Record<string, string> = {
  none: 'None',
  cut: 'Cut',
  fade: 'Fade',
  typewriter: 'Typewriter',
  punch: 'Punch in',
  rise: 'Rise',
  drop: 'Drop (bounce)',
  shake: 'Shake',
  glitch: 'Glitch',
  blur: 'Blur in',
  spread: 'Letter spread',
  brush: 'Brush on',
  stamp: 'Seal stamp',
  ember: 'Burn in',
  shimmer: 'Jade shimmer',
  pulse: 'Qi pulse',
  'zoom-in': 'Slow zoom in',
  'zoom-out': 'Slow zoom out',
  'pan-left': 'Pan left',
  'pan-right': 'Pan right',
  drift: 'Drift',
  slam: 'Impact zoom',
  descent: 'Heavenly descent',
  flash: 'White flash',
  dip: 'Dip to black',
  'wipe-left': 'Wipe ←',
  'wipe-right': 'Wipe →',
  'push-left': 'Push ←',
  'push-up': 'Push ↑',
  zoom: 'Zoom through',
  slice: 'Slice',
  slash: 'Sword slash',
  ink: 'Ink bleed',
  lightning: 'Lightning strike',
  mist: 'Mist',
  formation: 'Formation circle',
  burn: 'Talisman burn',
  shockwave: 'Qi shockwave',
  scroll: 'Scroll unroll',
  shatter: 'Mirror shatter',
  petals: 'Petal storm',
  cover: 'Fill (crop)',
  contain: 'Fit (bars)',
  tile: 'Tile (repeat)',
  ...FONT_LABELS,
  slide: 'Sliding',
  jitter: 'Jitter',
  slow: 'Slow',
  fast: 'Fast',
  arrow: '▼ arrow',
  sparkle: '— · ✦ · —',
  diamond: '── ◆ ──',
  line: '───── line',
  dots: '·  ·  ·',
  lines: 'Fine lines',
  diagonal: 'Diagonal stripes',
  halftone: 'Halftone',
  rings: 'Rings',
  stars: 'Stars',
  checker: 'Checker',
  paper: 'Paper fibres',
  minimal: 'Minimal',
  moderate: 'Moderate',
  large: 'Large'
}
const label = (v: string) => LABELS[v] ?? v
/** A sound's name as a tile shows it: without the note in brackets */
const sfxName = (v: string): string => (SFX_LABELS[v as SfxType] ?? v).replace(/ \(.*|…/g, '')

/** Puts a group back to nothing chosen; shown in its header only while something is */
function ResetButton({ what, onClick }: { what: string; onClick: () => void }): JSX.Element {
  return (
    <button type="button" className="btn btn-sm btn-quiet" title={`Reset ${what}`} onClick={onClick}>
      Reset
    </button>
  )
}

const LAYOUT_LABELS: Record<SlideLayout, string> = {
  single: 'One block of text',
  'cols-2': '2 columns',
  'cols-3': '3 columns',
  'rows-2': '2 rows',
  'rows-3': '3 rows',
  paragraph: 'Wall of text',
  profile: 'Character card',
  tierlist: 'Tier list'
}

/** "Left panel", "Middle panel", "Bottom panel": where the panel sits, so there is nothing to count */
function panelName(layout: SlideLayout | undefined, i: number): string {
  const n = splitPanelCount(layout)
  const names = layout?.startsWith('rows') ? ['Top', 'Middle', 'Bottom'] : ['Left', 'Middle', 'Right']
  return `${n === 2 && i === 1 ? names[2] : names[i]} panel`
}

const pick = <T,>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)]

export function SlideInspector(): JSX.Element {
  const slides = useEditorStore((s) => s.slides)
  const selectedSlideId = useEditorStore((s) => s.selectedSlideId)
  const fps = useEditorStore((s) => s.fps)
  const sfxVolume = useEditorStore((s) => s.sfxVolume)
  const updateSlide = useEditorStore((s) => s.updateSlide)
  const updateAllSlides = useEditorStore((s) => s.updateAllSlides)
  const deleteSlide = useEditorStore((s) => s.deleteSlide)
  const duplicateSlide = useEditorStore((s) => s.duplicateSlide)
  const moveSlide = useEditorStore((s) => s.moveSlide)

  const [overlayError, setOverlayError] = useState<string | null>(null)
  const [tab, setTabState] = useState<InspectorTab>(() => {
    const v = localStorage.getItem(TAB_KEY)
    return v === 'look' || v === 'motion' ? v : 'text'
  })
  const setTab = (t: InspectorTab) => {
    setTabState(t)
    try {
      localStorage.setItem(TAB_KEY, t)
    } catch {
      /* ignore */
    }
  }
  const multi = useEditorStore((s) => s.selectedIds.length > 1)
  const layerSelected = useEditorStore((s) => s.selectedLayerId !== null && s.layers.some((l) => l.id === s.selectedLayerId))
  const slideIndex = slides.findIndex((s) => s.id === selectedSlideId)
  const slide = slideIndex !== -1 ? slides[slideIndex] : null

  // Double-clicking a slide on the timeline asks for its words: open the Text tab and put the cursor in them
  useEffect(() => {
    const edit = (): void => {
      setTab('text')
      window.setTimeout(() => {
        const box = document.querySelector<HTMLTextAreaElement>('textarea[data-slide-text]')
        if (!box) return
        box.focus()
        box.select()
      }, 30)
    }
    window.addEventListener('kaka:edit-slide-text', edit)
    return () => window.removeEventListener('kaka:edit-slide-text', edit)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  if (layerSelected) return <LayerInspector />
  if (multi) return <MultiSlidePanel />
  if (!slide) {
    return (
      <aside style={styles.panel}>
        <div style={{ padding: '28px 20px', display: 'flex', flexDirection: 'column', gap: 10, color: 'var(--text-3)' }}>
          <span style={{ fontFamily: 'var(--mincho)', fontWeight: 700, fontSize: 30, lineHeight: 1, color: 'var(--bg-4)' }}>空</span>
          <span style={{ fontSize: 12, lineHeight: 1.5 }}>Pick a slide or a layer on the timeline to edit it.</span>
        </div>
      </aside>
    )
  }

  const patch = (changes: Partial<Slide>) => updateSlide(slide.id, changes)

  const handlePickBackground = async () => {
    const result = await window.projectApi.pickImage()
    if (result) patch({ preset: 'scene', bgImageSrc: result.mediaUrl })
  }

  const handlePickOverlay = async () => {
    const result = await window.projectApi.pickImage()
    if (!result) return
    if (isVideoSrc(result.mediaUrl)) {
      setOverlayError('The top layer takes images; put video clips on the background layer.')
      return
    }
    setOverlayError(null)
    patch({ overlaySrc: result.mediaUrl })
  }

  const swapLayers = () => {
    if (isVideoSrc(slide.bgImageSrc)) {
      setOverlayError('Video can only be on the background layer.')
      return
    }
    setOverlayError(null)
    patch({
      bgImageSrc: slide.overlaySrc,
      overlaySrc: slide.bgImageSrc,
      bgOpacity: slide.overlayOpacity,
      overlayOpacity: slide.bgOpacity,
      bgBlend: slide.overlayBlend,
      overlayBlend: slide.bgBlend,
      bgOffsetX: slide.overlayOffsetX,
      overlayOffsetX: slide.bgOffsetX,
      bgOffsetY: slide.overlayOffsetY,
      overlayOffsetY: slide.bgOffsetY,
      bgFit: slide.overlayFit,
      overlayFit: slide.bgFit === 'blur' ? undefined : slide.bgFit
    })
  }

  const previewFromHere = () => {
    const s = useEditorStore.getState()
    const start = getSlideStartFrame(s.slides, slideIndex)
    s.setIsPlaying(false)
    s.setCurrentFrame(Math.max(0, start - Math.round(fps / 2)))
    s.setIsPlaying(true)
  }

  const anim = slide.animation ?? 'none'
  const animFrames = slide.animationFrames ?? (anim === 'none' ? 0 : defaultAnimationFrames(anim, slide.durationFrames))
  const tr = slide.transition ?? 'cut'
  const trFrames = slide.transitionFrames ?? DEFAULT_TRANSITION_FRAMES
  const isScene = slide.preset === 'scene'
  /** Character card / tier list: they lay out their own text */
  const special = slide.layout === 'profile' || slide.layout === 'tierlist'
  const panelCount = splitPanelCount(slide.layout)
  const bgIsVideo = isVideoSrc(slide.bgImageSrc)

  return (
    <aside style={styles.panel}>
      <div style={styles.header}>
        <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          <span style={{ fontSize: 13, fontWeight: 500 }}>
            Slide {slideIndex + 1} <span style={{ color: 'var(--text-3)', fontWeight: 400 }}>of {slides.length}</span>
          </span>
          <span style={{ fontSize: 11, color: 'var(--text-3)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 140 }}>
            {slide.text ? slide.text.replace(/\s+/g, ' ').slice(0, 28) : `${slide.preset} card`}
          </span>
        </div>
        <div style={{ display: 'flex', gap: 0 }}>
          <button onClick={previewFromHere} className="icon-btn" title="Play from just before this slide" aria-label="Play from here">
            <Icon name="play" size={14} />
          </button>
          <button onClick={() => moveSlide(slideIndex, slideIndex - 1)} disabled={slideIndex === 0} className="icon-btn" title="Move earlier" aria-label="Move earlier">
            <Icon name="arrow-left" size={15} />
          </button>
          <button
            onClick={() => moveSlide(slideIndex, slideIndex + 1)}
            disabled={slideIndex === slides.length - 1}
            className="icon-btn"
            title="Move later"
            aria-label="Move later"
          >
            <Icon name="arrow-right" size={15} />
          </button>
          <button onClick={() => duplicateSlide(slide.id)} className="icon-btn" title="Duplicate (Ctrl+D)" aria-label="Duplicate">
            <Icon name="copy" size={15} />
          </button>
          <button onClick={() => deleteSlide(slide.id)} disabled={slides.length <= 1} className="icon-btn" title="Delete (Del)" aria-label="Delete">
            <Icon name="trash" size={15} />
          </button>
        </div>
      </div>

      <div style={styles.durationBar}>
        <div className="row" style={{ gridTemplateColumns: '82px 74px minmax(0, 1fr)' }}>
          <span className="row-label">Duration</span>
          <NumberInput
            min={1}
            max={36000}
            integer
            value={slide.durationFrames}
            aria-label="Duration in frames"
            onCommit={(n) => patch({ durationFrames: n })}
          />
          <span className="num" style={{ textAlign: 'left' }}>
            frames, {(slide.durationFrames / fps).toFixed(2)} s
          </span>
        </div>
        <div style={{ display: 'flex', gap: 4, paddingLeft: 90 }}>
          {QUICK_FRAMES.map((f) => (
            <button key={f} onClick={() => patch({ durationFrames: f })} className={`btn btn-sm${slide.durationFrames === f ? ' is-on' : ''}`} style={{ flex: 1, padding: 0 }}>
              {f}f
            </button>
          ))}
        </div>
      </div>

      <div className="tab-bar">
        {(['text', 'look', 'motion'] as const).map((t) => (
          <button key={t} className={tab === t ? 'is-on' : ''} onClick={() => setTab(t)} data-tab={t}>
            {t === 'text' ? 'Text' : t === 'look' ? 'Look' : 'Motion & sound'}
          </button>
        ))}
      </div>

      <div style={styles.body}>
        {tab === 'text' && (
          <>
      {/* ---------------- Text ---------------- */}
      <section style={{ display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 2 }}>
        <label className="row">
          <span className="row-label">Layout</span>
          <select
            value={slide.layout ?? 'single'}
            data-testid="layout-select"
            onChange={(e) => {
              const v = e.target.value
              patch({
                layout: v === 'single' ? undefined : (v as SlideLayout),
                // A card or tier list needs something to show the first time it's picked
                ...(v === 'profile' && !slide.profile ? { profile: defaultProfile() } : null),
                ...(v === 'tierlist' && !slide.tiers ? { tiers: defaultTierList() } : null)
              })
            }}
          >
            {SLIDE_LAYOUTS.map((l) => (
              <option key={l} value={l}>
                {LAYOUT_LABELS[l]}
              </option>
            ))}
          </select>
        </label>
        {panelCount > 1 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }} data-testid="panel-list">
            {panelTexts(slide, panelCount).map((panel, i) => (
              <div key={i} style={styles.panelCard} data-panel={i}>
                <div style={styles.rowBetween}>
                  <span style={styles.label}>{panelName(slide.layout, i)}</span>
                  <span style={{ display: 'flex', gap: 2 }}>
                    <button
                      className="icon-btn"
                      style={{ width: 22, height: 22 }}
                      disabled={i === 0}
                      title={`Swap with ${panelName(slide.layout, i - 1).toLowerCase()}`}
                      aria-label={`Move ${panelName(slide.layout, i)} earlier`}
                      onClick={() => patch(swapPanels(slide, panelCount, i, i - 1))}
                    >
                      <Icon name={slide.layout?.startsWith('rows') ? 'arrow-up' : 'arrow-left'} size={12} />
                    </button>
                    <button
                      className="icon-btn"
                      style={{ width: 22, height: 22 }}
                      disabled={i === panelCount - 1}
                      title={`Swap with ${panelName(slide.layout, i + 1).toLowerCase()}`}
                      aria-label={`Move ${panelName(slide.layout, i)} later`}
                      onClick={() => patch(swapPanels(slide, panelCount, i, i + 1))}
                    >
                      <Icon name={slide.layout?.startsWith('rows') ? 'arrow-down' : 'arrow-right'} size={12} />
                    </button>
                  </span>
                </div>
                <textarea
                  data-slide-text={i === 0 ? '' : undefined}
                  value={panel.text}
                  onChange={(e) => patch(setPanelText(slide, panelCount, i, { text: e.target.value }))}
                  placeholder="Text"
                  aria-label={`${panelName(slide.layout, i)} text`}
                  style={{ fontSize: 13 }}
                  rows={2}
                />
                <TextField
                  label="Above"
                  placeholder="small line above the text"
                  value={panel.top}
                  onChange={(v) => patch(setPanelText(slide, panelCount, i, { top: v }))}
                />
                <TextField
                  label="Below"
                  placeholder="small line below the text"
                  value={panel.bottom}
                  onChange={(v) => patch(setPanelText(slide, panelCount, i, { bottom: v }))}
                />
              </div>
            ))}
          </div>
        ) : (
          <textarea
            data-slide-text
            value={slide.text}
            onChange={(e) => patch({ text: e.target.value })}
            placeholder={
              slide.layout === 'profile'
                ? 'Character name'
                : slide.layout === 'tierlist'
                  ? 'List title (optional)'
                  : slide.layout === 'paragraph'
                    ? 'Type the text. It fills the frame as a block of small type (tick Vertical for columns)…'
                    : "Type the slide's text (Japanese or English)…"
            }
            aria-label="Slide text"
            style={{ fontSize: 13 }}
            rows={special ? 1 : slide.layout === 'paragraph' ? 6 : 3}
          />
        )}
        <div className="row" style={{ alignItems: 'flex-start' }}>
          <span className="row-label" style={{ paddingTop: 6 }}>Font</span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <ChoiceTiles
              label="Font"
              testId="font-tiles"
              columns={3}
              value={slide.font ?? 'mincho'}
              options={FONT_CHOICES}
              nameOf={(f) => fontFace(f).label.replace(/ \(.*/, '')}
              picture={(f) => (
                <span className="tile-font" style={{ fontFamily: fontFace(f).family, fontWeight: fontFace(f).weight }} title={fontFace(f).label}>
                  Aa 永
                </span>
              )}
              onChoose={(f) => patch({ font: f === 'mincho' ? undefined : f })}
            />
          </div>
        </div>
        {!special && (
          <>
        <Slider
          label="Size"
          reset={1}
          value={slide.fontSizeScale ?? 1}
          min={0.3}
          max={3}
          step={0.05}
          format={(v) => `${v.toFixed(2)}×`}
          onChange={(v) => patch({ fontSizeScale: v })}
        />
        <div className="row">
          <span className="row-label">Position</span>
          <div className="seg">
            {TEXT_POSITIONS.map((pos) => (
              <button
                key={pos}
                className={(slide.textPosition ?? 'center') === pos ? 'is-on' : ''}
                onClick={() => patch({ textPosition: pos === 'center' ? undefined : (pos as TextPosition) })}
              >
                {pos === 'center' ? 'Middle' : pos.charAt(0).toUpperCase() + pos.slice(1)}
              </button>
            ))}
          </div>
        </div>
        <div className="row">
          <span className="row-label">Align</span>
          <div className="seg">
            {TEXT_ALIGNS.map((al) => (
              <button
                key={al}
                className={(slide.textAlign ?? 'center') === al ? 'is-on' : ''}
                onClick={() => patch({ textAlign: al === 'center' ? undefined : (al as TextAlign) })}
                title={`Align ${al}`}
                aria-label={`Align ${al}`}
              >
                <Icon name={`align-${al}` as IconName} size={14} />
              </button>
            ))}
          </div>
        </div>
        <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', paddingLeft: 90 }}>
          <label className="check">
            <input type="checkbox" checked={Boolean(slide.vertical)} onChange={(e) => patch({ vertical: e.target.checked || undefined })} />
            Vertical
          </label>
          <label className="check" title="Soft glow around all text">
            <input type="checkbox" checked={Boolean(slide.textGlow)} onChange={(e) => patch({ textGlow: e.target.checked || undefined })} />
            Glow
          </label>
        </div>
          </>
        )}
      </section>
      {!special && (
        <Section
          title="Outline, gradient, highlight"
          collapsible
          defaultOpen={false}
          aside={
            [slide.textStroke ? 'outline' : '', slide.textGradient ? 'gradient' : '', slide.text.includes('*') ? 'highlight' : '']
              .filter(Boolean)
              .join(', ') || undefined
          }
        >
          <Slider
            label="Outline"
            value={slide.textStroke ?? 0}
            min={0}
            max={0.25}
            step={0.01}
            format={(v) => (v ? `${Math.round(v * 100)}%` : 'off')}
            onChange={(v) => patch({ textStroke: v > 0 ? v : undefined })}
          />
          {Boolean(slide.textStroke) && (
            <ColorField label="Outline colour" value={slide.textStrokeColor} fallback="#000000" onChange={(v) => patch({ textStrokeColor: v })} />
          )}
          <label className="check" style={{ paddingLeft: 90 }}>
            <input
              type="checkbox"
              checked={Boolean(slide.textGradient)}
              onChange={(e) => patch({ textGradient: e.target.checked ? '#FFB000' : undefined })}
              data-testid="text-gradient"
            />
            Gradient fill
          </label>
          {slide.textGradient && <ColorField label="Fades to" value={slide.textGradient} fallback="#FFB000" onChange={(v) => patch({ textGradient: v ?? undefined })} />}
          {!slide.goldLeaf && <ColorField label="Highlight" value={slide.highlightColor} fallback="#FFD400" onChange={(v) => patch({ highlightColor: v })} />}
          <label className="check" style={{ paddingLeft: 90 }}>
            <input type="checkbox" data-testid="gold-leaf" checked={Boolean(slide.goldLeaf)} onChange={(e) => patch({ goldLeaf: e.target.checked || undefined })} />
            Gold leaf highlight
          </label>
          <span className="hint" style={{ paddingLeft: 90 }}>
            Wrap words in *stars* in the text to draw them in the highlight colour, or in gold leaf.
          </span>
        </Section>
      )}
      {slide.layout === 'profile' && <ProfileEditor slide={slide} />}
      {slide.layout === 'tierlist' && <TierEditor slide={slide} />}
      {/* ---------------- Text style ---------------- */}
      <Section
        title="More text options"
        collapsible
        defaultOpen={false}
        aside={[slide.smallFont && `small: ${slide.smallFont}`, slide.textJitter && `jitter ${slide.textJitter}`].filter(Boolean).join(', ') || undefined}
      >
        <div style={styles.grid2}>
          <Select
            label="Small font"
            value={slide.smallFont ?? slide.font ?? 'mincho'}
            options={FONT_CHOICES}
            onChange={(v) => patch({ smallFont: v as FontChoice })}
          />
        </div>
        <div style={styles.grid2}>
          <SegRow
            label="Text jitter"
            testId="jitter-seg"
            value={slide.textJitter ?? 'none'}
            options={TEXT_JITTERS}
            onChange={(v) => patch({ textJitter: v === 'none' ? undefined : (v as TextJitter) })}
          />
          <div style={styles.field}>
            <span style={styles.label}>Layout dice</span>
            <div style={{ display: 'flex', gap: 4 }}>
              <button
                className="btn" style={{ flex: 1 }}
                title="Randomise text position, alignment, corner and ornament"
                onClick={() =>
                  patch({
                    textPosition: pick(TEXT_POSITIONS),
                    textAlign: pick(TEXT_ALIGNS),
                    subtextPosition: pick(SUB_POS),
                    ornament: pick(ORNAMENTS.filter((o) => o !== 'none'))
                  })
                }
              >
                Shuffle
              </button>
              <button
                className="btn"
                onClick={() => patch({ textPosition: undefined, textAlign: undefined, subtextPosition: undefined, ornament: undefined })}
              >
                Reset
              </button>
            </div>
          </div>
        </div>
      </Section>
      {/* ---------------- Card text ---------------- */}
      <Section
        title="Card text"
        collapsible
        defaultOpen={false}
        aside={[slide.subtext, slide.aboveText, slide.belowText, slide.topText, slide.footerText, slide.sideLeftText, slide.sideRightText].filter(Boolean).length ? `${[slide.subtext, slide.aboveText, slide.belowText, slide.topText, slide.footerText, slide.sideLeftText, slide.sideRightText].filter(Boolean).length} line(s)` : undefined}
      >
        <TextField label="Corner text" value={slide.subtext} placeholder="SCENE 01" onChange={(v) => patch({ subtext: v })} />
        <div className="row">
          <span className="row-label">Corner</span>
          <div className="seg" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr' }}>
            {SUBTEXT_POSITIONS.map((pos) => (
              <button
                key={pos}
                className={(slide.subtextPosition ?? 'bottom-right') === pos ? 'is-on' : ''}
                onClick={() => patch({ subtextPosition: pos as Slide['subtextPosition'] })}
              >
                {pos.replace('-', ' ')}
              </button>
            ))}
          </div>
        </div>
        {panelCount === 1 && (
          <>
            <TextField label="Above title" value={slide.aboveText} placeholder="Welcome to …" onChange={(v) => patch({ aboveText: v })} />
            <TextField label="Below title" value={slide.belowText} placeholder="(caption)" onChange={(v) => patch({ belowText: v })} />
          </>
        )}
        <TextField label="Top line" value={slide.topText} placeholder="(12012023)" onChange={(v) => patch({ topText: v })} />
        <TextField label="Footer" value={slide.footerText} placeholder="PNG | GIF" multiline onChange={(v) => patch({ footerText: v })} />
        <div style={styles.grid2}>
          <TextField label="Left edge" value={slide.sideLeftText} placeholder="@yourchannel" onChange={(v) => patch({ sideLeftText: v })} />
          <TextField label="Right edge" value={slide.sideRightText} placeholder="kakaslides" onChange={(v) => patch({ sideRightText: v })} />
        </div>
        <SegRow
          label="Ornament"
          testId="ornament-seg"
          value={slide.ornament ?? 'none'}
          options={ORNAMENTS}
          onChange={(v) => patch({ ornament: v === 'none' ? undefined : (v as Ornament) })}
        />
      </Section>
          </>
        )}
        {tab === 'look' && (
          <>
      {/* ---------------- Look ---------------- */}
      <Section title="Style">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
          {PRESETS.map((p) => {
            const theme = PRESET_THEMES[p]
            const active = slide.preset === p
            return (
              <button
                key={p}
                onClick={() => patch({ preset: p })}
                title={`${p} slide`}
                style={{
                  height: 34,
                  fontSize: 11,
                  textTransform: 'capitalize',
                  cursor: 'pointer',
                  background: p === 'scene' ? '#3a3a3a' : theme.bg,
                  color: p === 'scene' ? '#fff' : theme.text,
                  border: 'none',
                  boxShadow: active ? '0 0 0 2px var(--bg-1), 0 0 0 3px var(--accent)' : 'inset 0 0 0 1px rgba(var(--tint), 0.12)',
                  borderRadius: 3
                }}
              >
                {p}
              </button>
            )
          })}
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
          {KAKA_PALETTE.map((c) => {
            const active = slide.customBgColor?.toLowerCase() === c.bg.toLowerCase()
            return (
              <button
                key={c.name}
                title={`${c.name} ${c.bg}`}
                aria-label={c.name}
                onClick={() => patch({ customBgColor: c.bg, customTextColor: c.text })}
                style={{
                  width: 20,
                  height: 20,
                  borderRadius: 10,
                  background: c.bg,
                  cursor: 'pointer',
                  border: 'none',
                  boxShadow: active ? '0 0 0 2px var(--bg-1), 0 0 0 3px var(--accent)' : 'inset 0 0 0 1px rgba(var(--tint), 0.15)',
                  padding: 0
                }}
              />
            )
          })}
        </div>
      </Section>
      <Section title="Saved looks" collapsible>
        <LookList />
        <SaveLookButton />
        <SaveTemplateButton />
        <span className="hint">A look is the styling only. A template keeps the whole slide, words included.</span>
      </Section>
      {/* ---------------- Style ---------------- */}
      <Section
        title="Colours and effects"
                aside={
          [slide.transparentBg && 'transparent', slide.customBgColor && !slide.transparentBg && slide.customBgColor, slide.vignette && 'vignette', slide.letterbox && 'bars', slide.grain && 'grain', slide.inkWash && 'ink wash', slide.scrollBorder && 'scroll border']
            .filter(Boolean)
            .join(', ') || undefined
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, opacity: slide.transparentBg ? 0.5 : 1 }}>
          <ColorField
            label="Background"
            value={slide.customBgColor}
            fallback={PRESET_THEMES[slide.preset].bg}
            onChange={(v) => patch({ customBgColor: v })}
          />
          <ColorField
            label="Text"
            value={slide.customTextColor}
            fallback={PRESET_THEMES[slide.preset].text}
            onChange={(v) => patch({ customTextColor: v })}
          />
        </div>
        <label className="check" title="Leave the background colour out, to put this slide over other footage">
          <input
            type="checkbox"
            data-testid="transparent-bg"
            checked={Boolean(slide.transparentBg)}
            onChange={(e) => patch({ transparentBg: e.target.checked || undefined })}
          />
          <span>Transparent background</span>
        </label>
        {slide.transparentBg && (
          <span className="hint">
            Export as MOV or WebM to keep it see-through; MP4 and GIF put black behind it. Images, video and text still
            show.
          </span>
        )}
        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
          {(['vignette', 'letterbox', 'grain', 'inkWash', 'scrollBorder'] as const).map((k) => (
            <label key={k} className="check">
              <input type="checkbox" data-testid={`look-${k}`} checked={Boolean(slide[k])} onChange={(e) => patch({ [k]: e.target.checked || undefined })} />
              <span>{LOOK_NAMES[k]}</span>
            </label>
          ))}
        </div>
        {slide.vignette && (
          <SegRow
            label="Vignette"
            testId="vignette-seg"
            value={slide.vignetteSize ?? 'moderate'}
            options={STRENGTHS}
            onChange={(v) => patch({ vignetteSize: v === 'moderate' ? undefined : (v as Strength) })}
          />
        )}
        {slide.letterbox && (
          <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
            <div style={{ flex: 1 }}>
              <Slider
                label="Bar height"
                value={slide.letterboxSize ?? 0.12}
                min={0.02}
                max={0.25}
                step={0.005}
                format={(v) => `${Math.round(v * 100)}%`}
                onChange={(v) => patch({ letterboxSize: v })}
              />
            </div>
            <ColorField label="Bars" value={slide.letterboxColor} fallback="#000000" onChange={(v) => patch({ letterboxColor: v })} />
          </div>
        )}
      </Section>
      {/* ---------------- Background layer ---------------- */}
      <Section
        title="Background layer"
        collapsible
        defaultOpen={Boolean(slide.bgImageSrc) || isScene}
        aside={slide.bgImageSrc ? (bgIsVideo ? 'video' : 'image') : undefined}
      >
        <div style={{ display: 'flex', gap: 6 }}>
          <button onClick={handlePickBackground} className="btn">
            {slide.bgImageSrc ? 'Replace…' : 'Pick image or video…'}
          </button>
          {(slide.bgImageSrc || slide.overlaySrc) && (
            <button onClick={swapLayers} className="btn" title="Swap the background and top layers">
              Swap
            </button>
          )}
          {slide.bgImageSrc && (
            <button onClick={() => patch({ bgImageSrc: undefined, bgVideoStart: undefined })} className="btn btn-danger">
              Delete
            </button>
          )}
        </div>

        {slide.bgImageSrc && (
          <>
            {bgIsVideo ? (
              <video
                src={slide.bgImageSrc}
                muted
                preload="metadata"
                style={styles.thumb}
                onLoadedMetadata={(e) => {
                  e.currentTarget.currentTime = slide.bgVideoStart ?? 0
                }}
              />
            ) : (
              <img src={slide.bgImageSrc} alt="Background preview" style={styles.thumb} />
            )}
            <span className="hint" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {basename(mediaUrlToPath(slide.bgImageSrc) ?? slide.bgImageSrc)}
            </span>
            <div style={styles.grid2}>
              <Select
                label="Fit"
                value={slide.bgFit ?? 'cover'}
                options={BG_FITS}
                onChange={(v) => patch({ bgFit: v === 'cover' ? undefined : (v as BgFit) })}
              />
              <Select
                label="Blend"
                value={slide.bgBlend ?? 'normal'}
                options={BLEND_MODES}
                onChange={(v) => patch({ bgBlend: v === 'normal' ? undefined : (v as BlendMode) })}
              />
              <Select
                label="Blur"
                value={slide.bgBlur ?? 'off'}
                options={['off', ...STRENGTHS]}
                onChange={(v) => patch({ bgBlur: v === 'off' ? undefined : (v as Strength) })}
              />
              {bgIsVideo && (
                <label style={styles.field}>
                  <span style={styles.label}>Clip starts at (s)</span>
                  <NumberInput
                    min={0}
                    step={0.1}
                    value={slide.bgVideoStart ?? 0}
                    onCommit={(n) => patch({ bgVideoStart: n > 0 ? n : undefined })}
                  />
                </label>
              )}
            </div>
            <Slider label="Opacity" reset={1} value={slide.bgOpacity ?? 1} min={0} max={1} step={0.05} format={pct} onChange={(v) => patch({ bgOpacity: v })} />
            <Slider label="Offset X" reset={0.5} value={slide.bgOffsetX ?? 0.5} min={0} max={1} step={0.01} format={pct} onChange={(v) => patch({ bgOffsetX: v })} />
            <Slider label="Offset Y" reset={0.5} value={slide.bgOffsetY ?? 0.5} min={0} max={1} step={0.01} format={pct} onChange={(v) => patch({ bgOffsetY: v })} />
          </>
        )}
        {(slide.bgImageSrc || slide.overlaySrc) && (
          <Slider
            label="Dim"
            value={slide.bgDim ?? (isScene ? 0.35 : 0)}
            min={0}
            max={0.9}
            step={0.05}
            format={pct}
            onChange={(v) => patch({ bgDim: v })}
          />
        )}
        <div style={{ ...styles.grid2, marginTop: 6 }}>
          <Select
            label="Pattern"
            value={slide.pattern ?? 'none'}
            options={PATTERNS}
            onChange={(v) => patch({ pattern: v === 'none' ? undefined : (v as PatternType) })}
          />
          {slide.pattern && (
            <div style={{ ...styles.field, justifyContent: 'flex-end' }}>
              <ColorField label="Pattern" value={slide.patternColor} fallback="#ffffff" onChange={(v) => patch({ patternColor: v })} />
            </div>
          )}
        </div>
      </Section>
      {/* ---------------- Top layer ---------------- */}
      <Section title="Top layer (image)" collapsible defaultOpen={false} aside={slide.overlaySrc ? 'image' : undefined}>
        <div style={{ display: 'flex', gap: 6 }}>
          <button onClick={handlePickOverlay} className="btn">
            {slide.overlaySrc ? 'Replace…' : 'Pick image…'}
          </button>
          {slide.overlaySrc && (
            <button onClick={() => patch({ overlaySrc: undefined })} className="btn btn-danger">
              Delete
            </button>
          )}
        </div>
        {overlayError && <span className="hint" style={{ color: 'var(--danger)' }}>{overlayError}</span>}
        {slide.overlaySrc && (
          <>
            <img src={slide.overlaySrc} alt="Top layer preview" style={{ ...styles.thumb, objectFit: 'contain' }} />
            <div style={styles.grid2}>
              <Select
                label="Fit"
                value={slide.overlayFit ?? 'cover'}
                options={LAYER_FITS}
                onChange={(v) => patch({ overlayFit: v === 'cover' ? undefined : (v as LayerFit) })}
              />
              <Select
                label="Blend"
                value={slide.overlayBlend ?? 'normal'}
                options={BLEND_MODES}
                onChange={(v) => patch({ overlayBlend: v === 'normal' ? undefined : (v as BlendMode) })}
              />
            </div>
            <Slider label="Opacity" reset={1} value={slide.overlayOpacity ?? 1} min={0} max={1} step={0.05} format={pct} onChange={(v) => patch({ overlayOpacity: v })} />
            <Slider label="Offset X" reset={0.5} value={slide.overlayOffsetX ?? 0.5} min={0} max={1} step={0.01} format={pct} onChange={(v) => patch({ overlayOffsetX: v })} />
            <Slider label="Offset Y" reset={0.5} value={slide.overlayOffsetY ?? 0.5} min={0} max={1} step={0.01} format={pct} onChange={(v) => patch({ overlayOffsetY: v })} />
          </>
        )}
        {!slide.overlaySrc && (
          <span className="hint">A second image on top of the background — e.g. a character cut-out (PNG with transparency) or a texture set to Screen/Multiply.</span>
        )}
      </Section>
          </>
        )}
        {tab === 'motion' && (
          <>
      {/* ---------------- Transition ---------------- */}
      <Section
        title="Transition in"
        aside={tr === 'cut' ? 'cut' : `${label(tr)}, ${trFrames}f`}
        right={tr !== 'cut' ? <ResetButton what="the transition" onClick={() => patch({ transition: undefined, transitionFrames: undefined })} /> : undefined}
      >
        <ChoiceTiles
          label="Transition"
          testId="transition-tiles"
          value={tr}
          options={TRANSITIONS}
          nameOf={label}
          columns={3}
          picture={(o, pointed) => <TransitionThumb type={o} playing={pointed} />}
          onChoose={(v) => patch({ transition: v === 'cut' ? undefined : v })}
        />
        <FrameField
          label="Length"
          disabled={tr === 'cut'}
          value={trFrames}
          max={slide.durationFrames}
          fps={fps}
          onChange={(n) => patch({ transitionFrames: n })}
        />
        {slideIndex === 0 && tr !== 'cut' && (
          <span className="hint">The first slide has nothing to transition from.</span>
        )}
        <button
          className="btn" style={{ marginTop: 6 }}
          onClick={() =>
            updateAllSlides({
              transition: slide.transition,
              transitionFrames: slide.transition ? slide.transitionFrames : undefined
            })
          }
          title="Give every slide this transition"
        >
          Use on all slides
        </button>
      </Section>
      {/* ---------------- Text animation ---------------- */}
      <Section
        title="Text animation"
        aside={anim === 'none' ? 'none' : `${label(anim)}, ${animFrames}f`}
        right={anim !== 'none' ? <ResetButton what="the text animation" onClick={() => patch({ animation: undefined, animationFrames: undefined })} /> : undefined}
      >
        <ChoiceTiles
          label="Text animation"
          testId="animation-tiles"
          value={anim}
          options={TEXT_ANIMATIONS}
          nameOf={label}
          columns={3}
          onChoose={(v) => patch({ animation: v === 'none' ? undefined : v, animationFrames: undefined })}
        />
        <FrameField
          label="Length"
          disabled={anim === 'none'}
          value={animFrames}
          max={slide.durationFrames}
          fps={fps}
          onChange={(n) => patch({ animationFrames: n })}
        />
      </Section>
      {/* ---------------- Camera ---------------- */}
      <Section
        title="Camera"
        aside={[slide.camera && label(slide.camera), slide.bgMotion && `background ${label(slide.bgMotion).toLowerCase()}`].filter(Boolean).join(', ') || 'still'}
        right={slide.camera || slide.bgMotion ? <ResetButton what="the camera" onClick={() => patch({ camera: undefined, bgMotion: undefined })} /> : undefined}
      >
        <ChoiceTiles
          label="Camera move"
          testId="camera-tiles"
          value={slide.camera ?? 'none'}
          options={CAMERA_MOVES}
          nameOf={label}
          columns={3}
          onChoose={(v) => patch({ camera: v === 'none' ? undefined : v })}
        />
        <span className="group-label" style={{ display: 'block', margin: '8px 0 4px' }}>Background</span>
        <ChoiceTiles
          label="Background motion"
          testId="bg-motion-tiles"
          value={slide.bgMotion ?? 'none'}
          options={BG_MOTIONS}
          nameOf={label}
          columns={3}
          onChoose={(v) => patch({ bgMotion: v === 'none' ? undefined : v })}
        />
      </Section>
      {/* ---------------- Sound ---------------- */}
      <Section
        title="Sound effect"
        aside={slide.sfx && slide.sfx !== 'none' ? sfxName(slide.sfx) : 'none'}
        right={slide.sfx && slide.sfx !== 'none' ? <ResetButton what="the sound" onClick={() => patch({ sfx: undefined, sfxGain: undefined, sfxOffset: undefined })} /> : undefined}
      >
        <ChoiceTiles
          label="Sound effect"
          testId="sfx-tiles"
          value={slide.sfx ?? 'none'}
          options={SFX_TYPES}
          nameOf={sfxName}
          columns={2}
          picture={(o) => (o === 'none' ? null : <Icon name={o === 'custom' ? 'folder' : 'play'} size={11} />)}
          onChoose={async (v) => {
            // Choosing a sound plays it; choosing the one already chosen plays it again
            if (v === 'custom' && !slide.sfxSrc) {
              const picked = await window.projectApi.pickAudio()
              if (!picked) return
              await loadCustomSfx(picked.mediaUrl)
              patch({ sfx: 'custom', sfxSrc: picked.mediaUrl })
              playSlideSfx({ ...slide, sfx: 'custom', sfxSrc: picked.mediaUrl }, fps, sfxVolume)
              return
            }
            patch({ sfx: v === 'none' ? undefined : v })
            if (v === 'none') return
            if (v === 'custom' && slide.sfxSrc) await loadCustomSfx(slide.sfxSrc)
            else await loadBuiltInSfx()
            playSlideSfx({ ...slide, sfx: v }, fps, sfxVolume)
          }}
        />
        {slide.sfx === 'custom' && (
          <div className="row" style={{ marginTop: 6 }}>
            <span className="row-label">File</span>
            <span
              style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12, color: 'var(--text-2)' }}
              title={slide.sfxSrc ? mediaFilePath(slide.sfxSrc) : ''}
              data-testid="sfx-file"
            >
              {slide.sfxSrc ? mediaFilePath(slide.sfxSrc).split(/[\\/]/).pop() : 'none'}
            </span>
            <button
              className="btn btn-sm"
              onClick={async () => {
                const picked = await window.projectApi.pickAudio()
                if (!picked) return
                void loadCustomSfx(picked.mediaUrl)
                patch({ sfxSrc: picked.mediaUrl })
              }}
            >
              Change…
            </button>
          </div>
        )}
        {slide.sfx && slide.sfx !== 'none' && (
          <>
            <Slider
              label="Volume"
              value={slide.sfxGain ?? 1}
              min={0}
              max={2}
              step={0.05}
              format={(v) => `${Math.round(v * 100)}%`}
              onChange={(v) => patch({ sfxGain: Math.abs(v - 1) < 0.001 ? undefined : v })}
            />
            <Slider
              label="Timing"
              value={slide.sfxOffset ?? 0}
              min={-1.5}
              max={1.5}
              step={1 / fps}
              format={(v) => (Math.abs(v) < 0.001 ? 'on the cut' : `${v > 0 ? '+' : '−'}${Math.abs(v).toFixed(2)} s`)}
              onChange={(v) => patch({ sfxOffset: Math.abs(v) < 0.001 ? undefined : Math.round(v * 1000) / 1000 })}
            />
            <p className="hint" style={{ margin: '2px 0 0' }}>
              {slide.sfx === 'whoosh' || slide.sfx === 'swish'
                ? 'Starts a moment early so the rush lands on the cut; Timing moves it.'
                : 'Timing moves the sound before (−) or after (+) the slide starts.'}
            </p>
          </>
        )}
      </Section>
          </>
        )}
      </div>
    </aside>
  )
}

/* ------------------------------------------------------------------ */

function TextField({
  label: text,
  value,
  placeholder,
  multiline,
  onChange
}: {
  label: string
  value: string | undefined
  placeholder?: string
  multiline?: boolean
  onChange: (v: string | undefined) => void
}): JSX.Element {
  return (
    <label className="row" style={multiline ? { alignItems: 'start' } : undefined}>
      <span className="row-label" title={text} style={multiline ? { paddingTop: 6 } : undefined}>
        {text}
      </span>
      {multiline ? (
        <textarea rows={2} value={value ?? ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value || undefined)} />
      ) : (
        <input type="text" value={value ?? ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value || undefined)} />
      )}
    </label>
  )
}

const pct = (v: number) => `${Math.round(v * 100)}%`

function Select({
  label: text,
  value,
  options,
  onChange
}: {
  label: string
  value: string
  options: readonly string[]
  onChange: (v: string) => void
}): JSX.Element {
  return (
    <label className="row">
      <span className="row-label" title={text}>
        {text}
      </span>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o} value={o}>
            {label(o)}
          </option>
        ))}
      </select>
    </label>
  )
}

/** A few choices side by side, all in view: what a short drop-down holds */
function SegRow({ label: text, value, options, onChange, testId }: { label: string; value: string; options: readonly string[]; onChange: (v: string) => void; testId?: string }): JSX.Element {
  return (
    <div className="row">
      <span className="row-label" title={text}>
        {text}
      </span>
      <div className="seg" role="radiogroup" aria-label={text} data-testid={testId} style={{ flex: 1 }}>
        {options.map((o) => (
          <button key={o} role="radio" aria-checked={o === value} className={o === value ? 'is-on' : ''} onClick={() => onChange(o)} data-choice={o} title={label(o)}>
            <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{label(o)}</span>
          </button>
        ))}
      </div>
    </div>
  )
}

function FrameField({
  label: text,
  value,
  max,
  fps,
  disabled,
  onChange
}: {
  label: string
  value: number
  max: number
  fps: number
  disabled?: boolean
  onChange: (n: number) => void
}): JSX.Element {
  return (
    <label className="row" style={{ gridTemplateColumns: '82px 74px minmax(0, 1fr)', opacity: disabled ? 0.45 : 1 }}>
      <span className="row-label" title={text}>
        {text}
      </span>
      <NumberInput
        min={1}
        max={Math.max(1, max)}
        integer
        disabled={disabled}
        value={value || 1}
        onCommit={onChange}
      />
      <span className="num" style={{ textAlign: 'left' }}>
        frames, {(value / fps).toFixed(2)} s
      </span>
    </label>
  )
}

const styles: Record<string, React.CSSProperties> = {
  panel: {
    flex: 1,
    minHeight: 0,
    color: 'var(--text)',
    display: 'flex',
    flexDirection: 'column'
  },
  header: {
    display: 'flex',
    gap: 6,
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: '10px 8px 8px 14px',
    flex: 'none'
  },
  durationBar: { display: 'flex', flexDirection: 'column', gap: 6, padding: '0 14px 10px', flex: 'none' },
  body: { flex: 1, minHeight: 0, overflowY: 'auto', padding: '10px 14px 16px', display: 'flex', flexDirection: 'column', gap: 6 },
  label: { fontSize: 12, color: 'var(--text-2)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
  field: { display: 'grid', gridTemplateColumns: '82px minmax(0, 1fr)', alignItems: 'center', gap: 8, minHeight: 28, minWidth: 0 },
  grid2: { display: 'flex', flexDirection: 'column', gap: 6 },
  panelCard: {
    display: 'flex',
    flexDirection: 'column',
    gap: 6,
    padding: 8,
    borderRadius: 'var(--radius-lg)',
    background: 'var(--bg-2)'
  },
  rowBetween: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 },
  thumb: {
    width: '100%',
    height: 110,
    objectFit: 'cover',
    borderRadius: 'var(--radius)',
    background: '#000'
  }
}

/** Local file path inside a media:// URL (for showing the file name) */
function mediaFilePath(src: string): string {
  const m = /^media:\/\/local\?path=(.*)$/.exec(src)
  try {
    return decodeURIComponent(m ? m[1] : src)
  } catch {
    return src
  }
}
