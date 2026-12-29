/*
 * Motion graphics for quiet scenes: weather, light and small things in the air. Rain, snow,
 * falling petals and leaves, fireflies, sky lanterns, steam and sunbeams.
 *
 * Like every motion graphic, each is a pure function of time (see motionFx.ts).
 */
import { Drawer, MotionContext, clamp01, glow, lerp, mix, rgba, rnd } from './motionKit'

const TAU = Math.PI * 2

/* ---------- rain and snow ---------- */

export const rain: Drawer = (m, base) => {
  const { ctx, W, H, t, seed, u } = m
  const n = Math.round(80 + m.amount * 420)
  const slant = 0.16
  ctx.globalCompositeOperation = 'source-over'
  ctx.lineCap = 'round'
  // three depths, each one path: far rain is short, thin and faint
  for (let depth = 0; depth < 3; depth++) {
    const near = (depth + 1) / 3
    ctx.beginPath()
    for (let i = depth; i < n; i += 3) {
      const speed = H * (1.3 + near * 1.3 + rnd(seed, i, 1) * 0.5)
      const y = ((t * speed + rnd(seed, i, 2) * H * 1.3) % (H * 1.3)) - H * 0.15
      const x = (rnd(seed, i, 3) * 1.3 - 0.1) * W - y * slant
      const len = (26 + rnd(seed, i, 4) * 46) * u * near
      ctx.moveTo(x, y)
      ctx.lineTo(x - len * slant, y + len)
    }
    ctx.globalAlpha = clamp01(base * (0.3 + near * 0.45))
    ctx.strokeStyle = rgba(m.c1, 1)
    ctx.lineWidth = Math.max(1, (1 + near * 1.6) * u)
    ctx.stroke()
  }
}

export const snow: Drawer = (m, base) => {
  const { ctx, W, H, t, seed, u } = m
  const n = Math.round(60 + m.amount * 300)
  ctx.globalCompositeOperation = 'source-over'
  for (let i = 0; i < n; i++) {
    const near = rnd(seed, i, 1)
    const life = 14 - near * 8 + rnd(seed, i, 2) * 3
    const k = ((t + rnd(seed, i, 3) * life) % life) / life
    const x = rnd(seed, i, 4) * W + Math.sin(t * (0.4 + rnd(seed, i, 5) * 0.8) + i) * W * (0.01 + near * 0.02) - k * W * 0.05
    const r = (1.6 + near * 5) * u
    glow(ctx, m.c1, x, lerp(-0.05, 1.05, k) * H, r * 2.2, base * (0.45 + near * 0.5), 0.55)
  }
}

/* ---------- petals and leaves ---------- */

/** Things that tumble as they fall across the frame. `shape` draws one, `size` tall, around the origin. */
export function falling(m: MotionContext, base: number, count: number, sway: number, shape: (ctx: CanvasRenderingContext2D, size: number, i: number) => void): void {
  const { ctx, W, H, t, seed, u } = m
  ctx.globalCompositeOperation = 'source-over'
  for (let i = 0; i < count; i++) {
    const far = rnd(seed, i, 1) // 0 = close and large, 1 = far and small
    const life = 5 + far * 5 + rnd(seed, i, 2) * 2
    const k = ((t + rnd(seed, i, 3) * life) % life) / life
    const size = lerp(22, 8, far) * u * (0.8 + rnd(seed, i, 4) * 0.5)
    const x = (rnd(seed, i, 5) * 1.3 - 0.05 - k * 0.3) * W + Math.sin(t * (0.6 + rnd(seed, i, 6)) + i) * W * sway
    const spin = t * (0.8 + rnd(seed, i, 7) * 1.8) + i
    ctx.save()
    ctx.translate(x, lerp(-0.08, 1.08, k) * H)
    ctx.rotate(spin * 0.7)
    ctx.scale(1, 0.35 + 0.65 * Math.abs(Math.cos(spin))) // tumbling: it turns its edge to you
    ctx.globalAlpha = clamp01(base * lerp(0.95, 0.5, far))
    ctx.fillStyle = rgba(mix(m.c1, m.c2, rnd(seed, i, 8) * 0.7), 1)
    shape(ctx, size, i)
    ctx.restore()
  }
}

export const petals: Drawer = (m, base) =>
  falling(m, base, Math.round(18 + m.amount * 130), 0.025, (ctx, s) => {
    ctx.beginPath()
    ctx.moveTo(0, -s)
    ctx.bezierCurveTo(s * 0.95, -s * 0.6, s * 0.75, s * 0.7, s * 0.12, s)
    ctx.lineTo(0, s * 0.8) // the notch at a plum petal's tip
    ctx.lineTo(-s * 0.12, s)
    ctx.bezierCurveTo(-s * 0.75, s * 0.7, -s * 0.95, -s * 0.6, 0, -s)
    ctx.fill()
  })

export const leaves: Drawer = (m, base) =>
  falling(m, base, Math.round(10 + m.amount * 80), 0.05, (ctx, s) => {
    const size = s * 1.5
    ctx.beginPath()
    ctx.moveTo(0, -size)
    ctx.quadraticCurveTo(size * 0.8, -size * 0.1, 0, size)
    ctx.quadraticCurveTo(-size * 0.8, -size * 0.1, 0, -size)
    ctx.fill()
    ctx.fillRect(-size * 0.03, size * 0.9, size * 0.06, size * 0.45) // stalk
    ctx.globalAlpha *= 0.35
    ctx.fillStyle = '#000000'
    ctx.fillRect(-size * 0.02, -size * 0.8, size * 0.04, size * 1.7) // midrib
  })

/* ---------- small lights ---------- */

export const fireflies: Drawer = (m, base) => {
  const { ctx, W, H, t, seed, u } = m
  const n = Math.round(12 + m.amount * 80)
  ctx.globalCompositeOperation = 'lighter'
  for (let i = 0; i < n; i++) {
    const a = rnd(seed, i, 1) * TAU
    const x = (rnd(seed, i, 2) + Math.sin(t * (0.13 + rnd(seed, i, 3) * 0.2) + a) * 0.08 + Math.sin(t * 0.61 + i) * 0.015) * W
    const y = (0.25 + rnd(seed, i, 4) * 0.7 + Math.cos(t * (0.11 + rnd(seed, i, 5) * 0.2) + a) * 0.06) * H
    const blink = Math.pow(Math.max(0, Math.sin(t * (0.9 + rnd(seed, i, 6) * 1.4) + a)), 2.5)
    glow(ctx, m.c1, x, y, (18 + rnd(seed, i, 7) * 22) * u, base * (0.15 + 0.85 * blink), 0.3)
  }
}

export const lanterns: Drawer = (m, base) => {
  const { ctx, W, H, t, seed, u } = m
  const n = Math.round(5 + m.amount * 30)
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => rnd(seed, a, 1) - rnd(seed, b, 1)) // far ones first
  for (const i of order) {
    const near = rnd(seed, i, 1)
    const life = 22 - near * 9
    const k = ((t + rnd(seed, i, 2) * life) % life) / life
    const s = (14 + near * 34) * u
    const x = (0.05 + rnd(seed, i, 3) * 0.9) * W + Math.sin(t * 0.3 + i * 1.7) * W * 0.02 + k * W * 0.04
    const y = lerp(1.12, -0.12, k) * H
    const flicker = 0.85 + 0.15 * Math.sin(t * (5 + rnd(seed, i, 4) * 4) + i)
    ctx.globalCompositeOperation = 'lighter'
    glow(ctx, m.c1, x, y, s * 3.2, base * (0.25 + near * 0.35) * flicker, 0.5)
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = clamp01(base * (0.55 + near * 0.45))
    const g = ctx.createLinearGradient(0, y + s, 0, y - s)
    g.addColorStop(0, rgba(mix(m.c1, [255, 255, 255], 0.55), 1))
    g.addColorStop(0.5, rgba(m.c1, 1))
    g.addColorStop(1, rgba(m.c2, 1))
    ctx.fillStyle = g
    ctx.beginPath() // a paper lantern: wider at the shoulder than at the mouth
    ctx.moveTo(x - s * 0.5, y + s)
    ctx.lineTo(x - s * 0.72, y - s * 0.35)
    ctx.quadraticCurveTo(x - s * 0.7, y - s, x, y - s)
    ctx.quadraticCurveTo(x + s * 0.7, y - s, x + s * 0.72, y - s * 0.35)
    ctx.lineTo(x + s * 0.5, y + s)
    ctx.closePath()
    ctx.fill()
  }
}

/* ---------- steam and sunbeams ---------- */

export const steam: Drawer = (m, base) => {
  const { ctx, t, cx, cy, R, seed } = m
  const n = Math.round(24 + m.amount * 90)
  ctx.globalCompositeOperation = 'source-over'
  for (let i = 0; i < n; i++) {
    const life = 2.2 + rnd(seed, i, 1) * 1.6
    const age = (t + rnd(seed, i, 2) * life) % life
    const k = age / life
    const x = cx + (rnd(seed, i, 3) - 0.5) * R * 0.5 + Math.sin(age * 1.5 + i) * R * 0.22 * k
    glow(ctx, m.c1, x, cy - k * R * 2.2, R * (0.14 + 0.4 * k), base * Math.sin(Math.PI * Math.pow(k, 0.6)) * 0.13, 0.9)
  }
}

export const sunbeams: Drawer = (m, base) => {
  const { ctx, W, H, t, seed, u } = m
  const beams = 6
  const lean = 0.42 // the shafts fall from the upper left
  ctx.globalCompositeOperation = 'lighter'
  ctx.filter = `blur(${Math.round(22 * u)}px)` // soft-edged shafts
  for (let i = 0; i < beams; i++) {
    const x = (-0.1 + (i + rnd(seed, i, 1) * 0.7) / beams) * W * 1.1
    const w = (0.04 + rnd(seed, i, 2) * 0.09) * W
    const g = ctx.createLinearGradient(0, 0, 0, H)
    const strength = 0.1 + 0.07 * Math.sin(t * (0.25 + rnd(seed, i, 3) * 0.3) + i * 2)
    g.addColorStop(0, rgba(m.c1, strength * 1.6))
    g.addColorStop(1, rgba(m.c1, 0))
    ctx.globalAlpha = base
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x + w, 0)
    ctx.lineTo(x + w * 1.8 + H * lean, H)
    ctx.lineTo(x - w * 0.4 + H * lean, H)
    ctx.closePath()
    ctx.fill()
  }
  ctx.filter = 'none'
  // dust turning in the light
  const n = Math.round(16 + m.amount * 120)
  for (let i = 0; i < n; i++) {
    const x = ((rnd(seed, i, 4) + t * 0.006 * (rnd(seed, i, 5) - 0.3)) % 1) * W + Math.sin(t * 0.4 + i) * 12 * u
    const y = ((rnd(seed, i, 6) + t * 0.01 * (0.3 + rnd(seed, i, 7))) % 1) * H
    const twinkle = 0.35 + 0.65 * Math.pow(Math.abs(Math.sin(t * (0.5 + rnd(seed, i, 8)) + i)), 3)
    glow(ctx, m.c1, x, y, (2 + rnd(seed, i, 9) * 3.5) * u * 2, base * twinkle * 0.6, 0.4)
  }
}
