import { useEffect, useRef, useState } from 'react'
import { drawTransition } from '../renderer/renderSlide'

/**
 * A set of choices laid out as tiles, one of them chosen: what a drop-down holds, but all of it in
 * view at once. `picture` puts something above a tile's name (a transition's thumbnail, a play mark).
 */
export function ChoiceTiles<T extends string>({
  label,
  value,
  options,
  nameOf,
  columns = 4,
  picture,
  onChoose,
  testId
}: {
  /** What is being chosen, for screen readers */
  label: string
  value: T
  options: readonly T[]
  nameOf: (option: T) => string
  columns?: number
  picture?: (option: T, pointed: boolean) => React.ReactNode
  onChoose: (option: T) => void
  testId?: string
}): JSX.Element {
  const [pointed, setPointed] = useState<T | null>(null)
  return (
    <div className="tiles" role="radiogroup" aria-label={label} data-testid={testId} style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
      {options.map((o) => (
        <button
          key={o}
          type="button"
          role="radio"
          aria-checked={o === value}
          className={`tile${o === value ? ' is-on' : ''}`}
          data-choice={o}
          title={nameOf(o)}
          onClick={() => onChoose(o)}
          onPointerEnter={() => setPointed(o)}
          onPointerLeave={() => setPointed((cur) => (cur === o ? null : cur))}
          onFocus={() => setPointed(o)}
          onBlur={() => setPointed((cur) => (cur === o ? null : cur))}
        >
          {picture?.(o, pointed === o)}
          <span className="tile-name">{nameOf(o)}</span>
        </button>
      ))}
    </div>
  )
}

/* ---------- a transition, drawn small ---------- */

const TW = 144
const TH = 81
let cards: [HTMLCanvasElement, HTMLCanvasElement] | null = null
/** Two small stand-in slides: a pale one going out and a red one coming in */
function standIns(): [HTMLCanvasElement, HTMLCanvasElement] {
  if (cards) return cards
  const make = (bg: string, ink: string): HTMLCanvasElement => {
    const c = document.createElement('canvas')
    c.width = TW
    c.height = TH
    const g = c.getContext('2d')!
    g.fillStyle = bg
    g.fillRect(0, 0, TW, TH)
    g.fillStyle = ink
    g.fillRect(TW * 0.3, TH * 0.4, TW * 0.4, TH * 0.07)
    g.fillRect(TW * 0.38, TH * 0.54, TW * 0.24, TH * 0.07)
    return c
  }
  cards = [make('#f4f2ec', '#1c1c1c'), make('#b00d12', '#fbeeee')]
  return cards
}

/**
 * A transition's thumbnail, drawn by the same code that draws it in the video. At rest it shows the
 * half-way point; while `playing`, it runs through and holds on the new slide for a moment.
 */
export function TransitionThumb({ type, playing }: { type: string; playing: boolean }): JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const ctx = ref.current?.getContext('2d')
    if (!ctx) return
    const [prev, cur] = standIns()
    const draw = (p: number, frame: number): void => drawTransition(ctx, type, p, prev, cur, 7, frame)
    if (!playing) {
      draw(type === 'cut' ? 1 : 0.5, 0)
      return
    }
    let raf = 0
    const t0 = performance.now()
    const tick = (now: number): void => {
      const t = ((now - t0) % 1500) / 1000 // one second of transition, then half a second on the new slide
      draw(type === 'cut' ? (t < 0.5 ? 0 : 1) : Math.min(1, t), Math.floor((now - t0) / 33))
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [type, playing])
  return <canvas ref={ref} width={TW} height={TH} className="tile-picture" aria-hidden />
}
