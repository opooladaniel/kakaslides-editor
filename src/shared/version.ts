/** Is version `a` newer than `b`? Plain dotted numbers ("2.13.0"); anything after a dash is ignored. */
export function isNewerVersion(a: string, b: string): boolean {
  const parts = (v: string): number[] =>
    String(v)
      .trim()
      .replace(/^v/i, '')
      .split('-')[0]
      .split('.')
      .map((n) => (/^\d+$/.test(n) ? Number(n) : NaN))
  const x = parts(a)
  const y = parts(b)
  if (x.some(Number.isNaN) || y.some(Number.isNaN) || !x.length || !y.length) return false
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0)
    if (d !== 0) return d > 0
  }
  return false
}
