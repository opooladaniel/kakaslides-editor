// Quick standalone check of local Whisper transcription with word timings.
//   node scripts/whisper-check.mjs tests/fixtures/speech.wav [model]
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { pipeline, env } from '@huggingface/transformers'

const file = process.argv[2] ?? 'tests/fixtures/speech.wav'
const model = process.argv[3] ?? 'onnx-community/whisper-base_timestamped'
env.cacheDir = path.join(os.tmpdir(), 'kakaslides-whisper-cache')

function readWav(p) {
  const b = fs.readFileSync(p)
  let o = 12
  let fmt
  while (o < b.length) {
    const id = b.toString('ascii', o, o + 4)
    const size = b.readUInt32LE(o + 4)
    if (id === 'fmt ') fmt = { ch: b.readUInt16LE(o + 10), rate: b.readUInt32LE(o + 12), bits: b.readUInt16LE(o + 22) }
    if (id === 'data') {
      const n = size / 2 / fmt.ch
      const mono = new Float32Array(n)
      for (let i = 0; i < n; i++) {
        let v = 0
        for (let c = 0; c < fmt.ch; c++) v += b.readInt16LE(o + 8 + (i * fmt.ch + c) * 2) / 32768
        mono[i] = v / fmt.ch
      }
      return { pcm: mono, rate: fmt.rate }
    }
    o += 8 + size + (size % 2)
  }
  throw new Error('bad wav')
}
function resample(x, from, to) {
  const n = Math.floor((x.length * to) / from)
  const y = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    const t = (i * from) / to
    const i0 = Math.floor(t)
    const f = t - i0
    y[i] = (x[i0] ?? 0) * (1 - f) + (x[i0 + 1] ?? 0) * f
  }
  return y
}

const { pcm, rate } = readWav(file)
const audio = resample(pcm, rate, 16000)
let t0 = Date.now()
const asr = await pipeline('automatic-speech-recognition', model, { dtype: 'q8' })
console.log(`model ready in ${((Date.now() - t0) / 1000).toFixed(1)}s`)
t0 = Date.now()
const out = await asr(audio, { return_timestamps: 'word', chunk_length_s: 30, stride_length_s: 5, language: 'en', task: 'transcribe' })
console.log(`transcribed ${(audio.length / 16000).toFixed(1)}s of audio in ${((Date.now() - t0) / 1000).toFixed(1)}s`)
console.log('TEXT:', out.text)
console.log('WORDS:', (out.chunks ?? []).map((c) => `${c.text.trim()}@${c.timestamp[0]?.toFixed(2)}-${c.timestamp[1]?.toFixed(2)}`).join(' '))
