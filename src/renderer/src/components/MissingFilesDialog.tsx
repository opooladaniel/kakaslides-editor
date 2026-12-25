import { CSSProperties, useState } from 'react'
import { basename, dirname } from '../utils/mediaUrl'
import { Modal } from './Modal'

export interface MissingFile {
  path: string
  /** How many slides, layers or clips use it */
  uses: number
  /** "voiceover", or undefined for pictures, clips and songs */
  role?: string
}

interface Props {
  missing: MissingFile[]
  /** Swap files for others, everywhere they are used (old path → new path) */
  onRelink: (moves: Record<string, string>) => void
  onClose: () => void
}

/**
 * Files the project uses that are no longer where they were (a folder was moved or renamed, a
 * drive is not plugged in). Find them one by one, or point at the folder they are in now.
 */
export function MissingFilesDialog({ missing, onRelink, onClose }: Props): JSX.Element {
  const [note, setNote] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const findOne = async (file: MissingFile) => {
    const picked = await window.appApi.pickReplacement?.(basename(file.path))
    if (!picked) return
    setNote(null)
    onRelink({ [file.path]: picked })
  }

  const findInFolder = async () => {
    setBusy(true)
    try {
      const names = [...new Set(missing.map((m) => basename(m.path)))]
      const res = await window.appApi.findMediaInFolder?.(names)
      if (!res) return
      const moves: Record<string, string> = {}
      for (const m of missing) {
        const hit = res.found[basename(m.path).toLowerCase()]
        if (hit) moves[m.path] = hit
      }
      const n = Object.keys(moves).length
      setNote(
        n === 0
          ? `None of them is in ${res.dir} or its sub-folders. Files are matched by name, so a renamed file has to be found on its own.`
          : n === missing.length
            ? `Found all ${n}.`
            : `Found ${n} of ${missing.length}. The rest are not in ${res.dir}.`
      )
      if (n) onRelink(moves)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      title={missing.length ? `${missing.length} missing file${missing.length === 1 ? '' : 's'}` : 'No missing files'}
      onClose={onClose}
      width={600}
      testId="missing-dialog"
      footer={
        <>
          {missing.length > 0 && (
            <button className="btn" onClick={() => void findInFolder()} disabled={busy} data-testid="missing-folder">
              {busy ? 'Looking…' : 'Look in a folder…'}
            </button>
          )}
          <button className="btn btn-primary" onClick={onClose} data-testid="missing-done">
            {missing.length ? 'Close' : 'Done'}
          </button>
        </>
      }
    >
      {missing.length === 0 ? (
        <p style={styles.text}>Every picture, clip and sound this project uses is where the project expects it.</p>
      ) : (
        <>
          <p style={styles.text}>
            These are not where the project expects them, so their slides and sounds come out empty. Find each one, or choose the folder they are in now and
            they are matched by name.
          </p>
          <div style={styles.list}>
            {missing.map((m) => (
              <div key={m.path} style={styles.row} data-testid="missing-row">
                <span style={styles.name}>
                  <span style={styles.file}>{basename(m.path)}</span>
                  <span style={styles.where} title={m.path}>
                    was in {dirname(m.path) || 'an unknown folder'}
                    {m.role ? `, the ${m.role}` : m.uses > 1 ? `, used ${m.uses} times` : ''}
                  </span>
                </span>
                <button className="btn btn-sm" onClick={() => void findOne(m)} aria-label={`Find ${basename(m.path)}`}>
                  Find…
                </button>
              </div>
            ))}
          </div>
        </>
      )}
      {note && (
        <p style={styles.note} role="status" data-testid="missing-note">
          {note}
        </p>
      )}
    </Modal>
  )
}

const styles: Record<string, CSSProperties> = {
  text: { margin: 0, fontSize: 12, lineHeight: 1.55, color: 'var(--text-2)' },
  list: { display: 'flex', flexDirection: 'column', gap: 2, maxHeight: 320, overflowY: 'auto', background: 'var(--bg-0)', borderRadius: 'var(--radius)', padding: 4 },
  row: { display: 'flex', alignItems: 'center', gap: 10, padding: '6px 8px', minHeight: 40 },
  name: { flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', lineHeight: 1.3 },
  file: { fontSize: 12, color: 'var(--text)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  where: { fontSize: 11, color: 'var(--text-3)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  note: { margin: 0, fontSize: 12, lineHeight: 1.5, color: 'var(--text)' }
}
