import { useEffect, useRef, useState } from 'react'
import { useEditorStore } from '../store/useEditorStore'
import { useUiStore } from '../store/useUiStore'
import { TierItem, TierList, TIER_COLORS, defaultTierList, newTierItem, isVideoSrc } from '../types/slide'
import { moveTierItem, nextTierLabel, removeTierItem } from '../utils/cards'
import { basename } from '../utils/mediaUrl'
import { Icon } from './Icon'

const DRAG_TYPE = 'application/x-kaka-tier-item'

/**
 * The drag-to-rank board for a tier-list slide, shown in the wide left drawer.
 * Drag pictures/names between tiers (or click one and press a tier's letter), add pictures or names,
 * and rename, recolour, reorder or remove tiers. Everything edits the slide live and is undoable.
 */
export function TierBoard({ slideId }: { slideId: string }): JSX.Element {
  const slide = useEditorStore((s) => s.slides.find((x) => x.id === slideId))
  const updateSlide = useEditorStore((s) => s.updateSlide)
  const close = useUiStore((s) => s.closeTierBoard)
  const [selected, setSelected] = useState<string | null>(null)
  const [dropTarget, setDropTarget] = useState<{ zone: string; index: number } | null>(null)
  const [draft, setDraft] = useState('')
  const [renaming, setRenaming] = useState<string | null>(null)
  const boardRef = useRef<HTMLDivElement>(null)

  const tiers: TierList = slide?.tiers ?? defaultTierList()
  const save = (next: TierList, key = 'tiers') => updateSlide(slideId, { tiers: next }, key)

  // Close the board when its slide goes away or stops being a tier list
  useEffect(() => {
    if (!slide || slide.layout !== 'tierlist') close()
  }, [slide, close])

  // A click anywhere outside the board drops the selection, so keys like Delete go back to the editor
  useEffect(() => {
    if (!selected) return
    const onDown = (e: MouseEvent) => {
      if (!boardRef.current?.contains(e.target as Node)) setSelected(null)
    }
    window.addEventListener('mousedown', onDown)
    return () => window.removeEventListener('mousedown', onDown)
  }, [selected])

  // Keyboard ranking: select an item, press a tier letter (or 0 for unranked), Delete removes it
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!selected || !boardRef.current) return
      const el = e.target instanceof Element ? e.target : null
      if (el?.closest('input, textarea, select')) return
      // Ctrl+S, Ctrl+A, Ctrl+D… are the app's shortcuts, not tier letters
      if (e.ctrlKey || e.metaKey || e.altKey) return
      if (e.key === 'Delete' || e.key === 'Backspace') {
        save(removeTierItem(tiers, selected))
        setSelected(null)
        e.preventDefault()
        e.stopPropagation()
        return
      }
      if (e.key === 'Escape') {
        setSelected(null)
        return
      }
      const row = tiers.rows.find((r) => r.label.toLowerCase() === e.key.toLowerCase())
      if (row || e.key === '0') {
        save(moveTierItem(tiers, selected, row ? row.id : 'unranked'))
        e.preventDefault()
        e.stopPropagation()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  if (!slide) return <div />

  const addPictures = async () => {
    const picked = (await window.projectApi.pickImages()).filter((p) => !isVideoSrc(p.mediaUrl))
    if (!picked.length) return
    const items = picked.map((p) => newTierItem({ src: p.mediaUrl, label: basename(p.filePath).replace(/\.[^.]+$/, '').slice(0, 40) }))
    save({ ...tiers, unranked: [...(tiers.unranked ?? []), ...items] }, 'tiers-add')
  }
  const addText = () => {
    const names = draft
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean)
    if (!names.length) return
    save({ ...tiers, unranked: [...(tiers.unranked ?? []), ...names.map((label) => newTierItem({ label }))] }, 'tiers-add')
    setDraft('')
  }

  const onDrop = (zone: string, index: number) => (e: React.DragEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const id = e.dataTransfer.getData(DRAG_TYPE)
    setDropTarget(null)
    if (id) save(moveTierItem(tiers, id, zone, index), 'tiers-move')
  }
  const dragOverZone = (zone: string, count: number) => (e: React.DragEvent) => {
    if (!e.dataTransfer.types.includes(DRAG_TYPE)) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    if (dropTarget?.zone !== zone || dropTarget.index !== count) setDropTarget({ zone, index: count })
  }

  const renderItems = (zone: string, items: TierItem[]) => (
    <div
      style={{
        ...styles.zone,
        ...(dropTarget?.zone === zone ? styles.zoneOver : null)
      }}
      onDragOver={dragOverZone(zone, items.length)}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDropTarget(null)
      }}
      onDrop={onDrop(zone, dropTarget?.zone === zone ? dropTarget.index : items.length)}
      data-zone={zone}
    >
      {items.map((it, i) => (
        <div
          key={it.id}
          draggable
          data-item={it.id}
          title={`${it.label ?? 'Picture'} — drag to a tier, or click and press a tier letter`}
          onDragStart={(e) => {
            e.dataTransfer.setData(DRAG_TYPE, it.id)
            e.dataTransfer.effectAllowed = 'move'
            setSelected(it.id)
          }}
          onDragEnd={() => setDropTarget(null)}
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes(DRAG_TYPE)) return
            e.preventDefault()
            e.stopPropagation()
            const box = e.currentTarget.getBoundingClientRect()
            const idx = e.clientX < box.left + box.width / 2 ? i : i + 1
            if (dropTarget?.zone !== zone || dropTarget.index !== idx) setDropTarget({ zone, index: idx })
          }}
          onDrop={(e) => onDrop(zone, dropTarget?.zone === zone ? dropTarget.index : i)(e)}
          onClick={() => setSelected(selected === it.id ? null : it.id)}
          onDoubleClick={() => setRenaming(it.id)}
          style={{
            ...styles.item,
            ...(selected === it.id ? styles.itemSelected : null),
            ...(dropTarget?.zone === zone && dropTarget.index === i ? styles.insertBefore : null),
            ...(dropTarget?.zone === zone && dropTarget.index === items.length && i === items.length - 1 ? styles.insertAfter : null)
          }}
        >
          {it.src ? (
            <img src={it.src} alt="" style={styles.thumb} draggable={false} />
          ) : (
            <div style={styles.textTile}>{it.label}</div>
          )}
          {renaming === it.id ? (
            <input
              autoFocus
              defaultValue={it.label ?? ''}
              onClick={(e) => e.stopPropagation()}
              onBlur={(e) => {
                const label = e.target.value.trim().slice(0, 80)
                const relabel = (list: TierItem[]) => list.map((x) => (x.id === it.id ? { ...x, label: label || undefined } : x))
                if (label || it.src)
                  save({ ...tiers, rows: tiers.rows.map((r) => ({ ...r, items: relabel(r.items) })), unranked: relabel(tiers.unranked ?? []) }, 'tiers-label')
                setRenaming(null)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                if (e.key === 'Escape') setRenaming(null)
              }}
              style={{ height: 20, fontSize: 10, padding: '0 4px', marginTop: 3 }}
            />
          ) : (
            it.src && <span style={styles.caption}>{it.label ?? ''}</span>
          )}
        </div>
      ))}
      {items.length === 0 && <span style={styles.empty}>Drop here</span>}
    </div>
  )

  const patchRow = (id: string, patch: Partial<TierList['rows'][number]>) =>
    save({ ...tiers, rows: tiers.rows.map((r) => (r.id === id ? { ...r, ...patch } : r)) }, `tier-row-${id}`)
  const moveRow = (i: number, d: -1 | 1) => {
    const j = i + d
    if (j < 0 || j >= tiers.rows.length) return
    const rows = [...tiers.rows]
    ;[rows[i], rows[j]] = [rows[j], rows[i]]
    save({ ...tiers, rows }, 'tiers-rows')
  }
  const removeRow = (i: number) => {
    const row = tiers.rows[i]
    // Items in a removed tier go back to the unranked pool rather than vanishing
    save({ ...tiers, rows: tiers.rows.filter((_, k) => k !== i), unranked: [...(tiers.unranked ?? []), ...row.items] }, 'tiers-rows')
  }
  const addRow = () => {
    const label = nextTierLabel(tiers)
    save({ ...tiers, rows: [...tiers.rows, { id: crypto.randomUUID(), label, color: TIER_COLORS[label] ?? '#BFBFBF', items: [] }] }, 'tiers-rows')
  }

  const ranked = tiers.rows.reduce((n, r) => n + r.items.length, 0)

  return (
    <div ref={boardRef} style={styles.board} data-testid="tier-board">
      <div style={styles.toolbar}>
        <button className="btn btn-sm" onClick={() => void addPictures()} data-testid="tier-add-pictures">
          <Icon name="image" size={13} /> Add pictures…
        </button>
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') addText()
          }}
          placeholder="Add names (comma-separated), Enter"
          style={{ height: 24, fontSize: 11 }}
          data-testid="tier-add-text"
        />
        <button className="btn btn-sm" onClick={addText} disabled={!draft.trim()}>
          Add
        </button>
      </div>

      <div style={styles.rows}>
        {tiers.rows.map((row, i) => (
          <div key={row.id} style={styles.row} data-row={row.label}>
            <div style={{ ...styles.label, background: row.color }}>
              <input
                value={row.label}
                onChange={(e) => patchRow(row.id, { label: e.target.value.slice(0, 24) })}
                aria-label="Tier name"
                style={styles.labelInput}
              />
            </div>
            {renderItems(row.id, row.items)}
            <div style={styles.rowTools}>
              <input type="color" value={row.color.toLowerCase()} onChange={(e) => patchRow(row.id, { color: e.target.value })} title="Tier colour" aria-label="Tier colour" />
              <button className="icon-btn" style={styles.tinyBtn} onClick={() => moveRow(i, -1)} disabled={i === 0} title="Move tier up" aria-label="Move tier up">
                <Icon name="chevron-down" size={12} stroke={2} />
              </button>
              <button className="icon-btn" style={styles.tinyBtn} onClick={() => removeRow(i)} title="Remove tier (its items go to Unranked)" aria-label="Remove tier">
                <Icon name="x" size={12} />
              </button>
            </div>
          </div>
        ))}
      </div>
      <div style={{ display: 'flex', gap: 6 }}>
        <button className="btn btn-sm btn-ghost" onClick={addRow} disabled={tiers.rows.length >= 10}>
          <Icon name="plus" size={12} /> Add tier
        </button>
        <span style={{ flex: 1 }} />
        <span className="hint" style={{ alignSelf: 'center' }}>
          {ranked} ranked, {(tiers.unranked ?? []).length} unranked
        </span>
      </div>

      <div style={styles.poolHead}>
        <span style={{ fontWeight: 600 }}>Unranked</span>
        <span className="hint">Not shown in the video</span>
      </div>
      {renderItems('unranked', tiers.unranked ?? [])}

      <span className="hint">
        Drag pictures and names into a tier. Or click one and press a tier's letter (0 for unranked, Delete to remove).
        Double-click to rename.
      </span>
    </div>
  )
}

const styles: Record<string, React.CSSProperties> = {
  board: { display: 'flex', flexDirection: 'column', gap: 10, padding: 14, overflowY: 'auto', flex: 1, minHeight: 0 },
  toolbar: { display: 'grid', gridTemplateColumns: 'auto minmax(0, 1fr) auto', gap: 6, alignItems: 'center' },
  rows: { display: 'flex', flexDirection: 'column', gap: 4 },
  row: { display: 'grid', gridTemplateColumns: '58px minmax(0, 1fr) 30px', gap: 4, minHeight: 72 },
  label: { borderRadius: 6, display: 'flex', alignItems: 'center', justifyContent: 'center' },
  labelInput: {
    width: '100%',
    height: '100%',
    background: 'transparent',
    border: 'none',
    boxShadow: 'none',
    textAlign: 'center',
    fontWeight: 800,
    fontSize: 20,
    color: '#111',
    padding: 0
  },
  zone: {
    display: 'flex',
    flexWrap: 'wrap',
    alignContent: 'flex-start',
    gap: 6,
    padding: 6,
    minHeight: 72,
    borderRadius: 6,
    background: 'var(--bg-2)',
    border: '1px dashed transparent'
  },
  zoneOver: { border: '1px dashed var(--accent)', background: 'var(--accent-weak)' },
  item: {
    width: 58,
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    cursor: 'grab',
    borderRadius: 6,
    padding: 2,
    position: 'relative',
    border: '1px solid transparent'
  },
  itemSelected: { border: '1px solid rgba(var(--tint), 0.6)', background: 'var(--accent-weak)' },
  insertBefore: { boxShadow: '-3px 0 0 0 var(--accent)' },
  insertAfter: { boxShadow: '3px 0 0 0 var(--accent)' },
  thumb: { width: 52, height: 52, objectFit: 'cover', borderRadius: 5, display: 'block', pointerEvents: 'none' },
  textTile: {
    width: 52,
    height: 52,
    borderRadius: 5,
    background: 'var(--bg-4)',
    color: 'var(--text)',
    fontSize: 10,
    fontWeight: 600,
    lineHeight: 1.15,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    textAlign: 'center',
    padding: 3,
    overflow: 'hidden',
    wordBreak: 'break-word'
  },
  caption: {
    fontSize: 10,
    color: 'var(--text-2)',
    maxWidth: 56,
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    marginTop: 2
  },
  empty: { fontSize: 11, color: 'var(--text-3)', alignSelf: 'center', margin: '0 auto' },
  rowTools: { display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2, paddingTop: 2 },
  tinyBtn: { width: 22, height: 22, transform: 'rotate(180deg)' },
  poolHead: { display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginTop: 6 }
}
