/*
 * End-to-end test for the export queue and the fast export path:
 *   - three exports queued with different formats, sizes and ranges, then run in one go
 *   - an edit made after queueing must not change the queued export (it keeps a copy)
 *   - the MP4 (frames converted to YUV on the GPU, encoded by the graphics card if it can)
 *     keeps exact frame counts, the audio, and the right colours
 *
 *   electron scripts/e2e-queue.cjs     (after `npx electron-vite build`)
 */
const path = require('path')
const fs = require('fs')
const os = require('os')
const { execFileSync, spawnSync } = require('child_process')
const { app } = require('electron')
const { onConsole } = require('./lib/test-env.cjs')

const ROOT = path.join(__dirname, '..')
const OUT = path.join(os.tmpdir(), 'kakaslides-e2e-queue')
fs.mkdirSync(OUT, { recursive: true })
for (const f of fs.readdirSync(OUT)) if (/\.(mp4|webm|gif|png)$/.test(f)) fs.unlinkSync(path.join(OUT, f))
const ffmpeg = require('ffmpeg-static')
const ff = (args) => execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'pipe' })
ff(['-f', 'lavfi', '-i', 'sine=frequency=220:duration=8', '-ar', '44100', path.join(OUT, 'voice.wav')])

process.env.KAKA_QUEUE_DIR = OUT // the queue's save dialog writes here instead of asking
process.env.KAKA_LIBRARY_DIR = path.join(require('os').tmpdir(), 'kakaslides-e2e-no-library') // never the real templates, looks and brand kit
require(path.join(ROOT, 'out/main/index.js'))

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let failed = false
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)
  if (!ok) failed = true
}
const probe = (file) => spawnSync(ffmpeg, ['-hide_banner', '-i', file, '-f', 'null', '-'], { encoding: 'utf8' }).stderr
const frameCount = (info) => Number(([...info.matchAll(/frame=\s*(\d+)/g)].pop() || [])[1])
function pixel(file, frame, x, y) {
  const raw = execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-i', file, '-vf', `select=eq(n\\,${frame}),format=rgb24,crop=1:1:${x}:${y}`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])
  return [...raw.subarray(0, 3)]
}

const SCENARIO = (dir) => `(async () => { let step = 'start'; try {
  const mu = (p) => 'media://local?path=' + encodeURIComponent(p)
  const { useEditorStore } = window.__kaka
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const btn = (t) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith(t))
  const pick = (optionText, value) => {
    const sel = [...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.textContent.startsWith(optionText)))
    if (!sel) throw new Error('no select with "' + optionText + '"; menu open: ' + !!document.querySelector('[data-testid=queue-add]') + '; selects: ' + [...document.querySelectorAll('select')].map((s) => s.options[0]?.textContent).join(' / '))
    sel.value = value
    sel.dispatchEvent(new Event('change', { bubbles: true }))
  }
  const slides = [
    { id: 'a', preset: 'red', durationFrames: 45, text: '' },
    { id: 'b', preset: 'black', durationFrames: 30, text: 'Queued', animation: 'rise' },
    { id: 'c', preset: 'white', durationFrames: 45, text: 'Done', animation: 'punch', transition: 'flash' }
  ]
  useEditorStore.setState({ fps: 30, aspect: '16:9' })
  useEditorStore.getState().setSlides(slides, { resetHistory: true })
  useEditorStore.getState().setVoiceSrc(mu(${JSON.stringify(dir)} + '/voice.wav'))
  await wait(400)
  const out = {}
  const openMenu = async () => {
    for (let i = 0; i < 10 && !document.querySelector('[data-testid=queue-add]'); i++) {
      document.querySelector('[data-testid=export-menu]').click()
      await wait(250)
    }
  }
  await openMenu()
  for (let i = 0; i < 60 && /Checking/.test(document.body.textContent); i++) await wait(250)
  const enc = document.querySelector('[data-testid=export-encoder]')
  out.encoder = enc ? [...enc.options].map((o) => o.textContent).join(' | ') : 'software only'

  step = '// 1: MP4'
  // 1: MP4 720p, whole timeline
  pick('720p', '720')
  await wait(100)
  document.querySelector('[data-testid=queue-add]').click()
  for (let i = 0; i < 40 && !document.querySelector('[data-testid=export-queue]'); i++) await wait(100)
  step = '// An edit after'
  // An edit after queueing: the queued MP4 must not get this slide
  useEditorStore.getState().setSlides([...useEditorStore.getState().slides, { id: 'z', preset: 'black', durationFrames: 60, text: 'added later' }])
  await wait(200)

  step = '// 2: WebM'
  // 2: WebM 480p, only slide b
  await openMenu()
  btn('WebM').click()
  await wait(100)
  pick('480p', '480')
  useEditorStore.setState({ selectedSlideId: 'b' })
  pick('Whole timeline', 'selected')
  await wait(100)
  document.querySelector('[data-testid=queue-add]').click()
  for (let i = 0; i < 40 && document.querySelectorAll('[data-testid=export-queue] [aria-label^=Remove]').length < 2; i++) await wait(100)

  step = '// 3: GIF'
  // 3: GIF 360p, whole timeline (now with the added slide)
  btn('GIF').click()
  await wait(100)
  pick('360p', '360')
  pick('Whole timeline', 'all')
  await wait(100)
  document.querySelector('[data-testid=queue-add]').click()
  for (let i = 0; i < 40 && document.querySelectorAll('[data-testid=export-queue] [aria-label^=Remove]').length < 3; i++) await wait(100)
  out.queued = document.querySelectorAll('[data-testid=export-queue] [aria-label^=Remove]').length
  out.runLabel = document.querySelector('[data-testid=queue-run]').textContent.trim()

  step = 'document.querySelect'
  document.querySelector('[data-testid=queue-run]').click()
  out.sawQueueLabel = false
  for (let i = 0; i < 2400; i++) {
    await wait(100)
    if (/Queue \\d of 3/.test(document.body.textContent)) out.sawQueueLabel = true
    const n = document.querySelector('[role=status],[role=alert]')
    if (n && /queued export/.test(n.textContent)) { out.notice = n.textContent.replace('✕', '').trim(); break }
  }
  await openMenu()
  out.statuses = [...document.querySelectorAll('[data-testid=export-queue] [aria-label^=Remove]')].map((b) => b.previousElementSibling.textContent)
  return out
} catch (e) { return { error: 'at step ' + step + ': ' + e.message + ' | body: ' + document.body.innerText.slice(0, 600).split(String.fromCharCode(10)).join(' / ') } } })()`

app.on('browser-window-created', (_e, win) => {
  onConsole(win.webContents, (level, message) => {
    if (level >= 3) console.log('      [renderer error]', message.slice(0, 600))
  })
  win.webContents.once('did-finish-load', async () => {
    try {
      await sleep(800)
      const t0 = Date.now()
      const r = await win.webContents.executeJavaScript(SCENARIO(OUT.replace(/\\/g, '/')), true)
      if (r.error) throw new Error(r.error)
      console.log(`      encoder choices: ${r.encoder}`)
      check(r.queued === 3 && /Run queue \(3\)/.test(r.runLabel), `three exports queued ("${r.runLabel}")`)
      check(/3 queued exports finished/.test(r.notice || ''), `queue ran in ${((Date.now() - t0) / 1000).toFixed(1)}s: ${r.notice}`)
      check(r.sawQueueLabel, 'progress shows "Queue n of 3"')
      check(r.statuses && r.statuses.every((s) => s === 'Done'), `every item marked Done (${r.statuses})`)

      const files = fs.readdirSync(OUT)
      const mp4 = files.find((f) => f.endsWith('.mp4'))
      const webm = files.find((f) => f.endsWith('.webm'))
      const gif = files.find((f) => f.endsWith('.gif'))
      check(mp4 && webm && gif, `files written: ${[mp4, webm, gif].join(', ')}`)
      if (mp4) {
        const info = probe(path.join(OUT, mp4))
        check(frameCount(info) === 120, `MP4 has the 120 frames it had when queued, not the slide added later (got ${frameCount(info)})`)
        check(/Video: h264.*1280x720/.test(info), 'MP4 is H.264 1280x720')
        check(/Audio: aac.*48000 Hz/.test(info), 'MP4 has the voice (AAC 48 kHz)')
        check(/bt709/.test(info), 'MP4 is tagged BT.709')
        const red = pixel(path.join(OUT, mp4), 20, 640, 360)
        const near = (a, b) => Math.abs(a - b) <= 6
        check(near(red[0], 181) && near(red[1], 10) && near(red[2], 10), `flat red slide keeps its colour through the GPU conversion (rgb ${red})`)
        const top = pixel(path.join(OUT, mp4), 20, 640, 2)
        const bottom = pixel(path.join(OUT, mp4), 20, 640, 717)
        check(near(top[0], red[0]) && near(bottom[0], red[0]), 'picture is the right way up (edges match the middle)')
      }
      if (webm) {
        const info = probe(path.join(OUT, webm))
        check(frameCount(info) === 30, `WebM is only the selected slide (30 frames, got ${frameCount(info)})`)
        check(/Video: vp9.*854x480/.test(info), 'WebM is VP9 854x480')
      }
      if (gif) {
        const info = probe(path.join(OUT, gif))
        check(/Video: gif.*640x360/.test(info), 'GIF is 640x360')
        check(frameCount(info) >= 80, `GIF includes the slide added after the MP4 was queued (${frameCount(info)} frames at 15 fps)`)
      }
    } catch (err) {
      check(false, `crashed: ${err && err.stack ? err.stack : err}`)
    }
    console.log(failed ? '\nQUEUE E2E FAILED' : `\nQUEUE E2E PASSED - files in ${OUT}`)
    app.exit(failed ? 1 : 0)
  })
})
