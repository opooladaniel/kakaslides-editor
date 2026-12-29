import { useEffect, useLayoutEffect, useRef, useState } from 'react'

const row: React.CSSProperties = {
  display: 'flex',
  width: '100%',
  gap: 24,
  justifyContent: 'space-between',
  alignItems: 'center',
  padding: '6px 10px',
  border: 'none',
  borderRadius: 4,
  background: 'transparent',
  color: 'var(--text)',
  font: 'inherit',
  fontSize: 12,
  textAlign: 'left',
  cursor: 'pointer'
}

export type MenuEntry =
  | { label: string; keys?: string; disabled?: boolean; danger?: boolean; testId?: string; onPick: () => void }
  | 'line'

/**
 * The menu a right-click opens: a short list of what can be done to the thing under the mouse,
 * each with its shortcut. It closes on a pick, a click elsewhere, Escape, or when the window scrolls.
 */
export function ContextMenu({ x, y, items, onClose }: { x: number; y: number; items: MenuEntry[]; onClose: () => void }): JSX.Element {
  const ref = useRef<HTMLDivElement>(null)
  const [at, setAt] = useState({ left: x, top: y })
  // Keep it on screen: flip to the other side of the mouse when it would run off the edge
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const { width, height } = el.getBoundingClientRect()
    setAt({ left: x + width > window.innerWidth - 4 ? Math.max(4, x - width) : x, top: y + height > window.innerHeight - 4 ? Math.max(4, y - height) : y })
  }, [x, y])
  useEffect(() => {
    const away = (e: Event): void => {
      if (!(e.target instanceof Node) || !ref.current?.contains(e.target)) onClose()
    }
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        onClose()
      }
    }
    window.addEventListener('pointerdown', away, true)
    window.addEventListener('wheel', away, true)
    window.addEventListener('blur', onClose)
    window.addEventListener('keydown', key, true)
    return () => {
      window.removeEventListener('pointerdown', away, true)
      window.removeEventListener('wheel', away, true)
      window.removeEventListener('blur', onClose)
      window.removeEventListener('keydown', key, true)
    }
  }, [onClose])
  return (
    <div
      ref={ref}
      role="menu"
      data-testid="context-menu"
      onContextMenu={(e) => e.preventDefault()}
      style={{
        position: 'fixed',
        left: at.left,
        top: at.top,
        zIndex: 60,
        minWidth: 208,
        padding: 4,
        background: 'var(--bg-1)',
        border: '1px solid var(--line-2)',
        borderRadius: 'var(--radius-lg)',
        boxShadow: '0 10px 28px rgb(0 0 0 / calc(0.5 * var(--shadow-k)))'
      }}
    >
      {items.map((it, i) =>
        it === 'line' ? (
          <div key={i} style={{ height: 1, background: 'var(--line-2)', margin: '4px 2px' }} />
        ) : (
          <button
            key={it.label}
            role="menuitem"
            className="menu-item"
            disabled={it.disabled}
            data-testid={it.testId}
            onClick={() => {
              onClose()
              it.onPick()
            }}
            style={{ ...row, ...(it.danger ? { color: 'var(--danger)' } : null), ...(it.disabled ? { opacity: 0.4, cursor: 'default' } : null) }}
          >
            <span>{it.label}</span>
            {it.keys && <span style={{ color: 'var(--text-3)', fontSize: 11 }}>{it.keys}</span>}
          </button>
        )
      )}
    </div>
  )
}
