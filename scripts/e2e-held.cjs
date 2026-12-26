/*
 * Exports of held pictures: each is encoded a few times instead of once per frame, with still pictures
 * added in between (src/main/stillPictures.ts), and the video must
 * still have every frame, at a constant rate, with its sound. Also: the older way takes over when
 * that does not work out, and Cancel leaves nothing behind.
 *
 *   electron scripts/e2e-held.cjs     (after `npx electron-vite build`)
 */
const path = require('path')
const fs = require('fs')
const os = require('os')
const { spawnSync } = require('child_process')
const { app } = require('electron')
const { onConsole } = require('./lib/test-env.cjs')

const ROOT = path.join(__dirname, '..')
const OUT = path.join(os.tmpdir(), 'kakaslides-e2e-held')
fs.rmSync(OUT, { recursive: true, force: true })
fs.mkdirSync(OUT, { recursive: true })
const EXPORT_PATH = path.join(OUT, 'held.mp4')
process.env.KAKA_EXPORT_PATH = EXPORT_PATH
process.env.KAKA_NO_HW_ENCODE = '1' // so the older way below is the software encoder too
process.env.KAKA_LIBRARY_DIR = path.join(os.tmpdir(), 'kakaslides-e2e-no-library')
// A profile of its own: unsaved work left by another run would be offered at launch
app.setPath('userData', path.join(OUT, 'profile'))
require(path.join(ROOT, 'out/main/index.js'))
const ffmpeg = require('ffmpeg-static')
const ff = (...args) => spawnSync(ffmpeg, ['-hide_banner', ...args], { encoding: 'utf8', maxBuffer: 1e9 })

let failed = false
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)
  if (!ok) failed = true
}

const SLIDES = `[
  { id: 'a', preset: 'black', durationFrames: 90, text: 'A held card', sfx: 'ding' },
  { id: 'b', preset: 'red', durationFrames: 80, text: 'rises, then holds', animation: 'rise', animationFrames: 15, transition: 'fade', transitionFrames: 8 },
  { id: 'c', preset: 'white', durationFrames: 1, text: 'one' },
  { id: 'd', preset: 'black', durationFrames: 40, text: 'moves', camera: 'zoom-in' },
  { id: 'e', preset: 'red', durationFrames: 400, text: 'a long hold' },
  { id: 'f', preset: 'black', durationFrames: 90, text: 'A held card' }
]`
const FRAMES = 701
const RUN = (cancel) => `(async () => {
  const { useEditorStore } = window.__kaka
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const old = document.querySelector('[data-testid=modal-close]')
  if (old) old.click()
  useEditorStore.setState({ fps: 30, aspect: '16:9' })
  useEditorStore.getState().setSlides(${cancel ? `Array.from({ length: 60 }, (_, i) => ({ id: 'x' + i, preset: 'black', durationFrames: 60, text: 'Card ' + i, ...(i % 2 ? { camera: 'zoom-in' } : {}) }))` : SLIDES}, { resetHistory: true })
  await wait(300)
  for (let i = 0; i < 10 && !document.querySelector('[data-testid=queue-add]'); i++) {
    document.querySelector('[data-testid=export-menu]').click()
    await wait(250)
  }
  ;[...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith('Choose file')).click()
  if (${cancel}) {
    await wait(1500)
    const btn = () => [...document.querySelectorAll('button')].filter((b) => /cancel export|stop/i.test(b.textContent))
    btn()[0]?.click()
    await wait(200)
    btn().pop()?.click()
  }
  for (let i = 0; i < 1200; i++) {
    await wait(100)
    const n = [...document.querySelectorAll('[role=status],[role=alert]')].find((x) => /Exported|failed|cancelled/i.test(x.textContent))
    if (n) return n.textContent.replace('✕', '').trim()
  }
  return 'timeout'
})()`

function inspect(file) {
  const info = ff('-i', file, '-f', 'null', '-').stderr
  const frames = Number(([...info.matchAll(/frame=\s*(\d+)/g)].pop() || [])[1])
  const hashes = ff('-v', 'error', '-i', file, '-map', '0:v', '-f', 'framemd5', '-').stdout.split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split(',').map((x) => x.trim()))
  return { info, frames, hashes }
}

app.on('browser-window-created', (_e, win) => {
  const logs = []
  onConsole(win.webContents, (_level, message) => logs.push(message))
  win.webContents.once('did-finish-load', async () => {
    try {
      await new Promise((r) => setTimeout(r, 800))
      const stats = () => logs.filter((l) => l.includes('[export-stats] {')).pop() || ''
      let notice = await win.webContents.executeJavaScript(RUN(false), true)
      check(/Exported/.test(notice), `exported: ${notice}`)
      check(/"holds":true/.test(stats()), 'the held pictures were not encoded frame by frame')
      const a = inspect(EXPORT_PATH)
      check(a.frames === FRAMES, `all ${FRAMES} frames (got ${a.frames})`)
      check(/Video: h264 \(High\).*1920x1080.*30 fps, 30 tbr/.test(a.info) && /Audio: aac.*48000 Hz/.test(a.info), 'H.264 1080p at a constant 30 fps, with AAC sound')
      check(a.hashes.every((h, i) => !i || Number(h[2]) === Number(a.hashes[i - 1][2]) + Number(h[3])), 'the frames are evenly spaced')
      const still = (from, to) => a.hashes.slice(from, to).every((h) => h[5] === a.hashes[from][5])
      check(still(30, 90) && still(260, 380) && still(640, 701), 'a held picture settles and stays exactly the same')
      check(a.hashes[89][5] !== a.hashes[171][5] && new Set(a.hashes.slice(171, 211).map((h) => h[5])).size > 30, 'moving frames move')
      check(!ff('-v', 'warning', '-err_detect', 'explode', '-i', EXPORT_PATH, '-f', 'null', '-').stderr, 'the decoder has nothing to complain about')
      const seek = ff('-v', 'error', '-ss', '16', '-i', EXPORT_PATH, '-map', '0:v', '-frames:v', '1', '-f', 'framemd5', '-').stdout
      check(seek.includes(a.hashes[480][5]), 'seeking into the middle of a hold shows the card')

      process.env.KAKA_TEST_BROKEN_HOLDS = '1'
      fs.renameSync(EXPORT_PATH, path.join(OUT, 'first.mp4'))
      notice = await win.webContents.executeJavaScript(RUN(false), true)
      delete process.env.KAKA_TEST_BROKEN_HOLDS
      check(/Exported/.test(notice) && logs.some((l) => /Encoding held pictures failed/.test(l)) && /"holds":false/.test(stats()), 'when that does not work out the export is done the older way')
      const b = inspect(EXPORT_PATH)
      check(b.frames === FRAMES, `with the same ${FRAMES} frames (got ${b.frames})`)
      const psnr = Number((/average:([\d.]+)/.exec(ff('-i', EXPORT_PATH, '-i', path.join(OUT, 'first.mp4'), '-lavfi', 'psnr', '-f', 'null', '-').stderr) || [])[1])
      check(psnr > 40, `both ways look the same (PSNR ${psnr} dB)`)

      fs.unlinkSync(EXPORT_PATH)
      notice = await win.webContents.executeJavaScript(RUN(true), true)
      check(/cancelled/i.test(notice), `Cancel works part-way: ${notice}`)
      await new Promise((r) => setTimeout(r, 500))
      check(!fs.existsSync(EXPORT_PATH) && !fs.readdirSync(OUT).some((n) => n.startsWith('.kakaslides-exporting-')), 'and leaves no file or work folder behind')
    } catch (err) {
      check(false, `crashed: ${err && err.stack ? err.stack : err}`)
    }
    console.log(failed ? '\nHELD PICTURES E2E FAILED' : `\nHELD PICTURES E2E PASSED - files in ${OUT}`)
    app.exit(failed ? 1 : 0)
  })
})
