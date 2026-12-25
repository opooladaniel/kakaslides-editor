/*
 * Motion graphics: animated layers drawn in code (particles, energy, destruction, diagrams).
 *
 * Every preset is a pure function of time: what a frame shows depends only on the layer, its
 * local frame and the fps, never on the frames drawn before it. Scrubbing, preview and export
 * therefore always agree, and frames can be rendered in any order.
 */
import { MOTION_PRESETS, MotionFx, OverlayLayer, LayerTransform } from '../types/layer'

/* ---------- small helpers ---------- */

/** Deterministic random number in [0, 1) for (seed, i, k) */
function rnd(seed: number, i: number, k = 0): number {
  let h = (seed * 374761393 + i * 668265263 + k * 2147483647) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  return ((h >>> 0) % 1_000_000) / 1_000_000
}
const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v)
const easeOut = (u: number): number => 1 - Math.pow(1 - clamp01(u), 3)
const easeInOut = (u: number): number => {
  const x = clamp01(u)
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2
}
const lerp = (a: number, b: number, k: number): number => a + (b - a) * k

function rgb(hex: string | undefined, fallback = '#FFFFFF'): [number, number, number] {
  const h = (hex && /^#[0-9a-f]{6}$/i.test(hex) ? hex : fallback).slice(1)
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}
const rgba = (c: [number, number, number], a: number): string => `rgba(${c[0]},${c[1]},${c[2]},${clamp01(a).toFixed(3)})`
const mix = (a: [number, number, number], b: [number, number, number], k: number): [number, number, number] => [
  Math.round(lerp(a[0], b[0], k)),
  Math.round(lerp(a[1], b[1], k)),
  Math.round(lerp(a[2], b[2], k))
]

/** Soft round glow sprites, cached per colour and size bucket */
const sprites = new Map<string, HTMLCanvasElement>()
function glowSprite(c: [number, number, number], hard = 0.25): HTMLCanvasElement {
  const key = `${c.join(',')}|${hard}`
  let s = sprites.get(key)
  if (s) return s
  s = document.createElement('canvas')
  s.width = s.height = 64
  const g = s.getContext('2d')!
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  grad.addColorStop(0, `rgba(255,255,255,1)`)
  grad.addColorStop(hard * 0.5, rgba(c, 1))
  grad.addColorStop(hard, rgba(c, 0.55))
  grad.addColorStop(1, rgba(c, 0))
  g.fillStyle = grad
  g.fillRect(0, 0, 64, 64)
  if (sprites.size > 200) sprites.clear()
  sprites.set(key, s)
  return s
}
function glow(ctx: CanvasRenderingContext2D, c: [number, number, number], x: number, y: number, r: number, alpha: number, hard = 0.25): void {
  if (alpha <= 0.002 || r <= 0.2) return
  ctx.globalAlpha = clamp01(alpha)
  ctx.drawImage(glowSprite(c, hard), x - r, y - r, r * 2, r * 2)
}

export interface MotionContext {
  ctx: CanvasRenderingContext2D
  layer: OverlayLayer
  /** Seconds since the layer started (already multiplied by its speed) */
  t: number
  /** 0..1 through the layer */
  p: number
  /** Layer length in (speed-scaled) seconds */
  dur: number
  W: number
  H: number
  /** Short side, for sizes that keep their proportions in 9:16 */
  S: number
  cx: number
  cy: number
  /** Radius in px (size × short side × scale) */
  R: number
  seed: number
  amount: number
  c1: [number, number, number]
  c2: [number, number, number]
  /** Font family for labels */
  font: string
  /** px per "1080p pixel" */
  u: number
}

/** True if the preset draws over the whole frame (position and size don't apply) */
export const isFullFrameFx = (fx: MotionFx | undefined): boolean => Boolean(fx && MOTION_PRESETS[fx]?.fullFrame)

/** The box used to select / drag a motion layer on the preview */
export function motionBox(layer: OverlayLayer, t: LayerTransform, W: number, H: number): { cx: number; cy: number; w: number; h: number } {
  if (isFullFrameFx(layer.fx)) return { cx: W / 2, cy: H / 2, w: W, h: H }
  const R = (layer.size ?? 0.3) * Math.min(W, H) * t.scale
  const fx = layer.fx
  const wide = fx === 'path' || fx === 'dominoes' || fx === 'orbs'
  return { cx: t.x * W, cy: t.y * H, w: R * (wide ? 3.2 : 2), h: R * (fx === 'ladder' ? 2.2 : 2) }
}

/**
 * Draws a motion layer. The caller has already set globalAlpha for the layer's opacity × fade;
 * presets multiply into it via `a()`.
 */
export function drawMotion(
  ctx: CanvasRenderingContext2D,
  layer: OverlayLayer,
  local: number,
  fps: number,
  tf: LayerTransform,
  font: string
): void {
  const fx = layer.fx
  if (!fx || !(fx in MOTION_PRESETS)) return
  const { width: W, height: H } = ctx.canvas
  const S = Math.min(W, H)
  const speed = layer.speed ?? 1
  const preset = MOTION_PRESETS[fx]
  const m: MotionContext = {
    ctx,
    layer,
    t: (local / fps) * speed,
    p: layer.duration > 1 ? local / (layer.duration - 1) : 1,
    dur: (layer.duration / fps) * speed,
    W,
    H,
    S,
    cx: tf.x * W,
    cy: tf.y * H,
    R: (layer.size ?? preset.size) * S * tf.scale,
    seed: layer.seed ?? 1,
    amount: layer.amount ?? preset.amount,
    c1: rgb(layer.color, preset.color),
    c2: rgb(layer.color2, preset.color2 ?? preset.color),
    font,
    u: S / 1080
  }
  const base = ctx.globalAlpha
  ctx.save()
  if (!preset.fullFrame && tf.rotation) {
    ctx.translate(m.cx, m.cy)
    ctx.rotate((tf.rotation * Math.PI) / 180)
    ctx.translate(-m.cx, -m.cy)
  }
  const draw = DRAW[fx]
  draw(m, base)
  ctx.restore()
}

type Drawer = (m: MotionContext, base: number) => void

/* ---------- particles ---------- */

const embers: Drawer = (m, base) => {
  const { ctx, W, H, t, seed, u } = m
  const n = Math.round(30 + m.amount * 170)
  ctx.globalCompositeOperation = 'lighter'
  for (let i = 0; i < n; i++) {
    const life = 3 + rnd(seed, i, 1) * 4
    const age = (t + rnd(seed, i, 2) * life) % life
    const k = age / life
    const x = rnd(seed, i, 3) * W + Math.sin(age * (0.8 + rnd(seed, i, 4) * 1.5) + i) * W * 0.02
    const y = H * 1.05 - age * H * (0.12 + rnd(seed, i, 5) * 0.16)
    const r = (3 + rnd(seed, i, 6) * 6) * u
    const c = mix(m.c1, m.c2, rnd(seed, i, 7))
    glow(ctx, c, x, y, r * 3, base * Math.sin(Math.PI * k) * (0.5 + 0.5 * Math.sin(age * 9 + i)), 0.3)
  }
}

const flames: Drawer = (m, base) => {
  const { ctx, W, H, t, seed, u } = m
  const n = Math.round(60 + m.amount * 160)
  ctx.globalCompositeOperation = 'lighter'
  for (let i = 0; i < n; i++) {
    const life = 0.9 + rnd(seed, i, 1) * 1.1
    const age = (t + rnd(seed, i, 2) * life) % life
    const k = age / life
    const x0 = rnd(seed, i, 3) * W
    const x = x0 + Math.sin(age * 6 + i) * 14 * u
    const y = H + 30 * u - k * H * (0.22 + rnd(seed, i, 4) * 0.28)
    const r = (70 + rnd(seed, i, 5) * 90) * u * (1 - k * 0.7)
    const c = mix(m.c2, m.c1, k)
    glow(ctx, c, x, y, r, base * 0.32 * Math.sin(Math.PI * Math.min(1, k * 1.4)), 0.15)
  }
  embers({ ...m, amount: m.amount * 0.6 }, base)
}

const ash: Drawer = (m, base) => {
  const { ctx, W, H, t, seed, u } = m
  const n = Math.round(30 + m.amount * 140)
  for (let i = 0; i < n; i++) {
    const life = 6 + rnd(seed, i, 1) * 6
    const age = (t + rnd(seed, i, 2) * life) % life
    const k = age / life
    const x = rnd(seed, i, 3) * W + Math.sin(age * 0.9 + i) * 40 * u + age * 10 * u
    const y = -0.05 * H + k * H * 1.1
    const s = (2 + rnd(seed, i, 4) * 4) * u
    ctx.globalAlpha = base * 0.7 * Math.sin(Math.PI * k)
    ctx.fillStyle = rgba(m.c1, 1)
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(age * (1 + rnd(seed, i, 5) * 2))
    ctx.fillRect(-s, -s * 0.6, s * 2, s * 1.2)
    ctx.restore()
  }
}

/* ---------- space ---------- */

function starList(m: MotionContext): { x: number; y: number; r: number; tw: number }[] {
  const n = Math.round(80 + m.amount * 320)
  const out = []
  for (let i = 0; i < n; i++)
    out.push({ x: rnd(m.seed, i, 1) * m.W, y: rnd(m.seed, i, 2) * m.H, r: (0.6 + Math.pow(rnd(m.seed, i, 3), 3) * 3) * m.u, tw: rnd(m.seed, i, 4) })
  return out
}

const stars: Drawer = (m, base) => {
  const { ctx, t } = m
  ctx.globalCompositeOperation = 'lighter'
  starList(m).forEach((s, i) => {
    const a = 0.55 + 0.45 * Math.sin(t * (1 + s.tw * 3) + i)
    glow(ctx, m.c1, s.x, s.y, s.r * 3, base * a, 0.35)
  })
}

/*
 * Nebula: clouds of coloured gas over a starfield. The cloud itself is worked out once per look
 * (seed, colours, amount) and kept; only its slow drift depends on time, so any frame can be drawn
 * on its own.
 */
const nebulaCache = new Map<string, HTMLCanvasElement>()
function nebulaCloud(seed: number, c1: [number, number, number], c2: [number, number, number], amount: number): HTMLCanvasElement {
  const key = `${seed}|${c1.join(',')}|${c2.join(',')}|${amount.toFixed(2)}`
  const kept = nebulaCache.get(key)
  if (kept) return kept
  const TW = 384
  const TH = 216
  const tex = document.createElement('canvas')
  tex.width = TW
  tex.height = TH
  const g = tex.getContext('2d')!
  const img = g.createImageData(TW, TH)
  const at = (x: number, y: number, k: number): number => rnd(seed + k * 101, x + y * 4099, k)
  const noise = (x: number, y: number, k: number): number => {
    const xi = Math.floor(x)
    const yi = Math.floor(y)
    const fx = x - xi
    const fy = y - yi
    const sx = fx * fx * (3 - 2 * fx)
    const sy = fy * fy * (3 - 2 * fy)
    return lerp(lerp(at(xi, yi, k), at(xi + 1, yi, k), sx), lerp(at(xi, yi + 1, k), at(xi + 1, yi + 1, k), sx), sy)
  }
  const fbm = (x: number, y: number, k: number, octaves = 5): number => {
    let v = 0
    let amp = 0.5
    let f = 1
    let total = 0
    for (let o = 0; o < octaves; o++) {
      v += amp * noise(x * f, y * f, k + o)
      total += amp
      f *= 2
      amp *= 0.5
    }
    return v / total
  }
  const threshold = 0.6 - amount * 0.26
  for (let y = 0; y < TH; y++) {
    for (let x = 0; x < TW; x++) {
      const nx = (x / TH) * 2.4
      const ny = (y / TH) * 2.4
      // the cloud is bent by two more layers of noise, which gives it wisps instead of blobs
      const wx = fbm(nx + 3.1, ny + 1.7, 11, 3)
      const wy = fbm(nx - 5.2, ny + 8.3, 23, 3)
      const n = fbm(nx + wx * 1.7, ny + wy * 1.7, 37)
      const tint = fbm(nx * 0.7 + 9, ny * 0.7 - 4, 53, 3)
      const dust = clamp01((fbm(nx * 1.9 + 20, ny * 1.9 + 7, 71, 4) - 0.52) / 0.2)
      let a = clamp01((n - threshold) / 0.32)
      a = a * a * (3 - 2 * a)
      const core = clamp01((n - threshold - 0.2) / 0.22)
      const c = mix(c1, c2, clamp01((tint - 0.32) / 0.36))
      const i = (y * TW + x) * 4
      img.data[i] = c[0] + (255 - c[0]) * core * 0.55
      img.data[i + 1] = c[1] + (255 - c[1]) * core * 0.55
      img.data[i + 2] = c[2] + (255 - c[2]) * core * 0.55
      img.data[i + 3] = 255 * a * (0.5 + 0.5 * core) * (1 - dust * 0.65)
    }
  }
  g.putImageData(img, 0, 0)
  if (nebulaCache.size > 24) nebulaCache.clear()
  nebulaCache.set(key, tex)
  return tex
}

const nebula: Drawer = (m, base) => {
  const { ctx, W, H, t, seed } = m
  const cloud = nebulaCloud(seed, m.c1, m.c2, m.amount)
  ctx.globalCompositeOperation = 'lighter'
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  // two copies drifting at different speeds, the far one mirrored, give the cloud some depth
  for (let pass = 0; pass < 2; pass++) {
    const s = 1.2 + pass * 0.3 + 0.04 * Math.sin(t * 0.11 + pass)
    const ox = Math.sin(t * 0.05 + pass * 2.1 + seed) * W * 0.04 * (pass + 1)
    const oy = Math.cos(t * 0.04 + pass * 1.3 + seed) * H * 0.035 * (pass + 1)
    ctx.save()
    ctx.globalAlpha = base * (pass === 0 ? 0.95 : 0.4)
    ctx.translate(W / 2 + ox, H / 2 + oy)
    ctx.scale(pass === 0 ? s : -s, s)
    ctx.drawImage(cloud, -W / 2, -H / 2, W, H)
    ctx.restore()
  }
  stars({ ...m, c1: [255, 255, 255], amount: 0.25 + m.amount * 0.4 }, base)
}

const starsOut: Drawer = (m, base) => {
  const { ctx, p } = m
  ctx.globalCompositeOperation = 'lighter'
  starList(m).forEach((s, i) => {
    const death = 0.05 + rnd(m.seed, i, 9) * 0.8
    if (p > death + 0.04) return
    let a = 0.6 + 0.4 * Math.sin(m.t * (1 + s.tw * 3) + i)
    let r = s.r * 3
    if (p > death) {
      const k = (p - death) / 0.04
      a = 1 - k
      r *= 1 + 2.5 * (1 - k) // last flare
    }
    glow(ctx, m.c1, s.x, s.y, r, base * a, 0.35)
  })
}

const planets: Drawer = (m, base) => {
  const { ctx, cx, cy, R, p, seed, u } = m
  const n = 2 + Math.round(m.amount * 3)
  for (let i = 0; i < n; i++) {
    const ang = (i / n) * Math.PI * 2 + rnd(seed, i, 1) * 0.8
    const dist = R * (0.25 + rnd(seed, i, 2) * 0.75)
    const x = cx + Math.cos(ang) * dist * 1.6
    const y = cy + Math.sin(ang) * dist * 0.7
    const r = R * (0.12 + rnd(seed, i, 3) * 0.16)
    const c = mix(m.c1, m.c2, rnd(seed, i, 4))
    const death = 0.15 + (i / n) * 0.65
    if (p < death) {
      const g = ctx.createRadialGradient(x - r * 0.4, y - r * 0.4, r * 0.1, x, y, r)
      g.addColorStop(0, rgba(mix(c, [255, 255, 255], 0.35), 1))
      g.addColorStop(0.7, rgba(c, 1))
      g.addColorStop(1, rgba(mix(c, [0, 0, 0], 0.7), 1))
      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = base
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(x, y, r, 0, Math.PI * 2)
      ctx.fill()
      if (rnd(seed, i, 5) > 0.55) {
        ctx.strokeStyle = rgba(mix(c, [255, 255, 255], 0.5), 0.6)
        ctx.lineWidth = 2 * u
        ctx.beginPath()
        ctx.ellipse(x, y, r * 1.7, r * 0.45, -0.3, 0, Math.PI * 2)
        ctx.stroke()
      }
      continue
    }
    // Destroyed: a flash, then fragments flying apart
    const k = (p - death) / (1 - death)
    const kk = Math.min(1, k * 3)
    ctx.globalCompositeOperation = 'lighter'
    glow(ctx, [255, 255, 255], x, y, r * (1 + kk * 3), base * (1 - kk), 0.2)
    ctx.globalCompositeOperation = 'source-over'
    const frags = 14
    for (let f = 0; f < frags; f++) {
      const a2 = rnd(seed, i * 50 + f, 6) * Math.PI * 2
      const sp = r * (0.6 + rnd(seed, i * 50 + f, 7) * 2.4)
      const fx = x + Math.cos(a2) * sp * easeOut(k * 1.5)
      const fy = y + Math.sin(a2) * sp * easeOut(k * 1.5)
      const fs = r * (0.12 + rnd(seed, i * 50 + f, 8) * 0.2) * (1 - k * 0.6)
      ctx.globalAlpha = base * (1 - k)
      ctx.fillStyle = rgba(c, 1)
      ctx.save()
      ctx.translate(fx, fy)
      ctx.rotate(k * 4 + f)
      ctx.beginPath()
      ctx.moveTo(-fs, -fs * 0.6)
      ctx.lineTo(fs, -fs * 0.2)
      ctx.lineTo(fs * 0.3, fs)
      ctx.closePath()
      ctx.fill()
      ctx.restore()
    }
  }
}

/* ---------- energy ---------- */

function orbAt(ctx: CanvasRenderingContext2D, c: [number, number, number], x: number, y: number, r: number, alpha: number, pulse: number): void {
  ctx.globalCompositeOperation = 'lighter'
  glow(ctx, c, x, y, r * 3.2 * pulse, alpha * 0.55, 0.12)
  glow(ctx, c, x, y, r * 1.3, alpha, 0.45)
  glow(ctx, [255, 255, 255], x, y, r * 0.55, alpha * 0.9, 0.5)
}

function sparkWander(m: MotionContext, i: number): [number, number] {
  const { seed, t, cx, cy, R } = m
  const x = cx + (rnd(seed, i, 1) - 0.5) * R * 5 + Math.sin(t * (0.4 + rnd(seed, i, 2)) + i) * R * 0.25
  const y = cy + (rnd(seed, i, 3) - 0.5) * R * 2.8 + Math.cos(t * (0.5 + rnd(seed, i, 4)) + i * 1.7) * R * 0.2
  return [x, y]
}

const orbs: Drawer = (m, base) => {
  const { ctx, cx, cy, R, t, u } = m
  const n = Math.max(1, Math.min(6, Math.round(m.layer.value ?? 2)))
  const sparks = Math.round(10 + m.amount * 70)
  ctx.globalCompositeOperation = 'lighter'
  for (let i = 0; i < sparks; i++) {
    const [x, y] = sparkWander(m, i)
    glow(ctx, m.c2, x, y, (5 + rnd(m.seed, i, 5) * 5) * u, base * (0.6 + 0.4 * Math.sin(t * 5 + i)), 0.35)
  }
  for (let i = 0; i < n; i++) {
    const x = cx + (i - (n - 1) / 2) * R * 1.4
    const y = cy + Math.sin(t * 1.3 + i * 2) * R * 0.06
    orbAt(ctx, m.c1, x, y, R * 0.28, base, 1 + 0.06 * Math.sin(t * 2.4 + i))
  }
}

const orbit: Drawer = (m, base) => {
  const { ctx, cx, cy, R, t, p, u, seed } = m
  const sparks = Math.round(16 + m.amount * 80)
  const grow = easeInOut(p / 0.35)
  ctx.globalCompositeOperation = 'lighter'
  // faint orbit rings, tilted like a little atom
  const ringK = easeOut((p - 0.15) / 0.3)
  if (ringK > 0) {
    for (let j = 0; j < 3; j++) {
      ctx.save()
      ctx.translate(cx, cy)
      ctx.rotate(-0.35 + j * 0.42 + t * 0.05)
      ctx.globalAlpha = base * ringK * 0.55
      ctx.strokeStyle = rgba(m.c2, 1)
      ctx.lineWidth = 1.6 * u
      ctx.beginPath()
      ctx.ellipse(0, 0, R * (0.75 + j * 0.18) * ringK, R * (0.3 + j * 0.06) * ringK, 0, 0, Math.PI * 2)
      ctx.stroke()
      ctx.restore()
    }
  }
  orbAt(ctx, m.c1, cx, cy, R * (0.26 + 0.14 * grow), base, 1 + 0.25 * grow + 0.05 * Math.sin(t * 3))
  for (let i = 0; i < sparks; i++) {
    const [wx, wy] = sparkWander(m, i)
    const start = 0.2 + rnd(seed, i, 6) * 0.45
    const k = easeInOut((p - start) / 0.3)
    const r0 = R * (0.55 + rnd(seed, i, 7) * 0.7)
    const a0 = rnd(seed, i, 8) * Math.PI * 2 + t * (1.4 - r0 / R * 0.6)
    const ox = cx + Math.cos(a0) * r0
    const oy = cy + Math.sin(a0) * r0 * 0.38
    glow(ctx, m.c2, lerp(wx, ox, k), lerp(wy, oy, k), (5 + rnd(seed, i, 5) * 5) * u, base * (0.65 + 0.35 * Math.sin(t * 5 + i)), 0.35)
  }
}

const burst: Drawer = (m, base) => {
  const { ctx, cx, cy, R, t, seed, u } = m
  const n = Math.round(20 + m.amount * 100)
  ctx.globalCompositeOperation = 'lighter'
  const flash = Math.max(0, 1 - t * 5)
  glow(ctx, [255, 255, 255], cx, cy, R * 0.8, base * flash, 0.2)
  for (let i = 0; i < n; i++) {
    const a = rnd(seed, i, 1) * Math.PI * 2
    const sp = 0.6 + rnd(seed, i, 2) * 1.4
    const k = easeOut(t * sp * 0.9)
    const d = R * k * (0.5 + rnd(seed, i, 3))
    const x = cx + Math.cos(a) * d
    const y = cy + Math.sin(a) * d + t * t * 60 * u
    const life = clamp01(1 - t / (0.8 + rnd(seed, i, 4) * 0.8))
    glow(ctx, mix(m.c1, m.c2, rnd(seed, i, 5)), x, y, (4 + rnd(seed, i, 6) * 6) * u, base * life, 0.35)
  }
}

const rings: Drawer = (m, base) => {
  const { ctx, cx, cy, R, t, u } = m
  const period = 1.6 - m.amount * 0.9
  ctx.globalCompositeOperation = 'lighter'
  for (let j = 0; j < 6; j++) {
    const age = t - j * period
    if (age < 0) continue
    const k = (age % (period * 6)) / (period * 3)
    if (k > 1) continue
    ctx.globalAlpha = base * (1 - k) * 0.9
    ctx.strokeStyle = rgba(m.c1, 1)
    ctx.lineWidth = (10 * (1 - k) + 1.5) * u
    ctx.beginPath()
    ctx.arc(cx, cy, R * 1.5 * easeOut(k), 0, Math.PI * 2)
    ctx.stroke()
  }
}

const focus: Drawer = (m, base) => {
  const { ctx, W, H, t, seed, R } = m
  const cx = W / 2
  const cy = H / 2
  const tick = Math.floor(t * 12)
  const n = Math.round(60 + m.amount * 140)
  const far = Math.hypot(W, H)
  const inner = Math.max(R, Math.min(W, H) * 0.12)
  ctx.globalAlpha = base * 0.85
  ctx.fillStyle = rgba(m.c1, 1)
  for (let i = 0; i < n; i++) {
    const a = rnd(seed + tick, i, 1) * Math.PI * 2
    const w = (0.0006 + rnd(seed + tick, i, 2) * 0.0035) * Math.PI
    const r0 = inner * (1 + rnd(seed + tick, i, 3) * 1.4)
    ctx.beginPath()
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0)
    ctx.lineTo(cx + Math.cos(a - w) * far, cy + Math.sin(a - w) * far)
    ctx.lineTo(cx + Math.cos(a + w) * far, cy + Math.sin(a + w) * far)
    ctx.closePath()
    ctx.fill()
  }
}

/* ---------- diagrams ---------- */

function label(m: MotionContext, text: string, x: number, y: number, px: number, color: string, align: CanvasTextAlign = 'center'): void {
  const { ctx } = m
  ctx.globalCompositeOperation = 'source-over'
  ctx.font = `600 ${Math.round(px)}px ${m.font}`
  ctx.textAlign = align
  ctx.textBaseline = 'middle'
  ctx.fillStyle = color
  ctx.fillText(text, x, y)
}

const path: Drawer = (m, base) => {
  const { ctx, cx, cy, R, p, t, u } = m
  const [la, lb] = (m.layer.text ?? '').split('\n')
  const x0 = cx - R * 1.45
  const x1 = cx + R * 1.45
  const k = easeInOut((p - 0.1) / 0.55)
  ctx.globalAlpha = base
  // end points
  ctx.fillStyle = rgba(m.c1, 1)
  ctx.beginPath()
  ctx.arc(x0, cy, 9 * u, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = rgba(m.c2, 1)
  ctx.lineWidth = 4 * u
  ctx.beginPath()
  ctx.arc(x1, cy, (16 + 3 * Math.sin(t * 5)) * u, 0, Math.PI * 2)
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(x1, cy, 6 * u, 0, Math.PI * 2)
  ctx.fillStyle = rgba(m.c2, 1)
  ctx.fill()
  // the line, with a travelling head
  const xh = lerp(x0, x1 - 22 * u, k)
  ctx.strokeStyle = rgba(m.c1, 1)
  ctx.lineWidth = 3 * u
  ctx.setLineDash([18 * u, 12 * u])
  ctx.lineDashOffset = -t * 60 * u
  ctx.beginPath()
  ctx.moveTo(x0, cy)
  ctx.lineTo(xh, cy)
  ctx.stroke()
  ctx.setLineDash([])
  if (k > 0 && k < 1) {
    ctx.globalCompositeOperation = 'lighter'
    glow(ctx, m.c1, xh, cy, 16 * u, base, 0.4)
  }
  if (k >= 1) {
    ctx.globalCompositeOperation = 'lighter'
    glow(ctx, m.c2, x1, cy, R * 0.25 * (1 - clamp01((p - 0.65) * 4)), base, 0.25)
  }
  const px = Math.max(14 * u, R * 0.13)
  if (la) label(m, la, x0, cy + px * 1.6, px, rgba(m.c1, base))
  if (lb) label(m, lb, x1, cy + px * 1.6, px, rgba(m.c2, base))
}

function halo(m: MotionContext, base: number, color: [number, number, number], R: number): void {
  const { ctx, cx, cy, t, u, seed } = m
  ctx.globalCompositeOperation = 'source-over'
  const g = ctx.createRadialGradient(cx, cy, R * 0.6, cx, cy, R * 1.25)
  g.addColorStop(0, rgba(color, 0))
  g.addColorStop(0.55, rgba(mix(color, [0, 0, 0], 0.6), 0.55))
  g.addColorStop(1, rgba(color, 0))
  ctx.globalAlpha = base
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(cx, cy, R * 1.3, 0, Math.PI * 2)
  ctx.fill()
  ctx.globalCompositeOperation = 'lighter'
  for (let j = 0; j < 4; j++) {
    ctx.strokeStyle = rgba(mix(color, [255, 255, 255], 0.35), 0.35)
    ctx.lineWidth = (2 + j) * u
    ctx.beginPath()
    const steps = 90
    for (let s = 0; s <= steps; s++) {
      const a = (s / steps) * Math.PI * 2
      const wob = Math.sin(a * (5 + j) + t * (2 + j) + rnd(seed, j, 1) * 6) * 0.05 + Math.sin(a * 11 - t * 3.3 + j) * 0.025
      const rr = R * (0.9 + j * 0.06 + wob)
      const x = cx + Math.cos(a) * rr
      const y = cy + Math.sin(a) * rr
      if (s === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }
    ctx.stroke()
  }
}

const shield: Drawer = (m, base) => halo(m, base, m.c1, m.R)

const burntPath: Drawer = (m, base) => {
  const { ctx, cx, cy, R, t, seed, u, W, H } = m
  halo(m, base, m.c2, R)
  const n = Math.round(4 + m.amount * 12)
  const far = Math.hypot(W, H) * 0.6
  for (let i = 0; i < n; i++) {
    const period = 1.4 + rnd(seed, i, 1) * 1.2
    const age = (t + rnd(seed, i, 2) * period) % period
    const a = rnd(seed, i, 3) * Math.PI * 2 + Math.floor((t + rnd(seed, i, 2) * period) / period) * 1.7
    const k = age / (period * 0.45)
    const stopR = R * 1.05
    const head = lerp(far, stopR, easeOut(Math.min(1, k)))
    const tail = lerp(far, stopR, easeOut(Math.max(0, Math.min(1, k - 0.35))))
    const burnt = k >= 1
    const hx = cx + Math.cos(a) * head
    const hy = cy + Math.sin(a) * head
    const tx = cx + Math.cos(a) * tail
    const ty = cy + Math.sin(a) * tail
    ctx.globalCompositeOperation = 'lighter'
    if (!burnt || tail > stopR + 2) {
      const grad = ctx.createLinearGradient(tx, ty, hx, hy)
      grad.addColorStop(0, rgba(m.c1, 0))
      grad.addColorStop(1, rgba(m.c1, burnt ? 0.4 : 0.95))
      ctx.globalAlpha = base
      ctx.strokeStyle = grad
      ctx.lineWidth = 4 * u
      ctx.beginPath()
      ctx.moveTo(tx, ty)
      ctx.lineTo(hx, hy)
      ctx.stroke()
    }
    if (burnt) {
      // the tip burns away into sparks at the edge of the halo
      const bk = clamp01((age - period * 0.45) / (period * 0.4))
      for (let s = 0; s < 10; s++) {
        const sa = a + (rnd(seed, i * 20 + s, 4) - 0.5) * 1.4
        const sd = stopR + bk * R * 0.5 * rnd(seed, i * 20 + s, 5)
        glow(ctx, mix(m.c1, [255, 140, 60], 0.6), cx + Math.cos(sa) * sd, cy + Math.sin(sa) * sd, (4 + 4 * rnd(seed, i * 20 + s, 6)) * u, base * (1 - bk), 0.35)
      }
    }
  }
}

const pocket: Drawer = (m, base) => {
  const { ctx, cx, cy, R, p, t, u, W, H } = m
  const k = easeOut(p / 0.25)
  const r = R * k
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = base * (0.25 + 0.5 * m.amount) * k
  ctx.fillStyle = '#000000'
  ctx.beginPath()
  ctx.rect(0, 0, W, H)
  ctx.arc(cx, cy, r, 0, Math.PI * 2, true)
  ctx.fill('evenodd')
  ctx.globalCompositeOperation = 'lighter'
  ctx.globalAlpha = base
  ctx.strokeStyle = rgba(m.c1, 0.8)
  ctx.lineWidth = 3 * u
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.stroke()
  ctx.strokeStyle = rgba(m.c1, 0.25)
  ctx.lineWidth = 10 * u
  ctx.beginPath()
  ctx.arc(cx, cy, r * (1 + 0.01 * Math.sin(t * 7)), 0, Math.PI * 2)
  ctx.stroke()
  if (p < 0.3) glow(ctx, m.c1, cx, cy, R * 1.4 * k, base * (1 - p / 0.3) * 0.6, 0.15)
}

/* ---------- destruction ---------- */

interface CrackSeg {
  x0: number
  y0: number
  x1: number
  y1: number
  /** distance from the centre along the crack, where this segment starts / ends */
  d0: number
  d1: number
  w: number
}
const crackCache = new Map<string, CrackSeg[]>()
function crackGeometry(seed: number, amount: number): CrackSeg[] {
  const key = `${seed}|${amount.toFixed(2)}`
  const hit = crackCache.get(key)
  if (hit) return hit
  const segs: CrackSeg[] = []
  const branches = Math.round(5 + amount * 9)
  let idx = 0
  const grow = (x: number, y: number, a: number, d: number, w: number, depth: number, len: number) => {
    let cx = x
    let cy = y
    let ca = a
    let cd = d
    const steps = Math.round(len / 0.05)
    for (let s = 0; s < steps; s++) {
      ca += (rnd(seed, idx, 1) - 0.5) * 0.7
      const l = 0.03 + rnd(seed, idx, 2) * 0.04
      const nx = cx + Math.cos(ca) * l
      const ny = cy + Math.sin(ca) * l
      segs.push({ x0: cx, y0: cy, x1: nx, y1: ny, d0: cd, d1: cd + l, w: w * (1 - s / (steps + 2)) })
      idx++
      if (depth < 2 && rnd(seed, idx, 3) < 0.12) grow(nx, ny, ca + (rnd(seed, idx, 4) - 0.5) * 1.8, cd + l, w * 0.55, depth + 1, len * 0.45)
      cx = nx
      cy = ny
      cd += l
    }
  }
  for (let b = 0; b < branches; b++) grow(0, 0, (b / branches) * Math.PI * 2 + rnd(seed, b, 9) * 0.6, 0, 1, 0, 0.9 + rnd(seed, b, 8) * 0.6)
  if (crackCache.size > 40) crackCache.clear()
  crackCache.set(key, segs)
  return segs
}

const cracks: Drawer = (m, base) => {
  const { ctx, cx, cy, R, p, u } = m
  const segs = crackGeometry(m.seed, m.amount)
  const reach = easeOut(p / 0.6) * 1.6
  ctx.lineCap = 'round'
  ctx.globalCompositeOperation = 'source-over'
  for (const pass of [0, 1]) {
    for (const s of segs) {
      if (s.d0 > reach) continue
      const k = Math.min(1, (reach - s.d0) / (s.d1 - s.d0))
      const x1 = lerp(s.x0, s.x1, k)
      const y1 = lerp(s.y0, s.y1, k)
      ctx.globalAlpha = base * (pass === 0 ? 0.5 : 1)
      ctx.strokeStyle = pass === 0 ? rgba(m.c2, 1) : rgba(m.c1, 1)
      ctx.lineWidth = (pass === 0 ? 9 : 3) * s.w * u
      ctx.beginPath()
      ctx.moveTo(cx + s.x0 * R, cy + s.y0 * R)
      ctx.lineTo(cx + x1 * R, cy + y1 * R)
      ctx.stroke()
    }
  }
  ctx.globalCompositeOperation = 'lighter'
  glow(ctx, m.c1, cx, cy, R * 0.35, base * Math.max(0, 1 - p * 4), 0.2)
}

const voidFx: Drawer = (m, base) => {
  const { ctx, cx, cy, R, p, t, u, seed } = m
  const r = R * easeInOut(p / 0.8)
  if (r < 1) return
  ctx.globalCompositeOperation = 'source-over'
  ctx.globalAlpha = base
  ctx.fillStyle = '#000000'
  ctx.beginPath()
  const steps = 120
  for (let s = 0; s <= steps; s++) {
    const a = (s / steps) * Math.PI * 2
    const rr = r * (1 + 0.035 * Math.sin(a * 9 + t * 4) + 0.02 * Math.sin(a * 23 - t * 7))
    const x = cx + Math.cos(a) * rr
    const y = cy + Math.sin(a) * rr
    if (s === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.closePath()
  ctx.fill()
  ctx.globalCompositeOperation = 'lighter'
  ctx.strokeStyle = rgba(m.c1, 0.7)
  ctx.lineWidth = 3 * u
  ctx.stroke()
  const n = Math.round(20 + m.amount * 60)
  for (let i = 0; i < n; i++) {
    const a = rnd(seed, i, 1) * Math.PI * 2 + t * 0.3
    const k = (t * (0.4 + rnd(seed, i, 2)) + rnd(seed, i, 3)) % 1
    const d = r * (1.5 - k * 0.5)
    glow(ctx, m.c1, cx + Math.cos(a) * d, cy + Math.sin(a) * d, (3 + 3 * rnd(seed, i, 4)) * u, base * k, 0.35)
  }
}

const blades: Drawer = (m, base) => {
  const { ctx, W, H, t, seed, u } = m
  const n = Math.round(15 + m.amount * 60)
  const ang = Math.PI * 0.62
  const dx = Math.cos(ang)
  const dy = Math.sin(ang)
  ctx.globalCompositeOperation = 'lighter'
  for (let i = 0; i < n; i++) {
    const period = 0.7 + rnd(seed, i, 1) * 0.9
    const k = ((t + rnd(seed, i, 2) * period) % period) / period
    const len = (120 + rnd(seed, i, 3) * 220) * u
    const sx = rnd(seed, i, 4) * W * 1.4
    const travel = Math.hypot(W, H) * 1.3
    const x = sx + dx * (k * travel - travel * 0.35)
    const y = -H * 0.2 + dy * (k * travel - travel * 0.35)
    const w = (4 + rnd(seed, i, 5) * 6) * u
    const c = mix(m.c1, m.c2, rnd(seed, i, 6))
    ctx.globalAlpha = base * 0.9
    const g = ctx.createLinearGradient(x - dx * len, y - dy * len, x, y)
    g.addColorStop(0, rgba(c, 0))
    g.addColorStop(1, rgba(c, 1))
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.moveTo(x - dx * len, y - dy * len)
    ctx.lineTo(x - dy * w, y + dx * w)
    ctx.lineTo(x + dx * w * 3, y + dy * w * 3)
    ctx.lineTo(x + dy * w, y - dx * w)
    ctx.closePath()
    ctx.fill()
  }
}

const bars: Drawer = (m, base) => {
  const { ctx, W, H, p, seed, u } = m
  const n = Math.round(5 + m.amount * 8)
  const gap = W / n
  const bw = Math.max(10 * u, gap * 0.16)
  for (let i = 0; i < n; i++) {
    const start = 0.04 + rnd(seed, i, 1) * 0.25
    const k = clamp01((p - start) / 0.12)
    // drop with a small bounce
    const e = k < 1 ? 1 - Math.pow(1 - k, 2) * Math.cos(k * 9) * 0.0 - Math.pow(1 - k, 3) : 1
    const y = lerp(-H, 0, e)
    const x = gap * (i + 0.5) - bw / 2
    const g = ctx.createLinearGradient(x, 0, x + bw, 0)
    g.addColorStop(0, rgba(mix(m.c1, [0, 0, 0], 0.5), 1))
    g.addColorStop(0.35, rgba(mix(m.c1, [255, 255, 255], 0.35), 1))
    g.addColorStop(1, rgba(mix(m.c1, [0, 0, 0], 0.7), 1))
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = base
    ctx.fillStyle = g
    ctx.fillRect(x, y, bw, H)
  }
  const kb = clamp01((p - 0.4) / 0.1)
  if (kb > 0) {
    ctx.globalAlpha = base * kb
    ctx.fillStyle = rgba(mix(m.c1, [255, 255, 255], 0.15), 1)
    ctx.fillRect(0, H * 0.12, W, bw * 0.8)
    ctx.fillRect(0, H * 0.84, W, bw * 0.8)
  }
}

const dominoes: Drawer = (m, base) => {
  const { ctx, cx, cy, R, p, u } = m
  const n = Math.round(6 + m.amount * 10)
  const span = R * 3
  const gap = span / n
  const h = Math.min(R * 0.7, gap * 1.6)
  const w = h * 0.22
  for (let i = 0; i < n; i++) {
    const x = cx - span / 2 + gap * (i + 0.5)
    const start = 0.12 + (i / n) * 0.6
    const k = easeInOut((p - start) / (0.6 / n + 0.06))
    const ang = k * (Math.PI / 2 - 0.25)
    ctx.save()
    ctx.translate(x + w / 2, cy + h / 2)
    ctx.rotate(ang)
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = base
    ctx.fillStyle = rgba(i === 0 ? m.c2 : m.c1, 1)
    ctx.strokeStyle = 'rgba(0,0,0,0.6)'
    ctx.lineWidth = 2 * u
    ctx.beginPath()
    ctx.rect(-w, -h, w, h)
    ctx.fill()
    ctx.stroke()
    ctx.fillStyle = 'rgba(0,0,0,0.55)'
    ctx.beginPath()
    ctx.arc(-w / 2, -h * 0.72, w * 0.14, 0, Math.PI * 2)
    ctx.arc(-w / 2, -h * 0.28, w * 0.14, 0, Math.PI * 2)
    ctx.fill()
    ctx.restore()
  }
}

const ladder: Drawer = (m, base) => {
  const { ctx, cx, cy, R, p, u } = m
  const labels = (m.layer.text ?? '').split('\n').filter((l) => l.trim())
  const n = Math.max(1, labels.length)
  const hi = Math.round(m.layer.value ?? n) - 1
  const total = R * 2.1
  const gap = total / n
  const bh = gap * 0.74
  const maxW = R * 2.2
  const px = Math.min(bh * 0.5, R * 0.14)
  for (let i = 0; i < n; i++) {
    const start = 0.05 + (i / n) * 0.5
    const k = easeOut((p - start) / 0.12)
    if (k <= 0) continue
    const w = maxW * (1 - (i / n) * 0.45)
    const y = cy + total / 2 - gap * (i + 0.5)
    const x = cx - w / 2 - (1 - k) * R * 0.6
    const isHi = i === hi
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = base * k
    if (isHi) {
      ctx.fillStyle = rgba(m.c1, 1)
      ctx.fillRect(x, y - bh / 2, w, bh)
    }
    ctx.strokeStyle = rgba(isHi ? m.c1 : m.c2, isHi ? 1 : 0.7)
    ctx.lineWidth = 2 * u
    ctx.strokeRect(x, y - bh / 2, w, bh)
    if (labels[i]) label(m, labels[i], x + w / 2, y, px, isHi ? '#FFFFFF' : rgba(m.c2, 0.9))
    if (isHi && k >= 1) {
      ctx.globalCompositeOperation = 'lighter'
      glow(ctx, m.c1, x + w / 2, y, w * 0.6, base * (0.25 + 0.1 * Math.sin(m.t * 4)), 0.1)
    }
  }
}

const counter: Drawer = (m, base) => {
  const { cx, cy, R, p } = m
  const target = m.layer.value ?? 0
  const v = Math.round(target * easeOut(p / 0.6))
  const text = v.toLocaleString('en-US')
  const px = R
  label(m, text, cx, cy, px, rgba(m.c1, base))
  const sub = (m.layer.text ?? '').trim()
  if (sub) label(m, sub, cx, cy + px * 0.85, px * 0.28, rgba(m.c2, base))
}

/* ---------- aura effects ---------- */

function shardPath(ctx: CanvasRenderingContext2D, seed: number, i: number, s: number): void {
  const n = 4 + Math.floor(rnd(seed, i, 40) * 3)
  ctx.beginPath()
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + rnd(seed, i * 9 + k, 41) * 0.7
    const r = s * (k % 2 ? 0.35 + rnd(seed, i * 9 + k, 42) * 0.3 : 0.8 + rnd(seed, i * 9 + k, 43) * 0.6)
    const x = Math.cos(a) * r * (k === 0 ? 1.8 : 1)
    const y = Math.sin(a) * r * 0.7
    if (k === 0) ctx.moveTo(x, y)
    else ctx.lineTo(x, y)
  }
  ctx.closePath()
}

const bubble: Drawer = (m, base) => {
  const { ctx, cx, cy, R, t, p, seed, u } = m
  const k = easeOut(p / 0.2)
  const r = R * (0.85 + 0.15 * k) * (1 + 0.012 * Math.sin(t * 2.2))
  ctx.globalCompositeOperation = 'lighter'
  // glassy body: almost clear in the middle, brighter towards the rim
  const g = ctx.createRadialGradient(cx, cy, r * 0.55, cx, cy, r)
  g.addColorStop(0, rgba(m.c1, 0))
  g.addColorStop(0.8, rgba(m.c1, 0.06))
  g.addColorStop(0.97, rgba(m.c1, 0.32))
  g.addColorStop(1, rgba(m.c1, 0))
  ctx.globalAlpha = base * k
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  ctx.fill()
  // highlight arcs
  ctx.strokeStyle = rgba(m.c1, 0.7)
  ctx.lineWidth = 3 * u
  ctx.beginPath()
  ctx.arc(cx, cy, r * 0.97, Math.PI * 1.05, Math.PI * 1.45)
  ctx.stroke()
  ctx.strokeStyle = rgba(m.c1, 0.35)
  ctx.lineWidth = 1.5 * u
  ctx.beginPath()
  ctx.arc(cx, cy, r * 0.93, Math.PI * 1.55, Math.PI * 1.8)
  ctx.stroke()
  // black shards breaking through the shell, with hairline cracks
  ctx.globalCompositeOperation = 'source-over'
  const n = Math.round(4 + m.amount * 10)
  for (let i = 0; i < n; i++) {
    const a = rnd(seed, i, 1) * Math.PI * 2
    const appear = 0.05 + rnd(seed, i, 2) * 0.5
    const kk = easeOut((p - appear) / 0.15)
    if (kk <= 0) continue
    const rr = r * (0.97 + 0.06 * rnd(seed, i, 3)) + kk * r * 0.04 * Math.sin(t + i)
    const x = cx + Math.cos(a) * rr
    const y = cy + Math.sin(a) * rr
    const s = R * (0.04 + rnd(seed, i, 4) * 0.07) * kk
    ctx.globalAlpha = base
    ctx.strokeStyle = rgba(m.c1, 0.5)
    ctx.lineWidth = 1.2 * u
    for (let c = 0; c < 3; c++) {
      const ca = a + Math.PI / 2 + (rnd(seed, i * 5 + c, 5) - 0.5) * 2.4
      const cl = s * (1.5 + rnd(seed, i * 5 + c, 6) * 2.5) * kk
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x + Math.cos(ca) * cl, y + Math.sin(ca) * cl)
      ctx.stroke()
    }
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(a + Math.PI / 2 + rnd(seed, i, 7))
    shardPath(ctx, seed, i, s)
    ctx.fillStyle = rgba(m.c2, 1)
    ctx.fill()
    ctx.strokeStyle = 'rgba(255,90,110,0.45)'
    ctx.lineWidth = 1 * u
    ctx.stroke()
    ctx.restore()
  }
}

const tendrils: Drawer = (m, base) => {
  const { ctx, cx, cy, R, t, p, seed, u } = m
  const n = Math.round(4 + m.amount * 10)
  const k = easeOut(p / 0.25)
  ctx.globalCompositeOperation = 'lighter'
  ctx.lineCap = 'round'
  for (let i = 0; i < n; i++) {
    const side = i % 2 ? 1 : -1
    const x0 = cx + side * R * (0.25 + rnd(seed, i, 1) * 0.75)
    const y0 = cy + R * (0.6 + rnd(seed, i, 2) * 0.5)
    const len = R * (0.9 + rnd(seed, i, 3) * 1.2) * k
    const ph = rnd(seed, i, 4) * 6.28
    const steps = 26
    for (const pass of [0, 1]) {
      ctx.beginPath()
      for (let s = 0; s <= steps; s++) {
        const q = s / steps
        const wave = Math.sin(q * 5 + t * (1.4 + rnd(seed, i, 5)) + ph) * R * 0.12 * (0.3 + q)
        const curl = side * Math.sin(q * 2.2 + ph) * R * 0.25 * q
        const x = x0 + wave + curl
        const y = y0 - q * len
        if (s === 0) ctx.moveTo(x, y)
        else ctx.lineTo(x, y)
      }
      ctx.globalAlpha = base * (pass === 0 ? 0.2 : 0.28) * (0.7 + 0.3 * Math.sin(t * 2 + i))
      ctx.strokeStyle = rgba(pass === 0 ? m.c1 : m.c2, 1)
      ctx.lineWidth = (pass === 0 ? 42 : 3) * u * (0.6 + rnd(seed, i, 6) * 0.8)
      ctx.stroke()
    }
  }
}

const shards: Drawer = (m, base) => {
  const { ctx, cx, cy, R, t, seed, u, p } = m
  const n = Math.round(8 + m.amount * 26)
  for (let i = 0; i < n; i++) {
    const a = rnd(seed, i, 1) * Math.PI * 2
    const d = R * (0.4 + rnd(seed, i, 2) * 1.6)
    const drift = (t * (0.03 + rnd(seed, i, 3) * 0.05)) * R
    const x = cx + Math.cos(a) * (d + drift) * 1.4
    const y = cy + Math.sin(a) * (d + drift) * 0.9 - t * 6 * u
    const s = R * (0.025 + Math.pow(rnd(seed, i, 4), 2) * 0.08)
    const kk = easeOut((p - rnd(seed, i, 5) * 0.3) / 0.2)
    if (kk <= 0) continue
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(t * (rnd(seed, i, 6) - 0.5) * 1.6 + i)
    ctx.scale(kk, kk)
    shardPath(ctx, seed, i, s)
    ctx.globalCompositeOperation = 'source-over'
    ctx.globalAlpha = base
    ctx.fillStyle = rgba(m.c1, 1)
    ctx.fill()
    ctx.strokeStyle = rgba(m.c2, 0.55)
    ctx.lineWidth = 1.2 * u
    ctx.stroke()
    ctx.restore()
  }
}

const darkOrbs: Drawer = (m, base) => {
  const { ctx, cx, cy, R, t, p, seed, u } = m
  const n = Math.max(1, Math.min(6, Math.round(m.layer.value ?? 3)))
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2 + rnd(seed, i, 1) * 0.9
    const d = R * (0.75 + rnd(seed, i, 2) * 0.45)
    const x = cx + Math.cos(a) * d * 1.35 + Math.sin(t * 0.7 + i) * R * 0.04
    const y = cy + Math.sin(a) * d * 0.95 + Math.cos(t * 0.9 + i * 2) * R * 0.04
    const kk = easeOut((p - i * 0.08) / 0.2)
    if (kk <= 0) continue
    const r = R * (0.13 + rnd(seed, i, 3) * 0.09) * kk
    // flame tongues around the rim
    ctx.globalCompositeOperation = 'lighter'
    const tongues = Math.round(18 + m.amount * 22)
    for (let f = 0; f < tongues; f++) {
      const fa = (f / tongues) * Math.PI * 2 + t * 0.6
      const flick = 0.5 + 0.5 * Math.sin(t * (6 + rnd(seed, i * 40 + f, 4) * 5) + f)
      const fr = r * (1.05 + flick * 0.35 * rnd(seed, i * 40 + f, 5))
      glow(ctx, mix(m.c1, m.c2, flick * 0.4), x + Math.cos(fa) * fr, y + Math.sin(fa) * fr - flick * r * 0.15, r * (0.28 + 0.2 * flick), base * 0.7, 0.3)
    }
    glow(ctx, m.c1, x, y, r * 2.2, base * 0.45, 0.15)
    // inner ring and the hole
    ctx.globalAlpha = base
    ctx.strokeStyle = rgba(m.c2, 0.9)
    ctx.lineWidth = 2 * u
    ctx.beginPath()
    ctx.arc(x, y, r * 1.02, 0, Math.PI * 2)
    ctx.stroke()
    ctx.globalCompositeOperation = 'source-over'
    ctx.fillStyle = '#000000'
    ctx.beginPath()
    ctx.arc(x, y, r, 0, Math.PI * 2)
    ctx.fill()
  }
}

const glint: Drawer = (m, base) => {
  const { ctx, cx, cy, R, t, p } = m
  const k = easeOut(p / 0.15) * (0.75 + 0.25 * Math.sin(t * 3))
  const L = R * 3.2 * k
  ctx.globalCompositeOperation = 'lighter'
  const g = ctx.createLinearGradient(cx - L, cy, cx + L, cy)
  g.addColorStop(0, rgba(m.c1, 0))
  g.addColorStop(0.5, rgba(m.c1, 0.75))
  g.addColorStop(1, rgba(m.c1, 0))
  ctx.globalAlpha = base
  ctx.fillStyle = g
  ctx.beginPath()
  ctx.ellipse(cx, cy, L, Math.max(1, R * 0.045), -0.08, 0, Math.PI * 2)
  ctx.fill()
  glow(ctx, m.c1, cx, cy, R * 1.1 * k, base * 0.7, 0.25)
  glow(ctx, [255, 255, 255], cx, cy, R * 0.45 * k, base, 0.5)
}

const DRAW: Record<MotionFx, Drawer> = {
  bubble,
  tendrils,
  shards,
  'dark-orbs': darkOrbs,
  glint,
  embers,
  flames,
  ash,
  stars,
  'stars-out': starsOut,
  nebula,
  planets,
  orbs,
  orbit,
  burst,
  rings,
  focus,
  path,
  'burnt-path': burntPath,
  shield,
  pocket,
  cracks,
  void: voidFx,
  blades,
  bars,
  dominoes,
  ladder,
  counter
}
