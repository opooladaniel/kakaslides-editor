/*
 * A graphics-card encoder that fails part-way must not fail the export: Kakaslides redoes it
 * with the software encoder, to the same file, without asking where to save again.
 * KAKA_TEST_BROKEN_HW makes the app believe it has a hardware encoder that always fails.
 *
 *   electron scripts/e2e-hwfallback.cjs     (after `npx electron-vite build`)
 */
const path = require('path')
const fs = require('fs')
const os = require('os')
const { spawnSync } = require('child_process')
const { app } = require('electron')
const { onConsole } = require('./lib/test-env.cjs')

const ROOT = path.join(__dirname, '..')
const OUT = path.join(os.tmpdir(), 'kakaslides-e2e-hwfallback')
fs.mkdirSync(OUT, { recursive: true })
const EXPORT_PATH = path.join(OUT, 'fallback.mp4')
try {
  fs.unlinkSync(EXPORT_PATH)
} catch {
  /* first run */
}
process.env.KAKA_EXPORT_PATH = EXPORT_PATH
process.env.KAKA_TEST_BROKEN_HW = '1'
process.env.KAKA_LIBRARY_DIR = path.join(require('os').tmpdir(), 'kakaslides-e2e-no-library') // never the real templates, looks and brand kit
require(path.join(ROOT, 'out/main/index.js'))
const ffmpeg = require('ffmpeg-static')

let failed = false
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)
  if (!ok) failed = true
}

const SCENARIO = `(async () => {
  const { useEditorStore } = window.__kaka
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  useEditorStore.setState({ fps: 30, aspect: '16:9' })
  useEditorStore.getState().setSlides([
    { id: 'a', preset: 'red', durationFrames: 40, text: 'Fallback', animation: 'rise', camera: 'zoom-in' },
    { id: 'b', preset: 'black', durationFrames: 50, text: 'still works', animation: 'punch', camera: 'zoom-out' }
  ], { resetHistory: true })
  await wait(300)
  const out = { details: [] }
  for (let i = 0; i < 10 && !document.querySelector('[data-testid=queue-add]'); i++) {
    document.querySelector('[data-testid=export-menu]').click()
    await wait(250)
  }
  for (let i = 0; i < 40 && /Checking/.test(document.body.textContent); i++) await wait(250)
  const enc = document.querySelector('[data-testid=export-encoder]')
  out.encoder = enc ? enc.value + ': ' + enc.options[enc.selectedIndex].textContent : 'none'
  ;[...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith('Choose file')).click()
  for (let i = 0; i < 1200; i++) {
    await wait(100)
    const d = document.querySelector('[title*=retrying]')
    if (d) out.details.push(d.title)
    const n = document.querySelector('[role=status],[role=alert]')
    if (n && /Exported|failed|cancelled/i.test(n.textContent)) { out.notice = n.textContent.replace('✕', '').trim(); break }
  }
  return out
})()`

app.on('browser-window-created', (_e, win) => {
  const logs = []
  onConsole(win.webContents, (_level, message) => logs.push(message))
  win.webContents.once('did-finish-load', async () => {
    try {
      await new Promise((r) => setTimeout(r, 800))
      const r = await win.webContents.executeJavaScript(SCENARIO, true)
      check(/^auto/.test(r.encoder), `the (pretend) graphics card encoder is chosen (${r.encoder})`)
      check(/Exported/.test(r.notice || ''), `export still succeeds: ${r.notice}`)
      check(logs.some((l) => /Hardware encoder failed, exporting again with x264/.test(l)), 'it retried with the software encoder')
      const stats = logs.filter((l) => l.includes('[export-stats]')).pop() || ''
      check(/"encoder":"libx264"/.test(stats), 'the file came from x264')
      const info = spawnSync(ffmpeg, ['-hide_banner', '-i', EXPORT_PATH, '-f', 'null', '-'], { encoding: 'utf8' }).stderr
      const frames = Number(([...info.matchAll(/frame=\s*(\d+)/g)].pop() || [])[1])
      check(frames === 90, `all 90 frames (got ${frames})`)
    } catch (err) {
      check(false, `crashed: ${err && err.stack ? err.stack : err}`)
    }
    console.log(failed ? '\nHW FALLBACK E2E FAILED' : `\nHW FALLBACK E2E PASSED - files in ${OUT}`)
    app.exit(failed ? 1 : 0)
  })
})
