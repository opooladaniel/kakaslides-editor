import { useState } from 'react'
import { Icon } from './Icon'

/*
 * A titled group in the side panels. Collapsible sections remember whether they were left open
 * (per title, across slides and restarts) and show a one-line summary while closed, so a closed
 * section still tells you what's set inside it.
 */

const KEY = 'kakaslides:inspector-sections'

function loadOpenState(): Record<string, boolean> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}') as Record<string, boolean>
  } catch {
    return {}
  }
}

export function Section({
  title,
  aside,
  right,
  collapsible,
  defaultOpen = true,
  children
}: {
  title: string
  /** Short summary shown at the right of the title (e.g. "fade · 6f") */
  aside?: string
  /** A control in the header row (e.g. a Show checkbox); clicking it doesn't fold the section */
  right?: React.ReactNode
  collapsible?: boolean
  defaultOpen?: boolean
  children: React.ReactNode
}): JSX.Element {
  const [open, setOpen] = useState<boolean>(() => loadOpenState()[title] ?? defaultOpen)
  const toggle = () => {
    const next = !open
    setOpen(next)
    try {
      localStorage.setItem(KEY, JSON.stringify({ ...loadOpenState(), [title]: next }))
    } catch {
      /* storage unavailable: still toggles for this session */
    }
  }
  const shown = !collapsible || open
  return (
    <section style={styles.section} data-section={title}>
      <div
        className={collapsible ? 'section-head' : undefined}
        style={{ ...styles.head, cursor: collapsible ? 'pointer' : 'default' }}
        onClick={collapsible ? toggle : undefined}
        role={collapsible ? 'button' : undefined}
        aria-expanded={collapsible ? shown : undefined}
      >
        <span className="section-title" style={styles.title}>
          {collapsible && (
            <span style={{ ...styles.chevron, transform: shown ? 'none' : 'rotate(-90deg)' }}>
              <Icon name="chevron-down" size={12} />
            </span>
          )}
          {title}
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
          {aside && (
            <span style={styles.aside} title={aside}>
              {aside}
            </span>
          )}
          {right && <span onClick={(e) => e.stopPropagation()}>{right}</span>}
        </span>
      </div>
      {shown && <div style={styles.body}>{children}</div>}
    </section>
  )
}

const styles: Record<string, React.CSSProperties> = {
  section: { display: 'flex', flexDirection: 'column', borderTop: '1px solid var(--line)', padding: '10px 0 2px' },
  head: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, minHeight: 24 },
  title: {
    fontSize: 12,
    color: 'var(--text)',
    fontWeight: 500,
    whiteSpace: 'nowrap',
    display: 'flex',
    alignItems: 'center',
    gap: 6
  },
  chevron: { display: 'inline-flex', width: 12, color: 'var(--text-3)', transition: 'transform 80ms' },
  aside: {
    fontSize: 11,
    color: 'var(--text-3)',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
    whiteSpace: 'nowrap',
    maxWidth: 170
  },
  body: { display: 'flex', flexDirection: 'column', gap: 6, margin: '8px 0 6px' }
}
