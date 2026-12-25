import { useRef, useState } from 'react'
import { LayoutKey, useLayoutStore } from '../store/useLayoutStore'

/**
 * A drag handle between two panels. `axis="x"` sits between columns (drag left/right),
 * `axis="y"` between rows. `sign` says which way grows the panel: +1 = dragging right/down
 * makes it bigger. Double-click resets to the default size.
 */
export function Splitter({ axis, size, sign, label, max }: { axis: 'x' | 'y'; size: LayoutKey; sign: 1 | -1; label: string; max?: number }): JSX.Element {
  const drag = useRef<{ start: number; value: number } | null>(null)
  const [active, setActive] = useState(false)
  const [hover, setHover] = useState(false)
  const horizontal = axis === 'x'
  const lit = active || hover
  return (
    <div
      role="separator"
      aria-orientation={horizontal ? 'vertical' : 'horizontal'}
      aria-label={label}
      title={`${label}. Drag to resize, double-click to reset.`}
      data-splitter={size}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        drag.current = { start: horizontal ? e.clientX : e.clientY, value: useLayoutStore.getState()[size] }
        setActive(true)
        // Window-level listeners keep the drag going when the pointer leaves the thin handle
        const move = (ev: PointerEvent) => {
          const d = drag.current
          if (!d) return
          const delta = (horizontal ? ev.clientX : ev.clientY) - d.start
          let v = d.value + sign * delta
          if (max !== undefined) v = Math.min(v, max)
          useLayoutStore.getState().setSize(size, v)
        }
        const up = () => {
          window.removeEventListener('pointermove', move)
          window.removeEventListener('pointerup', up)
          window.removeEventListener('pointercancel', up)
          document.body.style.cursor = ''
          if (!drag.current) return
          drag.current = null
          setActive(false)
          useLayoutStore.getState().persist()
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', up)
        window.addEventListener('pointercancel', up)
        // The resize cursor stays while dragging over other panels
        document.body.style.cursor = horizontal ? 'col-resize' : 'row-resize'
      }}
      onDoubleClick={() => useLayoutStore.getState().resetSize(size)}
      style={{
        position: 'relative',
        flex: 'none',
        zIndex: 20,
        cursor: horizontal ? 'col-resize' : 'row-resize',
        touchAction: 'none',
        ...(horizontal ? { width: 7, margin: '0 -3px' } : { height: 7, margin: '-3px 0' })
      }}
    >
      <span
        style={{
          position: 'absolute',
          pointerEvents: 'none',
          background: active ? 'var(--accent)' : 'var(--line-2)',
          opacity: lit ? 1 : 0,
          transition: 'opacity 80ms',
          ...(horizontal ? { left: 3, top: 0, bottom: 0, width: 1.5 } : { top: 3, left: 0, right: 0, height: 1.5 })
        }}
      />
    </div>
  )
}
