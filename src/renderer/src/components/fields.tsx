import { useState } from 'react'
import { isHexColor } from '../types/slide'
import { Icon } from './Icon'

export function Slider({
  label: text,
  value,
  min,
  max,
  step,
  format,
  reset,
  onChange
}: {
  label: string
  value: number
  min: number
  max: number
  step: number
  format: (v: number) => string
  /** The usual value: double-clicking the slider or its number goes back to it */
  reset?: number
  onChange: (v: number) => void
}): JSX.Element {
  const back = reset === undefined ? undefined : () => onChange(reset)
  const hint = reset === undefined ? undefined : `Double-click to go back to ${format(reset)}`
  return (
    <div className="row">
      <span className="row-label" title={text}>
        {text}
      </span>
      <div className="row-value">
        <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(parseFloat(e.target.value))} onDoubleClick={back} title={hint} aria-label={text} />
        <span className="num" onDoubleClick={back} title={hint} style={back ? { cursor: 'default' } : undefined}>
          {format(value)}
        </span>
      </div>
    </div>
  )
}

export function ColorField({
  label: text,
  value,
  fallback,
  onChange
}: {
  label: string
  value: string | undefined
  fallback: string
  onChange: (v: string | undefined) => void
}): JSX.Element {
  const expand = (hex: string) =>
    hex.length === 4 ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}` : hex
  const shown = isHexColor(value) ? expand(value) : fallback
  return (
    <div className="row" style={{ flex: 1 }}>
      <span className="row-label">{text}</span>
      <div className="row-value">
        <input
          type="color"
          style={{ flex: 'none' }}
          value={shown.length === 7 ? shown.toLowerCase() : '#000000'}
          onChange={(e) => onChange(e.target.value)}
          aria-label={`${text} colour`}
        />
        <span className="num" style={{ textAlign: 'left', flex: 1 }}>
          {shown.toUpperCase()}
        </span>
        {value && (
          <button onClick={() => onChange(undefined)} className="icon-btn" style={{ width: 22, height: 22 }} title="Back to the preset colour" aria-label="Reset colour">
            <Icon name="x" size={12} />
          </button>
        )}
      </div>
    </div>
  )
}

/**
 * A number box that never applies a half-typed value. What you type is kept as a draft; only a
 * valid number (inside min..max, rounded if `integer`) is applied while you type. Clearing the box
 * or typing letters applies nothing, and leaving the box (or Esc) shows the real value again.
 */
export function NumberInput({
  value,
  onCommit,
  min,
  max,
  integer,
  ...rest
}: {
  value: number
  onCommit: (n: number) => void
  min?: number
  max?: number
  integer?: boolean
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'min' | 'max'>): JSX.Element {
  const [draft, setDraft] = useState<string | null>(null)
  const parse = (text: string): number | null => {
    const t = text.trim().replace(',', '.')
    if (t === '' || t === '-' || t === '.') return null
    let n = Number(t)
    if (!Number.isFinite(n)) return null
    if (integer) n = Math.round(n)
    if (min !== undefined && n < min) return null
    if (max !== undefined && n > max) n = max
    return n
  }
  return (
    <input
      {...rest}
      type="number"
      min={min}
      max={max}
      value={draft ?? (Number.isFinite(value) ? String(value) : '')}
      onChange={(e) => {
        setDraft(e.target.value)
        const n = parse(e.target.value)
        if (n !== null && n !== value) onCommit(n)
      }}
      onBlur={(e) => {
        setDraft(null)
        rest.onBlur?.(e)
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
        if (e.key === 'Escape') setDraft(null)
        rest.onKeyDown?.(e)
      }}
    />
  )
}
