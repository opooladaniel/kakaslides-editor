/*
 * ProRes keeps every frame on its own, so a picture that stands still gives the same bytes each time
 * it is encoded. It is encoded once here, and its bytes are repeated for as long as it is held.
 *
 * FFmpeg encodes the pictures that differ and writes the encoded frames one after another. They are
 * handed, repeated, to a second FFmpeg that writes the .mov. In between they travel as Matroska, a
 * simple container that can be piped; nothing of it is left in the finished file.
 */

import type { Readable, Writable } from 'stream'

/** Cuts the encoder's output into frames: each starts with its own length, then "icpf" */
export class ProResFrames {
  private parts: Buffer[] = []
  private have = 0

  push(chunk: Buffer): Buffer[] {
    this.parts.push(chunk)
    this.have += chunk.length
    const out: Buffer[] = []
    for (;;) {
      if (this.have < 8) break
      if (this.parts[0].length < 8) this.parts = [Buffer.concat(this.parts)]
      const size = this.parts[0].readUInt32BE(0)
      if (size < 8 || this.parts[0].toString('latin1', 4, 8) !== 'icpf') throw new Error('Not a ProRes frame.')
      if (this.have < size) break
      const all = this.parts.length > 1 ? Buffer.concat(this.parts) : this.parts[0]
      out.push(all.subarray(0, size))
      this.parts = all.length > size ? [all.subarray(size)] : []
      this.have = all.length - size
    }
    return out
  }

  /** The encoder is done: nothing may be left over */
  end(): void {
    if (this.have) throw new Error('The last ProRes frame is cut short.')
  }
}

const bytes = (...n: number[]): Buffer => Buffer.from(n)
function uint(v: number): Buffer {
  const b = Buffer.alloc(8)
  b.writeBigUInt64BE(BigInt(v))
  let i = 0
  while (i < 7 && b[i] === 0) i++
  return b.subarray(i)
}
/** A Matroska element: id, length (always written in 8 bytes), content */
function element(id: number[], ...content: Buffer[]): Buffer {
  const body = Buffer.concat(content)
  const len = Buffer.alloc(8)
  len.writeBigUInt64BE(BigInt(body.length))
  len[0] = 0x01
  return Buffer.concat([bytes(...id), len, body])
}
const UNKNOWN_LENGTH = bytes(0x01, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff)

/** ProRes 4444 at 32 bits a pixel: the 32 is how a .mov says that it has transparency */
function bitmapInfo(width: number, height: number): Buffer {
  const b = Buffer.alloc(40)
  b.writeUInt32LE(40, 0)
  b.writeInt32LE(width, 4)
  b.writeInt32LE(height, 8)
  b.writeUInt16LE(1, 12)
  b.writeUInt16LE(32, 14)
  b.write('ap4h', 16, 'latin1')
  return b
}

/** The start of a Matroska stream with one ProRes 4444 track */
export function streamHead(width: number, height: number): Buffer {
  return Buffer.concat([
    element([0x1a, 0x45, 0xdf, 0xa3], element([0x42, 0x82], Buffer.from('matroska')), element([0x42, 0x87], uint(4)), element([0x42, 0x85], uint(2))),
    bytes(0x18, 0x53, 0x80, 0x67), UNKNOWN_LENGTH, // Segment
    element([0x15, 0x49, 0xa9, 0x66], element([0x2a, 0xd7, 0xb1], uint(1_000_000))), // times in milliseconds
    element(
      [0x16, 0x54, 0xae, 0x6b],
      element(
        [0xae],
        element([0xd7], uint(1)), element([0x73, 0xc5], uint(1)), element([0x83], uint(1)),
        element([0x22, 0xb5, 0x9c], Buffer.from('und')),
        element([0x86], Buffer.from('V_MS/VFW/FOURCC')), element([0x63, 0xa2], bitmapInfo(width, height)),
        // Progressive, and no word about the shape of the pixels: as FFmpeg writes a .mov it encodes itself
        element([0xe0], element([0xb0], uint(width)), element([0xba], uint(height)), element([0x9a], uint(2)), element([0x54, 0xb2], uint(4)))
      )
    )
  ])
}

/** What goes before frame `n`'s bytes (each frame is a cluster of its own) */
export function frameHead(n: number, fps: number, size: number): Buffer {
  const time = element([0xe7], uint(Math.round((n * 1000) / fps)))
  const blockLen = Buffer.alloc(8)
  blockLen.writeBigUInt64BE(BigInt(size + 4))
  blockLen[0] = 0x01
  const block = Buffer.concat([bytes(0xa3), blockLen, bytes(0x81, 0, 0, 0x80)]) // track 1, at the cluster's time, key frame
  const len = Buffer.alloc(8)
  len.writeBigUInt64BE(BigInt(time.length + block.length + size))
  len[0] = 0x01
  return Buffer.concat([bytes(0x1f, 0x43, 0xb6, 0x75), len, time, block])
}

/** FFmpeg arguments that write the piped frames to a .mov, frame n at exactly n/fps */
export function movArgs(fps: number, out: string, faststart: boolean): string[] {
  return [
    '-f', 'matroska', '-i', 'pipe:0', '-map', '0:v:0', '-c', 'copy',
    '-bsf:v', `setts=ts=N*512:duration=512:time_base=1/${fps * 512}`, '-video_track_timescale', String(fps * 512),
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    '-metadata:s:v:0', 'encoder=Lavc prores_ks',
    ...(faststart ? ['-movflags', '+faststart'] : []),
    out
  ]
}

/** Passes the encoder's frames on, each as often as it was asked for */
export class FrameRepeater {
  /** Frames passed on so far */
  written = 0
  private readonly times: number[] = []

  constructor(
    private readonly width: number,
    private readonly height: number,
    private readonly fps: number
  ) {}

  /** Said before a picture goes to the encoder: how many frames it is shown for */
  expect(frames: number): void {
    this.times.push(frames)
  }

  async run(encoder: Readable, mux: Writable): Promise<void> {
    let broken: Error | null = null
    let wake: (() => void) | null = null
    const stop = (err: Error): void => {
      broken ??= err
      wake?.()
    }
    mux.on('error', stop)
    mux.on('close', () => stop(new Error('Writing the .mov stopped early.')))
    mux.on('drain', () => wake?.())
    const write = async (b: Buffer): Promise<void> => {
      if (broken) throw broken
      if (!mux.write(b)) await new Promise<void>((r) => (wake = r))
      wake = null
      if (broken) throw broken
    }
    const cut = new ProResFrames()
    await write(streamHead(this.width, this.height))
    for await (const chunk of encoder)
      for (const frame of cut.push(chunk as Buffer)) {
        const times = this.times.shift()
        if (times === undefined) throw new Error('More ProRes frames than pictures.')
        for (let i = 0; i < times; i++) {
          await write(frameHead(this.written++, this.fps, frame.length))
          await write(frame)
        }
      }
    cut.end()
    if (this.times.length) throw new Error('ProRes frames are missing.')
    mux.end()
  }
}
