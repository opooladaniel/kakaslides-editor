import { useEditorStore, getSlideAtFrame, getSlideStartFrame } from '../store/useEditorStore'
import { FONT_LABELS } from '../renderer/renderSlide'
import { FONT_CHOICES, FontChoice } from '../types/slide'
import { EASE_LABELS, EASES, Ease, LayerTransform, MOTION_FX, MOTION_PRESETS, MotionFx, OverlayLayer, keyframeAt, transformAt } from '../types/layer'
import { Section } from './Section'
import { ColorField, Slider, NumberInput } from './fields'
import { Icon } from './Icon'

/** Edits the selected text / image layer: content, position & keyframes, timing, order. */
export function LayerInspector(): JSX.Element | null {
  const layer = useEditorStore((s) => s.layers.find((l) => l.id === s.selectedLayerId))
  const index = useEditorStore((s) => s.layers.findIndex((l) => l.id === s.selectedLayerId))
  const count = useEditorStore((s) => s.layers.length)
  const currentFrame = useEditorStore((s) => s.currentFrame)
  const fps = useEditorStore((s) => s.fps)
  const st = useEditorStore.getState
  if (!layer) return null

  const local = currentFrame - layer.start
  const inside = local >= 0 && local < layer.duration
  const t = transformAt(layer, Math.max(0, Math.min(layer.duration - 1, local)))
  const kfs = layer.keyframes ?? []
  const here = inside ? keyframeAt(layer, local) : undefined
  const prevKf = [...kfs].reverse().find((k) => layer.start + k.frame < currentFrame)
  const nextKf = kfs.find((k) => layer.start + k.frame > currentFrame)
  const patch = (p: Partial<OverlayLayer>) => st().updateLayer(layer.id, p)
  const setTf = (p: Partial<LayerTransform>) => st().setLayerTransform(layer.id, p)
  const isText = layer.kind === 'text'
  const isMotion = layer.kind === 'motion'
  const preset = isMotion && layer.fx ? MOTION_PRESETS[layer.fx] : null
  const sec = (f: number) => (f / fps).toFixed(2)

  return (
    <aside style={styles.panel} data-testid="layer-panel">
      <div style={styles.header}>
        <div style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          <span style={{ fontSize: 13, fontWeight: 500 }}>{isText ? 'Text layer' : isMotion ? 'Motion graphic' : layer.role === 'brand-logo' ? 'Brand logo' : 'Image layer'}</span>
          <span style={{ fontSize: 11, color: 'var(--text-3)' }}>
            {sec(layer.start)} to {sec(layer.start + layer.duration)} s, layer {index + 1} of {count}
          </span>
        </div>
        <button className="icon-btn" onClick={() => st().selectLayer(null)} title="Back to the slide (Esc)" aria-label="Close layer">
          <Icon name="x" size={14} />
        </button>
      </div>
      <div style={styles.body}>
        {isMotion && preset && layer.fx ? (
          <Section title="Motion graphic">
            <label className="row">
              <span className="row-label">Effect</span>
              <select
                value={layer.fx}
                data-testid="motion-fx"
                onChange={(e) => {
                  const fx = e.target.value as MotionFx
                  const p = MOTION_PRESETS[fx]
                  patch({ fx, color: p.color, color2: p.color2, size: p.size, amount: p.amount, text: p.text, value: p.value })
                }}
              >
                {MOTION_FX.map((fx) => (
                  <option key={fx} value={fx}>
                    {MOTION_PRESETS[fx].group}: {MOTION_PRESETS[fx].label}
                  </option>
                ))}
              </select>
            </label>
            <p className="hint" style={{ margin: '0 0 2px 90px' }}>{preset.hint}.</p>
            <ColorField label="Colour" value={layer.color} fallback={preset.color} onChange={(v) => patch({ color: v ?? preset.color })} />
            {preset.color2 && <ColorField label="Second colour" value={layer.color2} fallback={preset.color2} onChange={(v) => patch({ color2: v ?? preset.color2 })} />}
            <Slider label="Amount" value={layer.amount ?? preset.amount} min={0} max={1} step={0.01} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => patch({ amount: v })} />
            <Slider label="Speed" reset={1} value={layer.speed ?? 1} min={0.1} max={3} step={0.05} format={(v) => `${v.toFixed(2)}×`} onChange={(v) => patch({ speed: v })} />
            {!preset.fullFrame && <Slider label="Size" value={layer.size ?? preset.size} min={0.05} max={1.5} step={0.01} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => patch({ size: v })} />}
            {preset.text !== undefined && (
              <label className="row" style={{ alignItems: 'flex-start' }}>
                <span className="row-label">{layer.fx === 'counter' ? 'Label' : 'Labels'}</span>
                <textarea value={layer.text ?? ''} onChange={(e) => patch({ text: e.target.value })} rows={layer.fx === 'ladder' ? 5 : 2} style={{ flex: 1, resize: 'vertical' }} aria-label="Labels" />
              </label>
            )}
            {preset.valueLabel && (
              <NumberRow label={preset.valueLabel} value={layer.value ?? preset.value ?? 0} step={1} suffix="" onChange={(v) => patch({ value: Math.round(v) })} />
            )}
            <div style={{ display: 'flex', gap: 6, paddingLeft: 90 }}>
              <button className="btn btn-sm" onClick={() => patch({ seed: Math.floor(Math.random() * 100000) })} title="A different random layout of the same effect">
                <Icon name="shuffle" size={13} /> Shuffle
              </button>
            </div>
            {preset.fullFrame && <p className="hint" style={{ margin: '2px 0 0' }}>Covers the whole frame. Select it on the timeline.</p>}
          </Section>
        ) : isText ? (
          <Section title="Text">
            <textarea
              value={layer.text ?? ''}
              onChange={(e) => patch({ text: e.target.value })}
              rows={3}
              data-testid="layer-text"
              style={{ width: '100%', resize: 'vertical', boxSizing: 'border-box' }}
              aria-label="Layer text"
            />
            <label className="row">
              <span className="row-label">Font</span>
              <select value={layer.font ?? 'gothic'} onChange={(e) => patch({ font: e.target.value as FontChoice })}>
                {FONT_CHOICES.map((f) => (
                  <option key={f} value={f}>
                    {FONT_LABELS[f]}
                  </option>
                ))}
              </select>
            </label>
            <Slider label="Size" value={layer.size ?? 0.08} min={0.02} max={0.3} step={0.005} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => patch({ size: v })} />
            <label className="check" title="When a line is too wide, the text gets smaller until it fits, instead of running off the picture">
              <input type="checkbox" checked={Boolean(layer.fitWidth)} onChange={(e) => patch({ fitWidth: e.target.checked ? 0.9 : undefined })} data-testid="layer-fit" />
              Shrink to fit the picture
            </label>
            {Boolean(layer.fitWidth) && (
              <Slider
                label="Fit within"
                value={layer.fitWidth ?? 0.9}
                min={0.2}
                max={1}
                step={0.01}
                format={(v) => `${Math.round(v * 100)}% of the width`}
                onChange={(v) => patch({ fitWidth: v })}
              />
            )}
            <ColorField label="Colour" value={layer.color} fallback="#FFFFFF" onChange={(v) => patch({ color: v })} />
            <Slider label="Outline" value={layer.stroke ?? 0} min={0} max={0.25} step={0.01} format={(v) => (v ? `${Math.round(v * 100)}%` : 'off')} onChange={(v) => patch({ stroke: v > 0 ? v : undefined })} />
            {Boolean(layer.stroke) && <ColorField label="Outline colour" value={layer.strokeColor} fallback="#000000" onChange={(v) => patch({ strokeColor: v })} />}
            <label className="check" style={{ paddingLeft: 90 }}>
              <input type="checkbox" checked={Boolean(layer.shadow)} onChange={(e) => patch({ shadow: e.target.checked || undefined })} />
              Shadow
            </label>
            <label className="check" style={{ paddingLeft: 90 }}>
              <input type="checkbox" checked={Boolean(layer.boxColor)} onChange={(e) => patch({ boxColor: e.target.checked ? '#000000' : undefined })} />
              Box behind the text
            </label>
            {layer.boxColor && <ColorField label="Box colour" value={layer.boxColor} fallback="#000000" onChange={(v) => patch({ boxColor: v ?? '#000000' })} />}
          </Section>
        ) : (
          <Section title="Image">
            <div className="row">
              <span className="row-label">File</span>
              <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12, color: 'var(--text-2)' }}>
                {fileName(layer.src)}
              </span>
              <button
                className="btn btn-sm"
                onClick={async () => {
                  const r = await window.projectApi.pickImage()
                  if (r && !/\.(mp4|webm|mov|m4v|mkv)$/i.test(r.filePath)) patch({ src: r.mediaUrl })
                }}
              >
                Replace…
              </button>
            </div>
            <Slider label="Width" value={layer.width ?? 0.35} min={0.03} max={1.5} step={0.01} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => patch({ width: v })} />
            <Slider
              label="Outline"
              value={layer.stroke ?? 0}
              min={0}
              max={0.06}
              step={0.005}
              format={(v) => (v ? `${(v * 100).toFixed(1)}%` : 'off')}
              onChange={(v) => patch({ stroke: v > 0 ? v : undefined })}
            />
            {Boolean(layer.stroke) && <ColorField label="Outline colour" value={layer.strokeColor} fallback="#FFFFFF" onChange={(v) => patch({ strokeColor: v })} />}
            <label className="check" style={{ paddingLeft: 90 }}>
              <input type="checkbox" checked={Boolean(layer.shadow)} onChange={(e) => patch({ shadow: e.target.checked || undefined })} data-testid="image-shadow" />
              Shadow
            </label>
            <span className="hint">An outline follows the shape of a cut-out (a PNG with a see-through background), like a sticker.</span>
          </Section>
        )}

        <Section title="Position and motion" aside={kfs.length ? `${kfs.length} keyframe${kfs.length === 1 ? '' : 's'}` : 'still'}>
          <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 4 }}>
            <button className="icon-btn" disabled={!prevKf} onClick={() => prevKf && st().setCurrentFrame(layer.start + prevKf.frame)} title="Previous keyframe" aria-label="Previous keyframe">
              <Icon name="chevron-left" size={14} />
            </button>
            <button
              className={`btn btn-sm${here ? ' is-on' : ''}`}
              disabled={!inside}
              onClick={() => st().toggleKeyframe(layer.id)}
              data-testid="toggle-keyframe"
              style={{ flex: 1 }}
              title={here ? 'Remove the keyframe at the playhead' : 'Remember the current position/size/turn/opacity at the playhead'}
            >
              <span style={{ display: 'inline-block', width: 8, height: 8, transform: 'rotate(45deg)', background: here ? 'var(--now)' : 'transparent', border: `1.5px solid ${here ? 'var(--now)' : 'var(--text-2)'}`, marginRight: 6 }} />
              {here ? 'Remove keyframe' : 'Add keyframe'}
            </button>
            <button className="icon-btn" disabled={!nextKf} onClick={() => nextKf && st().setCurrentFrame(layer.start + nextKf.frame)} title="Next keyframe" aria-label="Next keyframe">
              <Icon name="chevron-right" size={14} />
            </button>
          </div>
          {!inside && <p className="hint" style={{ margin: '0 0 4px' }}>Move the playhead into this layer to change where it is.</p>}
          <fieldset disabled={!inside} style={{ border: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
            <Slider label="Left ↔ right" reset={0.5} value={t.x} min={-0.25} max={1.25} step={0.001} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setTf({ x: v })} />
            <Slider label="Up ↕ down" reset={0.5} value={t.y} min={-0.25} max={1.25} step={0.001} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setTf({ y: v })} />
            <Slider label="Scale" reset={1} value={t.scale} min={0.05} max={5} step={0.01} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setTf({ scale: v })} />
            <Slider label="Rotation" reset={0} value={t.rotation} min={-180} max={180} step={1} format={(v) => `${Math.round(v)}°`} onChange={(v) => setTf({ rotation: v })} />
            <Slider label="Opacity" reset={1} value={t.opacity} min={0} max={1} step={0.01} format={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setTf({ opacity: v })} />
            <div style={{ display: 'flex', gap: 6, paddingLeft: 90 }}>
              <button className="btn btn-sm" onClick={() => setTf({ x: 0.5, y: 0.5 })}>
                Centre
              </button>
              <button className="btn btn-sm" onClick={() => setTf({ scale: 1, rotation: 0, opacity: 1 })}>
                Reset size, turn
              </button>
            </div>
          </fieldset>
          {here && nextKf && (
            <label className="row">
              <span className="row-label">To next key</span>
              <select value={here.ease ?? 'ease-in-out'} onChange={(e) => st().setKeyframeEase(layer.id, here.frame, e.target.value as Ease)} data-testid="keyframe-ease">
                {EASES.map((e) => (
                  <option key={e} value={e}>
                    {EASE_LABELS[e]}
                  </option>
                ))}
              </select>
            </label>
          )}
          <p className="hint" style={{ margin: '2px 0 0' }}>
            {kfs.length
              ? 'Changes at the playhead set a keyframe there. Drag the box on the preview to move it.'
              : 'Drag the box on the preview to move it. Add a keyframe, move the playhead and change something to animate it.'}
          </p>
        </Section>

        <Section title="Timing">
          <NumberRow label="Starts at" value={layer.start / fps} step={1 / fps} suffix="s" onChange={(v) => st().retimeLayer(layer.id, Math.round(v * fps), layer.duration, 'move')} />
          <NumberRow
            label="Length"
            min={1 / fps}
            value={layer.duration / fps}
            step={1 / fps}
            suffix="s"
            onChange={(v) => st().retimeLayer(layer.id, layer.start, Math.max(1, Math.round(v * fps)), 'trim-end')}
          />
          <Slider label="Fade in" value={layer.fadeIn ?? 0} min={0} max={Math.min(60, layer.duration)} step={1} format={(v) => (v ? `${v}f` : 'off')} onChange={(v) => patch({ fadeIn: v || undefined })} />
          <Slider label="Fade out" value={layer.fadeOut ?? 0} min={0} max={Math.min(60, layer.duration)} step={1} format={(v) => (v ? `${v}f` : 'off')} onChange={(v) => patch({ fadeOut: v || undefined })} />
          <button
            className="btn btn-sm"
            style={{ alignSelf: 'flex-start', marginLeft: 90 }}
            onClick={() => {
              const s = st()
              const at = getSlideAtFrame(s.slides, s.currentFrame)
              if (!at) return
              const start = getSlideStartFrame(s.slides, at.index)
              s.retimeLayer(layer.id, start, Math.max(1, at.slide.durationFrames), 'move')
            }}
            title="Start and end with the slide under the playhead"
          >
            Match the slide under the playhead
          </button>
        </Section>

        <Section title="Arrange">
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button className="btn btn-sm" disabled={index >= count - 1} onClick={() => st().moveLayerZ(layer.id, 1)}>
              Bring forward
            </button>
            <button className="btn btn-sm" disabled={index <= 0} onClick={() => st().moveLayerZ(layer.id, -1)}>
              Send backward
            </button>
            <button className="btn btn-sm" onClick={() => st().duplicateLayer(layer.id)}>
              Duplicate
            </button>
            <button className="btn btn-sm btn-danger" onClick={() => st().deleteLayer(layer.id)} data-testid="delete-layer">
              Delete layer
            </button>
          </div>
        </Section>
      </div>
    </aside>
  )
}

function NumberRow({ label, value, step, suffix, onChange, min = 0 }: { label: string; value: number; step: number; suffix: string; onChange: (v: number) => void; min?: number }): JSX.Element {
  return (
    <label className="row">
      <span className="row-label">{label}</span>
      <div className="row-value">
        <NumberInput className="num" min={min} step={step} value={Number(value.toFixed(2))} onCommit={onChange} style={{ width: 80 }} />
        <span style={{ fontSize: 12, color: 'var(--text-3)' }}>{suffix}</span>
      </div>
    </label>
  )
}

function fileName(src: string | undefined): string {
  if (!src) return 'none'
  const m = /^media:\/\/local\?path=(.*)$/.exec(src)
  try {
    return decodeURIComponent(m ? m[1] : src).split(/[\\/]/).pop() ?? src
  } catch {
    return src
  }
}

const styles: Record<string, React.CSSProperties> = {
  panel: { flex: 1, minHeight: 0, color: 'var(--text)', display: 'flex', flexDirection: 'column' },
  header: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 10px 10px 14px', flex: 'none' },
  body: { flex: 1, minHeight: 0, overflowY: 'auto', padding: '0 14px 16px', display: 'flex', flexDirection: 'column', gap: 6 }
}
