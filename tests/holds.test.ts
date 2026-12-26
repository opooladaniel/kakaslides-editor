import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import ffmpegPath from 'ffmpeg-static'
import { KEY_EVERY, planHolds, splitHold } from '../src/shared/holds'
import { StillInserter, frameTimes, escapeNal, unescapeNal } from '../src/main/stillPictures'

const ffmpeg = ffmpegPath as unknown as string
const W = 320
const H = 184 // not a multiple of 16: the stream is cropped, as 1080p is
const BYTES = (W * H * 3) / 2

/** A different picture for every number: a gradient with a square that moves */
function picture(n: number): Buffer {
  const b = Buffer.alloc(BYTES, 128)
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const inside = x >= (n * 7) % 260 && x < ((n * 7) % 260) + 50 && y > 40 && y < 90
      b[y * W + x] = inside ? 210 : 30 + ((x + y + n * 5) % 150)
    }
  return b
}

/** Encodes runs of [picture, frames], cutting x264's stream into pieces of `cut` bytes on the way */
function encode(runs: [number, number][], cut: number, preset = 'fast'): { frames: Buffer[]; packets: number[][]; stream: Buffer } {
  const stills = new StillInserter()
  const real: Buffer[] = []
  for (const [n, frames] of runs)
    for (const p of splitHold(frames))
      for (let i = 0; i < p.real; i++) {
        real.push(picture(n))
        stills.expect(i === p.real - 1 ? p.still : 0)
      }
  const plan = planHolds(runs.map((r) => r[1]))
  assert.equal(plan.real, real.length)
  const raw = ['-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-s', `${W}x${H}`]
  const x264 = spawnSync(
    ffmpeg,
    ['-v', 'error', ...raw, '-framerate', '30', '-i', 'pipe:0', '-c:v', 'libx264', '-preset', preset, '-crf', '16', '-x264-params', 'bframes=0:ref=1:slices=1', '-force_key_frames', plan.keys.map((k) => Math.max(0, (k - 0.5) / 30).toFixed(3)).join(','), '-f', 'h264', 'pipe:1'],
    { input: Buffer.concat(real), maxBuffer: 1e9 }
  )
  assert.equal(x264.status, 0, String(x264.stderr))
  const out: Uint8Array[] = []
  for (let at = 0; at < x264.stdout.length; at += cut) out.push(...stills.push(x264.stdout.subarray(at, at + cut)))
  out.push(...stills.end())
  assert.equal(stills.pictures, runs.reduce((n, r) => n + r[1], 0))
  const stream = Buffer.concat(out)
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaka-holds-'))
  try {
    const mp4 = path.join(dir, 'v.mp4')
    const mux = spawnSync(ffmpeg, ['-v', 'error', '-f', 'h264', '-framerate', '30', '-i', 'pipe:0', '-c', 'copy', ...frameTimes(30), mp4], { input: stream })
    assert.equal(mux.status, 0, String(mux.stderr))
    const dec = spawnSync(ffmpeg, ['-v', 'warning', '-err_detect', 'explode', '-i', mp4, '-fps_mode', 'passthrough', ...raw, 'pipe:1'], { maxBuffer: 1e9 })
    assert.equal(String(dec.stderr), '', 'the decoder has nothing to complain about')
    const crc = spawnSync(ffmpeg, ['-v', 'error', '-i', mp4, '-c', 'copy', '-f', 'framecrc', '-'], { encoding: 'utf8' }).stdout
    const packets = crc.split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split(',').map((x) => Number(x.trim())))
    return { frames: Array.from({ length: dec.stdout.length / BYTES }, (_, i) => dec.stdout.subarray(i * BYTES, (i + 1) * BYTES)), packets, stream }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

function psnr(a: Buffer, b: Buffer): number {
  let sum = 0
  for (let i = 0; i < W * H; i++) sum += (a[i] - b[i]) ** 2
  return sum ? 10 * Math.log10((255 * 255 * W * H) / sum) : 99
}

const moving = (from: number, to: number): [number, number][] => Array.from({ length: to - from }, (_, i) => [from + i, 1])

test('every frame of holds, words and moving stretches comes out right, evenly timed', () => {
  const runs: [number, number][] = [[0, 40], ...moving(1, 2), [2, 31], ...moving(10, 45), [50, 9], [51, 12], [52, 3], [53, 2], [0, 40], ...moving(60, 62), [63, 700], ...moving(70, 75)]
  for (const [cut, preset] of [[1000, 'fast'], [7, 'veryfast'], [1 << 20, 'medium']] as const) {
    const { frames, packets } = encode(runs, cut, preset)
    const shown = runs.flatMap(([n, count]) => Array<number>(count).fill(n))
    assert.equal(frames.length, shown.length, 'every frame is there')
    shown.forEach((n, i) => assert.ok(psnr(frames[i], picture(n)) > 36, `frame ${i} shows picture ${n}`))
    // The last frames of a long hold are exactly alike
    const at = shown.indexOf(63)
    assert.ok(frames[at + 200].equals(frames[at + 100]))
    const step = packets[1][2] - packets[0][2]
    assert.ok(packets.every((p, i) => p[1] === i * step && p[2] === i * step), 'shown in the order they are stored, at a constant rate')
  }
})

test('key frames are close enough together to seek to', () => {
  const runs: [number, number][] = [[1, 1000], ...moving(2, 30), [40, 251]]
  const { stream } = encode(runs, 5000)
  // Unit types in order: 5 is a key picture, 1 any other
  const kinds: number[] = []
  for (let i = 0; i + 3 < stream.length; i++) if (stream[i] === 0 && stream[i + 1] === 0 && stream[i + 2] === 1 && [1, 5].includes(stream[i + 3] & 31)) kinds.push(stream[i + 3] & 31)
  const keys = kinds.map((k, i) => (k === 5 ? i : -1)).filter((i) => i >= 0)
  assert.equal(kinds.length, 1000 + 28 + 251)
  assert.ok([...keys, kinds.length].every((k, i) => !i || k - keys[i - 1] <= KEY_EVERY), String(keys))
})

test('holds are split without losing frames', () => {
  for (const n of [1, 2, 3, 15, 16, 17, 249, 250, 251, 5000]) {
    const parts = splitHold(n)
    assert.equal(parts.reduce((s, p) => s + p.real + p.still, 0), n)
    assert.ok(parts.every((p) => p.real >= 1 && p.real + p.still <= KEY_EVERY))
  }
  assert.ok(planHolds(Array(3000).fill(1)).real === 3000)
  assert.ok(planHolds(Array(100).fill(150)).real <= 1600)
})

test('refuses a stream it was not made for', () => {
  const clip = (args: string[]): Buffer => spawnSync(ffmpeg, ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=320x180:d=1', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', ...args, '-f', 'h264', 'pipe:1']).stdout
  for (const params of ['bframes=3', 'bframes=0:ref=3', 'bframes=0:ref=1:slices=4', 'bframes=0:ref=1:cabac=0']) {
    const s = new StillInserter()
    for (let i = 0; i < 25; i++) s.expect(3)
    assert.throws(() => (s.push(clip(['-x264-params', params])), s.end()), /Unexpected H\.264 stream/, params)
  }
  const short = new StillInserter()
  for (let i = 0; i < 26; i++) short.expect(0)
  assert.throws(() => (short.push(clip(['-x264-params', 'bframes=0:ref=1:slices=1'])), short.end()), /frames are missing/)
})

test('emulation prevention goes both ways', () => {
  const raw = Uint8Array.from([0, 0, 0, 5, 0, 0, 1, 0, 0, 3, 9, 0, 0])
  const nal = escapeNal(raw)
  assert.deepEqual([...nal.subarray(0, 5)], [0, 0, 3, 0, 5])
  assert.deepEqual([...unescapeNal(nal)], [...raw])
})
