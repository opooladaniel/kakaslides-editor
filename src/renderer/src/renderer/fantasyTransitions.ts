/*
 * Transitions for cultivation and fantasy stories: sword slash, ink bleed, lightning strike,
 * mist, formation circle, talisman burn, qi shockwave, scroll unroll, mirror shatter and petal storm.
 *
 * Like the plain transitions in renderSlide.ts, each is a pure function of its progress, the
 * slide's seed and the frame, so preview and export agree and frames can be drawn in any order.
 */
import { clamp01, easeInOut, easeOut, rnd } from './motionKit'
import { boltPoints, formationCircle, strokeBolt } from './motionCultivation'

export const FANTASY_TRANSITIONS = ['slash', 'ink', 'lightning', 'mist', 'formation', 'burn', 'shockwave', 'scroll', 'shatter', 'petals'] as const
export type FantasyTransition = (typeof FANTASY_TRANSITIONS)[number]

/* ---------- soft masks from a noise field ---------- */

const FW = 192
const FH = 108

/** A random number in [0, 1) for a grid cell, with no pattern between neighbouring cells */
function cell(seed: number, x: number, y: number): number {
  let h = Math.imul(x, 0x27d4eb2d) ^ Math.imul(y, 0x165667b1) ^ Math.imul(seed, 0x9e3779b1)
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b)
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

/** Smooth value noise in [0, 1], three octaves. With `period`, it repeats every `period` along x, so it can slide sideways without a seam. */
function noise(seed: number, x: number, y: number, period = 0): number {
  let sum = 0
  let amp = 0.55
  let freq = 1
  for (let o = 0; o < 3; o++) {
    const fx = x * freq
    const fy = y * freq
    const ix = Math.floor(fx)
    const iy = Math.floor(fy)
    const tx = fx - ix
    const ty = fy - iy
    const sx = tx * tx * (3 - 2 * tx)
    const sy = ty * ty * (3 - 2 * ty)
    const wrap = period * freq
    const x0 = wrap ? ((ix % wrap) + wrap) % wrap : ix
    const x1 = wrap ? (x0 + 1) % wrap : ix + 1
    const a = cell(seed + o, x0, iy)
    const b = cell(seed + o, x1, iy)
    const c = cell(seed + o, x0, iy + 1)
    const d = cell(seed + o, x1, iy + 1)
    sum += amp * (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy)
    amp *= 0.5
    freq *= 2
  }
  return sum / 0.9625
}

type Field = Float32Array
const fields = new Map<string, Field>()
/** A field of "when does this point change over", 0 = first and 1 = last, cached per kind and seed */
function field(kind: 'ink' | 'burn' | 'mist', seed: number): Field {
  const key = `${kind}|${seed}`
  let f = fields.get(key)
  if (f) return f
  f = new Float32Array(FW * FH)
  const blots = Array.from({ length: 5 }, (_, i) => [0.12 + rnd(seed, i, 71) * 0.76, 0.12 + rnd(seed, i, 72) * 0.76, 0.7 + rnd(seed, i, 73) * 0.6])
  for (let y = 0; y < FH; y++) {
    for (let x = 0; x < FW; x++) {
      const u = x / (FW - 1)
      const v = y / (FH - 1)
      const n = kind === 'mist' ? noise(seed, (x / FW) * 3, v * 6, 3) : noise(seed, u * 7, v * 4)
      let value: number
      if (kind === 'ink') {
        let near = 9
        for (const [bx, by, slow] of blots) near = Math.min(near, Math.hypot((u - bx) * 1.78, v - by) * slow)
        value = near * 1.25 + n * 0.3 - 0.1
      } else if (kind === 'burn') {
        value = Math.min(u, 1 - u, v, 1 - v) * 2 * 0.72 + n * 0.3
      } else {
        value = n
      }
      f[y * FW + x] = value
    }
  }
  if (fields.size > 12) fields.clear()
  fields.set(key, f)
  return f
}

let small: HTMLCanvasElement | null = null
const scratch: HTMLCanvasElement[] = []
function sized(i: number, W: number, H: number): CanvasRenderingContext2D {
  const c = (scratch[i] ??= document.createElement('canvas'))
  if (c.width !== W || c.height !== H) {
    c.width = W
    c.height = H
  }
  const g = c.getContext('2d')!
  g.globalCompositeOperation = 'source-over'
  g.globalAlpha = 1
  g.clearRect(0, 0, W, H)
  return g
}

/**
 * Paints a mask from a field into the small canvas: alpha is 1 where `at(value)` is 1.
 * `shift` slides the field sideways (0..1 of its width, wrapping).
 */
function paintMask(f: Field, at: (value: number) => number, color: [number, number, number], shift = 0): HTMLCanvasElement {
  small ??= document.createElement('canvas')
  if (small.width !== FW) {
    small.width = FW
    small.height = FH
  }
  const g = small.getContext('2d')!
  const img = g.createImageData(FW, FH)
  const off = Math.floor(shift * FW)
  for (let y = 0; y < FH; y++) {
    for (let x = 0; x < FW; x++) {
      const a = at(f[y * FW + ((x + off) % FW)])
      const i = (y * FW + x) * 4
      img.data[i] = color[0]
      img.data[i + 1] = color[1]
      img.data[i + 2] = color[2]
      img.data[i + 3] = a <= 0 ? 0 : a >= 1 ? 255 : Math.round(a * 255)
    }
  }
  g.putImageData(img, 0, 0)
  return small
}

/** prev where the mask is clear, cur where it is solid, summed so neither shows through the other */
function blend(ctx: CanvasRenderingContext2D, prev: CanvasImageSource, cur: CanvasImageSource, mask: HTMLCanvasElement): void {
  const { width: W, height: H } = ctx.canvas
  const a = sized(0, W, H)
  a.drawImage(prev, 0, 0)
  a.globalCompositeOperation = 'destination-out'
  a.drawImage(mask, 0, 0, W, H)
  const b = sized(1, W, H)
  b.drawImage(cur, 0, 0)
  b.globalCompositeOperation = 'destination-in'
  b.drawImage(mask, 0, 0, W, H)
  ctx.drawImage(a.canvas, 0, 0)
  ctx.globalCompositeOperation = 'lighter'
  ctx.drawImage(b.canvas, 0, 0)
  ctx.globalCompositeOperation = 'source-over'
}

const ramp = (v: number, from: number, to: number): number => clamp01((v - from) / (to - from))
const band = (v: number, centre: number, half: number): number => clamp01(1 - Math.abs(v - centre) / half)

/* ---------- the transitions ---------- */

/**
 * Draws a fantasy transition at progress `p` (0 = the old slide, 1 = the new one) onto a cleared
 * canvas. Returns false if `type` is not one of them.
 */
export function fantasyComposite(ctx: CanvasRenderingContext2D, type: string, p: number, prev: CanvasImageSource, cur: CanvasImageSource, seed: number, frame: number): boolean {
  const { width: W, height: H } = ctx.canvas
  const u = Math.min(W, H) / 1080
  switch (type as FantasyTransition) {
    case 'ink': {
      // the new slide spreads from a few drops, like ink into wet paper, with a dark wet edge
      const f = field('ink', seed)
      const front = p * 1.2 - 0.06
      blend(ctx, prev, cur, paintMask(f, (v) => ramp(front - v, 0, 0.05), [255, 255, 255]))
      ctx.globalAlpha = 0.7 * Math.sin(Math.PI * clamp01(p))
      ctx.drawImage(paintMask(f, (v) => band(v, front - 0.01, 0.045), [8, 8, 14]), 0, 0, W, H)
      return true
    }
    case 'burn': {
      // the old slide burns away from its edges: a charred lip, then a line of embers, then the new slide
      const f = field('burn', seed)
      const front = p * 1.25 - 0.1
      blend(ctx, prev, cur, paintMask(f, (v) => ramp(front - v, 0, 0.03), [255, 255, 255]))
      const live = Math.sin(Math.PI * clamp01(p))
      ctx.globalAlpha = 0.85 * live
      ctx.drawImage(paintMask(f, (v) => band(v, front + 0.035, 0.04), [14, 6, 2]), 0, 0, W, H)
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = live
      ctx.drawImage(paintMask(f, (v) => band(v, front + 0.005, 0.022), [255, 132, 36]), 0, 0, W, H)
      ctx.globalAlpha = 0.9 * live
      ctx.drawImage(paintMask(f, (v) => band(v, front, 0.008), [255, 236, 170]), 0, 0, W, H)
      return true
    }
    case 'mist': {
      // a bank of mist drifts across; the old slide is lost in it and the new one comes out of it
      const f = field('mist', seed)
      const e = easeInOut(p)
      blend(ctx, prev, cur, paintMask(f, (v) => ramp(e * 1.8 - 0.4 - v * 0.8, 0, 0.55), [255, 255, 255], p * 0.35))
      ctx.globalAlpha = 0.6 * Math.sin(Math.PI * clamp01(p))
      ctx.drawImage(paintMask(f, (v) => ramp(v, 0.35, 0.8), [232, 236, 240], p * 0.6), 0, 0, W, H)
      return true
    }
    case 'slash': {
      // a white streak crosses the frame, then the old slide's two halves slide apart along the cut
      const angle = (-0.5 + (rnd(seed, 1, 81) - 0.5) * 0.3) * (rnd(seed, 2, 82) < 0.5 ? 1 : -1)
      const dx = Math.cos(angle)
      const dy = Math.sin(angle)
      const reach = Math.hypot(W, H)
      const cut = clamp01(p / 0.22)
      const apart = Math.pow(clamp01((p - 0.2) / 0.8), 1.6) * reach * 0.75
      ctx.drawImage(cur, 0, 0)
      for (const side of [1, -1]) {
        ctx.save()
        ctx.translate(dx * apart * side - dy * apart * 0.08 * side, dy * apart * side + dx * apart * 0.08 * side)
        ctx.beginPath() // everything on one side of the line through the centre
        ctx.moveTo(W / 2 - dx * reach, H / 2 - dy * reach)
        ctx.lineTo(W / 2 + dx * reach, H / 2 + dy * reach)
        ctx.lineTo(W / 2 + dx * reach - dy * reach * side, H / 2 + dy * reach + dx * reach * side)
        ctx.lineTo(W / 2 - dx * reach - dy * reach * side, H / 2 - dy * reach + dx * reach * side)
        ctx.closePath()
        ctx.clip()
        ctx.beginPath() // and only where the old slide itself is, so nothing else is wiped
        ctx.rect(0, 0, W, H)
        ctx.clip()
        ctx.clearRect(0, 0, W, H)
        ctx.drawImage(prev, 0, 0)
        ctx.restore()
      }
      const glowA = p < 0.22 ? 1 : clamp01(1 - (p - 0.22) / 0.35)
      if (glowA > 0) {
        const from = -reach * 0.6
        const to = from + reach * 1.2 * cut
        ctx.save()
        ctx.translate(W / 2, H / 2)
        ctx.rotate(angle)
        ctx.globalCompositeOperation = 'lighter'
        for (const [width, a, colour] of [
          [26 * u, 0.35, '#bfe0ff'],
          [9 * u, 0.8, '#eaf5ff'],
          [3 * u, 1, '#ffffff']
        ] as [number, number, string][]) {
          const g = ctx.createLinearGradient(from, 0, to, 0)
          g.addColorStop(0, 'rgba(255,255,255,0)')
          g.addColorStop(0.15, colour)
          g.addColorStop(1, colour)
          ctx.globalAlpha = a * glowA
          ctx.fillStyle = g
          ctx.beginPath() // a blade of light: thin at the tail, full at the head
          ctx.moveTo(from, 0)
          ctx.lineTo(to - width, -width / 2)
          ctx.lineTo(to, 0)
          ctx.lineTo(to - width, width / 2)
          ctx.closePath()
          ctx.fill()
        }
        ctx.restore()
      }
      return true
    }
    case 'lightning': {
      // a bolt comes down over the old slide, the frame goes white, and the new slide is there
      const struck = p >= 0.42
      ctx.drawImage(struck ? cur : prev, 0, 0)
      const x0 = (0.25 + rnd(seed, 1, 91) * 0.5) * W
      const pts = boltPoints(seed, x0, -H * 0.02, x0 + (rnd(seed, 2, 92) - 0.5) * W * 0.35, H * 1.02, W * 0.09)
      const violet: [number, number, number] = [205, 180, 255]
      if (!struck) {
        ctx.globalAlpha = 0.35 * clamp01(p / 0.15)
        ctx.fillStyle = '#05030c'
        ctx.fillRect(0, 0, W, H)
        const flick = 0.7 + 0.3 * rnd(seed, frame, 93)
        strokeBolt(ctx, pts, violet, 7 * u, flick, clamp01(p / 0.14))
        for (let b = 0; b < 2; b++) {
          const at = pts[Math.floor(pts.length * (0.3 + 0.25 * b))]
          const dir = rnd(seed, b, 94) < 0.5 ? -1 : 1
          strokeBolt(ctx, boltPoints(seed + b + 1, at[0], at[1], at[0] + dir * W * 0.18, at[1] + H * 0.22, W * 0.04), violet, 3 * u, flick * 0.8, clamp01((p - 0.06) / 0.14))
        }
      }
      const flash = struck ? Math.pow(1 - (p - 0.42) / 0.58, 1.8) : Math.pow(clamp01((p - 0.2) / 0.22), 2.5)
      ctx.globalCompositeOperation = 'source-over'
      ctx.globalAlpha = clamp01(flash)
      ctx.fillStyle = '#f4efff'
      ctx.fillRect(0, 0, W, H)
      if (struck) strokeBolt(ctx, pts, violet, 5 * u, clamp01(0.5 - (p - 0.42) * 2))
      return true
    }
    case 'formation': {
      // the new slide opens inside a turning array of trigrams
      const e = easeInOut(p)
      const r = e * Math.hypot(W, H) * 0.56
      ctx.drawImage(prev, 0, 0)
      ctx.save()
      ctx.beginPath()
      ctx.arc(W / 2, H / 2, r, 0, Math.PI * 2)
      ctx.clip()
      ctx.clearRect(0, 0, W, H)
      ctx.drawImage(cur, 0, 0)
      ctx.restore()
      ctx.save()
      ctx.translate(W / 2, H / 2)
      formationCircle(ctx, Math.max(1, r), p * 2.4, 1, [150, 240, 255], [255, 233, 168], Math.pow(Math.sin(Math.PI * clamp01(p)), 0.6), u)
      ctx.restore()
      return true
    }
    case 'shockwave': {
      // a ring of force spreads from the centre; the picture bends at the ring and is the new slide behind it
      const r = easeInOut(p) * Math.hypot(W, H) * 0.62
      const band = Math.max(8 * u, (1 - p) * 70 * u)
      ctx.drawImage(prev, 0, 0)
      ctx.save()
      ctx.beginPath()
      ctx.arc(W / 2, H / 2, Math.max(0, r - band), 0, Math.PI * 2)
      ctx.clip()
      ctx.clearRect(0, 0, W, H)
      ctx.drawImage(cur, 0, 0)
      ctx.restore()
      ctx.save() // the ring itself: the old slide, pushed outward
      ctx.beginPath()
      ctx.arc(W / 2, H / 2, r + band, 0, Math.PI * 2)
      ctx.arc(W / 2, H / 2, Math.max(0, r - band), 0, Math.PI * 2, true)
      ctx.clip('evenodd')
      const bend = 1 + 0.09 * (1 - p)
      ctx.translate(W / 2, H / 2)
      ctx.scale(bend, bend)
      ctx.translate(-W / 2, -H / 2)
      ctx.drawImage(prev, 0, 0)
      ctx.restore()
      ctx.globalCompositeOperation = 'lighter'
      ctx.globalAlpha = Math.pow(1 - p, 1.2)
      ctx.strokeStyle = '#eaf6ff'
      ctx.shadowColor = '#bfe4ff'
      ctx.shadowBlur = 30 * u
      ctx.lineWidth = 5 * u
      ctx.beginPath()
      ctx.arc(W / 2, H / 2, Math.max(1, r), 0, Math.PI * 2)
      ctx.stroke()
      return true
    }
    case 'scroll': {
      // the new slide unrolls from the left like a hand scroll, its roller leading
      const x = easeInOut(p) * (W + 60 * u) - 30 * u
      ctx.drawImage(prev, 0, 0)
      ctx.save()
      ctx.beginPath()
      ctx.rect(0, 0, Math.max(0, x), H)
      ctx.clip()
      ctx.clearRect(0, 0, W, H)
      ctx.drawImage(cur, 0, 0)
      ctx.restore()
      const w = 34 * u
      const shade = ctx.createLinearGradient(x, 0, x + w * 3, 0)
      shade.addColorStop(0, 'rgba(0,0,0,0.4)')
      shade.addColorStop(1, 'rgba(0,0,0,0)')
      ctx.fillStyle = shade
      ctx.fillRect(x, 0, w * 3, H)
      const roll = ctx.createLinearGradient(x - w / 2, 0, x + w / 2, 0)
      roll.addColorStop(0, '#6f5a3a')
      roll.addColorStop(0.35, '#efe3c2')
      roll.addColorStop(0.6, '#d9c89c')
      roll.addColorStop(1, '#6a5536')
      ctx.fillStyle = roll
      ctx.fillRect(x - w / 2, 0, w, H)
      ctx.fillStyle = '#3a2a18' // the roller's wooden ends
      ctx.fillRect(x - w * 0.34, 0, w * 0.68, 16 * u)
      ctx.fillRect(x - w * 0.34, H - 16 * u, w * 0.68, 16 * u)
      return true
    }
    case 'shatter': {
      // the old slide cracks like a mirror and its pieces fall away from the new one
      const cols = 8
      const rows = 5
      const corner = (i: number, j: number): [number, number] => [
        (i / cols) * W + (i > 0 && i < cols ? (rnd(seed, i, j * 2 + 101) - 0.5) * (W / cols) * 0.7 : 0),
        (j / rows) * H + (j > 0 && j < rows ? (rnd(seed, i, j * 2 + 102) - 0.5) * (H / rows) * 0.7 : 0)
      ]
      const hitX = (0.3 + rnd(seed, 1, 103) * 0.4) * W
      const hitY = (0.3 + rnd(seed, 2, 104) * 0.4) * H
      ctx.drawImage(cur, 0, 0)
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const quad = [corner(i, j), corner(i + 1, j), corner(i + 1, j + 1), corner(i, j + 1)]
          for (const tri of [[quad[0], quad[1], quad[2]], [quad[0], quad[2], quad[3]]]) {
            const mx = (tri[0][0] + tri[1][0] + tri[2][0]) / 3
            const my = (tri[0][1] + tri[1][1] + tri[2][1]) / 3
            const id = (j * cols + i) * 2 + (tri[1] === quad[1] ? 0 : 1)
            // pieces near the blow go first
            const wait = (Math.hypot(mx - hitX, my - hitY) / Math.hypot(W, H)) * 0.55 + rnd(seed, id, 105) * 0.08
            const k = clamp01((p - 0.12 - wait) / 0.45)
            if (k >= 1) continue
            ctx.save()
            ctx.translate(mx + (mx - hitX) * 0.25 * k, my + (my - hitY) * 0.15 * k + k * k * H * 0.9)
            ctx.rotate((rnd(seed, id, 106) - 0.5) * 2.2 * k)
            ctx.translate(-mx, -my)
            ctx.beginPath()
            ctx.moveTo(tri[0][0], tri[0][1])
            ctx.lineTo(tri[1][0], tri[1][1])
            ctx.lineTo(tri[2][0], tri[2][1])
            ctx.closePath()
            ctx.clip()
            ctx.globalAlpha = 1 - k * k
            const x0 = Math.max(0, Math.floor(Math.min(tri[0][0], tri[1][0], tri[2][0])))
            const y0 = Math.max(0, Math.floor(Math.min(tri[0][1], tri[1][1], tri[2][1])))
            const x1 = Math.min(W, Math.ceil(Math.max(tri[0][0], tri[1][0], tri[2][0])))
            const y1 = Math.min(H, Math.ceil(Math.max(tri[0][1], tri[1][1], tri[2][1])))
            if (k <= 0) ctx.clearRect(x0, y0, x1 - x0, y1 - y0)
            ctx.drawImage(prev, x0, y0, x1 - x0, y1 - y0, x0, y0, x1 - x0, y1 - y0)
            // the crack lines show before anything moves
            ctx.globalAlpha = clamp01(p / 0.1) * (1 - k)
            ctx.strokeStyle = 'rgba(255,255,255,0.9)'
            ctx.lineWidth = 2.5 * u
            ctx.stroke()
            ctx.restore()
          }
        }
      }
      return true
    }
    case 'petals': {
      // a storm of petals blows across from the left and leaves the new slide behind it
      small ??= document.createElement('canvas')
      if (small.width !== FW) {
        small.width = FW
        small.height = FH
      }
      const edge = -0.25 + easeInOut(p) * 1.5 // the storm's front, in frame widths
      const g = small.getContext('2d')!
      g.clearRect(0, 0, FW, FH)
      const wipe = g.createLinearGradient((edge - 0.22) * FW, 0, edge * FW, 0)
      wipe.addColorStop(0, 'rgba(255,255,255,1)')
      wipe.addColorStop(1, 'rgba(255,255,255,0)')
      g.fillStyle = wipe
      g.fillRect(0, 0, FW, FH)
      blend(ctx, prev, cur, small)
      const live = Math.sin(Math.PI * clamp01(p))
      for (let i = 0; i < 260; i++) {
        const lead = (cell(seed, i, 111) - 0.6) * 0.75 // most of them ride just behind the front
        const x = (edge + lead) * W
        const y = ((cell(seed, i, 112) + p * (0.25 + cell(seed, i, 113) * 0.5)) % 1.1) * H - H * 0.05
        const size = (18 + cell(seed, i, 114) * 30) * u
        const spin = p * (6 + cell(seed, i, 115) * 10) + i
        ctx.save()
        ctx.translate(x, y)
        ctx.rotate(spin)
        ctx.scale(1, 0.35 + 0.65 * Math.abs(Math.cos(spin * 1.3)))
        ctx.globalAlpha = clamp01(live * 1.4) * (0.75 + 0.25 * cell(seed, i, 116))
        ctx.fillStyle = cell(seed, i, 117) < 0.35 ? '#ffffff' : cell(seed, i, 118) < 0.5 ? '#f7b7c9' : '#f39bb6'
        ctx.beginPath()
        ctx.moveTo(0, -size)
        ctx.bezierCurveTo(size * 0.95, -size * 0.6, size * 0.75, size * 0.7, 0, size)
        ctx.bezierCurveTo(-size * 0.75, size * 0.7, -size * 0.95, -size * 0.6, 0, -size)
        ctx.fill()
        ctx.restore()
      }
      return true
    }
    default:
      return false
  }
}
