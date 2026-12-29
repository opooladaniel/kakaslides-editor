/*
 * What every motion graphic is drawn with: seeded random numbers, easing, colour mixing, the soft
 * glow sprite, and the context a drawer is handed. Shared by motionFx.ts and motionCultivation.ts.
 */
import { OverlayLayer } from '../types/layer'

/* ---------- small helpers ---------- */

/** Deterministic random number in [0, 1) for (seed, i, k) */
export function rnd(seed: number, i: number, k = 0): number {
  let h = (seed * 374761393 + i * 668265263 + k * 2147483647) | 0
  h = Math.imul(h ^ (h >>> 13), 1274126177)
  h ^= h >>> 16
  return ((h >>> 0) % 1_000_000) / 1_000_000
}
export const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v)
export const easeOut = (u: number): number => 1 - Math.pow(1 - clamp01(u), 3)
export const easeInOut = (u: number): number => {
  const x = clamp01(u)
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2
}
export const lerp = (a: number, b: number, k: number): number => a + (b - a) * k

export function rgb(hex: string | undefined, fallback = '#FFFFFF'): [number, number, number] {
  const h = (hex && /^#[0-9a-f]{6}$/i.test(hex) ? hex : fallback).slice(1)
  return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]
}
export const rgba = (c: [number, number, number], a: number): string => `rgba(${c[0]},${c[1]},${c[2]},${clamp01(a).toFixed(3)})`
export const mix = (a: [number, number, number], b: [number, number, number], k: number): [number, number, number] => [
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
export function glow(ctx: CanvasRenderingContext2D, c: [number, number, number], x: number, y: number, r: number, alpha: number, hard = 0.25): void {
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
  W: number
  H: number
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

export type Drawer = (m: MotionContext, base: number) => void
