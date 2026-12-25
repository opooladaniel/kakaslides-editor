import { test } from 'node:test'
import assert from 'node:assert/strict'
import { encodeWavChunks } from '../src/renderer/src/utils/sfxEngine'
import { normalizeSlides } from '../src/renderer/src/types/slide'

test('chunked WAV encoding is byte-identical to one-shot and has a valid header', () => {
  const n = 10007
  const l = new Float32Array(n).map((_, i) => Math.sin(i / 10))
  const r = new Float32Array(n).map((_, i) => Math.cos(i / 7) * 1.5) // includes clipping
  const join = (parts: Uint8Array[]) => {
    const out = new Uint8Array(parts.reduce((a, p) => a + p.byteLength, 0))
    let o = 0
    for (const p of parts) {
      out.set(p, o)
      o += p.byteLength
    }
    return out
  }
  const small = join([...encodeWavChunks([l, r], 48000, 1000)])
  const big = join([...encodeWavChunks([l, r], 48000, Number.MAX_SAFE_INTEGER)])
  assert.deepEqual(small, big)
  assert.equal(small.byteLength, 44 + n * 4)
  const v = new DataView(small.buffer)
  assert.equal(String.fromCharCode(...small.slice(0, 4)), 'RIFF')
  assert.equal(v.getUint32(4, true), 36 + n * 4)
  assert.equal(v.getUint16(22, true), 2)
  assert.equal(v.getUint32(24, true), 48000)
  assert.equal(v.getUint32(40, true), n * 4)
  // clipped samples saturate instead of wrapping
  const maxR = Math.max(...Array.from({ length: n }, (_, i) => v.getInt16(44 + i * 4 + 2, true)))
  assert.equal(maxR, 0x7fff)
})

test('project files cannot point media at remote web hosts', () => {
  const [s] = normalizeSlides([
    { preset: 'scene', durationFrames: 10, text: 'x', bgImageSrc: 'https://tracker.example/pixel.png', overlaySrc: 'HTTP://x/y.png' }
  ])
  assert.equal(s.bgImageSrc, undefined)
  assert.equal(s.overlaySrc, undefined)
  const [t] = normalizeSlides([{ preset: 'scene', durationFrames: 10, text: 'x', bgImageSrc: 'media://local?path=%2Fa.png' }])
  assert.equal(t.bgImageSrc, 'media://local?path=%2Fa.png')
})
