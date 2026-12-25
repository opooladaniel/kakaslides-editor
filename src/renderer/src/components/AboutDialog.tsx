import { CSSProperties, useEffect, useState } from 'react'
import { Modal } from './Modal'

type Info = { version: string; electron: string; chrome: string; platform: string; updates: boolean }
type Update = { configured: boolean; current: string; latest?: string; newer?: boolean; url?: string; notes?: string; error?: string }

/** Which version this is, whether there is a newer one, and where the app's own files are */
export function AboutDialog({ onClose }: { onClose: () => void }): JSX.Element {
  const [info, setInfo] = useState<Info | null>(null)
  const [update, setUpdate] = useState<Update | 'checking' | null>(null)
  useEffect(() => {
    void window.appApi.info?.().then(setInfo)
  }, [])
  const check = () => {
    setUpdate('checking')
    void window.appApi
      .checkUpdate?.()
      .then(setUpdate)
      .catch(() => setUpdate({ configured: true, current: info?.version ?? '', error: 'Could not check.' }))
  }
  return (
    <Modal title="About Kakaslides Editor" onClose={onClose} width={460} testId="about-dialog">
      <div style={styles.mark}>Kakaslides</div>
      <p style={styles.version} data-testid="about-version">
        Version {info?.version ?? '…'}
      </p>
      <p style={styles.text}>
        A slideshow video editor for narrated card-style videos. Built on the open-source kakaslides by branlok. Videos are encoded with FFmpeg and speech is
        turned into captions with Whisper, both on this computer: nothing you make is sent anywhere.
      </p>
      <div style={styles.update} data-testid="about-update">
        {!info ? null : !info.updates ? (
          <span className="hint">This build has no address to check for updates, so it cannot tell you when a newer one is out.</span>
        ) : update === 'checking' ? (
          <span className="hint">Checking…</span>
        ) : update === null ? (
          <button className="btn" onClick={check} data-testid="about-check">
            Check for a newer version
          </button>
        ) : update.error ? (
          <span style={styles.warn}>{update.error}</span>
        ) : update.newer ? (
          <>
            <span style={styles.text}>
              Version {update.latest} is out.{update.notes ? ` ${update.notes}` : ''}
            </span>
            {update.url && (
              <button className="btn btn-primary" onClick={() => window.appApi.openExternal?.(update.url as string)} data-testid="about-get">
                Open the download page
              </button>
            )}
          </>
        ) : (
          <span style={styles.text}>This is the newest version.</span>
        )}
      </div>
      <p className="hint" style={{ margin: 0 }}>
        {info ? `Electron ${info.electron}, Chromium ${info.chrome}.` : ''} Errors are written to a log file on this computer:{' '}
        <button className="btn btn-sm btn-ghost" style={{ display: 'inline-flex', verticalAlign: 'baseline' }} onClick={() => void window.appApi.showLog?.()}>
          show the error log
        </button>
      </p>
    </Modal>
  )
}

const styles: Record<string, CSSProperties> = {
  mark: { fontFamily: 'var(--mincho)', fontSize: 26, lineHeight: 1.1, color: 'var(--text)' },
  version: { margin: '-6px 0 0', fontSize: 12, color: 'var(--text-2)', fontVariantNumeric: 'tabular-nums' },
  text: { margin: 0, fontSize: 12, lineHeight: 1.55, color: 'var(--text)' },
  update: { display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 8 },
  warn: { fontSize: 12, color: 'var(--warn)', lineHeight: 1.5 }
}
