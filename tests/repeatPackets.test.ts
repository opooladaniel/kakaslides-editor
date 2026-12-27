import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { Readable } from 'node:stream'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import ffmpegPath from 'ffmpeg-static'
import { FrameRepeater, ProResFrames, movArgs } from '../src/main/repeatPackets'

const ffmpeg = ffmpegPath as unknown as string
const W = 320
const H = 180
const run = (args: string[], input?: Buffer): Buffer => {
  const r = spawnSync(ffmpeg, ['-v', 'error', '-y', ...args], { input, maxBuffer: 1e9 })
  assert.equal(r.status, 0, String(r.stderr))
  return r.stdout
}
const prores = (fps: number): string[] =>
  `-f rawvideo -pix_fmt rgba -s ${W}x${H} -framerate ${fps} -i pipe:0 -map 0:v:0 -vf scale=out_color_matrix=bt709:out_range=tv,format=yuva444p10le -c:v prores_ks -profile:v 4 -pix_fmt yuva444p10le -alpha_bits 16 -vendor apl0 -bsf:v prores_metadata=color_primaries=bt709:color_trc=bt709:colorspace=bt709 -r ${fps} -colorspace bt709 -color_primaries bt709 -color_trc bt709 -color_range tv`.split(' ')

/** The sample description of a .mov (what kind of video it says it is), without the encoder's name */
function description(file: string): string {
  const b = Buffer.from(fs.readFileSync(file))
  const at = b.indexOf('stsd')
  b.fill(0, at + 4 + 8 + 8 + 42, at + 4 + 8 + 8 + 42 + 32)
  return b.subarray(at, at + 4 + b.readUInt32BE(at - 4) - 8).toString('hex')
}

test('repeating encoded frames writes the same .mov as encoding every frame', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaka-prores-'))
  try {
    // See-through pictures, held for a while or for one frame
    const pictures = run(['-f', 'lavfi', '-i', `testsrc2=s=${W}x${H},format=rgba,colorchannelmixer=aa=0.6`, '-frames:v', '6', '-f', 'rawvideo', 'pipe:1'])
    const pic = (i: number): Buffer => pictures.subarray(i * W * H * 4, (i + 1) * W * H * 4)
    const held = [40, 1, 1, 25, 3, 30]
    for (const fps of [30, 24]) {
      const old = path.join(dir, 'old.mov')
      const now = path.join(dir, 'new.mov')
      run([...prores(fps), old], Buffer.concat(held.flatMap((n, i) => Array<Buffer>(n).fill(pic(i)))))
      const encoded = run([...prores(fps), '-f', 'rawvideo', 'pipe:1'], Buffer.concat(held.map((_, i) => pic(i))))
      const frames = new FrameRepeater(W, H, fps)
      held.forEach((n) => frames.expect(n))
      const mux = spawn(ffmpeg, ['-v', 'error', '-y', ...movArgs(fps, now, true)], { stdio: ['pipe', 'ignore', 'inherit'] })
      const done = new Promise((r) => mux.on('close', r))
      const pieces: Buffer[] = []
      for (let i = 0; i < encoded.length; i += 7777) pieces.push(encoded.subarray(i, i + 7777))
      await frames.run(Readable.from(pieces), mux.stdin!)
      assert.equal(await done, 0)
      assert.equal(frames.written, 100)
      const packets = (f: string): string => run(['-i', f, '-c', 'copy', '-f', 'framecrc', 'pipe:1']).toString()
      assert.equal(packets(now), packets(old), 'the same bytes at the same times')
      assert.equal(description(now), description(old), 'described the same way, transparency included')
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('says so when the encoder output is not what it should be', () => {
  assert.throws(() => new ProResFrames().push(Buffer.from('this is not ProRes at all')), /Not a ProRes frame/)
  const f = new ProResFrames()
  const head = Buffer.alloc(20)
  head.writeUInt32BE(100)
  head.write('icpf', 4)
  assert.deepEqual(f.push(head), [])
  assert.throws(() => f.end(), /cut short/)
})
