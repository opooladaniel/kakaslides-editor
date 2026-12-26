import fs from 'fs/promises'
import type { FileHandle } from 'fs/promises'
import { StreamParams, isKeyPicture, isPicture, readParams, readSlice, withIdrId } from './h264Still'

/*
 * Puts H.264 pictures from several sources one after another into a picture-only MP4. FFmpeg then
 * copies it into the finished file (with the sound, and the index at the front).
 */

const START = Buffer.from([0, 0, 1])

/** The NAL units of an Annex B file, in order, reading it a piece at a time */
export async function* nalUnits(file: string): AsyncGenerator<Buffer> {
  const fh = await fs.open(file, 'r')
  try {
    let have: Buffer = Buffer.alloc(0)
    let from = -1 // where the current unit starts in `have`
    let look = 0
    for (;;) {
      const piece = Buffer.allocUnsafe(1024 * 1024)
      const { bytesRead } = await fh.read(piece, 0, piece.length, null)
      if (!bytesRead) break
      have = have.length ? Buffer.concat([have, piece.subarray(0, bytesRead)]) : piece.subarray(0, bytesRead)
      for (;;) {
        const at = have.indexOf(START, look)
        if (at === -1) break
        if (from >= 0) yield trimmed(have.subarray(from, at))
        from = look = at + 3
      }
      const keep = from >= 0 ? from : Math.max(0, have.length - 2)
      have = have.subarray(keep)
      from = from >= 0 ? 0 : -1
      look = Math.max(0, have.length - 2)
    }
    if (from >= 0) yield trimmed(have.subarray(from))
  } finally {
    await fh.close()
  }
}

/** Zero bytes before the next start code are padding, not part of the unit */
function trimmed(nal: Buffer): Buffer {
  let end = nal.length
  while (end > 0 && nal[end - 1] === 0) end--
  return nal.subarray(0, end)
}

/** One coded picture: its units, without the stream parameters */
export interface Picture {
  nals: Uint8Array[]
  key: boolean
  pocLsb: number
  reference: boolean
}

export class PictureReader {
  sps: Buffer | null = null
  pps: Buffer | null = null
  params: StreamParams | null = null

  async *read(file: string): AsyncGenerator<Picture> {
    let lead: Uint8Array[] = []
    let cur: Picture | null = null
    for await (const nal of nalUnits(file)) {
      const type = nal[0] & 31
      if (type === 7 || type === 8) {
        const old = type === 7 ? this.sps : this.pps
        if (old && !old.equals(nal)) throw new Error('The parts of the video do not match (stream parameters).')
        if (!old) {
          if (type === 7) this.sps = Buffer.from(nal)
          else this.pps = Buffer.from(nal)
          if (this.sps && this.pps) this.params = readParams(this.sps, this.pps)
        }
      } else if (isPicture(nal)) {
        if (!this.params) throw new Error('The video has no stream parameters.')
        const s = readSlice(nal, this.params)
        if (s.firstBlock === 0) {
          if (cur) yield cur
          cur = { nals: [...lead, Buffer.from(nal)], key: isKeyPicture(nal), pocLsb: s.pocLsb, reference: (nal[0] & 0x60) !== 0 }
          lead = []
        } else cur?.nals.push(Buffer.from(nal))
      } else if (type === 6) lead.push(Buffer.from(nal))
    }
    if (cur) yield cur
  }
}

/* ---------- MP4 ---------- */

const u32 = (...v: number[]): Buffer => {
  const b = Buffer.alloc(v.length * 4)
  v.forEach((n, i) => b.writeUInt32BE(n >>> 0, i * 4))
  return b
}
const u16 = (...v: number[]): Buffer => {
  const b = Buffer.alloc(v.length * 2)
  v.forEach((n, i) => b.writeUInt16BE(n, i * 2))
  return b
}
const box = (type: string, ...parts: Uint8Array[]): Buffer => {
  const size = 8 + parts.reduce((n, p) => n + p.length, 0)
  return Buffer.concat([u32(size), Buffer.from(type, 'latin1'), ...parts], size)
}
const MATRIX = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000)
const TICKS = 512
const MDAT_AT = 32

export class Mp4Picture {
  private readonly sizes: number[] = []
  /** Place of each picture when shown, by place in the file */
  private readonly shown: number[] = []
  private readonly keys: number[] = []
  private bytes = 0
  private out: Buffer[] = []
  private outBytes = 0
  /** Order counts of the pictures since the last key picture */
  private group: number[] = []
  private pocRef = 0
  private lastIdr = -1
  private lastWasKey = false

  private constructor(private readonly fh: FileHandle, private readonly width: number, private readonly height: number, private readonly fps: number) {}

  static async create(file: string, width: number, height: number, fps: number): Promise<Mp4Picture> {
    const fh = await fs.open(file, 'w')
    await fh.write(Buffer.concat([box('ftyp', Buffer.from('isom'), u32(512), Buffer.from('isomavc1')), u32(1), Buffer.from('mdat'), u32(0, 0)]))
    return new Mp4Picture(fh, width, height, fps)
  }

  get count(): number {
    return this.sizes.length
  }

  async add(pic: Picture, params: StreamParams): Promise<void> {
    let nals = pic.nals
    if (pic.key) {
      this.endGroup()
      const main = nals.findIndex(isKeyPicture)
      let id = readSlice(nals[main], params).idrId
      if (this.lastWasKey && id === this.lastIdr) {
        id = id ? 0 : 1
        nals = nals.map((n) => (isKeyPicture(n) ? withIdrId(n, params, id) : n))
      }
      this.lastIdr = id
      this.keys.push(this.sizes.length + 1)
    }
    this.lastWasKey = pic.key
    // The order count is sent modulo 2^n: count the turns, measured from the last reference picture
    const turn = 2 ** params.pocBits
    let poc = Math.floor(this.pocRef / turn) * turn + pic.pocLsb
    if (poc - this.pocRef > turn / 2) poc -= turn
    else if (this.pocRef - poc >= turn / 2) poc += turn
    if (pic.reference) this.pocRef = poc
    this.group.push(poc)

    let size = 0
    for (const n of nals) {
      this.out.push(u32(n.length), Buffer.from(n.buffer, n.byteOffset, n.length))
      size += 4 + n.length
    }
    this.sizes.push(size)
    this.bytes += size
    this.outBytes += size
    if (this.outBytes > 4 * 1024 * 1024) await this.flush()
  }

  private endGroup(): void {
    const base = this.sizes.length - this.group.length
    const order = this.group.map((poc, i) => ({ poc, i })).sort((a, b) => a.poc - b.poc)
    order.forEach(({ i }, place) => (this.shown[base + i] = base + place))
    this.group = []
    this.pocRef = 0
  }

  private async flush(): Promise<void> {
    const all = Buffer.concat(this.out)
    this.out = []
    this.outBytes = 0
    if (all.length) await this.fh.write(all)
  }

  async close(): Promise<void> {
    await this.fh.close().catch(() => {})
  }

  /** Writes the index. Throws when the number of pictures is not the number of frames asked for. */
  async finish(sps: Buffer, pps: Buffer, frames: number): Promise<void> {
    this.endGroup()
    const n = this.sizes.length
    if (n !== frames) throw new Error(`The video came out with ${n} frames instead of ${frames}.`)
    await this.flush()

    // A picture is decoded early enough for every later one that is shown before it
    let delay = 0
    for (let i = 0; i < n; i++) delay = Math.max(delay, i - this.shown[i])
    const ctts: number[] = []
    let runs = 0
    for (let i = 0; i < n; ) {
      const shift = this.shown[i] - i + delay
      let j = i + 1
      while (j < n && this.shown[j] - j + delay === shift) j++
      ctts.push(j - i, shift * TICKS)
      runs++
      i = j
    }
    // Pictures in chunks of 100, so a player does not add up the sizes of the whole film to seek
    const per = 100
    const chunks: Buffer = Buffer.alloc(Math.ceil(n / per) * 8)
    let at = MDAT_AT + 8
    for (let i = 0; i < n; i++) {
      if (i % per === 0) chunks.writeBigUInt64BE(BigInt(at), (i / per) * 8)
      at += this.sizes[i]
    }
    const sizes = Buffer.alloc(n * 4)
    this.sizes.forEach((s, i) => sizes.writeUInt32BE(s, i * 4))
    const rest = n % per
    const full = Math.floor(n / per)
    const stsc = [...(full ? [[1, per, 1]] : []), ...(rest ? [[full + 1, rest, 1]] : [])]

    const length = n * TICKS
    const scale = this.fps * TICKS
    const avcC = box('avcC', Uint8Array.from([1, sps[1], sps[2], sps[3], 0xff, 0xe1]), u16(sps.length), sps, Uint8Array.from([1]), u16(pps.length), pps, ...(sps[1] >= 100 ? [Uint8Array.from([0xfd, 0xf8, 0xf8, 0])] : []))
    const avc1 = box(
      'avc1', u32(0), u16(0, 1), u32(0, 0, 0, 0), u16(this.width, this.height), u32(0x480000, 0x480000, 0), u16(1), Buffer.alloc(32), u16(24, 0xffff),
      avcC, box('colr', Buffer.from('nclx'), u16(1, 1, 1), Uint8Array.from([0])), box('pasp', u32(1, 1))
    )
    const stbl = box(
      'stbl',
      box('stsd', u32(0, 1), avc1),
      box('stts', u32(0, 1, n, TICKS)),
      box('stss', u32(0, this.keys.length, ...this.keys)),
      box('ctts', u32(0, runs, ...ctts)),
      box('stsc', u32(0, stsc.length, ...stsc.flat())),
      box('stsz', u32(0, 0, n), sizes),
      box('co64', u32(0, chunks.length / 8), chunks)
    )
    const minf = box('minf', box('vmhd', u32(1, 0, 0)), box('dinf', box('dref', u32(0, 1), box('url ', u32(1)))), stbl)
    const mdia = box('mdia', box('mdhd', u32(0, 0, 0, scale, length), u16(0x55c4, 0)), box('hdlr', u32(0, 0), Buffer.from('vide'), u32(0, 0, 0), Buffer.from('Video\0')), minf)
    const trak = box(
      'trak',
      box('tkhd', u32(3, 0, 0, 1, 0, length, 0, 0), u16(0, 0, 0, 0), MATRIX, u32(this.width * 0x10000, this.height * 0x10000)),
      box('edts', box('elst', u32(0, 1, length, delay * TICKS, 0x10000))),
      mdia
    )
    const moov = box('moov', box('mvhd', u32(0, 0, 0, scale, length, 0x10000), u16(0x100, 0), u32(0, 0), MATRIX, Buffer.alloc(24), u32(2)), trak)
    await this.fh.write(moov)
    const size = Buffer.alloc(8)
    size.writeBigUInt64BE(BigInt(16 + this.bytes))
    await this.fh.write(size, 0, 8, MDAT_AT)
  }
}
