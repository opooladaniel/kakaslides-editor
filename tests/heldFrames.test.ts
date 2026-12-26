import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import ffmpegPath from 'ffmpeg-static'
import { HeldEncoder } from '../src/main/heldEncoder'
import { escapeNal, unescapeNal } from '../src/main/h264Still'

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

const codec = (crf: number, fps: number): string[] => ['-c:v', 'libx264', '-preset', 'fast', '-crf', String(crf), '-x264-params', 'stitchable=1', '-r', String(fps)]

type Step = { hold: number; frames: number; key?: string } | { from: number; to: number }

async function encode(steps: Step[], fps = 30): Promise<{ shown: number[]; frames: Buffer[]; packets: number[][] }> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaka-held-'))
  try {
    let errors = ''
    const enc = new HeldEncoder({
      ffmpeg, dir, width: W, height: H, fps,
      input: ['-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-s', `${W}x${H}`, '-framerate', String(fps)],
      moving: codec(18, fps), still: codec(8, fps), onStderr: (t) => (errors += t)
    })
    const shown: number[] = []
    for (const s of steps) {
      if ('hold' in s) {
        await enc.held(picture(s.hold), s.frames, s.key)
        for (let i = 0; i < s.frames; i++) shown.push(s.hold)
      } else
        for (let i = s.from; i < s.to; i++) {
          await enc.moving(picture(i))
          shown.push(i)
        }
    }
    const file = path.join(dir, 'v.mp4')
    await enc.finish(file)
    assert.equal(errors, '')
    const raw = path.join(dir, 'v.yuv')
    const dec = spawnSync(ffmpeg, ['-v', 'warning', '-err_detect', 'explode', '-i', file, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', raw], { encoding: 'utf8' })
    assert.equal(dec.stderr, '', 'the decoder has nothing to complain about')
    const all = fs.readFileSync(raw)
    const frames = Array.from({ length: all.length / BYTES }, (_, i) => all.subarray(i * BYTES, (i + 1) * BYTES))
    const crc = spawnSync(ffmpeg, ['-v', 'error', '-i', file, '-c', 'copy', '-f', 'framecrc', '-'], { encoding: 'utf8' }).stdout
    const packets = crc.split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split(',').map((x) => Number(x.trim())))
    return { shown, frames, packets }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
}

function psnr(a: Buffer, b: Buffer): number {
  let sum = 0
  for (let i = 0; i < W * H; i++) sum += (a[i] - b[i]) ** 2
  return sum ? 10 * Math.log10((255 * 255 * W * H) / sum) : 99
}

function verify({ shown, frames, packets }: Awaited<ReturnType<typeof encode>>): void {
  assert.equal(frames.length, shown.length, 'every frame is there')
  shown.forEach((n, i) => {
    assert.ok(psnr(frames[i], picture(n)) > 36, `frame ${i} shows picture ${n}`)
    if (i && shown[i - 1] === n) assert.ok(frames[i].equals(frames[i - 1]), `held frame ${i} is exactly the one before`)
  })
  const times = packets.map((p) => p[2]).sort((a, b) => a - b)
  assert.equal(times[0], 0)
  assert.ok(times.every((t, i) => !i || t - times[i - 1] === times[1] - times[0]), 'the frame rate is constant')
  assert.ok(packets.every((p, i) => !i || p[1] > packets[i - 1][1]), 'decode times only go up')
}

test('held, moving and very short stretches come out frame for frame', async () => {
  verify(
    await encode([
      { hold: 0, frames: 40, key: 'a' },
      { from: 1, to: 2 }, // one frame on its own: two key frames in a row
      { hold: 2, frames: 31 },
      { from: 10, to: 45 },
      { hold: 50, frames: 30 },
      { hold: 0, frames: 40, key: 'a' }, // a card that comes back
      { hold: 0, frames: 40, key: 'a' },
      { from: 60, to: 62 },
      { hold: 63, frames: 30 },
      { from: 70, to: 90 }
    ])
  )
})

test('a long hold has key frames to seek to, at other frame rates too', async () => {
  const res = await encode([{ hold: 4, frames: 251 }, { hold: 5, frames: 700 }], 24)
  verify(res)
  const keys = res.packets.map((p, i) => (p[4] > 1000 ? i : -1)).filter((i) => i >= 0)
  assert.ok(keys.length >= 5)
  assert.ok(keys.every((k, i) => !i || k - keys[i - 1] <= 250))
})

test('stopping half-way ends the encoders', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaka-held-'))
  const enc = new HeldEncoder({
    ffmpeg, dir, width: W, height: H, fps: 30,
    input: ['-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-s', `${W}x${H}`, '-framerate', '30'],
    moving: codec(18, 30), still: codec(8, 30), onStderr: () => {}
  })
  await enc.held(picture(1), 60)
  for (let i = 0; i < 10; i++) await enc.moving(picture(i))
  await enc.kill()
  await assert.rejects(enc.finish(path.join(dir, 'v.mp4')))
  fs.rmSync(dir, { recursive: true, force: true }) // would fail on Windows while a process still has a file open
})

test('emulation prevention goes both ways', () => {
  const raw = Uint8Array.from([0, 0, 0, 5, 0, 0, 1, 0, 0, 3, 9, 0, 0])
  const nal = escapeNal(raw)
  assert.deepEqual([...nal.subarray(0, 5)], [0, 0, 3, 0, 5])
  assert.deepEqual([...unescapeNal(nal)], [...raw])
})
