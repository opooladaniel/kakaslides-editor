/*
 * Just enough H.264 to hold a picture still without encoding it again.
 *
 * A card held for ten seconds is 300 identical frames. H.264 can say "same as the frame before" in a
 * few dozen bytes: a P picture in which every 16×16 block is skipped. FFmpeg gives us the first
 * frame of a held stretch as a key frame; the frames after it are written here, directly.
 *
 * It only handles what x264 writes for these exports (one slice per picture, progressive, CABAC,
 * picture order type 0) and throws on anything else, so the caller can encode the ordinary way.
 */

export class UnsupportedStream extends Error {}

const need = (ok: boolean, what: string): void => {
  if (!ok) throw new UnsupportedStream(`H.264 stream not supported for held frames: ${what}`)
}

/* ---------- bits ---------- */

/** NAL payload with the emulation-prevention bytes (00 00 03) taken out */
export function unescapeNal(nal: Uint8Array): Uint8Array {
  const out = new Uint8Array(nal.length)
  let n = 0
  let zeros = 0
  for (const b of nal) {
    if (zeros >= 2 && b === 3) {
      zeros = 0
      continue
    }
    out[n++] = b
    zeros = b === 0 ? zeros + 1 : 0
  }
  return out.subarray(0, n)
}

/** ...and put back in */
export function escapeNal(raw: Uint8Array): Uint8Array {
  const out: number[] = []
  let zeros = 0
  for (const b of raw) {
    if (zeros >= 2 && b <= 3) {
      out.push(3)
      zeros = 0
    }
    out.push(b)
    zeros = b === 0 ? zeros + 1 : 0
  }
  return Uint8Array.from(out)
}

class BitReader {
  pos = 0
  constructor(private readonly d: Uint8Array) {}
  bit(): number {
    need(this.pos >> 3 < this.d.length, 'header cut short')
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
    while (!this.bit()) need(++z < 32, 'bad number')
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

/* ---------- stream parameters ---------- */

export interface StreamParams {
  frameNumBits: number
  pocBits: number
  /** 16×16 blocks in a picture */
  blocks: number
  ppsId: number
  weightedPred: boolean
  deblockControl: boolean
  bottomFieldPoc: boolean
  initQp: number
}

export function readParams(sps: Uint8Array, pps: Uint8Array): StreamParams {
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
  need(s.ue() === 0, 'picture order type')
  const pocBits = s.ue() + 4
  s.ue()
  s.bit()
  const blocks = (s.ue() + 1) * (s.ue() + 1)
  need(s.bit() === 1, 'interlaced')

  const p = new BitReader(unescapeNal(pps.subarray(1)))
  const ppsId = p.ue()
  p.ue()
  need(p.bit() === 1, 'not CABAC')
  const bottomFieldPoc = p.bit() === 1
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
  return { frameNumBits, pocBits, blocks, ppsId, weightedPred, deblockControl, bottomFieldPoc, initQp }
}

/* ---------- slice headers ---------- */

export const isPicture = (nal: Uint8Array): boolean => (nal[0] & 31) === 1 || (nal[0] & 31) === 5
export const isKeyPicture = (nal: Uint8Array): boolean => (nal[0] & 31) === 5

export interface SliceInfo {
  firstBlock: number
  pocLsb: number
  /** Key pictures only: two key pictures in a row must not carry the same number */
  idrId: number
}

function readSliceStart(r: BitReader, nal: Uint8Array, p: StreamParams): SliceInfo & { idrAt: number } {
  const firstBlock = r.ue()
  r.ue()
  r.ue()
  r.u(p.frameNumBits)
  const idrAt = r.pos
  const idrId = isKeyPicture(nal) ? r.ue() : -1
  return { firstBlock, idrId, idrAt, pocLsb: r.u(p.pocBits) }
}

/** What the muxer needs from a picture. Only the first bytes are looked at. */
export function readSlice(nal: Uint8Array, p: StreamParams): SliceInfo {
  return readSliceStart(new BitReader(unescapeNal(nal.subarray(1, 40))), nal, p)
}

/** The same key picture with another idr_pic_id (the header changes length, the picture data does not) */
export function withIdrId(nal: Uint8Array, p: StreamParams, idrId: number): Uint8Array {
  const raw = unescapeNal(nal.subarray(1))
  const r = new BitReader(raw)
  const { idrAt } = readSliceStart(r, nal, p)
  const w = new BitWriter()
  const from = new BitReader(raw)
  while (from.pos < idrAt) w.bit(from.bit())
  from.ue()
  w.ue(idrId)
  // The rest of an I slice's header, to know where it ends
  if (p.bottomFieldPoc) r.se()
  r.u(2) // reference marking of a key picture
  r.se()
  if (p.deblockControl && r.ue() !== 1) {
    r.se()
    r.se()
  }
  while (from.pos < r.pos) w.bit(from.bit())
  w.align(1) // cabac_alignment_one_bit; the picture data starts on a whole byte
  const head = w.done()
  const data = raw.subarray((r.pos + 7) >> 3)
  const out = new Uint8Array(head.length + data.length)
  out.set(head)
  out.set(data, head.length)
  const body = escapeNal(out)
  const res = new Uint8Array(body.length + 1)
  res[0] = nal[0]
  res.set(body, 1)
  return res
}

/* ---------- "same as before" pictures ---------- */

/** H.264 table 9-44 (rangeTabLPS) from state 42 up: at QP 51 the skip flag starts there and only climbs */
const FIRST_STATE = 42
const RANGE_LPS = [
  [16, 20, 23, 27], [15, 19, 22, 25], [14, 18, 21, 24], [14, 17, 20, 23], [13, 16, 19, 22], [12, 15, 18, 21], [12, 14, 17, 20],
  [11, 14, 16, 19], [11, 13, 15, 18], [10, 12, 15, 17], [10, 12, 14, 16], [9, 11, 13, 15], [9, 11, 12, 14], [8, 10, 12, 14],
  [8, 9, 11, 13], [7, 9, 11, 12], [7, 9, 10, 12], [7, 8, 10, 11], [6, 8, 9, 11], [6, 7, 9, 10], [6, 7, 8, 9]
]

/** CABAC data of a P slice whose every block is skipped (it is the same for every such picture) */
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

/** Makes the pictures that follow a key picture while nothing changes */
export class StillPictures {
  private readonly data: number[]
  constructor(private readonly p: StreamParams) {
    this.data = skippedBlocks(p.blocks)
  }

  /** The `n`th picture after the key picture (1, 2, 3…), as a NAL unit */
  nal(n: number): Uint8Array {
    const p = this.p
    const w = new BitWriter()
    w.ue(0) // first block
    w.ue(5) // P, like every slice of this picture
    w.ue(p.ppsId)
    w.u(n % 2 ** p.frameNumBits, p.frameNumBits)
    w.u((2 * n) % 2 ** p.pocBits, p.pocBits)
    if (p.bottomFieldPoc) w.se(0)
    w.bit(1) // one reference picture: the one before
    w.ue(0)
    w.bit(0) // references in their usual order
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
    for (const b of this.data) w.bit(b)
    const body = escapeNal(w.done())
    const out = new Uint8Array(body.length + 1)
    out[0] = (2 << 5) | 1
    out.set(body, 1)
    return out
  }
}
