/*
 * Motion graphics for cultivation and fantasy stories: tribulation lightning, a breakthrough
 * beam, a formation array, flying swords, a qi aura, sword-qi crescents, a golden core, talismans,
 * a lotus, an ink splash, a spirit dragon, rising qi and a domain.
 *
 * Like every motion graphic, each is a pure function of time (see motionFx.ts).
 */
import { Drawer, clamp01, easeInOut, easeOut, glow, lerp, mix, rgba, rnd } from './motionKit'
import { falling } from './motionEveryday'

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

/* ---------- sword-qi crescents ---------- */

export const crescents: Drawer = (m, base) => {
  const { ctx, t, cx, cy, R, W, seed, u } = m
  const period = lerp(0.9, 0.28, m.amount)
  const life = 0.85
  const first = Math.floor((t - life) / period)
  for (let k = Math.max(0, first); k * period <= t; k++) {
    const age = t - k * period
    if (age > life) continue
    const q = age / life
    const angle = (rnd(seed, k, 1) - 0.5) * 0.7
    const r = R * (0.75 + rnd(seed, k, 2) * 0.6) * (0.6 + 0.6 * q)
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate(angle)
    ctx.translate(easeOut(q) * W * 0.75, 0)
    ctx.rotate((rnd(seed, k, 3) - 0.5) * 0.5)
    ctx.globalCompositeOperation = 'lighter'
    ctx.globalAlpha = clamp01(base * Math.pow(1 - q, 0.7))
    ctx.shadowColor = rgba(m.c1, 1)
    ctx.shadowBlur = 26 * u
    const g = ctx.createLinearGradient(0, 0, r * 0.5, 0)
    g.addColorStop(0, rgba(m.c1, 0.15))
    g.addColorStop(1, rgba(m.c2, 1))
    ctx.fillStyle = g
    ctx.beginPath() // a crescent bulging the way it flies
    ctx.moveTo(0, -r)
    ctx.quadraticCurveTo(r * 0.95, 0, 0, r)
    ctx.quadraticCurveTo(r * 0.5, 0, 0, -r)
    ctx.fill()
    ctx.restore()
  }
}

/* ---------- golden core ---------- */

export const core: Drawer = (m, base) => {
  const { ctx, t, p, cx, cy, R, seed, u } = m
  const r = R * 0.3 * (1 + 0.05 * Math.sin(t * 6))
  const crack = clamp01((p - 0.6) / 0.25)
  const burst = clamp01((p - 0.85) / 0.15)
  ctx.globalCompositeOperation = 'lighter'
  glow(ctx, m.c1, cx, cy, R * (1.1 + burst * 2.2), base * (0.45 + burst * 0.55), 0.5)

  // three rings of beads turning round it, each tipped a different way
  for (let ring = 0; ring < 3; ring++) {
    ctx.save()
    ctx.translate(cx, cy)
    ctx.rotate((ring * Math.PI) / 3 + 0.4)
    ctx.scale(1, 0.34)
    ctx.globalAlpha = clamp01(base * 0.7 * (1 - burst))
    ctx.strokeStyle = rgba(m.c1, 1)
    ctx.lineWidth = 2 * u
    ctx.beginPath()
    ctx.arc(0, 0, R * (0.62 + ring * 0.16), 0, TAU)
    ctx.stroke()
    const beads = 3 + Math.round(m.amount * 5)
    for (let i = 0; i < beads; i++) {
      const a = t * (1.2 + ring * 0.5) * (ring % 2 ? -1 : 1) + (i / beads) * TAU
      glow(ctx, m.c2, Math.cos(a) * R * (0.62 + ring * 0.16), Math.sin(a) * R * (0.62 + ring * 0.16), 12 * u, base * (1 - burst), 0.3)
    }
    ctx.restore()
  }

  // the core, then light breaking out of it along cracks, then the burst
  const g = ctx.createRadialGradient(cx - r * 0.25, cy - r * 0.25, r * 0.05, cx, cy, r)
  g.addColorStop(0, '#ffffff')
  g.addColorStop(0.45, rgba(m.c2, 1))
  g.addColorStop(1, rgba(m.c1, 0.85))
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = clamp01(base * (1 - burst * 0.6))
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(cx, cy, r * (1 + burst * 0.8), 0, TAU)
  ctx.fill()
  for (let i = 0; i < 9 && crack > 0; i++) {
    const a = (i / 9) * TAU + rnd(seed, i, 1) * 0.5
    const len = r * (0.9 + rnd(seed, i, 2) * 1.3) * crack * (1 + burst * 2.5)
    strokeBolt(ctx, boltPoints(seed + i, cx, cy, cx + Math.cos(a) * len, cy + Math.sin(a) * len, r * 0.16), m.c2, 2.4 * u, base * crack)
  }
  if (burst > 0) {
    ctx.globalCompositeOperation = 'lighter'
    glow(ctx, WHITE, cx, cy, R * (0.6 + burst * 3.4), base * Math.sin(Math.PI * burst) * 0.95, 0.6)
  }
}

/* ---------- talismans ---------- */

export const talismans: Drawer = (m, base) =>
  falling(m, base, Math.round(6 + m.amount * 40), 0.06, (ctx, s, i) => {
    const w = s * 2.3
    const h = s * 6
    ctx.fillRect(-w / 2, -h / 2, w, h) // a strip of paper, the colour falling() picked
    ctx.fillStyle = rgba(m.c2, 1)
    ctx.fillRect(-w * 0.32, -h * 0.4, w * 0.64, h * 0.05)
    for (let k = 0; k < 4; k++) ctx.fillRect(-w * (0.08 + rnd(m.seed, i, k) * 0.2), -h * 0.28 + k * h * 0.15, w * (0.25 + rnd(m.seed, i, 10 + k) * 0.3), h * 0.045) // brush marks
    ctx.fillRect(-w * 0.05, -h * 0.3, w * 0.1, h * 0.62)
  })

/* ---------- lotus bloom ---------- */

export const lotus: Drawer = (m, base) => {
  const { ctx, t, cx, cy, R, u } = m
  const open = easeOut(t / 1.8)
  ctx.globalCompositeOperation = 'lighter'
  glow(ctx, m.c1, cx, cy, R * 1.2, base * 0.3 * open, 0.6)
  ctx.globalCompositeOperation = 'source-over'
  // three rings of petals; the outer ring opens first and lies flattest
  for (let layer = 0; layer < 3; layer++) {
    const mine = clamp01(open * 1.5 - layer * 0.25)
    const count = 8
    const len = R * (1 - layer * 0.24) * (0.3 + 0.7 * mine)
    const wide = len * (0.2 + 0.2 * mine)
    for (let i = 0; i < count; i++) {
      ctx.save()
      ctx.translate(cx, cy)
      ctx.rotate((i / count) * TAU + layer * (TAU / count / 2) + (1 - mine) * 0.5 + Math.sin(t * 0.8) * 0.02)
      const g = ctx.createLinearGradient(0, 0, 0, -len)
      g.addColorStop(0, rgba(m.c2, 1))
      g.addColorStop(1, rgba(mix(m.c1, m.c2, layer * 0.25), 1))
      ctx.globalAlpha = clamp01(base * (0.72 + layer * 0.1))
      ctx.fillStyle = g
      ctx.strokeStyle = rgba(mix(m.c1, [120, 40, 80], 0.35), 0.55)
      ctx.lineWidth = Math.max(1, 1.2 * u)
      ctx.beginPath()
      ctx.moveTo(0, 0)
      ctx.bezierCurveTo(wide, -len * 0.25, wide * 0.9, -len * 0.75, 0, -len)
      ctx.bezierCurveTo(-wide * 0.9, -len * 0.75, -wide, -len * 0.25, 0, 0)
      ctx.fill()
      ctx.stroke()
      ctx.restore()
    }
  }
  ctx.globalCompositeOperation = 'lighter'
  glow(ctx, [255, 222, 120], cx, cy, R * 0.22, base * open, 0.35)
}

/* ---------- ink splash ---------- */

export const inksplash: Drawer = (m, base) => {
  const { ctx, t, cx, cy, R, seed } = m
  const grow = easeOut(t / 0.45)
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = base
  ctx.fillStyle = rgba(m.c1, 1)
  // the blot: a circle with a ragged, rounded edge. It lands fast, then keeps soaking outward into the paper
  const soak = 1 + 0.14 * (1 - Math.exp(-t / 3))
  const points = 48
  const edge: [number, number][] = []
  for (let i = 0; i < points; i++) {
    const a = (i / points) * TAU
    const ragged = 0.62 + rnd(seed, i, 1) * 0.3 + (rnd(seed, i >> 2, 2) > 0.7 ? 0.35 : 0)
    const r = R * 0.7 * ragged * grow * soak
    edge.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r])
  }
  const mid = (i: number): [number, number] => [(edge[i % points][0] + edge[(i + 1) % points][0]) / 2, (edge[i % points][1] + edge[(i + 1) % points][1]) / 2]
  ctx.beginPath()
  ctx.moveTo(...mid(0))
  for (let i = 1; i <= points; i++) ctx.quadraticCurveTo(edge[i % points][0], edge[i % points][1], ...mid(i))
  ctx.fill()
  // drops thrown out along rays, the small ones furthest
  const drops = Math.round(14 + m.amount * 70)
  for (let i = 0; i < drops; i++) {
    const a = rnd(seed, i, 3) * TAU
    const far = rnd(seed, i, 4)
    const d = R * (0.7 + far * 1.5) * easeOut(t / (0.35 + far * 0.4))
    const r = R * (0.012 + (1 - far) * 0.06) * (0.5 + rnd(seed, i, 5))
    ctx.beginPath()
    ctx.ellipse(cx + Math.cos(a) * d, cy + Math.sin(a) * d, r * (1 + far), r, a, 0, TAU)
    ctx.fill()
  }
}

/* ---------- spirit dragon ---------- */

export const dragon: Drawer = (m, base) => {
  const { ctx, t, cx, cy, R, seed, u } = m
  const at = (s: number): [number, number] => [cx + R * 1.5 * Math.sin(s * 0.9 + seed) * Math.cos(s * 0.31), cy + R * 0.7 * Math.sin(s * 1.7 + 1 + seed * 0.3)]
  const segments = Math.round(50 + m.amount * 70)
  const spine: [number, number][] = []
  for (let i = 0; i <= segments; i++) {
    const [x, y] = at(t - i * 0.028)
    spine.push([x, y + Math.sin(t * 6 - i * 0.5) * R * 0.035 * (i / segments)])
  }
  const thick = (k: number): number => R * 0.11 * Math.pow(1 - k, 0.8) * (0.75 + 0.25 * Math.sin(k * 26)) + 2 * u
  ctx.lineCap = 'round'
  // the glow first, then the body over it, tail to head so the head sits on top
  ctx.globalCompositeOperation = 'lighter'
  for (let i = segments; i >= 1; i -= 3) glow(ctx, m.c1, spine[i][0], spine[i][1], thick(i / segments) * 2.6, base * 0.16, 0.5)
  ctx.globalCompositeOperation = 'source-over'
  for (let i = segments; i >= 1; i--) {
    const k = i / segments
    ctx.globalAlpha = clamp01(base * lerp(1, 0.25, k))
    ctx.strokeStyle = rgba(mix(m.c2, m.c1, clamp01(0.25 + k * 0.9)), 1)
    ctx.lineWidth = thick(k)
    ctx.beginPath()
    ctx.moveTo(spine[i][0], spine[i][1])
    ctx.lineTo(spine[i - 1][0], spine[i - 1][1])
    ctx.stroke()
    if (i % 5 === 2 && k < 0.8) {
      // a fin along the back
      const a = Math.atan2(spine[i - 1][1] - spine[i][1], spine[i - 1][0] - spine[i][0])
      ctx.save()
      ctx.translate(spine[i][0], spine[i][1])
      ctx.rotate(a)
      ctx.fillStyle = rgba(m.c1, 1)
      ctx.beginPath()
      ctx.moveTo(-thick(k) * 0.5, -thick(k) * 0.4)
      ctx.lineTo(-thick(k) * 1.1, -thick(k) * 1.25)
      ctx.lineTo(thick(k) * 0.4, -thick(k) * 0.4)
      ctx.fill()
      ctx.restore()
    }
  }
  const [hx, hy] = spine[0]
  const [nx, ny] = at(t + 0.05)
  const heading = Math.atan2(ny - hy, nx - hx)
  const head = R * 0.1
  ctx.save()
  ctx.translate(hx, hy)
  ctx.rotate(heading)
  ctx.globalAlpha = clamp01(base)
  ctx.fillStyle = rgba(m.c2, 1)
  ctx.beginPath() // a long wedge of a head
  ctx.moveTo(head * 1.7, 0)
  ctx.quadraticCurveTo(head * 0.6, -head * 0.95, -head * 0.7, -head * 0.6)
  ctx.lineTo(-head * 0.7, head * 0.6)
  ctx.quadraticCurveTo(head * 0.6, head * 0.95, head * 1.7, 0)
  ctx.fill()
  ctx.strokeStyle = rgba(m.c2, 1)
  ctx.lineWidth = Math.max(1.5, 3 * u)
  for (const side of [-1, 1]) {
    ctx.beginPath() // horns swept back
    ctx.moveTo(-head * 0.2, side * head * 0.6)
    ctx.quadraticCurveTo(-head * 1.2, side * head * 1.3, -head * 2, side * head * 1.05)
    ctx.stroke()
    ctx.beginPath() // whiskers streaming from the snout
    ctx.moveTo(head * 1.3, side * head * 0.2)
    ctx.quadraticCurveTo(head * 0.4, side * head * (1.7 + 0.3 * Math.sin(t * 5 + side)), -head * 2.4, side * head * (1.9 + 0.4 * Math.sin(t * 4 + side * 2)))
    ctx.globalAlpha = clamp01(base * 0.75)
    ctx.lineWidth = Math.max(1, 1.6 * u)
    ctx.stroke()
    ctx.globalAlpha = clamp01(base)
    ctx.lineWidth = Math.max(1.5, 3 * u)
  }
  ctx.fillStyle = rgba(WHITE, 1)
  ctx.beginPath()
  ctx.arc(head * 0.45, -head * 0.3, head * 0.13, 0, TAU)
  ctx.arc(head * 0.45, head * 0.3, head * 0.13, 0, TAU)
  ctx.fill()
  ctx.restore()
  ctx.globalCompositeOperation = 'lighter'
  glow(ctx, m.c2, hx, hy, head * 2.2, base * 0.35, 0.5)
}

/* ---------- rising spirit qi ---------- */

export const qi: Drawer = (m, base) => {
  const { ctx, W, H, t, seed, u } = m
  const n = Math.round(30 + m.amount * 150)
  ctx.globalCompositeOperation = 'lighter'
  for (let i = 0; i < n; i++) {
    const life = 3 + rnd(seed, i, 1) * 4
    const k = ((t + rnd(seed, i, 2) * life) % life) / life
    const x = rnd(seed, i, 3) * W + Math.sin(t * (0.5 + rnd(seed, i, 4)) + i) * 18 * u
    const y = lerp(1.05, -0.1, k) * H
    const len = (70 + rnd(seed, i, 5) * 170) * u
    const c = mix(m.c1, m.c2, rnd(seed, i, 6) * 0.6)
    const g = ctx.createLinearGradient(0, y, 0, y + len)
    g.addColorStop(0, rgba(c, 0.85))
    g.addColorStop(1, rgba(c, 0))
    ctx.globalAlpha = clamp01(base * Math.sin(Math.PI * k) * 0.7)
    ctx.fillStyle = g
    ctx.fillRect(x - 2 * u, y, 4 * u, len)
    glow(ctx, c, x, y, (9 + rnd(seed, i, 7) * 12) * u, base * Math.sin(Math.PI * k) * 0.9, 0.3)
  }
}

/* ---------- domain ---------- */

export const domain: Drawer = (m, base) => {
  const { ctx, t, cx, cy, R, W, H, u } = m
  const open = easeOut(t / 0.7)
  const r = R * open
  // outside the circle the picture underneath loses its colour, in steps so the edge is soft
  ctx.globalCompositeOperation = 'saturation'
  ctx.fillStyle = '#808080'
  for (let step = 0; step < 5; step++) {
    ctx.globalAlpha = clamp01(base * 0.45 * open)
    ctx.beginPath()
    ctx.rect(-W, -H, W * 3, H * 3)
    ctx.arc(cx, cy, Math.max(1, r * (1 + step * 0.05)), 0, TAU, true)
    ctx.fill('evenodd')
  }
  // and darkens a little, so the centre is the brightest thing in the frame
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = clamp01(base * 0.3 * open * m.amount * 2)
  ctx.fillStyle = '#000000'
  ctx.beginPath()
  ctx.rect(-W, -H, W * 3, H * 3)
  ctx.arc(cx, cy, Math.max(1, r * 1.1), 0, TAU, true)
  ctx.fill('evenodd')
  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = clamp01(base * (0.35 + 0.65 * (1 - open)))
  ctx.strokeStyle = rgba(m.c1, 1)
  ctx.shadowColor = rgba(m.c1, 1)
  ctx.shadowBlur = 18 * u
  ctx.lineWidth = 3 * u
  ctx.beginPath()
  ctx.arc(cx, cy, Math.max(1, r), 0, TAU)
  ctx.stroke()
  // the boundary stays alive: three bright arcs travel round it
  ctx.globalAlpha = clamp01(base * 0.9 * open)
  ctx.lineWidth = 5 * u
  for (let i = 0; i < 3; i++) {
    const a = t * 0.9 + (i / 3) * TAU
    ctx.beginPath()
    ctx.arc(cx, cy, Math.max(1, r), a, a + 0.35)
    ctx.stroke()
  }
}


/* ---------- sect emblem ---------- */

/** A sect's mark: rings that draw themselves round a character, with the sect's name beneath */
export const emblem: Drawer = (m, base) => {
  const { ctx, t, cx, cy, R, u } = m
  const [mark, name] = (m.layer.text ?? '').split('\n')
  const drawn = easeOut(t / 1.1)
  ctx.globalCompositeOperation = 'lighter'
  glow(ctx, m.c1, cx, cy, R * 1.3, base * 0.22 * drawn, 0.6)
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = clamp01(base)
  ctx.strokeStyle = rgba(m.c1, 1)
  ctx.lineCap = 'round'
  // the outer ring is brushed on clockwise from the top; the inner one comes back the other way
  ctx.lineWidth = Math.max(2, R * 0.06)
  ctx.beginPath()
  ctx.arc(cx, cy, R, -Math.PI / 2, -Math.PI / 2 + TAU * drawn)
  ctx.stroke()
  ctx.lineWidth = Math.max(1, R * 0.018)
  ctx.beginPath()
  ctx.arc(cx, cy, R * 0.86, -Math.PI / 2, -Math.PI / 2 - TAU * easeOut((t - 0.25) / 1.1), true)
  ctx.stroke()
  // eight cloud points between the rings, arriving one after another
  for (let i = 0; i < 8; i++) {
    const k = easeOut((t - 0.5 - i * 0.06) / 0.4)
    if (k <= 0) continue
    const a = (i / 8) * TAU + t * 0.08
    ctx.save()
    ctx.translate(cx + Math.cos(a) * R * 0.93, cy + Math.sin(a) * R * 0.93)
    ctx.rotate(a + Math.PI / 4)
    ctx.globalAlpha = clamp01(base * k)
    ctx.fillStyle = rgba(m.c2, 1)
    const s = R * 0.05 * k
    ctx.fillRect(-s, -s, s * 2, s * 2)
    ctx.restore()
  }
  const shown = easeOut((t - 0.7) / 0.6)
  if (mark && shown > 0) {
    ctx.save()
    ctx.translate(cx, cy)
    ctx.scale(1.25 - 0.25 * shown, 1.25 - 0.25 * shown)
    ctx.globalAlpha = clamp01(base * shown)
    ctx.font = `700 ${Math.round(R * (Array.from(mark).length > 1 ? 0.62 : 1))}px ${m.font}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = rgba(m.c2, 1)
    ctx.shadowColor = rgba(m.c1, 0.9)
    ctx.shadowBlur = 18 * u
    ctx.fillText(mark, 0, R * 0.04)
    ctx.restore()
  }
  const named = easeOut((t - 1.1) / 0.6)
  if (name && named > 0) {
    ctx.globalAlpha = clamp01(base * named)
    ctx.font = `600 ${Math.round(Math.max(14 * u, R * 0.2))}px ${m.font}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = rgba(m.c2, 1)
    const c = ctx as CanvasRenderingContext2D & { letterSpacing?: string }
    if ('letterSpacing' in c) c.letterSpacing = `${(R * 0.04 * (2 - named)).toFixed(2)}px`
    ctx.fillText(name, cx, cy + R * 1.34)
    if ('letterSpacing' in c) c.letterSpacing = '0px'
  }
}

/* ---------- map with a moving route ---------- */

/** A paper map: a route inks itself from place to place (one place per line), a marker travelling at its head */
export const route: Drawer = (m, base) => {
  const { ctx, t, p, cx, cy, R, seed, u } = m
  const places = (m.layer.text ?? '').split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 6)
  const w = R * 3.9
  const h = R * 2.2
  const ink = m.c1
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = clamp01(base)
  // the paper, a shade darker toward its edges
  const paper = ctx.createRadialGradient(cx, cy, h * 0.2, cx, cy, w * 0.62)
  paper.addColorStop(0, '#efe3c4')
  paper.addColorStop(1, '#cdb98a')
  ctx.fillStyle = paper
  ctx.fillRect(cx - w / 2, cy - h / 2, w, h)
  ctx.strokeStyle = rgba(ink, 0.8)
  ctx.lineWidth = Math.max(1, 2 * u)
  ctx.strokeRect(cx - w / 2 + 10 * u, cy - h / 2 + 10 * u, w - 20 * u, h - 20 * u)
  // hills, in a mapmaker's shorthand
  ctx.strokeStyle = rgba(ink, 0.3)
  ctx.lineWidth = Math.max(1, 1.6 * u)
  for (let i = 0; i < 26; i++) {
    const x = cx + (rnd(seed, i, 1) - 0.5) * w * 0.88
    const y = cy + (rnd(seed, i, 2) - 0.5) * h * 0.78
    const s = R * (0.05 + rnd(seed, i, 3) * 0.06)
    ctx.beginPath()
    ctx.moveTo(x - s, y + s * 0.6)
    ctx.lineTo(x, y - s * 0.6)
    ctx.lineTo(x + s, y + s * 0.6)
    ctx.stroke()
  }
  if (places.length < 2) return
  const stops: [number, number][] = places.map((_, i) => [
    cx + lerp(-0.4, 0.4, i / (places.length - 1)) * w,
    cy + (i % 2 ? -1 : 1) * h * (0.1 + rnd(seed, i, 4) * 0.16)
  ])
  // the road: a smooth line through every stop, sampled so it can be drawn part-way
  const road: [number, number][] = []
  const per = 24
  for (let i = 0; i < stops.length - 1; i++) {
    const [ax, ay] = stops[i]
    const [bx, by] = stops[i + 1]
    const bend = (rnd(seed, i, 5) - 0.5) * h * 0.16
    for (let s = 0; s < per; s++) {
      const k = s / per
      road.push([lerp(ax, bx, k), lerp(ay, by, easeInOut(k)) + Math.sin(k * Math.PI) * bend])
    }
  }
  road.push(stops[stops.length - 1])
  const gone = easeInOut((p - 0.08) / 0.74) * (road.length - 1)
  const whole = Math.floor(gone)
  const part = gone - whole
  const head: [number, number] = whole >= road.length - 1 ? road[road.length - 1] : [lerp(road[whole][0], road[whole + 1][0], part), lerp(road[whole][1], road[whole + 1][1], part)]
  ctx.strokeStyle = rgba(m.c2, 1)
  ctx.lineWidth = Math.max(2, 4 * u)
  ctx.lineCap = 'round'
  ctx.setLineDash([12 * u, 10 * u])
  ctx.beginPath()
  ctx.moveTo(road[0][0], road[0][1])
  for (let i = 1; i <= whole; i++) ctx.lineTo(road[i][0], road[i][1])
  ctx.lineTo(head[0], head[1])
  ctx.stroke()
  ctx.setLineDash([])
  const px = Math.max(13 * u, R * 0.11)
  stops.forEach(([x, y], i) => {
    const reached = clamp01((gone - i * per + 2) / 6)
    ctx.globalAlpha = clamp01(base * (0.35 + 0.65 * reached))
    ctx.fillStyle = rgba(reached > 0 ? m.c2 : ink, 1)
    ctx.beginPath()
    ctx.arc(x, y, (5 + 4 * reached) * u, 0, TAU)
    ctx.fill()
    ctx.font = `600 ${Math.round(px)}px ${m.font}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = rgba(ink, 1)
    const half = ctx.measureText(places[i]).width / 2 + 22 * u // keep a long name on the paper
    ctx.fillText(places[i], Math.min(cx + w / 2 - half, Math.max(cx - w / 2 + half, x)), y + (i % 2 ? -1 : 1) * px * 1.5)
  })
  ctx.globalAlpha = clamp01(base)
  ctx.fillStyle = rgba(m.c2, 1)
  ctx.beginPath()
  ctx.arc(head[0], head[1], (8 + 2 * Math.sin(t * 6)) * u, 0, TAU)
  ctx.fill()
  ctx.strokeStyle = rgba(m.c2, 0.5)
  ctx.lineWidth = Math.max(1, 2 * u)
  ctx.beginPath()
  ctx.arc(head[0], head[1], (14 + 6 * ((t * 1.2) % 1)) * u, 0, TAU)
  ctx.stroke()
}
