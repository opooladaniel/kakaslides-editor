/*
 * End-to-end smoke test: boots the real built app, builds a timeline that uses every feature
 * (animations, camera moves, transitions, image + video backgrounds, music with beats, SFX),
 * clicks Export in the real UI, and checks the MP4 that FFmpeg wrote.
 *
 *   npm run e2e            (Windows / macOS / Linux desktop)
 *   xvfb-run -a npm run e2e  (headless Linux)
 *
 * Output goes to <tmp>/kakaslides-e2e/. Exit code 0 = pass.
 */
const path = require('path')
const fs = require('fs')
const os = require('os')
const { execFileSync } = require('child_process')
const { app } = require('electron')
const { onConsole } = require('./lib/test-env.cjs')

const ROOT = path.join(__dirname, '..')
const OUT = path.join(os.tmpdir(), 'kakaslides-e2e')
fs.mkdirSync(OUT, { recursive: true })
const ffmpeg = require('ffmpeg-static')
const ff = (args) => execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'pipe' })

// 1. Test media
ff(['-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30', '-t', '6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', path.join(OUT, 'clip.mp4')])
ff(['-f', 'lavfi', '-i', 'smptehdbars=size=800x1200', '-frames:v', '1', path.join(OUT, 'cover.png')])
ff(['-f', 'lavfi', '-i', 'sine=frequency=110:duration=12', '-af', "volume='if(lt(mod(t,0.5),0.06),1,0.05)':eval=frame", '-ar', '44100', path.join(OUT, 'beats.wav')])

const EXPORT_PATH = path.join(OUT, 'export.mp4')
try {
  fs.unlinkSync(EXPORT_PATH)
} catch {
  /* first run */
}
process.env.KAKA_EXPORT_PATH = EXPORT_PATH // skips the save dialog
process.env.KAKA_LIBRARY_DIR = path.join(require('os').tmpdir(), 'kakaslides-e2e-no-library') // never the real templates, looks and brand kit
require(path.join(ROOT, 'out/main/index.js'))

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let failed = false
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)
  if (!ok) failed = true
}

const SCENARIO = (media) => `(async () => {
  const mu = (p) => 'media://local?path=' + encodeURIComponent(p)
  const M = ${JSON.stringify(media)}
  const { useEditorStore } = window.__kaka
  const slides = [
    { id: 'a', preset: 'black', durationFrames: 30, text: 'CHAPTER 1\\nThe Awakening', subtext: 'WEB NOVEL', animation: 'rise', camera: 'zoom-in', vignette: true, sfx: 'ding' },
    { id: 'b', preset: 'red', durationFrames: 4, text: '嘘', vertical: true, sfx: 'snap' },
    { id: 'c', preset: 'scene', durationFrames: 45, text: 'Novel Title', bgImageSrc: mu(M + '/cover.png'), bgFit: 'blur', animation: 'spread', camera: 'zoom-in', letterbox: true, transition: 'flash', sfx: 'drum' },
    { id: 'd', preset: 'scene', durationFrames: 60, text: 'The MC finally snaps', font: 'gothic', textPosition: 'bottom', bgImageSrc: mu(M + '/clip.mp4'), bgVideoStart: 1, transition: 'push-left', transitionFrames: 8, sfx: 'whoosh' },
    { id: 'e', preset: 'black', durationFrames: 45, text: 'I refuse to die here.', animation: 'typewriter', transition: 'glitch', grain: true, sfx: 'typing' },
    { id: 'f', preset: 'red', durationFrames: 30, text: 'S-TIER', font: 'impact', animation: 'punch', camera: 'shake', transition: 'zoom', sfx: 'thud' },
    { id: 'g', preset: 'white', durationFrames: 30, text: 'PLOT TWIST', animation: 'glitch', transition: 'slice', sfx: 'glitch' }
  ]
  useEditorStore.setState({ fps: 30, aspect: '16:9' })
  useEditorStore.getState().setAudioSrc(mu(M + '/beats.wav'))
  useEditorStore.getState().setSlides(slides, { resetHistory: true })
  await new Promise((r) => setTimeout(r, 400))
  const btn = (t) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith(t))
  document.querySelector('[data-testid=export-menu]').click()
  await new Promise((r) => setTimeout(r, 200))
  const size = [...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.textContent.startsWith('720p')))
  size.value = '720'
  size.dispatchEvent(new Event('change', { bubbles: true }))
  await new Promise((r) => setTimeout(r, 100))
  btn('Choose file').click()
  for (let i = 0; i < 2400; i++) {
    await new Promise((r) => setTimeout(r, 250))
    const n = document.querySelector('[role=status],[role=alert]')
    if (n && /Exported|failed|cancelled/i.test(n.textContent)) return n.textContent
  }
  return 'timeout'
})()`

app.on('browser-window-created', (_e, win) => {
  win.webContents.once('did-finish-load', async () => {
    try {
      await sleep(800)
      const t0 = Date.now()
      const result = await win.webContents.executeJavaScript(SCENARIO(OUT.replace(/\\/g, '/')), true)
      check(/Exported/.test(result), `export finished in ${((Date.now() - t0) / 1000).toFixed(1)}s (${result.replace('✕', '').trim()})`)
      check(fs.existsSync(EXPORT_PATH) && fs.statSync(EXPORT_PATH).size > 10000, 'MP4 file written')
      // Decode the whole file and count frames / check audio
      let info = ''
      try {
        execFileSync(ffmpeg, ['-hide_banner', '-i', EXPORT_PATH, '-f', 'null', '-'], { stdio: 'pipe' })
      } catch (err) {
        info = String(err.stderr || '')
      }
      if (!info) {
        const r = require('child_process').spawnSync(ffmpeg, ['-hide_banner', '-i', EXPORT_PATH, '-f', 'null', '-'], { encoding: 'utf8' })
        info = r.stderr
      }
      const frames = [...info.matchAll(/frame=\s*(\d+)/g)].pop()
      check(frames && Number(frames[1]) === 244, `exactly 244 video frames (got ${frames ? frames[1] : '?'})`)
      check(/Stream #0:\d.*Video: h264.*1280x720/.test(info), 'H.264 1280x720 video stream')
      check(/Stream #0:\d.*Audio: aac.*48000 Hz/.test(info), 'AAC 48 kHz audio stream')
      // Background video must actually move: two frames 0.5 s apart in the clip should differ
      const a = path.join(OUT, 'f100.png')
      const b = path.join(OUT, 'f115.png')
      ff(['-i', EXPORT_PATH, '-vf', 'select=eq(n\\,100)', '-frames:v', '1', a])
      ff(['-i', EXPORT_PATH, '-vf', 'select=eq(n\\,115)', '-frames:v', '1', b])
      check(!fs.readFileSync(a).equals(fs.readFileSync(b)), 'background video advances between frames')
    } catch (err) {
      check(false, `crashed: ${err && err.stack ? err.stack : err}`)
    }
    console.log(failed ? '\nE2E FAILED' : `\nE2E PASSED - files in ${OUT}`)
    app.exit(failed ? 1 : 0)
  })
})
