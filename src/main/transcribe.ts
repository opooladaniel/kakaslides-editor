import { app, ipcMain, WebContents } from 'electron'
import fs from 'fs/promises'
import path from 'path'
import { takeAudioUpload } from './ffmpeg'
import { resumingFetch } from './resumingFetch'

/*
 * Local speech-to-text with Whisper (transformers.js + onnxruntime-node), entirely on this
 * computer. The model is downloaded once from Hugging Face into the user-data folder.
 *
 * Input: 16 kHz mono float32 PCM, uploaded by the renderer in chunks (audio:begin/append).
 * Output: words with start/end times; the renderer groups them into caption cues.
 */

export type WhisperSize = 'tiny' | 'base' | 'small'

const MODELS: Record<WhisperSize, string> = {
  tiny: 'onnx-community/whisper-tiny_timestamped',
  base: 'onnx-community/whisper-base_timestamped',
  small: 'onnx-community/whisper-small_timestamped'
}

const SAMPLE_RATE = 16000
/** Audio is fed to Whisper in pieces of about this long, cut at the quietest nearby moment */
const SEGMENT_SEC = 120

interface Job {
  owner: WebContents
  cancelled: boolean
}

let job: Job | null = null
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const pipelines = new Map<string, Promise<any>>()

export interface TranscribedWord {
  text: string
  start: number
  end: number
}

/** Index of the quietest 50 ms window within ±5 s of `target` (so we don't cut mid-word). */
function quietestCut(pcm: Float32Array, target: number): number {
  const win = Math.round(SAMPLE_RATE * 0.05)
  const from = Math.max(0, target - SAMPLE_RATE * 5)
  const to = Math.min(pcm.length - win, target + SAMPLE_RATE * 5)
  let best = target
  let bestE = Infinity
  for (let i = from; i < to; i += win / 2) {
    let e = 0
    for (let j = i; j < i + win; j++) e += pcm[j] * pcm[j]
    if (e < bestE) {
      bestE = e
      best = i + win / 2
    }
  }
  return Math.round(best)
}

function send(owner: WebContents, payload: unknown): void {
  if (!owner.isDestroyed()) owner.send('transcribe:progress', payload)
}

/** Cancel was pressed: a model file that is still downloading stops at its next piece */
let downloadStopped = false

async function loadPipeline(size: WhisperSize, owner: WebContents) {
  const id = MODELS[size]
  let p = pipelines.get(id)
  if (!p) {
    p = (async () => {
      // ESM-only package: load it lazily so the app starts fast and works without it
      let mod: typeof import('@huggingface/transformers')
      try {
        mod = await import('@huggingface/transformers')
      } catch (err) {
        throw new Error(
          `The speech-to-text engine isn't installed (${err instanceof Error ? err.message : String(err)}). ` +
            (app.isPackaged ? 'Install Kakaslides Editor again, then try once more.' : 'Run "npm install" in the project folder, then restart the editor.')
        )
      }
      const { pipeline, env } = mod
      env.cacheDir = path.join(app.getPath('userData'), 'whisper-models')
      env.allowLocalModels = false
      // A dropped connection continues where it stopped; the models are tens to hundreds of megabytes
      downloadStopped = false
      env.fetch = resumingFetch(fetch, { stopped: () => downloadStopped })
      const files = new Map<string, { loaded: number; total: number }>()
      return pipeline('automatic-speech-recognition', id, {
        dtype: 'q8',
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        progress_callback: (e: any) => {
          if (e?.status === 'progress' && e.file) {
            files.set(e.file, { loaded: e.loaded ?? 0, total: e.total ?? 0 })
            let loaded = 0
            let total = 0
            for (const f of files.values()) {
              loaded += f.loaded
              total += f.total
            }
            send(owner, { phase: 'download', percent: total ? Math.round((loaded / total) * 100) : 0, mb: Math.round(total / 1e6) })
          }
        }
      })
    })()
    p.catch(() => pipelines.delete(id))
    pipelines.set(id, p)
  }
  return p
}

export function registerTranscribeHandlers(): void {
  ipcMain.handle(
    'transcribe:start',
    async (event, payload: { uploadId: string; size?: WhisperSize; language?: string | null }) => {
      if (job) throw new Error('A transcription is already running.')
      const upload = takeAudioUpload(String(payload?.uploadId), event.sender)
      if (!upload) throw new Error('The audio for transcription was not received.')
      const size: WhisperSize = payload.size && payload.size in MODELS ? payload.size : 'base'
      const language = typeof payload.language === 'string' && /^[a-z]{2,3}$/.test(payload.language) ? payload.language : null
      const current: Job = { owner: event.sender, cancelled: false }
      job = current
      try {
        const bytes = await fs.readFile(upload.path)
        const pcm = new Float32Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 4))
        if (pcm.length < SAMPLE_RATE * 0.2) throw new Error('The voiceover is too short to transcribe.')

        send(event.sender, { phase: 'download', percent: 0 })
        const asr = await loadPipeline(size, event.sender).catch((err) => {
          throw current.cancelled ? new Error('TRANSCRIBE_CANCELLED') : err
        })
        if (current.cancelled) throw new Error('TRANSCRIBE_CANCELLED')

        // Cut the recording into ~2-minute pieces at quiet moments and transcribe each in turn,
        // so progress can be shown and Cancel works between pieces.
        const cuts = [0]
        while (pcm.length - cuts[cuts.length - 1] > SEGMENT_SEC * SAMPLE_RATE * 1.25) {
          cuts.push(quietestCut(pcm, cuts[cuts.length - 1] + SEGMENT_SEC * SAMPLE_RATE))
        }
        cuts.push(pcm.length)

        const words: TranscribedWord[] = []
        for (let i = 0; i < cuts.length - 1; i++) {
          if (current.cancelled) throw new Error('TRANSCRIBE_CANCELLED')
          const startSample = cuts[i]
          const piece = pcm.subarray(startSample, cuts[i + 1])
          send(event.sender, { phase: 'transcribe', percent: Math.round((startSample / pcm.length) * 100) })
          const out = await asr(piece, {
            return_timestamps: 'word',
            chunk_length_s: 30,
            stride_length_s: 5,
            task: 'transcribe',
            ...(language && { language })
          })
          const offset = startSample / SAMPLE_RATE
          for (const c of (out?.chunks ?? []) as { text: string; timestamp: [number | null, number | null] }[]) {
            const text = String(c.text ?? '').trim()
            const s = c.timestamp?.[0]
            if (!text || typeof s !== 'number') continue
            const e = typeof c.timestamp[1] === 'number' ? c.timestamp[1] : s + 0.3
            words.push({ text, start: offset + s, end: offset + Math.max(s, e) })
          }
        }
        send(event.sender, { phase: 'transcribe', percent: 100 })
        return { words, durationSec: pcm.length / SAMPLE_RATE, model: MODELS[size] }
      } finally {
        if (job === current) job = null
        await fs.rm(upload.dir, { recursive: true, force: true }).catch(() => {})
      }
    }
  )

  ipcMain.handle('transcribe:cancel', (event) => {
    if (!job || job.owner !== event.sender) return
    job.cancelled = true
    downloadStopped = true
  })
}
