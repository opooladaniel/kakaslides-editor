import React from 'react'
import { reportError } from '../utils/crashLog'

/**
 * If drawing the editor throws, show what happened and a way back instead of an empty window.
 * The project is autosaved every few seconds, so reloading and choosing "Restore it" loses
 * almost nothing.
 */
export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: Error | null; logPath: string | null }> {
  state = { error: null as Error | null, logPath: null as string | null }

  static getDerivedStateFromError(error: Error): { error: Error } {
    return { error }
  }

  componentDidCatch(error: Error, info: React.ErrorInfo): void {
    reportError('screen-broke', error, (info.componentStack ?? '').split('\n').slice(1, 4).join(' <').trim())
  }

  render(): React.ReactNode {
    const { error, logPath } = this.state
    if (!error) return this.props.children
    return (
      <div
        role="alert"
        data-testid="error-screen"
        style={{ height: '100%', display: 'grid', placeItems: 'center', background: 'var(--bg-0)', color: 'var(--text)', padding: 24 }}
      >
        <div style={{ maxWidth: 460, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h1 style={{ fontSize: 18, fontWeight: 600, margin: 0 }}>Something went wrong in the editor</h1>
          <p style={{ margin: 0, fontSize: 13, lineHeight: 1.5, color: 'var(--text-2)' }}>
            Your work is saved automatically every few seconds. Reload the editor, then choose <b>Restore it</b> on the message at the
            top to carry on where you were.
          </p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button className="btn btn-primary" onClick={() => (window.appApi?.reload ? window.appApi.reload() : window.location.reload())} data-testid="error-reload">
              Reload the editor
            </button>
            {window.appApi?.showLog && (
              <button className="btn" onClick={() => void window.appApi.showLog?.().then((p) => this.setState({ logPath: p }))}>
                Show the error log
              </button>
            )}
          </div>
          {logPath && <span style={{ fontSize: 12, color: 'var(--text-3)', overflowWrap: 'anywhere' }}>{logPath}</span>}
          <details style={{ fontSize: 12, color: 'var(--text-3)' }}>
            <summary style={{ cursor: 'pointer' }}>What happened</summary>
            <pre style={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere', margin: '6px 0 0', fontSize: 11.5 }}>{String(error.message || error)}</pre>
          </details>
        </div>
      </div>
    )
  }
}
