/*
 * End-to-end check of the voiceover + captions feature, through the real UI:
 *  1. loads tests/fixtures/speech.wav as the voiceover (with a steady tone as "music"),
 *  2. clicks "Transcribe voiceover" (local Whisper; downloads the model the first time),
 *  3. exports an MP4 with burned-in captions and ducked music, and checks it.
 *
 *   npm run e2e:captions
 */
const path = require('path')
const fs = require('fs')
const os = require('os')
const { execFileSync, spawnSync } = require('child_process')
const { app } = require('electron')
const { onConsole } = require('./lib/test-env.cjs')

const ROOT = path.join(__dirname, '..')
const OUT = path.join(os.tmpdir(), 'kakaslides-e2e-captions')
fs.mkdirSync(OUT, { recursive: true })
const ffmpeg = require('ffmpeg-static')
const ff = (args) => execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'pipe' })
ff(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=14', '-af', 'volume=0.5', path.join(OUT, 'music.wav')])
const VOICE = path.join(ROOT, 'tests', 'fixtures', 'speech.wav')
const EXPORT_PATH = path.join(OUT, 'captions.mp4')
try {
  fs.unlinkSync(EXPORT_PATH)
} catch {
  /* first run */
}
process.env.KAKA_EXPORT_PATH = EXPORT_PATH
process.env.KAKA_LIBRARY_DIR = path.join(require('os').tmpdir(), 'kakaslides-e2e-no-library') // never the real templates, looks and brand kit
require(path.join(ROOT, 'out/main/index.js'))

let failed = false
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)
  if (!ok) failed = true
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const mu = (p) => 'media://local?path=' + encodeURIComponent(p)

app.on('browser-window-created', (_e, win) => {
  onConsole(win.webContents, (level, message) => {
    if (level >= 3) console.log('[renderer]', message)
  })
  win.webContents.once('did-finish-load', async () => {
    try {
      await sleep(800)
      const js = (code) => win.webContents.executeJavaScript(code, true)
      await js(`(() => { const { useEditorStore } = window.__kaka
        useEditorStore.getState().setAudioSrc(${JSON.stringify(mu(path.join(OUT, 'music.wav')))})
        useEditorStore.setState({ fps: 30, aspect: '16:9', bgmVolume: 1, bgmFadeOut: false, sfxEnabled: false,
          voiceSrc: ${JSON.stringify(mu(VOICE))}, voiceVolume: 1, voiceOffsetSec: 1, duckMusic: true, duckAmount: 0.25 })
        useEditorStore.getState().setSlides([
          { id: 'a', preset: 'black', durationFrames: 330, text: 'Chapter 12', font: 'yuji', textPosition: 'top' }], { resetHistory: true })
        useEditorStore.getState().setCaptions([], { resetHistory: true })
        return true })()`)
      const btn = (t) => `[...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith(${JSON.stringify(t)}))`
      await js(`(() => { const b = document.querySelector('[data-rail=captions]'); if (!b.classList.contains('is-on')) b.click(); return true })()`)
      await sleep(400)
      const t0 = Date.now()
      const result = await js(`(async () => {
        ;${btn('Transcribe voiceover')}.click()
        for (let i = 0; i < 3000; i++) {
          await new Promise((r) => setTimeout(r, 200))
          const n = document.querySelector('[role=status],[role=alert]')
          if (n && /Transcribed|failed|No speech/i.test(n.textContent)) return n.textContent.replace('✕', '').trim()
        }
        return 'timeout'
      })()`)
      check(/Transcribed/.test(result), `transcription (${((Date.now() - t0) / 1000).toFixed(1)}s incl. first-time model download): ${result}`)
      const caps = await js(`window.__kaka.useEditorStore.getState().captions.map((c) => ({ start: c.start, end: c.end, text: c.text, words: (c.words || []).length }))`)
      console.log('      captions:', caps.map((c) => `[${c.start.toFixed(2)}-${c.end.toFixed(2)}] ${c.text}`).join(' | '))
      const text = caps.map((c) => c.text).join(' ').toLowerCase()
      check(/main character/.test(text) && /trembles/.test(text) && /nobody saw it coming/.test(text), 'recognised the narration')
      check(caps.length >= 2 && caps.every((c) => c.words > 0), 'captions are split into lines with word timings')
      check(Math.abs(caps[0].start - 0.14) < 0.4, `first word starts near 0.14s (got ${caps[0] && caps[0].start.toFixed(2)})`)

      const exported = await js(`(async () => {
        ;document.querySelector('[data-testid=export-menu]').click()
        await new Promise((r) => setTimeout(r, 200))
        const size = [...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.textContent.startsWith('720p')))
        size.value = '720'; size.dispatchEvent(new Event('change', { bubbles: true }))
        await new Promise((r) => setTimeout(r, 100))
        ;${btn('Choose file')}.click()
        for (let i = 0; i < 2400; i++) {
          await new Promise((r) => setTimeout(r, 250))
          const n = document.querySelector('[role=status],[role=alert]')
          if (n && /Exported|Export failed|cancelled/i.test(n.textContent)) return n.textContent.replace('✕', '').trim()
        }
        return 'timeout'
      })()`)
      check(/Exported/.test(exported), `export with captions: ${exported}`)
      const r = spawnSync(ffmpeg, ['-hide_banner', '-i', EXPORT_PATH, '-f', 'null', '-'], { encoding: 'utf8' })
      const frames = [...r.stderr.matchAll(/frame=\s*(\d+)/g)].pop()
      check(frames && Number(frames[1]) === 330, `330 frames (got ${frames ? frames[1] : '?'})`)
      check(/Audio: aac/.test(r.stderr), 'audio track present')
      // Captions burned in: a frame while speaking differs from one before the voice starts
      const a = path.join(OUT, 'f15.png')
      const b = path.join(OUT, 'f75.png')
      ff(['-i', EXPORT_PATH, '-vf', 'select=eq(n\\,15)', '-frames:v', '1', a])
      ff(['-i', EXPORT_PATH, '-vf', 'select=eq(n\\,75)', '-frames:v', '1', b])
      check(!fs.readFileSync(a).equals(fs.readFileSync(b)), 'captions appear in the video while the voice speaks')
    } catch (err) {
      check(false, `crashed: ${err && err.stack ? err.stack : err}`)
    }
    console.log(failed ? '\nCAPTIONS E2E FAILED' : `\nCAPTIONS E2E PASSED - files in ${OUT}`)
    app.exit(failed ? 1 : 0)
  })
})
