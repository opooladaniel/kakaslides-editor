import { ProfileCard, ProfileStat, Slide, TierList, isHexColor, isVideoSrc, tierItemsInOrder } from '../types/slide'
import { NumberInput } from './fields'
import { useEditorStore } from '../store/useEditorStore'
import { useUiStore } from '../store/useUiStore'
import { tierRevealLength } from '../utils/cards'
import { Section } from './Section'
import { Icon } from './Icon'

/** Character card fields (Text tab, layout 'profile'). The slide's own text is the name. */
export function ProfileEditor({ slide }: { slide: Slide }): JSX.Element {
  const updateSlide = useEditorStore((s) => s.updateSlide)
  const p: ProfileCard = slide.profile ?? {}
  const set = (patch: Partial<ProfileCard>, key?: string) => updateSlide(slide.id, { profile: { ...p, ...patch } }, key)
  const stats = p.stats ?? []
  const setStat = (i: number, patch: Partial<ProfileStat>) =>
    set({ stats: stats.map((s, k) => (k === i ? { ...s, ...patch } : s)) }, `stat-${i}-${Object.keys(patch).join()}`)

  const pickPortrait = async () => {
    const picked = await window.projectApi.pickImage()
    if (picked && !isVideoSrc(picked.mediaUrl)) set({ portraitSrc: picked.mediaUrl })
  }

  return (
    <>
      <Section title="Character card">
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <div style={styles.portrait}>
            {p.portraitSrc ? <img src={p.portraitSrc} alt="" style={styles.portraitImg} /> : <Icon name="image" size={20} />}
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: 0 }}>
            <button className="btn btn-sm" onClick={() => void pickPortrait()} data-testid="pick-portrait">
              {p.portraitSrc ? 'Replace portrait…' : 'Pick portrait…'}
            </button>
            {p.portraitSrc && (
              <button className="btn btn-sm btn-danger" onClick={() => set({ portraitSrc: undefined })}>
                Remove
              </button>
            )}
          </div>
        </div>
        <Field label="Title" value={p.title} placeholder="The Sword Saint" onChange={(v) => set({ title: v }, 'p-title')} />
        <Field label="Rank" value={p.rank} placeholder="S-rank" onChange={(v) => set({ rank: v }, 'p-rank')} />
        <Field label="Bio" value={p.bio} placeholder="One or two short lines" multiline onChange={(v) => set({ bio: v }, 'p-bio')} />
        <div className="row">
          <span className="row-label">Portrait</span>
          <div className="seg">
            {(['left', 'right'] as const).map((side) => (
              <button key={side} className={(p.side ?? 'left') === side ? 'is-on' : ''} onClick={() => set({ side })}>
                {side === 'left' ? 'Left' : 'Right'}
              </button>
            ))}
          </div>
        </div>
        <div className="row">
          <span className="row-label">Accent</span>
          <div className="row-value">
            <input
              type="color"
              value={(isHexColor(p.accent) ? p.accent : '#E0B84A').toLowerCase()}
              onChange={(e) => set({ accent: e.target.value }, 'p-accent')}
              aria-label="Accent colour"
              style={{ flex: 'none' }}
            />
            <span className="num" style={{ textAlign: 'left' }}>
              {(p.accent ?? '#E0B84A').toUpperCase()}
            </span>
          </div>
        </div>
      </Section>

      <Section title="Stats" aside={`${stats.length} of 8`}>
        {stats.map((st, i) => (
          <div key={i} style={styles.statRow}>
            <input type="text" value={st.label} placeholder="Strength" onChange={(e) => setStat(i, { label: e.target.value.slice(0, 40) })} aria-label="Stat name" />
            <NumberInput
              min={0}
              max={100}
              value={st.value}
              integer
              onCommit={(n) => setStat(i, { value: n })}
              aria-label="Stat value (0 to 100)"
              title="Bar length, 0 to 100"
            />
            <input
              type="text"
              value={st.text ?? ''}
              placeholder={String(st.value)}
              onChange={(e) => setStat(i, { text: e.target.value.slice(0, 20) || undefined })}
              aria-label="Shown as"
              title='Shown instead of the number, e.g. "SSS" or "∞"'
            />
            <button className="icon-btn" style={{ width: 24, height: 24 }} onClick={() => set({ stats: stats.filter((_, k) => k !== i) })} aria-label="Remove stat" title="Remove stat">
              <Icon name="x" size={12} />
            </button>
          </div>
        ))}
        {stats.length > 0 && <span className="hint">Name, bar length (0–100) and what it shows instead of the number (optional)</span>}
        <button
          className="btn btn-sm"
          disabled={stats.length >= 8}
          onClick={() => set({ stats: [...stats, { label: '', value: 50 }] })}
          style={{ alignSelf: 'flex-start' }}
        >
          <Icon name="plus" size={12} /> Add stat
        </button>
        <span className="hint">
          The card animates in when the slide has a text animation (Motion tab): the portrait, then the name, then the
          bars fill.
        </span>
      </Section>
    </>
  )
}

/** Tier list summary and reveal settings (Text tab, layout 'tierlist'); ranking happens on the tier board. */
export function TierEditor({ slide }: { slide: Slide }): JSX.Element {
  const updateSlide = useEditorStore((s) => s.updateSlide)
  const fps = useEditorStore((s) => s.fps)
  const open = useUiStore((s) => s.openTierBoard)
  const boardOpen = useUiStore((s) => s.tierBoardSlideId === slide.id)
  const t: TierList | undefined = slide.tiers
  const count = t ? tierItemsInOrder(t).length : 0
  const need = t ? tierRevealLength(t, fps) : 0
  const reveal = t?.reveal ?? 0
  const setReveal = (n: number) => t && updateSlide(slide.id, { tiers: { ...t, reveal: n || undefined } })

  return (
    <Section title="Tier list" aside={`${t?.rows.length ?? 0} tiers, ${count} ranked`}>
      <button className="btn" onClick={() => open(slide.id)} disabled={boardOpen} data-testid="open-tier-board">
        {boardOpen ? 'Tier board is open' : 'Open the tier board'}
      </button>
      <label className="row">
        <span className="row-label">Reveal</span>
        <select value={reveal} onChange={(e) => setReveal(Number(e.target.value))} data-testid="tier-reveal">
          <option value={0}>All at once</option>
          <option value={Math.round(fps * 0.2)}>One by one, fast</option>
          <option value={Math.round(fps * 0.5)}>One by one</option>
          <option value={Math.round(fps * 1)}>One by one, slow</option>
          {![0, Math.round(fps * 0.2), Math.round(fps * 0.5), Math.round(fps)].includes(reveal) && <option value={reveal}>Every {reveal} frames</option>}
        </select>
      </label>
      {reveal > 0 && (
        <>
          <span className="hint">
            Items pop in from the top tier down. Revealing all {count} takes {(need / fps).toFixed(1)} s
            {slide.durationFrames < need ? `; this slide is only ${(slide.durationFrames / fps).toFixed(1)} s.` : '.'}
          </span>
          {slide.durationFrames !== need && (
            <button className="btn btn-sm" style={{ alignSelf: 'flex-start' }} onClick={() => updateSlide(slide.id, { durationFrames: need })}>
              Make the slide {(need / fps).toFixed(1)} s long
            </button>
          )}
        </>
      )}
    </Section>
  )
}

function Field({
  label,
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
      <span className="row-label" style={multiline ? { paddingTop: 6 } : undefined}>
        {label}
      </span>
      {multiline ? (
        <textarea rows={2} value={value ?? ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value || undefined)} />
      ) : (
        <input type="text" value={value ?? ''} placeholder={placeholder} onChange={(e) => onChange(e.target.value || undefined)} />
      )}
    </label>
  )
}

const styles: Record<string, React.CSSProperties> = {
  portrait: {
    width: 64,
    height: 80,
    borderRadius: 8,
    background: 'var(--bg-2)',
    border: '1px solid var(--line-2)',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    color: 'var(--text-3)',
    overflow: 'hidden',
    flex: 'none'
  },
  portraitImg: { width: '100%', height: '100%', objectFit: 'cover', display: 'block' },
  statRow: { display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 54px 54px 24px', gap: 4, alignItems: 'center' }
}
