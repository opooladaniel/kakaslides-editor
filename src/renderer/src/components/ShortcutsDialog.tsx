import { CSSProperties, Fragment } from 'react'
import { SHORTCUTS, keyLabel } from '../utils/shortcutList'
import { Modal } from './Modal'

/** Every keyboard shortcut, in one place (File menu, the start screen, or the ? key) */
export function ShortcutsDialog({ onClose }: { onClose: () => void }): JSX.Element {
  const mac = /Mac/i.test(navigator.platform)
  return (
    <Modal title="Keyboard shortcuts" onClose={onClose} width={640} testId="shortcuts-dialog">
      <div style={styles.cols}>
        {SHORTCUTS.map((g) => (
          <section key={g.title} style={styles.group}>
            <h3 style={styles.groupTitle}>{g.title}</h3>
            <dl style={styles.list}>
              {g.rows.map((r) => (
                <Fragment key={r.what}>
                  <dt style={styles.keys}>
                    {r.keys.map((k) => (
                      <kbd key={k} className="kbd" style={styles.kbd}>
                        {keyLabel(k, mac)}
                      </kbd>
                    ))}
                  </dt>
                  <dd style={styles.what}>{r.what}</dd>
                </Fragment>
              ))}
            </dl>
          </section>
        ))}
      </div>
      <p className="hint" style={{ margin: 0 }}>
        Shortcuts wait while you type in a field. On the timeline: drag a slide’s right edge to trim it, drag slides to reorder, drag on the ruler to scrub, drag across an empty part of the Layers row to select every slide under the band, and right-click a slide for a menu.
      </p>
    </Modal>
  )
}

const styles: Record<string, CSSProperties> = {
  cols: { columns: '2 260px', columnGap: 28 },
  group: { breakInside: 'avoid', marginBottom: 14 },
  groupTitle: { margin: '0 0 6px', fontSize: 12, fontWeight: 500, color: 'var(--text-2)' },
  list: { margin: 0, display: 'grid', gridTemplateColumns: 'max-content 1fr', gap: '6px 12px', alignItems: 'baseline' },
  keys: { margin: 0, display: 'flex', gap: 4, flexWrap: 'wrap', maxWidth: 150 },
  kbd: { fontFamily: 'var(--font)', fontSize: 11, color: 'var(--text)', padding: '1px 6px', border: '1px solid var(--line-2)', borderRadius: 3, background: 'var(--bg-2)', whiteSpace: 'nowrap' },
  what: { margin: 0, fontSize: 12, lineHeight: 1.4, color: 'var(--text)' }
}
