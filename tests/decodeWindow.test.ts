import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { decodeAudioWindow, inputChannels, isMono } from '../src/main/ffmpeg'

/** A one-second 440 Hz tone at the given peak, as a 16-bit WAV with this many channels */
function toneWav(file: string, channels: number, peak: number): void {
  const rate = 22050
  const n = rate
  const data = Buffer.alloc(n * channels * 2)
  for (let i = 0; i < n; i++) for (let c = 0; c < channels; c++) data.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * peak * 32767), (i * channels + c) * 2)
  const head = Buffer.alloc(44)
  head.write('RIFF', 0)
  head.writeUInt32LE(36 + data.length, 4)
  head.write('WAVEfmt ', 8)
  head.writeUInt32LE(16, 16)
  head.writeUInt16LE(1, 20)
  head.writeUInt16LE(channels, 22)
  head.writeUInt32LE(rate, 24)
  head.writeUInt32LE(rate * channels * 2, 28)
  head.writeUInt16LE(channels * 2, 32)
  head.writeUInt16LE(16, 34)
  head.write('data', 36)
  head.writeUInt32LE(data.length, 40)
  fs.writeFileSync(file, Buffer.concat([head, data]))
}

const peakOf = (bytes: Uint8Array): number => {
  const f = new Float32Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 4))
  let p = 0
  for (const v of f) p = Math.max(p, Math.abs(v))
  return p
}

test('part of a one-channel voiceover is decoded at the level it has in the file, like a two-channel one', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaka-window-'))
  try {
    const mono = path.join(dir, 'mono.wav')
    const stereo = path.join(dir, 'stereo.wav')
    toneWav(mono, 1, 0.5)
    toneWav(stereo, 2, 0.5)
    const m = await decodeAudioWindow(mono, 0.2, 0.5, 22050)
    const s = await decodeAudioWindow(stereo, 0.2, 0.5, 22050)
    assert.equal(m.byteLength % 8, 0)
    assert.ok(Math.abs(m.byteLength - 0.5 * 22050 * 8) <= 16, `${m.byteLength} bytes for half a second of stereo`)
    // Without the correction FFmpeg gives 0.354 here (3 dB down), and a short export is quieter than a long one
    assert.ok(Math.abs(peakOf(m) - 0.5) < 0.01, `mono peak ${peakOf(m)}`)
    assert.ok(Math.abs(peakOf(s) - 0.5) < 0.01, `stereo peak ${peakOf(s)}`)
    await assert.rejects(decodeAudioWindow(mono, 0, 0, 22050), /Bad audio window/)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('a one-channel file is recognised however FFmpeg describes it', () => {
  // The same WAV, as two FFmpeg builds print it
  assert.equal(isMono('  Stream #0:0: Audio: pcm_s16le ([1][0][0][0] / 0x0001), 22050 Hz, mono, s16, 352 kb/s\nOutput #0, f32le'), true)
  assert.equal(isMono('  Stream #0:0: Audio: pcm_s16le ([1][0][0][0] / 0x0001), 22050 Hz, 1 channels, s16, 352 kb/s\r\nOutput #0, f32le'), true)
  assert.equal(isMono('  Stream #0:1(und): Audio: aac (LC) (mp4a / 0x6134706D), 48000 Hz, mono, fltp, 64 kb/s (default)\nOutput #0'), true)
  assert.equal(isMono('  Stream #0:0: Audio: mp3 (mp3float), 44100 Hz, stereo, fltp, 128 kb/s\nOutput #0, f32le\n  Stream #0:0: Audio: pcm_f32le, 44100 Hz, mono'), false)
  assert.equal(isMono('  Stream #0:0: Audio: pcm_s16le, 48000 Hz, 2 channels, s16\nOutput #0'), false)
  assert.equal(isMono('  Stream #0:0: Audio: flac, 48000 Hz, 5.1, s32\nOutput #0'), false)
  assert.equal(inputChannels('  Stream #0:0: Audio: pcm_s16le, 48000 Hz, 2 channels, s16\nOutput #0'), 'stereo')
  assert.equal(inputChannels('  Stream #0:0: Audio: mp3 (mp3float), 44100 Hz, stereo, fltp, 128 kb/s\nOutput #0'), 'stereo')
  assert.equal(inputChannels('  Stream #0:0: Audio: flac, 48000 Hz, 5.1, s32\nOutput #0'), 'other')
  assert.equal(inputChannels('  Stream #0:0: Audio: pcm_s16le, 48000 Hz, 12 channels, s16\nOutput #0'), 'other')
})

