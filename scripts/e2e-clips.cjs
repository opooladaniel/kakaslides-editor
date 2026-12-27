/*
 * Exports with a video background: the clip is read in order instead of being sought through for
 * every frame, every exported frame must be the right one, and unusual clips still work.
 *
 *   electron scripts/e2e-clips.cjs     (after `npx electron-vite build`)
 */
const path = require('path')
const fs = require('fs')
const os = require('os')
const { spawnSync } = require('child_process')
const { app } = require('electron')
const { onConsole } = require('./lib/test-env.cjs')

const ROOT = path.join(__dirname, '..')
const OUT = path.join(os.tmpdir(), 'kakaslides-e2e-clips')
fs.rmSync(OUT, { recursive: true, force: true })
fs.mkdirSync(OUT, { recursive: true })
const EXPORT_PATH = path.join(OUT, 'clips.mp4')
process.env.KAKA_EXPORT_PATH = EXPORT_PATH
process.env.KAKA_LIBRARY_DIR = path.join(os.tmpdir(), 'kakaslides-e2e-no-library')
app.setPath('userData', path.join(OUT, 'profile'))
require(path.join(ROOT, 'out/main/index.js'))
const ffmpeg = require('ffmpeg-static')
const ff = (...args) => spawnSync(ffmpeg, ['-hide_banner', ...args], { maxBuffer: 1e9 })

ff('-y', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=6', '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', path.join(OUT, 'plain.mp4'))
ff('-y', '-f', 'lavfi', '-i', 'testsrc2=size=1280x720:rate=30:duration=3', '-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-pix_fmt', 'yuv420p10le', '-profile:v', '2', path.join(OUT, 'unusual.webm'))

let failed = false
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)
  if (!ok) failed = true
}

const RUN = (slides) => `(async () => {
  const { useEditorStore } = window.__kaka
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const mu = (n) => 'media://local?path=' + encodeURIComponent(${JSON.stringify(OUT + path.sep)} + n)
  document.querySelector('[data-testid=modal-close]')?.click()
  useEditorStore.setState({ fps: 30, aspect: '16:9' })
  useEditorStore.getState().setSlides((${slides}).map((s, i) => ({ id: 'v' + i, preset: 'scene', text: '', bgDim: 0, ...s, bgImageSrc: mu(s.clip) })), { resetHistory: true })
  await wait(400)
  for (let i = 0; i < 10 && !document.querySelector('[data-testid=queue-add]'); i++) {
    document.querySelector('[data-testid=export-menu]').click()
    await wait(250)
  }
  const size = [...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.textContent.startsWith('720p')))
  size.value = '720'
  size.dispatchEvent(new Event('change', { bubbles: true }))
  await wait(150)
  ;[...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith('Choose file')).click()
  for (let i = 0; i < 2400; i++) {
    await wait(100)
    const n = [...document.querySelectorAll('[role=status],[role=alert]')].find((x) => /Exported|failed|cancelled/i.test(x.textContent))
    if (n) return n.textContent.replace('✕', '').trim()
  }
  return 'timeout'
})()`

const W = 160
const H = 90
const small = (file) => {
  const b = ff('-v', 'error', '-i', file, '-fps_mode', 'passthrough', '-vf', `scale=${W}:${H}`, '-pix_fmt', 'gray', '-f', 'rawvideo', 'pipe:1').stdout
  return Array.from({ length: b.length / (W * H) }, (_, i) => b.subarray(i * W * H, (i + 1) * W * H))
}
const apart = (a, b) => {
  let s = 0
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) ** 2
  return s / a.length
}
/** The frame of `src` near `guess` that `frame` shows */
const which = (frame, src, guess) => {
  let best = -1
  let least = Infinity
  for (let j = Math.max(0, guess - 3); j <= Math.min(src.length - 1, guess + 3); j++) {
    const d = apart(frame, src[j])
    if (d < least) [least, best] = [d, j]
  }
  return best
}

app.on('browser-window-created', (_e, win) => {
  const logs = []
  onConsole(win.webContents, (_level, message) => logs.push(message))
  win.webContents.once('did-finish-load', async () => {
    try {
      await new Promise((r) => setTimeout(r, 800))
      const clip = () => (JSON.parse((logs.filter((l) => l.includes('[export-stats] {')).pop() || '[export-stats] {}').replace('[export-stats] ', '')) || {}).clip || {}
      const src = small(path.join(OUT, 'plain.mp4'))
      let notice = await win.webContents.executeJavaScript(RUN(`[{ clip: 'plain.mp4', durationFrames: 240 }, { clip: 'plain.mp4', durationFrames: 40, bgVideoStart: 1.5 }]`), true)
      check(/Exported/.test(notice), `exported: ${notice}`)
      let out = small(EXPORT_PATH)
      check(out.length === 280, `all 280 frames (got ${out.length})`)
      const want = (k) => (k < 240 ? k % 180 : k - 240 + 45)
      const wrong = out.map((f, k) => [k, which(f, src, want(k))]).filter(([k, j]) => j !== want(k))
      check(!wrong.length, `every frame is the right one of the clip, also where it starts over and from 1.5 s in${wrong.length ? ` (wrong: ${JSON.stringify(wrong.slice(0, 8))})` : ''}`)
      check(clip().read > 260 && clip().seeks < 20, `the clip was read in order (${clip().read} frames read, ${clip().seeks} seeks)`)

      fs.unlinkSync(EXPORT_PATH)
      notice = await win.webContents.executeJavaScript(RUN(`[{ clip: 'unusual.webm', durationFrames: 30 }]`), true)
      out = small(EXPORT_PATH)
      const odd = small(path.join(OUT, 'unusual.webm'))
      check(/Exported/.test(notice) && out.length === 30 && clip().read === 0 && out.every((f, k) => which(f, odd, k) === k), `a 10-bit clip is left to the browser and comes out right (${clip().seeks} seeks)`)
    } catch (err) {
      check(false, `crashed: ${err && err.stack ? err.stack : err}`)
    }
    console.log(failed ? '\nCLIPS E2E FAILED' : `\nCLIPS E2E PASSED - files in ${OUT}`)
    app.exit(failed ? 1 : 0)
  })
})
