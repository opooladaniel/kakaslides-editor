/* The number beside a slider, typed by hand: working out what units it is shown in. */

/** A number as it is typed: no trailing zeros, no rounding noise */
export const tidy = (n: number): string => String(parseFloat(n.toFixed(3)))

/**
 * How many of the units a slider shows make one unit of its value (100 when 0.5 is shown as "50%"),
 * found by reading the formatter at the top and the middle of its range. Null when what is shown
 * is not the value times a constant, such as a level in dB or a word like "off" throughout.
 */
export function shownPerUnit(format: (v: number) => string, min: number, max: number): number | null {
  const read = (v: number): number => parseFloat(format(v).replace('−', '-').replace(',', '.'))
  const top = max !== 0 ? max : min
  if (top === 0) return null
  const k = read(top) / top
  if (!Number.isFinite(k) || k <= 0) return null
  const mid = min + (max - min) * 0.37
  if (Math.abs(mid) < 1e-9) return k
  const atMid = read(mid)
  // the formatter rounds, so allow a rounding step either way
  if (!Number.isFinite(atMid) || Math.abs(atMid - mid * k) > Math.max(1, Math.abs(mid * k) * 0.02)) return null
  return k
}
