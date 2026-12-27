import { CSSProperties, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { ExportProgress } from '../utils/exportSlides'
import { useModalKeys } from '../hooks/useModalKeys'

/** How an export ended, shown in the same dialog until it is closed */
export interface ExportResult {
  kind: 'done' | 'failed'
  /** "Exported to C:\…\video.mp4", "Export failed: …" */
  text: string
  /** A file or folder to reveal with "Show in folder" */
  path?: string
}

interface Props {
  /** "Exporting MP4", "Exporting 12 PNG files", "Exporting the queue" */
  title: string
  /** Progress while the export runs; null once it has ended */
  status: ExportProgress | null
  result: ExportResult | null
  /** Queue runs: "2 of 3" and the file being written */
  queueLabel?: string | null
  fileLabel?: string | null
  /** Date.now() when the export started */
  startedAt: number
  onCancel: () => void
  onClose: () => void
}

const PHASE_LABEL: Record<ExportProgress['phase'], string> = {
  checking: 'Checking media…',
  audio: 'Mixing audio…',
  rendering: 'Rendering',
  finishing: 'Finishing file…'
}

/** 75 → "1:15", 3723 → "1:02:03" */
export function clock(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = String(s % 60).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${r}` : `${m}:${r}`
}

/** A rough "about 2 min left": honest about being an estimate, never a countdown to the second */
export function timeLeft(sec: number): string {
  if (sec < 8) return 'A few seconds left'
  if (sec < 50) return `About ${Math.ceil(sec / 10) * 10} s left`
  if (sec < 3300) return `About ${Math.max(1, Math.round(sec / 60))} min left`
  const h = Math.floor(sec / 3600)
  const m = Math.round((sec % 3600) / 60 / 5) * 5
  return `About ${h || 1} h${h && m ? ` ${m} min` : ''} left`
}

/**
 * The export in progress, in front of everything. While it is up the editor behind it cannot be
 * clicked, typed into or reached with shortcuts: an export reads the project as it runs, and a
 * window that looks usable but is busy is how work gets lost.
 */
export function RenderDialog({ title, status, result, queueLabel, fileLabel, startedAt, onCancel, onClose }: Props): JSX.Element {
  const boxRef = useRef<HTMLDivElement>(null)
  const doneRef = useRef<HTMLButtonElement>(null)
  const [now, setNow] = useState(() => Date.now())
  const [confirming, setConfirming] = useState(false)
  const [endedAt, setEndedAt] = useState<number | null>(null)
  const running = status !== null

  useEffect(() => {
    if (!running) return
    const id = window.setInterval(() => setNow(Date.now()), 500)
    return () => window.clearInterval(id)
  }, [running])

  useEffect(() => {
    if (running) {
      setEndedAt(null)
      boxRef.current?.focus()
    } else {
      setEndedAt(Date.now())
      setConfirming(false)
      doneRef.current?.focus()
    }
  }, [running])

  // Escape closes the result; while the export runs it only backs out of "Stop this export?"
  useModalKeys(() => {
    if (!running) onClose()
    else setConfirming(false)
  })

  const elapsed = ((endedAt ?? now) - startedAt) / 1000
  const rendering = status?.phase === 'rendering'
  const pct = rendering ? Math.max(0, Math.min(100, status.percent)) : 0
  // Only promise a time once there is something to go on
  const left = rendering && pct >= 3 && pct < 100 && elapsed > 4 ? (elapsed * (100 - pct)) / pct : null

  const failedReason = result?.kind === 'failed' && result.text.startsWith('Export failed: ') ? result.text.slice('Export failed: '.length) : null
  const heading = running ? (queueLabel ? `Queue ${queueLabel}` : title) : result?.kind === 'failed' ? 'Export failed' : 'Export finished'

  return createPortal(
    <div style={styles.scrim} data-testid="render-dialog" data-state={running ? 'running' : (result?.kind ?? 'done')}>
      <div ref={boxRef} role="dialog" aria-modal="true" aria-labelledby="render-dialog-title" tabIndex={-1} style={styles.box}>
        <h2 id="render-dialog-title" style={styles.title}>
          {heading}
        </h2>

        {running && status && (
          <>
            {fileLabel && <div style={styles.file}>{fileLabel}</div>}
            <div style={styles.figures}>
              <span style={styles.percent}>{rendering ? `${pct}%` : PHASE_LABEL[status.phase]}</span>
              <span style={styles.side}>{rendering ? (left !== null ? timeLeft(left) : 'Working out the time left…') : ''}</span>
            </div>
            <div
              style={styles.track}
              role="progressbar"
              aria-label={title}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={rendering ? pct : undefined}
            >
              {/* Keyed, so the bar does not slide back from full when the percentage starts */}
              <div key={rendering ? 'percent' : 'busy'} className={rendering ? undefined : 'render-busy'} style={{ ...styles.fill, width: rendering ? `${pct}%` : '100%', opacity: rendering ? 1 : 0.35 }} />
            </div>
            <div style={styles.meta}>
              <span>Elapsed {clock(elapsed)}</span>
              <span>{status.detail ?? ''}</span>
            </div>
            <p style={styles.note}>The editor is locked until the export ends. You can use other programs meanwhile; keep this window open.</p>
            <div style={styles.actions}>
              {confirming ? (
                <>
                  <span style={styles.ask}>Stop this export?</span>
                  <button className="btn" onClick={() => setConfirming(false)} data-testid="render-keep">
                    Keep exporting
                  </button>
                  <button className="btn btn-danger" onClick={onCancel} data-testid="render-stop">
                    Stop export
                  </button>
                </>
              ) : (
                <button className="btn" onClick={() => setConfirming(true)} data-testid="render-cancel">
                  Cancel export
                </button>
              )}
            </div>
          </>
        )}

        {!running && result && (
          <>
            <p role={result.kind === 'failed' ? 'alert' : 'status'} style={{ ...styles.result, ...(result.kind === 'failed' ? styles.resultFailed : null) }}>
              {failedReason !== null ? (
                <>
                  {/* The heading already says it failed; keep the words for screen readers */}
                  <span style={styles.srOnly}>Export failed: </span>
                  {failedReason}
                </>
              ) : (
                result.text
              )}
            </p>
            <div style={styles.meta}>
              <span>
                {result.kind === 'failed' ? 'Stopped after' : 'Took'} {clock(elapsed)}
              </span>
            </div>
            <div style={styles.actions}>
              {result.path && window.appApi.showInFolder && (
                <button className="btn" onClick={() => window.appApi.showInFolder?.(result.path!)} data-testid="render-show">
                  Show in folder
                </button>
              )}
              <button ref={doneRef} className="btn btn-primary" onClick={onClose} data-testid="render-close">
                {result.kind === 'failed' ? 'Close' : 'Done'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body
  )
}

const styles: Record<string, CSSProperties> = {
  scrim: {
    position: 'fixed',
    inset: 0,
    zIndex: 200,
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
    background: 'var(--scrim)'
  },
  box: {
    width: 'min(460px, 100%)',
    display: 'flex',
    flexDirection: 'column',
    gap: 12,
    padding: '20px 22px 18px',
    background: 'var(--bg-1)',
    border: '1px solid var(--line-2)',
    borderRadius: 'var(--radius-lg)',
    boxShadow: '0 24px 64px rgb(0 0 0 / calc(0.6 * var(--shadow-k)))',
    outline: 'none'
  },
  title: { margin: 0, fontSize: 15, fontWeight: 500, color: 'var(--text)' },
  file: { marginTop: -6, fontSize: 12, color: 'var(--text-2)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
  figures: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, marginTop: 4 },
  percent: { fontSize: 34, lineHeight: 1, fontWeight: 400, color: 'var(--text)', fontVariantNumeric: 'tabular-nums', letterSpacing: '-0.01em' },
  side: { fontSize: 12, color: 'var(--text-2)', textAlign: 'right' },
  track: { height: 4, borderRadius: 2, background: 'var(--bg-3)', overflow: 'hidden' },
  fill: { height: '100%', background: 'var(--accent)', borderRadius: 2, transition: 'width 200ms linear' },
  meta: { display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 11, color: 'var(--text-3)', fontVariantNumeric: 'tabular-nums' },
  note: { margin: '2px 0 0', fontSize: 12, lineHeight: 1.5, color: 'var(--text-2)' },
  actions: { display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 8, marginTop: 4 },
  ask: { marginRight: 'auto', fontSize: 12, color: 'var(--text)' },
  result: { margin: 0, fontSize: 12, lineHeight: 1.5, color: 'var(--text)', overflowWrap: 'anywhere', userSelect: 'text', whiteSpace: 'pre-wrap' },
  resultFailed: { color: 'var(--danger-text)' },
  srOnly: { position: 'absolute', width: 1, height: 1, overflow: 'hidden', clipPath: 'inset(50%)', whiteSpace: 'nowrap' }
}
