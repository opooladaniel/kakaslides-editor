import { ChildProcess, spawn } from 'child_process'
import { once } from 'events'
import fs from 'fs/promises'
import path from 'path'
import { Mp4Picture, Picture, PictureReader } from './mp4Picture'
import { StillPictures } from './h264Still'

/*
 * Encodes an export that is mostly held cards without encoding the held frames.
 *
 * Moving stretches go through x264 as always, each as its own piece. A picture that is held goes
 * through x264 once, as a key frame, and the frames after it are written as "same as before"
 * pictures (see h264Still.ts). At the end the pieces are joined into one MP4 with exactly as many
 * frames as the timeline has, at a constant frame rate.
 */

/** Players look for a key frame when seeking: one at least this often, as x264 does by default */
const KEY_EVERY = 250
/** A run this short between two holds is cheaper as separate pictures than as a piece of its own */
const SHORT_RUN = 2

type Part = { kind: 'moving'; file: string; frames: number } | { kind: 'held'; still: number; frames: number }

interface Job {
  proc: ChildProcess
  exited: Promise<number | null>
}

export interface HeldEncoderOptions {
  ffmpeg: string
  dir: string
  width: number
  height: number
  fps: number
  /** FFmpeg arguments that describe the frames on stdin */
  input: string[]
  /** Filter and codec arguments for moving stretches */
  moving: string[]
  /** The same for held pictures (a little finer: they are looked at for longer) */
  still: string[]
  onStderr: (text: string) => void
}

export class HeldEncoder {
  private readonly parts: Part[] = []
  private readonly stills: string
  private stillJob: Job | null = null
  private stillCount = 0
  /** Pictures already encoded, by the renderer's key: a card that comes back is not encoded again */
  private readonly known = new Map<string, number>()
  private open: { job: Job; part: Part & { kind: 'moving' } } | null = null
  private readonly closing: Promise<void>[] = []
  private readonly live = new Map<ChildProcess, Promise<unknown>>()
  /** Moving frames not sent to a piece yet, because the run may turn out to be very short */
  private waiting: Buffer[] = []
  private pieces = 0
  private killed = false

  constructor(private readonly o: HeldEncoderOptions) {
    this.stills = path.join(o.dir, 'stills.h264')
  }

  private start(args: string[], file: string): Job {
    const proc = spawn(this.o.ffmpeg, ['-y', '-hide_banner', '-loglevel', 'error', ...this.o.input, '-i', 'pipe:0', ...args, '-f', 'h264', file], { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] })
    proc.stderr!.on('data', (d: Buffer) => this.o.onStderr(d.toString()))
    proc.stdin!.on('error', () => {
      /* the exit code says it */
    })
    const exited = new Promise<number | null>((resolve) => {
      proc.on('error', (err) => {
        this.o.onStderr(`\n${err.message}`)
        this.live.delete(proc)
        resolve(-1)
      })
      proc.on('close', (code) => {
        this.live.delete(proc)
        resolve(code)
      })
    })
    this.live.set(proc, exited)
    return { proc, exited }
  }

  private async write(job: Job, buf: Buffer): Promise<void> {
    if (this.killed) throw new Error('EXPORT_CANCELLED')
    const stdin = job.proc.stdin!
    if (job.proc.exitCode !== null || stdin.destroyed) throw new Error('FFmpeg stopped')
    if (stdin.write(buf)) return
    const gone = new AbortController()
    await Promise.race([once(stdin, 'drain', { signal: gone.signal }), job.exited.then(() => Promise.reject(new Error('FFmpeg stopped')))]).finally(() => gone.abort())
  }

  private async finishJob(job: Job): Promise<void> {
    job.proc.stdin!.end()
    if ((await job.exited) !== 0) throw new Error('FFmpeg stopped')
  }

  private async still(buf: Buffer, frames: number, key?: string): Promise<void> {
    let still = key === undefined ? undefined : this.known.get(key)
    if (still === undefined) {
      this.stillJob ??= this.start([...this.o.still, '-force_key_frames', 'expr:1'], this.stills)
      await this.write(this.stillJob, buf)
      still = this.stillCount++
      if (key !== undefined) this.known.set(key, still)
    }
    this.parts.push({ kind: 'held', still, frames })
  }

  /** `frames` identical frames */
  async held(buf: Buffer, frames: number, key?: string): Promise<void> {
    await this.endMoving()
    await this.still(buf, frames, key)
  }

  /** One frame of a stretch where the picture changes */
  async moving(buf: Buffer): Promise<void> {
    if (!this.open) {
      this.waiting.push(buf)
      if (this.waiting.length <= SHORT_RUN) return
      const file = path.join(this.o.dir, `piece-${++this.pieces}.h264`)
      const part = { kind: 'moving' as const, file, frames: 0 }
      this.parts.push(part)
      this.open = { job: this.start(this.o.moving, file), part }
      const first = this.waiting
      this.waiting = []
      for (const b of first) await this.toOpen(b)
      return
    }
    await this.toOpen(buf)
  }

  private async toOpen(buf: Buffer): Promise<void> {
    await this.write(this.open!.job, buf)
    this.open!.part.frames++
  }

  private async endMoving(): Promise<void> {
    if (this.open) {
      // It finishes while the next piece starts; never more than one behind
      const done = this.finishJob(this.open.job)
      done.catch(() => {})
      this.open = null
      while (this.closing.length) await this.closing.shift()
      this.closing.push(done)
    }
    const short = this.waiting
    this.waiting = []
    for (const b of short) await this.still(b, 1)
  }

  /** Stops everything; resolves when the processes have let go of their files */
  async kill(): Promise<void> {
    this.killed = true
    const ending = [...this.live.values()]
    for (const p of this.live.keys()) p.kill('SIGKILL')
    await Promise.race([Promise.all(ending), new Promise((r) => setTimeout(r, 3000))])
  }

  /** Joins everything into a picture-only MP4 at `out` */
  async finish(out: string): Promise<void> {
    await this.endMoving()
    if (process.env['KAKA_TEST_BROKEN_HOLD']) throw new Error('broken on purpose') // used by automated tests only
    await Promise.all([...this.closing, ...(this.stillJob ? [this.finishJob(this.stillJob)] : [])])

    const reader = new PictureReader()
    const stills: Picture[] = []
    if (this.stillJob) for await (const p of reader.read(this.stills)) stills.push(p)
    if (stills.length !== this.stillCount || !stills.every((p) => p.key)) throw new Error('The held pictures did not come out as key frames.')
    const mp4 = await Mp4Picture.create(out, this.o.width, this.o.height, this.o.fps)
    try {
      let same: StillPictures | null = null
      const repeats: Picture[] = []
      for (const part of this.parts) {
        if (this.killed) throw new Error('EXPORT_CANCELLED')
        if (part.kind === 'moving') {
          const before = mp4.count
          for await (const p of reader.read(part.file)) await mp4.add(p, reader.params!)
          if (mp4.count - before !== part.frames) throw new Error('A piece of the video came out with missing frames.')
          await fs.rm(part.file, { force: true })
          continue
        }
        same ??= new StillPictures(reader.params!)
        // Even groups, so none is a lone key frame at the end
        const groups = Math.ceil(part.frames / KEY_EVERY)
        for (let g = 0; g < groups; g++) {
          const n = Math.floor(((g + 1) * part.frames) / groups) - Math.floor((g * part.frames) / groups)
          await mp4.add(stills[part.still], reader.params!)
          for (let i = 1; i < n; i++) {
            repeats[i] ??= { nals: [same.nal(i)], key: false, pocLsb: (2 * i) % 2 ** reader.params!.pocBits, reference: true }
            await mp4.add(repeats[i], reader.params!)
          }
        }
      }
      await mp4.finish(reader.sps!, reader.pps!, this.parts.reduce((n, p) => n + p.frames, 0))
    } finally {
      await mp4.close()
    }
  }
}
