import { useMemo, useRef, useState } from 'react'
import { useEditorStore } from '../store/useEditorStore'
import { NumberInput } from './fields'
import { MAX_CHAPTER_CARDS, buildChapterCards, chapterCardText, parseChapterList } from '../utils/chapterCards'

/**
 * "Chapter cards from a list": paste chapter titles (or open a .txt / .csv), see what was
 * understood, and insert one card per chapter after the selected slide.
 */
export function ChapterCardsForm({ onDone }: { onDone: (made: number) => void }): JSX.Element {
  const fps = useEditorStore((s) => s.fps)
  const selected = useEditorStore((s) => s.slides.find((x) => x.id === s.selectedSlideId))
  const [text, setText] = useState('')
  const [seconds, setSeconds] = useState(2.5)
  const [label, setLabel] = useState('Chapter')
  const [renumber, setRenumber] = useState(false)
  const [look, setLook] = useState<'card' | 'selected'>('card')
  const [fileError, setFileError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const entries = useMemo(() => parseChapterList(text), [text])
  const canCopyLook = !!selected && selected.layout !== 'profile' && selected.layout !== 'tierlist'
  const opts = { fps, seconds, label, renumber, lookFrom: look === 'selected' && canCopyLook ? selected : undefined }
  const cards = useMemo(() => buildChapterCards(entries, opts), [entries, fps, seconds, label, renumber, look, canCopyLook, selected]) // eslint-disable-line react-hooks/exhaustive-deps
  const lineCount = text.split(/\r?\n/).filter((l) => l.trim()).length

  const openFile = async (file: File | undefined) => {
    if (!file) return
    setFileError(null)
    if (file.size > 2 * 1024 * 1024) {
      setFileError('That file is over 2 MB. Paste just the list of chapter titles instead.')
      return
    }
    try {
      setText(await file.text())
    } catch {
      setFileError('Could not read that file. Open it in a text editor and paste the list here.')
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }} data-testid="chapter-form">
      <span className="panel-title">Chapter cards from a list</span>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={7}
        placeholder={'One chapter per line, for example:\nChapter 1: The Awakening\nChapter 2: A Debt Repaid\n\nA list copied from a spreadsheet works too.'}
        aria-label="Chapter list"
        style={{ fontSize: 12.5 }}
        data-testid="chapter-text"
      />
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <button className="btn btn-sm" onClick={() => fileRef.current?.click()}>
          Open a .txt or .csv…
        </button>
        <input
          ref={fileRef}
          type="file"
          accept=".txt,.csv,.tsv,.md,text/plain,text/csv"
          style={{ display: 'none' }}
          onChange={(e) => {
            void openFile(e.target.files?.[0])
            e.target.value = ''
          }}
        />
        <span className="hint" style={{ margin: 0 }} data-testid="chapter-count">
          {entries.length === 0 ? 'No chapters yet' : `${cards.length} card${cards.length === 1 ? '' : 's'}`}
        </span>
      </div>
      {fileError && <span style={{ fontSize: 12, color: 'var(--danger)' }}>{fileError}</span>}
      {lineCount > MAX_CHAPTER_CARDS && (
        <span style={{ fontSize: 12, color: 'var(--danger)' }}>Only the first {MAX_CHAPTER_CARDS} chapters are used. Make the rest in a second go.</span>
      )}
      {cards.length > 0 && (
        <div style={previewBox} data-testid="chapter-preview">
          {entries.slice(0, 3).map((e, i) => {
            const t = chapterCardText(e, i, { label, renumber: false })
            const card = cards[i]
            return (
              <div key={i} style={previewRow}>
                {card?.aboveText && <span style={{ fontSize: 10.5, color: 'var(--text-3)' }}>{card.aboveText}</span>}
                <span style={{ fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{card?.text ?? t.big}</span>
              </div>
            )
          })}
          {cards.length > 3 && <span className="hint" style={{ margin: 0 }}>…and {cards.length - 3} more</span>}
        </div>
      )}
      <label className="row">
        <span className="row-label">Word</span>
        <input type="text" value={label} maxLength={30} onChange={(e) => setLabel(e.target.value)} placeholder="Chapter" aria-label="Word before the number" />
      </label>
      <label className="row">
        <span className="row-label">Seconds each</span>
        <NumberInput value={seconds} min={0.2} max={60} onCommit={setSeconds} aria-label="Seconds each card stays up" />
      </label>
      <label className="row">
        <span className="row-label">Look</span>
        <select value={look === 'selected' && canCopyLook ? 'selected' : 'card'} onChange={(e) => setLook(e.target.value as 'card' | 'selected')} data-testid="chapter-look">
          <option value="card">Chapter card (black, soft bell)</option>
          <option value="selected" disabled={!canCopyLook}>
            Like the selected slide
          </option>
        </select>
      </label>
      <label className="check">
        <input type="checkbox" checked={renumber} onChange={(e) => setRenumber(e.target.checked)} />
        Number them 1, 2, 3… myself
      </label>
      <button
        className="btn btn-primary btn-block"
        disabled={cards.length === 0}
        onClick={() => {
          useEditorStore.getState().insertSlides(cards)
          onDone(cards.length)
        }}
        data-testid="chapter-make"
      >
        {cards.length === 0 ? 'Paste a list to make cards' : `Make ${cards.length} card${cards.length === 1 ? '' : 's'}`}
      </button>
      <span className="hint" style={{ margin: 0 }}>
        They go after the selected slide; drag each one to where its chapter starts. Ctrl+Z removes them all.
      </span>
    </div>
  )
}

const previewBox: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  gap: 4,
  padding: 8,
  borderRadius: 'var(--radius-lg)',
  background: 'var(--bg-2)'
}
const previewRow: React.CSSProperties = { display: 'flex', flexDirection: 'column', lineHeight: 1.25, minWidth: 0 }
