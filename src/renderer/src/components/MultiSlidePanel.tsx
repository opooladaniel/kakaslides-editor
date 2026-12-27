import { useEditorStore } from '../store/useEditorStore'
import { NumberInput } from './fields'
import { FONT_LABELS, PRESET_THEMES } from '../renderer/renderSlide'
import {
  DEFAULT_TRANSITION_FRAMES,
  FONT_CHOICES,
  FontChoice,
  SFX_TYPES,
  SFX_LABELS,
  SfxType,
  Slide,
  SlidePreset,
  TEXT_ANIMATIONS,
  TRANSITIONS,
  TextAnimation,
  TransitionType
} from '../types/slide'
import { Section } from './Section'
import { Icon } from './Icon'
import { lookFields } from '../utils/looks'
import { LookList, SaveTemplateButton } from './LibraryLists'

const PRESETS: SlidePreset[] = ['black', 'red', 'white', 'scene']
const QUICK_FRAMES = [3, 4, 6, 12, 30, 60]
const MIXED = '__mixed__'

// The list of what counts as a slide's look lives in utils/looks.ts (shared with saved looks)
export { lookFields }

/** Edits several selected slides at once (Ctrl/Shift-click on the timeline). */
export function MultiSlidePanel(): JSX.Element {
  const slides = useEditorStore((s) => s.slides)
  const ids = useEditorStore((s) => s.selectedIds)
  const primaryId = useEditorStore((s) => s.selectedSlideId)
  const fps = useEditorStore((s) => s.fps)
  const st = useEditorStore.getState
  const sel = slides.filter((s) => ids.includes(s.id))
  const primary = sel.find((s) => s.id === primaryId) ?? sel[0]
  const primaryIndex = slides.findIndex((s) => s.id === primary?.id)
  const set = (patch: Partial<Slide> | ((s: Slide) => Partial<Slide>)) => st().updateSlides(ids, patch)
  const common = <K extends keyof Slide>(k: K, fallback: Slide[K]): Slide[K] | typeof MIXED => {
    const vals = new Set(sel.map((s) => JSON.stringify(s[k] ?? fallback)))
    return vals.size === 1 ? (sel[0][k] ?? fallback) : MIXED
  }
  const dur = common('durationFrames', 30)
  const totalFrames = sel.reduce((n, s) => n + s.durationFrames, 0)
  const tr = common('transition', 'cut')

  return (
    <aside style={styles.panel} data-testid="multi-panel">
      <div style={styles.header}>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <span style={{ fontSize: 13, fontWeight: 500 }}>{sel.length} slides selected</span>
          <span style={{ fontSize: 11, color: 'var(--text-3)' }}>
            {(totalFrames / fps).toFixed(2)} s together. Esc clears the selection.
          </span>
        </div>
        <button className="btn btn-sm btn-ghost" onClick={() => useEditorStore.setState({ selectedIds: [] })}>
          Clear
        </button>
      </div>
      <div style={styles.body}>
        <Section title="Duration" aside={dur === MIXED ? 'mixed' : `${(Number(dur) / fps).toFixed(2)} s each`}>
          <div className="row" style={{ gridTemplateColumns: '82px 74px minmax(0, 1fr)' }}>
            <span className="row-label">Each</span>
            <NumberInput
              min={1}
              max={36000}
              integer
              value={dur === MIXED ? NaN : Number(dur)}
              placeholder="mixed"
              aria-label="Duration of each selected slide in frames"
              onCommit={(n) => set({ durationFrames: n })}
            />
            <span className="num" style={{ textAlign: 'left' }}>
              frames
            </span>
          </div>
          <div style={{ display: 'flex', gap: 4, paddingLeft: 90 }}>
            {QUICK_FRAMES.map((f) => (
              <button key={f} className={`btn btn-sm${dur === f ? ' is-on' : ''}`} style={{ flex: 1, padding: 0 }} onClick={() => set({ durationFrames: f })}>
                {f}f
              </button>
            ))}
          </div>
          <button
            className="btn btn-sm"
            style={{ alignSelf: 'flex-start', marginLeft: 90 }}
            title="Keep their total length but give every selected slide the same share"
            onClick={() => {
              const each = Math.max(1, Math.round(totalFrames / sel.length))
              set({ durationFrames: each })
            }}
          >
            Share the time equally
          </button>
        </Section>

        <Section title="Look">
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 6 }}>
            {PRESETS.map((p) => (
              <button
                key={p}
                onClick={() => set({ preset: p, customBgColor: undefined, customTextColor: undefined })}
                style={{
                  height: 30,
                  fontSize: 11,
                  textTransform: 'capitalize',
                  border: 'none',
                  borderRadius: 6,
                  cursor: 'pointer',
                  background: p === 'scene' ? '#3a3a3a' : PRESET_THEMES[p].bg,
                  color: p === 'scene' ? '#fff' : PRESET_THEMES[p].text,
                  boxShadow: common('preset', 'black') === p ? '0 0 0 2px var(--bg-1), 0 0 0 4px var(--accent)' : 'inset 0 0 0 1px rgba(var(--tint), 0.12)'
                }}
              >
                {p}
              </button>
            ))}
          </div>
          {primary && (
            <button
              className="btn btn-sm"
              style={{ alignSelf: 'flex-start' }}
              title="Copy colours, fonts, background, motion and transition from that slide (not its words or timing)"
              onClick={() => {
                const look = lookFields(primary)
                set((s) => {
                  // Drop look fields the source doesn't have, so the others match it exactly
                  const clear: Partial<Slide> = {}
                  for (const k of Object.keys(lookFields(s))) if (!(k in look)) (clear as Record<string, unknown>)[k] = undefined
                  return { ...clear, ...look }
                })
              }}
              data-testid="match-look"
            >
              Match the look of slide {primaryIndex + 1}
            </button>
          )}
          <Choice
            label="Font"
            value={common('font', 'mincho')}
            options={FONT_CHOICES}
            labels={FONT_LABELS}
            onChange={(v) => set({ font: v === 'mincho' ? undefined : (v as FontChoice) })}
          />
          <label className="check" style={{ paddingLeft: 90 }}>
            <input
              type="checkbox"
              checked={common('transparentBg', false) === true}
              ref={(el) => {
                if (el) el.indeterminate = common('transparentBg', false) === MIXED
              }}
              onChange={(e) => set({ transparentBg: e.target.checked || undefined })}
            />
            Transparent background
          </label>
        </Section>

        <Section title="Saved looks" collapsible>
          <LookList />
        </Section>

        <Section title="Motion and sound">
          <Choice
            label="Animation"
            value={common('animation', 'none')}
            options={TEXT_ANIMATIONS}
            onChange={(v) => set({ animation: v === 'none' ? undefined : (v as TextAnimation), animationFrames: undefined })}
          />
          <Choice
            label="Transition"
            value={tr}
            options={TRANSITIONS}
            onChange={(v) =>
              set({
                transition: v === 'cut' ? undefined : (v as TransitionType),
                transitionFrames: v === 'cut' ? undefined : DEFAULT_TRANSITION_FRAMES
              })
            }
          />
          <Choice
            label="Sound"
            value={common('sfx', 'none')}
            options={SFX_TYPES.filter((t) => t !== 'custom')}
            labels={SFX_LABELS}
            onChange={(v) => set({ sfx: v as SfxType })}
          />
        </Section>

        <Section title="Arrange">
          <SaveTemplateButton block={false} />
          <button
            className="btn btn-sm btn-danger"
            style={{ alignSelf: 'flex-start' }}
            disabled={sel.length >= slides.length}
            onClick={() => st().deleteSlides(ids)}
            data-testid="delete-selected"
          >
            <Icon name="trash" size={13} /> Delete {sel.length} slides
          </button>
          <span className="hint">Ctrl+click adds or removes a slide, Shift+click selects a run, Ctrl+A selects all.</span>
        </Section>
      </div>
    </aside>
  )
}

function Choice({
  label,
  value,
  options,
  labels,
  onChange
}: {
  label: string
  value: string | undefined | typeof MIXED
  options: readonly string[]
  labels?: Record<string, string>
  onChange: (v: string) => void
}): JSX.Element {
  return (
    <label className="row">
      <span className="row-label">{label}</span>
      <select value={value ?? ''} onChange={(e) => e.target.value !== MIXED && onChange(e.target.value)}>
        {value === MIXED && <option value={MIXED}>Mixed</option>}
        {options.map((o) => (
          <option key={o} value={o}>
            {labels?.[o] ?? o.charAt(0).toUpperCase() + o.slice(1).replace(/-/g, ' ')}
          </option>
        ))}
      </select>
    </label>
  )
}

const styles: Record<string, React.CSSProperties> = {
  panel: { flex: 1, minHeight: 0, color: 'var(--text)', display: 'flex', flexDirection: 'column' },
  header: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 10px 10px 14px', flex: 'none' },
  body: { flex: 1, minHeight: 0, overflowY: 'auto', padding: '0 14px 16px', display: 'flex', flexDirection: 'column', gap: 6 }
}
