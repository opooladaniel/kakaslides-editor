/*
 * How a picture that stays on screen is encoded: a few real frames, so the encoder can make it look
 * as good as it would over the whole stretch, and "same as before" pictures for the rest.
 */

/**
 * Real frames at the start of a hold: one in eight, 2 to 16. With HOLD_CRF this looks the same as
 * encoding every frame or better (measured on cards, photos and word-by-word captions).
 */
const realFrames = (n: number): number => Math.min(n, 16, Math.max(2, Math.ceil(n / 8)))
/** Added to the quality setting (lower is better): x264 spends less on a picture it sees for a shorter time */
export const HOLD_CRF = -2
/** Players look for a key frame when seeking: one at least this often */
export const KEY_EVERY = 250

export interface HoldPart {
  /** Frames that go through the encoder */
  real: number
  /** "Same as before" pictures after them */
  still: number
}

/** Splits `frames` identical frames */
export function splitHold(frames: number): HoldPart[] {
  const parts = Math.max(1, Math.ceil(frames / KEY_EVERY))
  return Array.from({ length: parts }, (_, i) => {
    const n = Math.floor(((i + 1) * frames) / parts) - Math.floor((i * frames) / parts)
    const real = realFrames(n)
    return { real, still: n - real }
  })
}

/** Frames that go through the encoder for these runs of identical frames, and which of them must be key frames */
export function planHolds(runs: number[]): { real: number; keys: number[] } {
  let real = 0
  let sinceKey = Infinity
  const keys: number[] = []
  for (const run of runs)
    for (const p of splitHold(run)) {
      if (sinceKey + p.real + p.still > KEY_EVERY) {
        keys.push(real)
        sinceKey = 0
      }
      real += p.real
      sinceKey += p.real + p.still
    }
  return { real, keys }
}
