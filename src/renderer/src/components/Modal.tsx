import { CSSProperties, ReactNode, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useModalKeys } from '../hooks/useModalKeys'
import { Icon } from './Icon'

interface Props {
  title: string
  /** Close button, Escape and a click outside the box */
  onClose: () => void
  width?: number
  testId?: string
  /** Buttons at the bottom right */
  footer?: ReactNode
  children: ReactNode
}

/**
 * A dialog in front of the editor (the editor behind takes no input meanwhile; the caller makes it
 * inert). For things that need an answer or a look, not for the main work.
 */
export function Modal({ title, onClose, width = 520, testId, footer, children }: Props): JSX.Element {
  const boxRef = useRef<HTMLDivElement>(null)
  useModalKeys(onClose)
  useEffect(() => boxRef.current?.focus(), [])
  return createPortal(
    <div
      style={styles.scrim}
      data-testid={testId}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div ref={boxRef} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} style={{ ...styles.box, width: `min(${width}px, 100%)` }}>
        <header style={styles.head}>
          <h2 style={styles.title}>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close" data-testid="modal-close">
            <Icon name="x" size={15} />
          </button>
        </header>
        <div style={styles.body}>{children}</div>
        {footer && <footer style={styles.foot}>{footer}</footer>}
      </div>
    </div>,
    document.body
  )
}

const styles: Record<string, CSSProperties> = {
  scrim: { position: 'fixed', inset: 0, zIndex: 150, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24, background: 'var(--scrim)' },
  box: {
    maxHeight: '100%',
    display: 'flex',
    flexDirection: 'column',
    background: 'var(--bg-1)',
    border: '1px solid var(--line-2)',
    borderRadius: 'var(--radius-lg)',
    boxShadow: '0 24px 64px rgb(0 0 0 / calc(0.6 * var(--shadow-k)))',
    outline: 'none'
  },
  head: { flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, padding: '14px 14px 10px 20px' },
  title: { margin: 0, fontSize: 15, fontWeight: 500, color: 'var(--text)' },
  body: { flex: 1, minHeight: 0, overflowY: 'auto', padding: '2px 20px 16px', display: 'flex', flexDirection: 'column', gap: 12 },
  foot: { flex: 'none', display: 'flex', justifyContent: 'flex-end', gap: 8, padding: '10px 20px 16px' }
}
