import { CSSProperties, useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useModalKeys } from '../hooks/useModalKeys'
import { TEMPLATES } from '../utils/templates'
import { Icon } from './Icon'

export interface RecentProject {
  path: string
  name: string
  folder: string
  at: number
  exists: boolean
}

interface Props {
  /** null while the list is being read */
  recent: RecentProject[] | null
  onNew: () => void
  onOpen: () => void
  onOpenRecent: (path: string) => void
  onForget: (path: string) => void
  onTemplate: (id: string) => void
  /** Leave the screen and look at what is open (the sample project at launch) */
  onClose: () => void
  /** At launch the project behind is the sample; later it is the person's own work */
  atLaunch: boolean
  showAtStart: boolean
  setShowAtStart: (on: boolean) => void
  onShortcuts: () => void
  onAbout: () => void
}

/** "3 minutes ago", "yesterday", "12 Dec" */
export function whenLabel(at: number, now: number = Date.now()): string {
  const min = Math.round((now - at) / 60000)
  if (min < 1) return 'just now'
  if (min < 60) return `${min} minute${min === 1 ? '' : 's'} ago`
  const h = Math.round(min / 60)
  if (h < 24) return `${h} hour${h === 1 ? '' : 's'} ago`
  const d = Math.round(h / 24)
  if (d === 1) return 'yesterday'
  if (d < 7) return `${d} days ago`
  return new Date(at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: new Date(at).getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric' })
}

/**
 * The first thing on screen: carry on with a recent project, open one, or start a new one (blank
 * or from a template). Can be switched off; File → Start screen brings it back.
 */
export function StartScreen(p: Props): JSX.Element {
  useModalKeys(p.onClose)
  const pageRef = useRef<HTMLDivElement>(null)
  useEffect(() => pageRef.current?.focus(), [])
  const starters = TEMPLATES.slice(0, 5)
  return createPortal(
    <div ref={pageRef} tabIndex={-1} style={styles.page} role="dialog" aria-modal="true" aria-label="Start" data-testid="start-screen">
      <div style={styles.inner}>
        <section style={styles.left}>
          <h1 style={styles.mark}>Kakaslides</h1>
          <p style={styles.lede}>Videos from slides, your voice and music.</p>
          <div style={styles.actions}>
            <button className="btn btn-primary" style={styles.big} onClick={p.onNew} data-testid="start-new">
              <Icon name="plus" size={15} />
              New project
            </button>
            <button className="btn" style={styles.big} onClick={p.onOpen} data-testid="start-open">
              <Icon name="folder" size={15} />
              Open a project…
            </button>
          </div>
          <h2 style={styles.h2}>Start from a template</h2>
          <div style={styles.list}>
            {starters.map((t) => (
              <button key={t.id} className="menu-item" style={styles.row} onClick={() => p.onTemplate(t.id)} data-testid="start-template">
                <span style={styles.rowName}>{t.label}</span>
                <span style={styles.rowSub}>{t.description}</span>
              </button>
            ))}
          </div>
          <button className="btn btn-ghost" style={{ alignSelf: 'flex-start' }} onClick={p.onClose} data-testid="start-close">
            {p.atLaunch ? 'Look around the sample project' : 'Back to the editor'}
          </button>
        </section>

        <section style={styles.right}>
          <h2 style={styles.h2}>Recent projects</h2>
          {p.recent === null ? null : p.recent.length === 0 ? (
            <p style={styles.empty}>Projects you save or open show up here, newest first.</p>
          ) : (
            <div style={styles.list} data-testid="start-recent">
              {p.recent.map((r) => (
                <div key={r.path} style={styles.recentRow}>
                  <button
                    className="menu-item"
                    style={{ ...styles.row, flex: 1, minWidth: 0, opacity: r.exists ? 1 : 0.5 }}
                    onClick={() => r.exists && p.onOpenRecent(r.path)}
                    disabled={!r.exists}
                    title={r.exists ? r.path : `${r.path} is not there any more (moved, renamed, or on a drive that is not connected)`}
                    data-testid="start-recent-item"
                  >
                    <span style={styles.rowName}>{r.name}</span>
                    <span style={styles.rowSub}>
                      {r.exists ? whenLabel(r.at) : 'not found'}, {r.folder}
                    </span>
                  </button>
                  <button className="icon-btn" style={{ width: 24, height: 24 }} onClick={() => p.onForget(r.path)} aria-label={`Remove ${r.name} from this list`} title="Remove from this list (the project file is not touched)">
                    <Icon name="x" size={12} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
      <footer style={styles.foot}>
        <label className="check">
          <input type="checkbox" checked={p.showAtStart} onChange={(e) => p.setShowAtStart(e.target.checked)} data-testid="start-show" />
          Show this when the app starts
        </label>
        <span style={{ flex: 1 }} />
        <button className="btn btn-ghost" onClick={p.onShortcuts} data-testid="start-shortcuts">
          Keyboard shortcuts
        </button>
        <button className="btn btn-ghost" onClick={p.onAbout} data-testid="start-about">
          About
        </button>
      </footer>
    </div>,
    document.body
  )
}

const styles: Record<string, CSSProperties> = {
  page: { position: 'fixed', inset: 0, zIndex: 70, display: 'flex', flexDirection: 'column', background: 'var(--bg-0)', outline: 'none', overflowY: 'auto' },
  inner: { flex: 1, width: 'min(980px, 100%)', margin: '0 auto', display: 'flex', flexWrap: 'wrap', gap: '28px 56px', padding: '7vh 32px 24px', alignItems: 'flex-start' },
  left: { flex: '1 1 340px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 14 },
  right: { flex: '1 1 340px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 10, paddingTop: 6 },
  mark: { margin: 0, fontFamily: 'var(--mincho)', fontWeight: 600, fontSize: 40, lineHeight: 1.05, color: 'var(--text)', letterSpacing: '0.01em' },
  lede: { margin: '-6px 0 6px', fontSize: 14, color: 'var(--text-2)' },
  actions: { display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 10 },
  big: { height: 36, padding: '0 14px', fontSize: 13 },
  h2: { margin: 0, fontSize: 12, fontWeight: 500, color: 'var(--text-2)' },
  list: { display: 'flex', flexDirection: 'column', gap: 1 },
  row: { display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 1, padding: '7px 10px', height: 'auto', textAlign: 'left', width: '100%', background: 'transparent', border: 'none', borderRadius: 'var(--radius)', color: 'inherit', cursor: 'pointer' },
  rowName: { fontSize: 13, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' },
  rowSub: { fontSize: 11, color: 'var(--text-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' },
  recentRow: { display: 'flex', alignItems: 'center', gap: 4 },
  empty: { margin: 0, fontSize: 12, lineHeight: 1.5, color: 'var(--text-3)' },
  foot: { flex: 'none', width: 'min(980px, 100%)', margin: '0 auto', display: 'flex', alignItems: 'center', gap: 6, padding: '10px 32px 18px' }
}
