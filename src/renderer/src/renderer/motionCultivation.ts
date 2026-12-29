/*
 * Motion graphics for cultivation and fantasy stories: tribulation lightning, a breakthrough
 * beam, a formation array, flying swords and a qi aura.
 *
 * Like every motion graphic, each is a pure function of time (see motionFx.ts).
 */
import { Drawer, clamp01, easeInOut, easeOut, glow, lerp, mix, rgba, rnd } from './motionKit'

type Rgb = [number, number, number]
const WHITE: Rgb = [255, 255, 255]
const TAU = Math.PI * 2

/* ---------- lightning (also used by the lightning transition) ---------- */

/**
 * A jagged bolt from (x0, y0) to (x1, y1): a midpoint-displaced line, the same for the same seed.
 * Returns its points so a caller can hang branches on it.
 */
export function boltPoints(seed: number, x0: number, y0: number, x1: number, y1: number, jag: number): [number, number][] {
  let pts: [number, number][] = [
    [x0, y0],
    [x1, y1]
  ]
  let spread = jag
  for (let level = 0; level < 5; level++) {
    const next: [number, number][] = []
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, ay] = pts[i]
      const [bx, by] = pts[i + 1]
      const len = Math.hypot(bx - ax, by - ay) || 1
      const off = (rnd(seed, level * 97 + i, 11) - 0.5) * 2 * spread
      next.push(pts[i], [(ax + bx) / 2 + (-(by - ay) / len) * off, (ay + by) / 2 + ((bx - ax) / len) * off])
    }
    next.push(pts[pts.length - 1])
    pts = next
    spread *= 0.52
  }
  return pts
}

/** Strokes a bolt: a wide coloured glow under a thin white core. `shown` (0..1) is how much of its length is drawn. */
export function strokeBolt(ctx: CanvasRenderingContext2D, pts: [number, number][], color: Rgb, width: number, alpha: number, shown = 1): void {
  const n = Math.max(2, Math.round(pts.length * clamp01(shown)))
  if (alpha <= 0.003) return
  const path = (): void => {
    ctx.beginPath()
    ctx.moveTo(pts[0][0], pts[0][1])
    for (let i = 1; i < n; i++) ctx.lineTo(pts[i][0], pts[i][1])
  }
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'
  ctx.globalAlpha = clamp01(alpha * 0.55)
  ctx.strokeStyle = rgba(color, 1)
  ctx.shadowColor = rgba(color, 1)
  ctx.shadowBlur = width * 6
  ctx.lineWidth = width * 3.2
  path()
  ctx.stroke()
  ctx.globalAlpha = clamp01(alpha)
  ctx.shadowBlur = width * 2
  ctx.strokeStyle = '#ffffff'
  ctx.lineWidth = width
  path()
  ctx.stroke()
  ctx.restore()
}

export const tribulation: Drawer = (m, base) => {
  const { ctx, W, H, t, seed, u } = m
  const period = lerp(1.7, 0.55, m.amount)
  const strike = Math.floor(t / period)
  const age = t - strike * period
  const life = 0.42
  const lit = age < life ? Math.pow(1 - age / life, 1.5) * (0.65 + 0.35 * Math.sin(age * 90)) : 0
  const x0 = (0.12 + rnd(seed, strike, 1) * 0.76) * W

  // black clouds rolling along the top, lit from inside when a bolt strikes
  const dark = m.c2
  const clouds = 18
  for (let i = 0; i < clouds; i++) {
    const drift = ((rnd(seed, i, 2) + t * (0.012 + rnd(seed, i, 3) * 0.02)) % 1.3) - 0.15
    const x = drift * W
    const y = (0.02 + rnd(seed, i, 4) * 0.2) * H + Math.sin(t * 0.5 + i) * 6 * u
    const r = (0.16 + rnd(seed, i, 5) * 0.2) * W
    const near = clamp01(1 - Math.abs(x - x0) / (W * 0.45))
    const c = mix(dark, m.c1, lit * near * 0.55)
    const g = ctx.createRadialGradient(x, y, 0, x, y, r)
    g.addColorStop(0, rgba(c, 0.92))
    g.addColorStop(0.55, rgba(c, 0.6))
    g.addColorStop(1, rgba(c, 0))
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = base
    ctx.fillStyle = g
    ctx.fillRect(x - r, y - r, r * 2, r * 2)
  }
  if (age >= life) return

  // the bolt: down from the clouds, two branches, and the whole frame flashes
  const x1 = x0 + (rnd(seed, strike, 6) - 0.5) * W * 0.3
  const main = boltPoints(seed + strike * 131, x0, H * 0.14, x1, H * (0.82 + rnd(seed, strike, 7) * 0.18), W * 0.07)
  const shown = clamp01(age / 0.07)
  strokeBolt(ctx, main, m.c1, 5 * u, base * lit, shown)
  for (let b = 0; b < 2; b++) {
    const at = main[Math.floor(main.length * (0.25 + 0.3 * b + rnd(seed, strike, 20 + b) * 0.15))]
    const dir = rnd(seed, strike, 30 + b) < 0.5 ? -1 : 1
    const branch = boltPoints(seed + strike * 17 + b, at[0], at[1], at[0] + dir * W * (0.1 + rnd(seed, strike, 40 + b) * 0.12), at[1] + H * (0.16 + rnd(seed, strike, 50 + b) * 0.14), W * 0.035)
    strokeBolt(ctx, branch, m.c1, 2.4 * u, base * lit * 0.8, clamp01((age - 0.03) / 0.07))
  }
  ctx.globalCompositeOperation = 'lighter'
  glow(ctx, m.c1, x0, H * 0.14, W * 0.22, base * lit * 0.7, 0.4)
  glow(ctx, m.c1, main[main.length - 1][0], main[main.length - 1][1], W * 0.12, base * lit * shown * 0.8, 0.35)
  ctx.globalAlpha = clamp01(base * 0.22 * Math.pow(1 - age / life, 3))
  ctx.fillStyle = rgba(m.c1, 1)
  ctx.fillRect(0, 0, W, H)
}

/* ---------- breakthrough beam ---------- */

export const breakthrough: Drawer = (m, base) => {
  const { ctx, t, cx, cy, R, seed, u } = m
  const rise = easeOut(t / 0.4)
  const pulse = 1 + 0.06 * Math.sin(t * 7) + 0.03 * Math.sin(t * 17)
  const w = R * 0.42 * pulse * (0.35 + 0.65 * rise)
  const top = cy - (cy + R) * rise
  ctx.globalCompositeOperation = 'lighter'

  // the pillar: a wide soft column and a white-hot core
  for (const [width, colour, a] of [
    [w * 2.2, m.c1, 0.28],
    [w, m.c1, 0.55],
    [w * 0.38, m.c2, 0.95]
  ] as [number, Rgb, number][]) {
    const g = ctx.createLinearGradient(cx - width, 0, cx + width, 0)
    g.addColorStop(0, rgba(colour, 0))
    g.addColorStop(0.5, rgba(mix(colour, WHITE, 0.35), 1))
    g.addColorStop(1, rgba(colour, 0))
    ctx.globalAlpha = clamp01(base * a * rise)
    ctx.fillStyle = g
    ctx.fillRect(cx - width, top, width * 2, cy - top)
  }

  // streaks racing up inside it
  const streaks = Math.round(10 + m.amount * 40)
  for (let i = 0; i < streaks; i++) {
    const k = (t * (0.7 + rnd(seed, i, 1) * 1.3) + rnd(seed, i, 2)) % 1
    const x = cx + (rnd(seed, i, 3) - 0.5) * w * 1.5
    const y = lerp(cy, top, k)
    const len = (40 + rnd(seed, i, 4) * 120) * u
    const g = ctx.createLinearGradient(0, y, 0, y - len)
    g.addColorStop(0, rgba(m.c2, 0))
    g.addColorStop(0.5, rgba(m.c2, 0.9))
    g.addColorStop(1, rgba(m.c2, 0))
    ctx.globalAlpha = clamp01(base * rise * Math.sin(Math.PI * k) * 0.7)
    ctx.fillStyle = g
    ctx.fillRect(x - 1.5 * u, y - len, 3 * u, len)
  }

  // rings spreading over the ground at its foot, and motes lifted off around it
  ctx.lineWidth = 3 * u
  for (let i = 0; i < 3; i++) {
    const k = (t * 0.75 + i / 3) % 1
    ctx.globalAlpha = clamp01(base * rise * (1 - k) * 0.85)
    ctx.strokeStyle = rgba(mix(m.c1, WHITE, 0.3), 1)
    ctx.beginPath()
    ctx.ellipse(cx, cy, R * (0.25 + 1.5 * k), R * (0.25 + 1.5 * k) * 0.26, 0, 0, TAU)
    ctx.stroke()
  }
  const motes = Math.round(14 + m.amount * 70)
  for (let i = 0; i < motes; i++) {
    const life = 1.2 + rnd(seed, i, 5) * 1.6
    const k = ((t + rnd(seed, i, 6) * life) % life) / life
    const side = (rnd(seed, i, 7) - 0.5) * R * 2.4
    glow(ctx, mix(m.c1, m.c2, rnd(seed, i, 8)), cx + side * (1 - 0.35 * k), cy - k * R * (1 + rnd(seed, i, 9) * 1.6), (2.5 + rnd(seed, i, 10) * 4) * u * 3, base * rise * Math.sin(Math.PI * k) * 0.8, 0.3)
  }
  glow(ctx, m.c1, cx, cy, R * 0.95, base * rise * 0.75, 0.3)
  glow(ctx, m.c2, cx, cy, R * 0.4, base * rise * 0.9, 0.4)
}

/* ---------- formation array ---------- */

/** One of the eight trigrams, drawn as three bars (whole or broken) centred on the origin. */
export function trigram(ctx: CanvasRenderingContext2D, index: number, size: number): void {
  const bits = [7, 3, 5, 1, 6, 2, 4, 0][((index % 8) + 8) % 8] // heaven, lake, fire, thunder, wind, water, mountain, earth
  const w = size
  const h = size * 0.16
  for (let row = 0; row < 3; row++) {
    const y = (row - 1) * size * 0.36 - h / 2
    if ((bits >> (2 - row)) & 1) ctx.fillRect(-w / 2, y, w, h)
    else {
      ctx.fillRect(-w / 2, y, w * 0.42, h)
      ctx.fillRect(w * 0.08, y, w * 0.42, h)
    }
  }
}

/**
 * The array itself, centred on the origin with radius R: rings, a turning eight-pointed star and
 * the trigrams. `drawn` (0..1) is how much of it has been traced out so far.
 */
export function formationCircle(ctx: CanvasRenderingContext2D, R: number, turn: number, drawn: number, c1: Rgb, c2: Rgb, alpha: number, u: number): void {
  const k = clamp01(drawn)
  if (alpha <= 0.003 || k <= 0) return
  const line = Math.max(1.5, 3 * u)
  ctx.save()
  ctx.globalCompositeOperation = 'lighter'
  ctx.shadowColor = rgba(c1, 1)
  ctx.shadowBlur = 14 * u
  ctx.strokeStyle = rgba(c1, 1)
  ctx.fillStyle = rgba(c2, 1)
  ctx.lineCap = 'round'
  const arc = (r: number, width: number, from: number, a: number): void => {
    ctx.globalAlpha = clamp01(alpha * a)
    ctx.lineWidth = width
    ctx.beginPath()
    ctx.arc(0, 0, r, from, from + TAU * k)
    ctx.stroke()
  }
  arc(R, line * 1.6, turn, 1)
  arc(R * 0.93, line * 0.7, -turn * 1.5, 0.8)
  arc(R * 0.62, line, turn * 2 + 1, 0.9)
  arc(R * 0.3, line * 0.8, -turn * 3, 0.9)

  // two squares turning against each other make the eight-pointed star
  const star = clamp01((k - 0.25) / 0.6)
  for (let s = 0; s < 2 && star > 0; s++) {
    ctx.save()
    ctx.rotate((s ? -turn : turn) * 1.4 + (s * Math.PI) / 4)
    ctx.globalAlpha = clamp01(alpha * 0.85 * star)
    ctx.lineWidth = line * 0.9
    const r = R * 0.62
    ctx.strokeRect(-r * Math.SQRT1_2 * star, -r * Math.SQRT1_2 * star, r * Math.SQRT2 * star, r * Math.SQRT2 * star)
    ctx.restore()
  }

  // trigrams between the two outer rings, ticks outside them, beads on the inner ring
  const marks = clamp01((k - 0.45) / 0.5)
  ctx.shadowBlur = 8 * u
  for (let i = 0; i < 8 && marks > 0; i++) {
    const a = turn * 0.6 + (i / 8) * TAU
    ctx.save()
    ctx.rotate(a)
    ctx.translate(0, -R * 0.78)
    ctx.globalAlpha = clamp01(alpha * marks * (i / 8 < marks ? 1 : 0.15))
    trigram(ctx, i, R * 0.15)
    ctx.restore()
  }
  ctx.fillStyle = rgba(c1, 1)
  for (let i = 0; i < 48 && marks > 0; i++) {
    ctx.save()
    ctx.rotate(-turn * 0.8 + (i / 48) * TAU)
    ctx.globalAlpha = clamp01(alpha * marks * 0.8)
    ctx.fillRect(-line * 0.3, -R * 1.07, line * 0.6, R * (i % 6 === 0 ? 0.06 : 0.03))
    ctx.restore()
  }
  for (let i = 0; i < 6 && marks > 0; i++) {
    const a = -turn * 3 + (i / 6) * TAU
    ctx.globalAlpha = clamp01(alpha * marks)
    ctx.beginPath()
    ctx.arc(Math.cos(a) * R * 0.3, Math.sin(a) * R * 0.3, line * 1.6, 0, TAU)
    ctx.fill()
  }
  ctx.restore()
}

export const formation: Drawer = (m, base) => {
  const { ctx, t, cx, cy, R, seed, u } = m
  const tilt = clamp01((m.layer.value ?? 60) / 100)
  const squash = 1 - tilt * 0.74
  const breathe = 0.85 + 0.15 * Math.sin(t * 2.2)
  ctx.save()
  ctx.translate(cx, cy)
  ctx.scale(1, squash)
  ctx.globalCompositeOperation = 'lighter'
  glow(ctx, m.c1, 0, 0, R * 1.25, base * 0.28 * breathe * clamp01(t / 0.8), 0.6)
  formationCircle(ctx, R, t * 0.35, t / 1.1, m.c1, m.c2, base * breathe, u)
  ctx.restore()

  // light lifting off the circle once it is whole
  const motes = Math.round(m.amount * 60)
  ctx.globalCompositeOperation = 'lighter'
  for (let i = 0; i < motes; i++) {
    const life = 1.4 + rnd(seed, i, 1) * 1.6
    const k = ((t + rnd(seed, i, 2) * life) % life) / life
    const a = rnd(seed, i, 3) * TAU
    const r = R * (0.3 + rnd(seed, i, 4) * 0.7)
    glow(ctx, mix(m.c1, m.c2, rnd(seed, i, 5)), cx + Math.cos(a) * r, cy + Math.sin(a) * r * squash - k * R * (0.35 + tilt * 0.6), (2 + rnd(seed, i, 6) * 3) * u * 3, base * clamp01((t - 1) / 0.6) * Math.sin(Math.PI * k) * 0.75, 0.3)
  }
}

/* ---------- flying swords ---------- */

/** A sword pointing along +x, its middle on the origin, `len` long */
function sword(ctx: CanvasRenderingContext2D, len: number, c1: Rgb, c2: Rgb): void {
  const w = len * 0.045
  const g = ctx.createLinearGradient(0, -w, 0, w)
  g.addColorStop(0, rgba(c2, 1))
  g.addColorStop(0.5, '#ffffff')
  g.addColorStop(1, rgba(c1, 1))
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.moveTo(len * 0.5, 0)
  ctx.lineTo(len * 0.36, -w)
  ctx.lineTo(-len * 0.24, -w * 0.9)
  ctx.lineTo(-len * 0.24, w * 0.9)
  ctx.lineTo(len * 0.36, w)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = rgba(c2, 1)
  ctx.fillRect(-len * 0.27, -w * 2.6, len * 0.035, w * 5.2) // guard
  ctx.fillRect(-len * 0.5, -w * 0.55, len * 0.23, w * 1.1) // grip
}

export const swords: Drawer = (m, base) => {
  const { ctx, t, p, cx, cy, R, W, u } = m
  const n = 3 + Math.round(m.amount * 9)
  const len = R * 0.62
  const launch = clamp01((p - 0.62) / 0.38)
  const list: { x: number; y: number; angle: number; depth: number; trail: number; i: number }[] = []
  for (let i = 0; i < n; i++) {
    const a = t * 1.7 + (i / n) * TAU
    const ox = Math.cos(a) * R
    const oy = Math.sin(a) * R * 0.42
    const tangent = Math.atan2(Math.cos(a) * 0.42, -Math.sin(a))
    // launch: each sword in turn swings to point right, then leaves
    const mine = clamp01(launch * 1.6 - (i / n) * 0.6)
    const aim = easeInOut(clamp01(mine / 0.35))
    const fly = Math.pow(clamp01((mine - 0.3) / 0.7), 2.2)
    let d = tangent % TAU
    if (d > Math.PI) d -= TAU
    if (d < -Math.PI) d += TAU
    list.push({
      x: cx + lerp(ox, (i / (n - 1 || 1) - 0.5) * R * 0.5, aim) + fly * W * 1.4,
      y: cy + lerp(oy, (i / (n - 1 || 1) - 0.5) * R * 1.3, aim),
      angle: d * (1 - aim),
      depth: lerp(Math.sin(a), 0, aim),
      trail: fly,
      i
    })
  }
  list.sort((a, b) => a.depth - b.depth)
  for (const s of list) {
    const near = 0.78 + 0.22 * ((s.depth + 1) / 2)
    ctx.save()
    ctx.translate(s.x, s.y)
    ctx.rotate(s.angle)
    ctx.scale(near, near)
    if (s.trail > 0.01) {
      const g = ctx.createLinearGradient(-len * (0.5 + s.trail * 6), 0, 0, 0)
      g.addColorStop(0, rgba(m.c2, 0))
      g.addColorStop(1, rgba(m.c2, 0.7))
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = clamp01(base * 0.8)
      ctx.fillStyle = g
      ctx.fillRect(-len * (0.5 + s.trail * 6), -len * 0.03, len * (0.5 + s.trail * 6), len * 0.06)
    }
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = clamp01(base * (0.6 + 0.4 * near))
    ctx.shadowColor = rgba(m.c2, 0.9)
    ctx.shadowBlur = 16 * u
    sword(ctx, len, m.c1, m.c2)
    ctx.restore()
  }
}

/* ---------- qi aura ---------- */

export const aura: Drawer = (m, base) => {
  const { ctx, t, cx, cy, R, seed, u } = m
  ctx.globalCompositeOperation = 'lighter'
  const g = ctx.createRadialGradient(cx, cy, R * 0.1, cx, cy, R * 1.05)
  g.addColorStop(0, rgba(m.c1, 0.3))
  g.addColorStop(0.6, rgba(m.c2, 0.14))
  g.addColorStop(1, rgba(m.c2, 0))
  ctx.globalAlpha = clamp01(base * (0.8 + 0.2 * Math.sin(t * 5)))
  ctx.fillStyle = g
  ctx.save()
  ctx.translate(cx, cy)
  ctx.scale(0.62, 1)
  ctx.translate(-cx, -cy)
  ctx.fillRect(cx - R * 1.1, cy - R * 1.1, R * 2.2, R * 2.2)
  ctx.restore()

  // tongues of qi leaving an outline the shape of a standing figure and licking upward
  const n = Math.round(160 + m.amount * 380)
  for (let i = 0; i < n; i++) {
    const life = 0.7 + rnd(seed, i, 1) * 0.9
    const age = (t + rnd(seed, i, 2) * life) % life
    const k = age / life
    const a = rnd(seed, i, 3) * TAU
    const lift = Math.sin(a) < 0 ? 1 : 0.55 // the top half throws them higher
    const x = cx + Math.cos(a) * R * 0.5 * (1 - 0.25 * k) + Math.sin(age * 7 + i) * R * 0.03
    const y = cy + Math.sin(a) * R * 0.86 - age * R * (0.7 + rnd(seed, i, 4) * 1.0) * lift
    const size = R * (0.05 + rnd(seed, i, 5) * 0.07) * (1 - 0.5 * k)
    glow(ctx, mix(m.c1, m.c2, k * 0.9), x, y, size + 3 * u, base * Math.sin(Math.PI * Math.pow(k, 0.7)) * 0.4, 0.6)
  }
}
