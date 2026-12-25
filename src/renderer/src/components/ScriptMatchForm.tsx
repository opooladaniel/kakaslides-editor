import { useState } from 'react'
import { useEditorStore } from '../store/useEditorStore'
import { Section } from './Section'
import { ScriptMatchResult, matchCaptionsToScript } from '../utils/scriptMatch'

/**
 * "Fix names and spellings from your script": paste the script the voice read, see what would
 * change, then apply it to the captions (their timings stay).
 */
export function ScriptMatchForm({ notify }: { notify: (kind: 'info' | 'warn' | 'error', text: string) => void }): JSX.Element {
  const captions = useEditorStore((s) => s.captions)
  const [script, setScript] = useState('')
  const [busy, setBusy] = useState(false)
  // The result belongs to the captions and the script it was made from
  const [found, setFound] = useState<{ result: ScriptMatchResult; captions: typeof captions; script: string } | null>(null)
  const result = found && found.captions === captions && found.script === script ? found.result : null

  const compare = () => {
    setBusy(true)
    // Let "Comparing…" paint first: a long narration takes a moment
    setTimeout(() => {
      try {
        setFound({ result: matchCaptionsToScript(captions, script), captions, script })
      } catch (err) {
        notify('error', `Could not compare the script: ${err instanceof Error ? err.message : String(err)}`)
      } finally {
        setBusy(false)
      }
    }, 30)
  }

  const apply = () => {
    if (!result || result.problem) return
    useEditorStore.getState().setCaptions(result.cues)
    notify('info', `Fixed ${result.changedCues} caption${result.changedCues === 1 ? '' : 's'} from your script. The timings are the same. Ctrl+Z puts the old text back.`)
    setFound(null)
  }

  return (
    <Section title="Fix names and spellings from your script" collapsible defaultOpen={false}>
      <span className="hint">
        Speech recognition gets the timing right but misspells names. Paste the script the voice reads and the captions take its
        spelling and punctuation.
      </span>
      <textarea
        value={script}
        onChange={(e) => setScript(e.target.value)}
        rows={5}
        placeholder="Paste the script here…"
        aria-label="Script the voice reads"
        style={{ fontSize: 12.5 }}
        data-testid="script-match-text"
      />
      {!result && (
        <button className="btn btn-block" onClick={compare} disabled={busy || script.trim().length < 10} data-testid="script-match-compare">
          {busy ? 'Comparing…' : 'Compare with the captions'}
        </button>
      )}
      {result?.problem && (
        <span style={{ fontSize: 12, color: 'var(--danger)' }} role="alert" data-testid="script-match-problem">
          {result.problem}
        </span>
      )}
      {result && !result.problem && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }} data-testid="script-match-result">
          {result.changedCues === 0 ? (
            <span className="hint">The captions already match the script. Nothing to fix.</span>
          ) : (
            <>
              <span style={{ fontSize: 12.5 }}>
                {result.changedCues} of {captions.length} captions will change
                {result.changedWords > 0 ? `, ${result.changedWords} word${result.changedWords === 1 ? '' : 's'} respelled` : ' (punctuation and capitals only)'}.
              </span>
              {result.examples.length > 0 && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 3, padding: 8, borderRadius: 'var(--radius-lg)', background: 'var(--bg-2)' }}>
                  {result.examples.map((e, i) => (
                    <span key={i} style={{ fontSize: 12, lineHeight: 1.35, overflowWrap: 'anywhere' }}>
                      <span style={{ color: 'var(--text-3)', textDecoration: 'line-through' }}>{e.from}</span>
                      {' → '}
                      <span>{e.to}</span>
                    </span>
                  ))}
                </div>
              )}
              {result.changedWords > 0 && result.changedCues > result.respelledCues && (
                <span className="hint" style={{ margin: 0 }}>
                  The other {result.changedCues - result.respelledCues} only get the script's capitals and punctuation.
                </span>
              )}
              <button className="btn btn-primary btn-block" onClick={apply} data-testid="script-match-apply">
                Fix {result.changedCues} caption{result.changedCues === 1 ? '' : 's'}
              </button>
            </>
          )}
          {result.coverage < 0.8 && (
            <span className="hint">
              About {Math.round(result.coverage * 100)}% of what is said is in this script. The rest stays as transcribed.
            </span>
          )}
        </div>
      )}
    </Section>
  )
}
