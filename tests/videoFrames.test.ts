import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import ffmpegPath from 'ffmpeg-static'
import { SLACK_SEC, frameArgs, parseClip } from '../src/main/videoFrames'

const ffmpeg = ffmpegPath as unknown as string
const W = 64
const H = 32

/** A clip whose frame n has brightness 20 + 3n (so a frame says which one it is) */
function makeClip(dir: string, name: string, rate: string, frames: number, args: string[]): string {
  const raw = Buffer.concat(Array.from({ length: frames }, (_, n) => Buffer.concat([Buffer.alloc(W * H, 20 + 3 * n), Buffer.alloc((W * H) / 2, 128)])))
  const file = path.join(dir, name)
  const r = spawnSync(ffmpeg, ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-s', `${W}x${H}`, '-framerate', rate, '-i', 'pipe:0', ...args, file], { input: raw })
  assert.equal(r.status, 0, String(r.stderr))
  return file
}

/** Which source frames come out when a clip is read from startSec */
function framesRead(file: string, startSec: number, fps: number): number[] {
  const r = spawnSync(ffmpeg, frameArgs(file, startSec, fps), { maxBuffer: 1e9 })
  const size = (W * H * 3) / 2
  return Array.from({ length: r.stdout.length / size }, (_, i) => Math.round((r.stdout[i * size + 5 * W + 20] - 20) / 3))
}

test('reads the frame that is on screen at each moment, from any start and at any rate', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaka-clip-'))
  const x264 = ['-c:v', 'libx264', '-qp', '4', '-pix_fmt', 'yuv420p', '-g', '250']
  try {
    for (const [name, rate, num, args] of [
      ['a.mp4', '30', 30, x264],
      ['b.mp4', '24', 24, x264],
      ['c.mp4', '60', 60, x264],
      ['d.mp4', '30000/1001', 30000 / 1001, x264],
      ['e.webm', '30', 30, ['-c:v', 'libvpx-vp9', '-lossless', '1', '-deadline', 'realtime']] // times in whole milliseconds
    ] as const) {
      const file = makeClip(dir, name, rate, 75, [...args])
      for (const start of [0, 0.5, 1 / 30, 1.1, 1.2345]) {
        const got = framesRead(file, start, 30)
        const want = got.map((_, k) => Math.min(74, Math.floor((start + k / 30 + SLACK_SEC) * num + 1e-6)))
        assert.deepEqual(got, want, `${name} from ${start}`)
        assert.ok(got.length >= Math.floor((75 / num - start) * 30) - 1, `${name} from ${start}: nothing missing at the end`)
      }
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

const describe = (video: string, extra = '', start = '0.000000'): string =>
  `Input #0, mov,mp4, from 'x':\n  Duration: 00:00:20.00, start: ${start}, bitrate: 5355 kb/s\n  Stream #0:0[0x1](und): Video: ${video}\n${extra}  Stream #0:1[0x2](und): Audio: aac (LC), 48000 Hz, stereo\nStream mapping:\n  Stream #0:0 -> #0:0\nOutput #0, rawvideo, to 'pipe:1':\n  Stream #0:0: Video: rawvideo, yuv420p, 9x9\n`
const plain = 'h264 (High) (avc1 / 0x31637661), yuv420p(tv, bt709, progressive), 1920x1080 [SAR 1:1 DAR 16:9], 5352 kb/s, 30 fps, 30 tbr, 15360 tbn (default)'

test('takes plain clips', () => {
  assert.deepEqual(parseClip(describe(plain)), { width: 1920, height: 1080, matrix: 'bt709' })
  assert.deepEqual(parseClip(describe('h264 (High), yuv420p(progressive), 640x480, 783 kb/s, 25 fps')), { width: 640, height: 480, matrix: null })
  assert.deepEqual(parseClip(describe('vp9 (Profile 0), yuv420p(tv, progressive), 1280x720, SAR 1:1 DAR 16:9, 30 fps, 30 tbr, 1k tbn')), { width: 1280, height: 720, matrix: null })
  assert.deepEqual(parseClip(describe('h264, yuv420p(tv, smpte170m/bt709/bt709), 720x576 [SAR 1:1 DAR 5:4], 25 fps')), { width: 720, height: 576, matrix: 'smpte170m' })
  const turned = '      Side data:\n        displaymatrix: rotation of -90.00 degrees\n'
  assert.deepEqual(parseClip(describe(plain, turned)), { width: 1080, height: 1920, matrix: 'bt709' })
})

test('leaves everything unusual to the browser', () => {
  for (const [why, text] of [
    ['10 bits', describe(plain.replace('yuv420p', 'yuv420p10le'))],
    ['full range', describe(plain.replace('yuv420p(tv', 'yuvj420p(pc'))],
    ['HDR', describe(plain.replace('bt709', 'bt2020nc/bt2020/smpte2084'))],
    ['4:4:4', describe(plain.replace('yuv420p', 'yuv444p'))],
    ['wide pixels', describe(plain.replace('SAR 1:1', 'SAR 4:3'))],
    ['interlaced', describe(plain.replace('progressive', 'top first'))],
    ['transparent', describe('vp9 (Profile 0), yuv420p(tv), 640x480, 30 fps', '      alpha_mode      : 1\n')],
    ['starts late', describe(plain, '', '0.080000')],
    ['picture starts late', describe(plain.replace('(default)', '(default), start 0.066667'))],
    ['tilted', describe(plain, '        displaymatrix: rotation of 12.00 degrees\n')],
    ['two pictures', describe(plain, `  Stream #0:2: Video: ${plain}\n`)],
    ['no picture', describe(plain).replace('Video: h264', 'Data: h264')],
    ['nonsense', 'x: Invalid data found when processing input']
  ] as const)
    assert.equal(parseClip(text), null, why)
})
