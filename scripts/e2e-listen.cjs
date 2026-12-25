/*
 * "Listening" test for the music preview. The other tests check what the players report; this one
 * records the sound the preview really produces, in real time, and measures it:
 *   - how quickly the music starts after Play
 *   - a clip split in two plays on without a gap or a click
 *   - a crossfade: one song fades out while the next fades in, with steady loudness
 *   - a clip that starts while the video is already playing starts on time
 *   - silence where there is no clip, and the playhead keeps time with the sound
 *
 * The preview's music is routed into a recorder instead of the speakers, so the run is silent.
 * Needs a working audio device (it reports SKIPPED on machines without one).
 *
 *   electron scripts/e2e-listen.cjs     (after `npx electron-vite build`)
 */
const path = require('path')
const fs = require('fs')
const os = require('os')
const { execFileSync, spawnSync } = require('child_process')
const { app } = require('electron')
const { onConsole } = require('./lib/test-env.cjs')

const ROOT = path.join(__dirname, '..')
const OUT = path.join(os.tmpdir(), 'kakaslides-e2e-listen')
fs.mkdirSync(OUT, { recursive: true })
const ffmpeg = require('ffmpeg-static')
const ff = (args) => execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'pipe' })
const TONES = { a: 440, b: 880, c: 1320 }
for (const [name, f] of Object.entries(TONES)) ff(['-f', 'lavfi', '-i', `sine=frequency=${f}:duration=6`, '-ar', '48000', path.join(OUT, `${name}.wav`)])

process.env.KAKA_LIBRARY_DIR = path.join(os.tmpdir(), 'kakaslides-e2e-no-library')
require(path.join(ROOT, 'out/main/index.js'))

let failed = false
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)
  if (!ok) failed = true
}

/** Loudness over time: [seconds, dB] every 50 ms, of one pitch (or of everything above `highpass` Hz) */
function envelope(file, { freq, highpass }) {
  // Three narrow filters in a row: a song an octave away at full level leaks through at about -75 dB
  const one = freq ? `bandpass=f=${freq}:width_type=h:w=${Math.round(freq / 12)},` : highpass ? `highpass=f=${highpass},` : ''
  const band = freq ? one + one + one : one + one
  try {
    fs.unlinkSync(path.join(OUT, 'env.txt'))
  } catch {
    /* first run */
  }
  spawnSync(
    ffmpeg,
    ['-hide_banner', '-loglevel', 'error', '-i', file, '-af', `aresample=48000,${band}asetnsamples=n=2400:p=0,astats=metadata=1:reset=1,ametadata=print:key=lavfi.astats.Overall.RMS_level:file=env.txt`, '-f', 'null', '-'],
    { cwd: OUT }
  )
  const rows = []
  let t = null
  for (const line of fs.readFileSync(path.join(OUT, 'env.txt'), 'utf8').split('\n')) {
    let m = /pts_time:([\d.]+)/.exec(line)
    if (m) t = Number(m[1])
    m = /RMS_level=(-?[\d.]+|-inf|nan)/.exec(line)
    if (m && t !== null) rows.push([t, /inf|nan/.test(m[1]) ? -120 : Math.max(-120, Number(m[1]))])
  }
  return rows
}
const between = (env, t0, t1) => env.filter(([t]) => t >= t0 && t < t1).map(([, v]) => v)
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : NaN)
const f1 = (n) => (Number.isFinite(n) ? n.toFixed(1) : String(n))

const SCENARIO = (dir) => `(async () => {
  const mu = (p) => 'media://local?path=' + encodeURIComponent(p)
  const { useEditorStore, setMusicFileSec, tapMusicForTests } = window.__kaka
  const st = () => useEditorStore.getState()
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const A = mu(${JSON.stringify(dir)} + '/a.wav'), B = mu(${JSON.stringify(dir)} + '/b.wav'), C = mu(${JSON.stringify(dir)} + '/c.wav')
  useEditorStore.setState({ fps: 30, aspect: '16:9', sfxEnabled: false, bgmVolume: 1, bgmFadeOut: false, loop: false })
  st().setSlides([{ id: 's', preset: 'black', durationFrames: 360, text: 'Listening', sfx: 'none' }], { resetHistory: true })
  for (const s of [A, B, C]) setMusicFileSec(s, 6)
  const clip = (id, src, start, duration, extra) => ({ id, src, start, offsetSec: 0, duration, volume: 1, fadeIn: 0, fadeOut: 0, ...extra })
  st().setMusicClips([
    clip('a1', A, 0, 90),
    clip('a2', A, 90, 90, { offsetSec: 3, fadeOut: 30 }), // the second half of a split clip
    clip('b', B, 150, 120, { fadeIn: 30 }), // overlaps a2 by one second: a crossfade
    clip('c', C, 210, 60) // starts while the video is playing
  ], { resetHistory: true })
  st().setCurrentFrame(0)
  await wait(500)

  const { stream, ctx } = tapMusicForTests()
  await Promise.race([ctx.resume().catch(() => {}), wait(1500)])
  const c0 = ctx.currentTime
  await wait(400)
  if (ctx.state !== 'running' || ctx.currentTime - c0 < 0.2) return { skipped: 'no working audio device (audio clock is not running)' }

  const rec = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 256000 })
  const parts = []
  rec.ondataavailable = (e) => e.data.size && parts.push(e.data)
  const started = new Promise((r) => (rec.onstart = r))
  rec.start()
  await started
  const recStart = performance.now()
  await wait(700)
  const playAt = (performance.now() - recStart) / 1000
  st().setIsPlaying(true)
  const frames = []
  for (const at of [1.5, 4, 6.5, 8.5]) {
    await wait(Math.max(0, at * 1000 - (performance.now() - recStart - playAt * 1000)))
    frames.push([(performance.now() - recStart) / 1000 - playAt, st().currentFrame])
  }
  await wait(Math.max(0, 10300 - (performance.now() - recStart - playAt * 1000)))
  const endFrame = st().currentFrame
  st().setIsPlaying(false)
  await wait(300)
  const stopped = new Promise((r) => (rec.onstop = r))
  rec.stop()
  await stopped
  const buf = new Uint8Array(await new Blob(parts).arrayBuffer())
  let bin = ''
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000))
  return { b64: btoa(bin), playAt, frames, endFrame }
})()`

app.on('browser-window-created', (_e, win) => {
  onConsole(win.webContents, (level, message) => {
    if (level >= 3 && !/Failed to load resource|net::ERR/.test(message)) console.log('      [renderer error]', message.slice(0, 400))
  })
  win.webContents.once('did-finish-load', async () => {
    try {
      await new Promise((r) => setTimeout(r, 800))
      const r = await win.webContents.executeJavaScript(SCENARIO(OUT.replace(/\\/g, '/')), true)
      if (r.skipped) {
        console.log(`SKIPPED: ${r.skipped}`)
        console.log('\nLISTEN E2E PASSED (skipped)')
        return app.exit(0)
      }
      const file = path.join(OUT, 'preview.webm')
      fs.writeFileSync(file, Buffer.from(r.b64, 'base64'))
      const A = envelope(file, { freq: TONES.a })
      const B = envelope(file, { freq: TONES.b })
      const C = envelope(file, { freq: TONES.c })
      const HI = envelope(file, { highpass: 4000 })
      check(A.length > 150, `recorded ${f1(A.length * 0.05)} s of what the preview plays`)

      // Where each song is at full level, measured well inside its clip
      const loudA = Math.max(...A.map(([, v]) => v))
      const onsetA = (A.find(([t, v]) => t > 0.2 && v > loudA - 6) || [NaN])[0]
      const t0 = onsetA // from here on, times are seconds of the video
      const LA = mean(between(A, t0 + 0.4, t0 + 2.6))
      const LB = mean(between(B, t0 + 6.3, t0 + 6.9))
      const LC = mean(between(C, t0 + 7.4, t0 + 8.6))
      const delay = onsetA - r.playAt
      check(delay > -0.1 && delay < 0.35, `the music starts ${Math.round(delay * 1000)} ms after Play is pressed`)

      const steady = between(A, t0 + 0.4, t0 + 2.6)
      check(Math.max(...steady) - Math.min(...steady) < 1.5, `a playing song holds a steady level (varies by ${f1(Math.max(...steady) - Math.min(...steady))} dB)`)

      // The split at 3 s: no gap, no click
      const cut = between(A, t0 + 2.7, t0 + 3.4)
      check(Math.min(...cut) > LA - 1.5, `no gap where a clip was split in two (lowest level around the cut is ${f1(Math.min(...cut) - LA)} dB from normal)`)
      const hiSteady = mean(between(HI, t0 + 0.6, t0 + 2.4))
      const hiCut = Math.max(...between(HI, t0 + 2.7, t0 + 3.4))
      check(hiCut < Math.max(hiSteady + 10, LA - 40), `no click at the cut (hiss band ${f1(hiCut)} dB, normally ${f1(hiSteady)} dB; the song is at ${f1(LA)} dB)`)

      // The crossfade from 5 s to 6 s
      const midA = mean(between(A, t0 + 5.45, t0 + 5.55))
      const midB = mean(between(B, t0 + 5.45, t0 + 5.55))
      check(Math.abs(midA - (LA - 3)) < 2 && Math.abs(midB - (LB - 3)) < 2, `halfway through the crossfade both songs are about 3 dB down (${f1(midA - LA)} and ${f1(midB - LB)} dB)`)
      const fadeA = between(A, t0 + 5.1, t0 + 5.9)
      const fadeB = between(B, t0 + 5.1, t0 + 5.9)
      const bumpsA = fadeA.filter((v, i) => i > 0 && v > fadeA[i - 1] + 0.8).length
      const bumpsB = fadeB.filter((v, i) => i > 0 && v < fadeB[i - 1] - 0.8).length
      check(bumpsA === 0 && bumpsB === 0, `the fade is smooth: one song only gets quieter, the other only louder (${bumpsA + bumpsB} steps the wrong way)`)
      const hiFade = Math.max(...between(HI, t0 + 5.05, t0 + 5.95))
      check(hiFade < Math.max(hiSteady + 12, LA - 35), `no crackle from the volume changing during the fade (hiss band ${f1(hiFade)} dB)`)
      const afterA = Math.max(...between(A, t0 + 6.2, t0 + 9))
      check(afterA < LA - 40, `the first song is silent after its fade (${f1(afterA - LA)} dB)`)

      // The clip that starts at 7 s, mid-playback
      const onsetC = (C.find(([t, v]) => t > t0 + 6 && v > LC - 6) || [NaN])[0]
      check(Math.abs(onsetC - t0 - 7) < 0.15, `a clip that starts while the video plays comes in on time (at ${f1(onsetC - t0)} s, should be 7.0 s)`)
      const duringC = between(B, t0 + 7.3, t0 + 8.7)
      check(Math.abs(mean(duringC) - LB) < 1 && Math.min(...duringC) > LB - 1.5, `the song already playing is not disturbed by it (${f1(mean(duringC) - LB)} dB)`)

      // Both stop at 9 s
      const tail = [A, B, C].map((e) => Math.max(...between(e, t0 + 9.25, t0 + 10)))
      check(tail[0] < LA - 40 && tail[1] < LB - 40 && tail[2] < LC - 40, `silence where there is no clip (${tail.map((v, i) => f1(v - [LA, LB, LC][i])).join(', ')} dB)`)
      const endB = (B.slice().reverse().find(([t, v]) => t < t0 + 10 && v > LB - 6) || [NaN])[0]
      check(Math.abs(endB - t0 - 9) < 0.15, `a trimmed clip stops where it was trimmed (at ${f1(endB - t0)} s, should be 9.0 s)`)

      // The picture keeps time with the sound
      const drift = r.frames.map(([t, f]) => f / 30 - (t - delay))
      check(drift.every((d) => Math.abs(d) < 0.15), `the playhead keeps time with the music (off by ${drift.map((d) => Math.round(d * 1000)).join(', ')} ms at four points)`)
    } catch (err) {
      check(false, `crashed: ${err && err.stack ? err.stack : err}`)
    }
    console.log(failed ? '\nLISTEN E2E FAILED' : `\nLISTEN E2E PASSED - recording in ${OUT}`)
    app.exit(failed ? 1 : 0)
  })
})
