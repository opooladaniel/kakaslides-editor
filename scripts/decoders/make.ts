/*
 * Makes a video the way exports of held pictures do (src/main/stillPictures.ts), and the list of what
 * every frame must look like, for checking it with other decoders than FFmpeg's.
 *
 *   npx tsx scripts/decoders/make.ts <folder>    → held.mp4, expected.txt (one luma checksum per frame)
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import ffmpegPath from 'ffmpeg-static'
import { planHolds, splitHold } from '../../src/shared/holds'
import { StillInserter, frameTimes } from '../../src/main/stillPictures'

const ffmpeg = ffmpegPath as unknown as string
const dir = process.argv[2]
const W = 1920
const H = 1080
fs.mkdirSync(dir, { recursive: true })
const run = (args: string[], input?: Buffer): Buffer => {
  const r = spawnSync(ffmpeg, ['-v', 'error', ...args], { input, maxBuffer: 2 ** 31 - 1 })
  if (r.status !== 0) throw new Error(String(r.stderr))
  return r.stdout
}

// Frames that move, words of about a third of a second, short and long holds, and a single frame
const pictures = 40
const raw = run(['-f', 'lavfi', '-i', `testsrc2=s=${W}x${H}:r=30`, '-frames:v', String(pictures), '-pix_fmt', 'yuv420p', '-f', 'rawvideo', 'pipe:1'])
const size = (W * H * 3) / 2
const lengths = Array.from({ length: pictures }, (_, i) => (i < 12 ? 1 : i < 30 ? 7 + (i % 6) : [150, 1, 620, 45, 2, 90, 1, 1, 31, 260][i - 30]))
const stills = new StillInserter()
const real: Buffer[] = []
lengths.forEach((n, i) => {
  for (const p of splitHold(n))
    for (let k = 0; k < p.real; k++) {
      real.push(raw.subarray(i * size, (i + 1) * size))
      stills.expect(k === p.real - 1 ? p.still : 0)
    }
})
const keys = planHolds(lengths).keys.map((k) => Math.max(0, (k - 0.5) / 30).toFixed(3)).join(',')
const x264 = run(['-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-s', `${W}x${H}`, '-framerate', '30', '-i', 'pipe:0', '-c:v', 'libx264', '-preset', 'fast', '-crf', '18', '-x264-params', 'bframes=0:ref=1:slices=1', '-force_key_frames', keys, '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-f', 'h264', 'pipe:1'], Buffer.concat(real))
const stream = Buffer.concat([...stills.push(x264), ...stills.end()])
const out = path.join(dir, 'held.mp4')
run(['-y', '-f', 'h264', '-framerate', '30', '-i', 'pipe:0', '-c', 'copy', ...frameTimes(30), '-movflags', '+faststart', out], stream)

/** Adler-32 of the luma, easy to work out in any language */
const sums = run(['-i', out, '-vf', 'extractplanes=y', '-fps_mode', 'passthrough', '-f', 'framecrc', 'pipe:1'])
  .toString()
  .split('\n')
  .filter((l) => l && !l.startsWith('#'))
  .map((l) => l.split(',').pop()!.trim())
fs.writeFileSync(path.join(dir, 'expected.txt'), sums.join('\n') + '\n')
console.log(`${out}: ${sums.length} frames, ${real.length} of them encoded`)
