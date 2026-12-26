/*
 * Adds "same as before" pictures to an H.264 stream.
 *
 * A card held for ten seconds is 300 identical frames. H.264 has a picture for that: a P picture in
 * which every 16×16 block is skipped, a few dozen bytes. x264 writes the stream for the frames that
 * differ (no B pictures, one reference picture), and the pictures in between are added here. Because
 * every picture then simply follows the one before, the only thing to change in x264's own pictures
 * is their running number (frame_num, a fixed-width field near the start).
 *
 * Anything that is not the stream we asked x264 for throws, and the export is done the ordinary way.
 */

const need = (ok: boolean, what: string): void => {
  if (!ok) throw new Error(`Unexpected H.264 stream: ${what}`)
}

/** A unit's payload without the emulation-prevention bytes (00 00 03) */
export function unescapeNal(nal: Uint8Array): Uint8Array {
  const out = new Uint8Array(nal.length)
  let n = 0
  let zeros = 0
  for (let i = 0; i < nal.length; i++) {
    const b = nal[i]
    if (zeros >= 2 && b === 3) {
      zeros = 0
      continue
    }
    out[n++] = b
    zeros = b === 0 ? zeros + 1 : 0
  }
  return out.subarray(0, n)
}

/** ...and with them */
export function escapeNal(raw: Uint8Array): Uint8Array {
  const out = new Uint8Array(Math.ceil(raw.length * 1.5) + 1)
  let n = 0
  let zeros = 0
  for (let i = 0; i < raw.length; i++) {
    const b = raw[i]
    if (zeros >= 2 && b <= 3) {
      out[n++] = 3
      zeros = 0
    }
    out[n++] = b
    zeros = b === 0 ? zeros + 1 : 0
  }
  return out.subarray(0, n)
}

class BitReader {
  pos = 0
  constructor(private readonly d: Uint8Array) {}
  bit(): number {
    need(this.pos >> 3 < this.d.length, 'a header is cut short')
    const b = (this.d[this.pos >> 3] >> (7 - (this.pos & 7))) & 1
    this.pos++
    return b
  }
  u(n: number): number {
    let v = 0
    while (n-- > 0) v = v * 2 + this.bit()
    return v
  }
  ue(): number {
    let z = 0
    while (!this.bit()) need(++z < 32, 'a bad number')
    return 2 ** z - 1 + this.u(z)
  }
  se(): number {
    const k = this.ue()
    return k & 1 ? (k + 1) / 2 : -k / 2
  }
}

class BitWriter {
  private bytes: number[] = []
  private cur = 0
  private n = 0
  bit(b: number): void {
    this.cur = (this.cur << 1) | b
    if (++this.n === 8) {
      this.bytes.push(this.cur)
      this.cur = 0
      this.n = 0
    }
  }
  u(v: number, n: number): void {
    for (let i = n - 1; i >= 0; i--) this.bit(Math.floor(v / 2 ** i) & 1)
  }
  ue(v: number): void {
    const len = Math.floor(Math.log2(v + 1))
    this.u(0, len)
    this.u(v + 1, len + 1)
  }
  se(v: number): void {
    this.ue(v > 0 ? 2 * v - 1 : -2 * v)
  }
  align(fill: 0 | 1): void {
    while (this.n) this.bit(fill)
  }
  done(): Uint8Array {
    this.align(0)
    return Uint8Array.from(this.bytes)
  }
}

interface StreamParams {
  frameNumBits: number
  blocks: number
  ppsId: number
  weightedPred: boolean
  deblockControl: boolean
  initQp: number
}

function readParams(sps: Uint8Array, pps: Uint8Array): StreamParams {
  const s = new BitReader(unescapeNal(sps.subarray(1)))
  const profile = s.u(8)
  s.u(16) // constraint flags, level
  s.ue()
  if (profile >= 100) {
    need(s.ue() === 1, 'chroma format')
    s.ue()
    s.ue()
    s.bit()
    need(!s.bit(), 'scaling matrix')
  }
  const frameNumBits = s.ue() + 4
  need(s.ue() === 2, 'pictures are not in display order')
  need(s.ue() === 1, 'more than one reference picture')
  s.bit()
  const blocks = (s.ue() + 1) * (s.ue() + 1)
  need(s.bit() === 1, 'interlaced')

  const p = new BitReader(unescapeNal(pps.subarray(1)))
  const ppsId = p.ue()
  p.ue()
  need(p.bit() === 1, 'not CABAC')
  need(p.bit() === 0, 'field order')
  need(p.ue() === 0, 'slice groups')
  p.ue()
  p.ue()
  const weightedPred = p.bit() === 1
  p.u(2)
  const initQp = 26 + p.se()
  p.se()
  p.se()
  const deblockControl = p.bit() === 1
  p.bit()
  need(!p.bit(), 'redundant pictures')
  return { frameNumBits, blocks, ppsId, weightedPred, deblockControl, initQp }
}

/** H.264 table 9-44 (rangeTabLPS) from state 42 up: at QP 51 the skip flag starts there and only climbs */
const FIRST_STATE = 42
const RANGE_LPS = [
  [16, 20, 23, 27], [15, 19, 22, 25], [14, 18, 21, 24], [14, 17, 20, 23], [13, 16, 19, 22], [12, 15, 18, 21], [12, 14, 17, 20],
  [11, 14, 16, 19], [11, 13, 15, 18], [10, 12, 15, 17], [10, 12, 14, 16], [9, 11, 13, 15], [9, 11, 12, 14], [8, 10, 12, 14],
  [8, 9, 11, 13], [7, 9, 11, 12], [7, 9, 10, 12], [7, 8, 10, 11], [6, 8, 9, 11], [6, 7, 9, 10], [6, 7, 8, 9]
]

/** Picture data in which every block is skipped (the same for every such picture) */
function skippedBlocks(blocks: number): number[] {
  const bits: number[] = []
  let low = 0
  let range = 510
  let first = true
  let outstanding = 0
  const put = (b: number): void => {
    if (first) first = false
    else bits.push(b)
    for (; outstanding > 0; outstanding--) bits.push(1 - b)
  }
  const renorm = (): void => {
    while (range < 256) {
      if (low < 256) put(0)
      else if (low >= 512) {
        low -= 512
        put(1)
      } else {
        low -= 256
        outstanding++
      }
      range <<= 1
      low <<= 1
    }
  }
  let state = FIRST_STATE
  for (let i = 0; i < blocks; i++) {
    // mb_skip_flag = 1, always the likely symbol
    range -= RANGE_LPS[state - FIRST_STATE][(range >> 6) & 3]
    if (state < 62) state++
    renorm()
    // end_of_slice_flag
    range -= 2
    if (i === blocks - 1) {
      low += range
      range = 2
    }
    renorm()
  }
  put((low >> 9) & 1)
  bits.push((low >> 8) & 1, 1) // the last bit is the stop bit
  return bits
}

function stillPicture(p: StreamParams, data: number[], frameNum: number): Uint8Array {
  const w = new BitWriter()
  w.ue(0) // first block
  w.ue(5) // P, like every slice of this picture
  w.ue(p.ppsId)
  w.u(frameNum, p.frameNumBits)
  w.bit(0) // as many reference pictures as usual
  w.bit(0) // in their usual order
  if (p.weightedPred) {
    w.ue(0)
    w.ue(0)
    w.bit(0)
    w.bit(0)
  }
  w.bit(0) // usual reference marking
  w.ue(0) // cabac_init_idc
  w.se(51 - p.initQp)
  if (p.deblockControl) w.ue(1) // nothing to smooth
  w.align(1)
  for (const b of data) w.bit(b)
  const body = escapeNal(w.done())
  const out = new Uint8Array(body.length + 1)
  out[0] = (2 << 5) | 1
  out.set(body, 1)
  return out
}

/** FFmpeg arguments for reading the stream back: frame n is shown at n/fps, exactly (a bare H.264 stream has no times of its own) */
export function frameTimes(fps: number): string[] {
  return ['-bsf:v', `setts=ts=N*512:duration=512:time_base=1/${fps * 512}`, '-video_track_timescale', String(fps * 512)]
}

const START = Buffer.from([0, 0, 0, 1])
const MARK = Buffer.from([0, 0, 1])

/** Takes x264's stream as it comes and gives back the same stream with the still pictures added */
export class StillInserter {
  /** Pictures in what has been given back */
  pictures = 0
  private readonly stills: number[] = []
  private readonly out: Uint8Array[] = []
  private have: Buffer = Buffer.alloc(0)
  private started = false
  private look = 0
  private sps: Buffer | null = null
  private pps: Buffer | null = null
  private params: StreamParams | null = null
  private skipped: number[] = []
  /** Number of the next picture, counted from the last key picture */
  private frameNum = 0
  private readonly made = new Map<number, Uint8Array>()

  /** Said before (or while) a frame is encoded: how many still pictures come after it */
  expect(stills: number): void {
    this.stills.push(stills)
  }

  push(chunk: Buffer): Uint8Array[] {
    this.have = this.have.length ? Buffer.concat([this.have, chunk]) : chunk
    for (;;) {
      const at = this.have.indexOf(MARK, this.look)
      if (at === -1) break
      if (this.started) this.unit(this.have.subarray(0, at))
      this.started = true
      this.have = this.have.subarray(at + 3)
      this.look = 0
    }
    this.look = Math.max(0, this.have.length - 2)
    return this.out.splice(0)
  }

  /** The end of x264's stream */
  end(): Uint8Array[] {
    if (this.started && this.have.length) this.unit(this.have)
    this.have = Buffer.alloc(0)
    need(this.stills.length === 0, 'frames are missing')
    return this.out.splice(0)
  }

  private emit(nal: Uint8Array): void {
    this.out.push(START, nal)
  }

  private unit(raw: Buffer): void {
    let end = raw.length
    while (end > 0 && raw[end - 1] === 0) end-- // padding before the next start code
    const nal = raw.subarray(0, end)
    const type = nal[0] & 31
    if (type === 1 || type === 5) return this.picture(nal, type === 5)
    if (type === 7 || type === 8) {
      const old = type === 7 ? this.sps : this.pps
      need(!old || old.equals(nal), 'its parameters change')
      if (type === 7) this.sps = Buffer.from(nal)
      else this.pps = Buffer.from(nal)
      if (this.sps && this.pps && !this.params) {
        this.params = readParams(this.sps, this.pps)
        this.skipped = skippedBlocks(this.params.blocks)
      }
    } else need(type === 6 || type === 9, `unit type ${type}`)
    this.emit(Buffer.from(nal))
  }

  private picture(nal: Buffer, key: boolean): void {
    const p = this.params
    if (!p) throw new Error('Unexpected H.264 stream: a picture before its parameters')
    const bits = 2 ** p.frameNumBits
    if (key) this.frameNum = 0
    // Only the start of the header is needed to find the picture's number
    const head = new BitReader(unescapeNal(nal.subarray(1, 24)))
    need(head.ue() === 0, 'several slices in a picture')
    const kind = head.ue() % 5
    need(kind === (key ? 2 : 0) || kind === 2, 'B pictures')
    need((nal[0] & 0x60) !== 0, 'a picture nothing may refer to')
    head.ue()
    const at = head.pos
    const now = head.u(p.frameNumBits)
    const want = this.frameNum % bits
    if (now === want) this.emit(Buffer.from(nal))
    else {
      const body = unescapeNal(nal.subarray(1))
      for (let i = 0; i < p.frameNumBits; i++) {
        const pos = at + i
        const mask = 1 << (7 - (pos & 7))
        if (Math.floor(want / 2 ** (p.frameNumBits - 1 - i)) & 1) body[pos >> 3] |= mask
        else body[pos >> 3] &= ~mask
      }
      this.emit(Buffer.concat([nal.subarray(0, 1), escapeNal(body)]))
    }
    this.frameNum++
    this.pictures++
    const stills = this.stills.shift()
    if (stills === undefined) throw new Error('Unexpected H.264 stream: more pictures than frames')
    for (let i = 0; i < stills; i++) {
      const n = this.frameNum++ % bits
      let still = this.made.get(n)
      if (!still) this.made.set(n, (still = stillPicture(p, this.skipped, n)))
      this.emit(still)
      this.pictures++
    }
  }
}
