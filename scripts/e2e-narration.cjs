/*
 * End-to-end check of "Time slides to the narration", through the real UI:
 *  1. loads tests/fixtures/speech.wav as the voiceover with its word-timed captions,
 *  2. clicks "Make 3 new slides" and checks each slide starts as its sentence is spoken,
 *  3. clicks "Fit my slides" on hand-made slides (intro kept, flash kept, "Chapter 12" on its words),
 *  4. exports the made slides with the voice and checks the MP4.
 *
 *   npm run e2e:narration
 */
const path = require('path')
const fs = require('fs')
const os = require('os')
const { spawnSync } = require('child_process')
const ROOT = path.join(__dirname, '..')
const OUT = path.join(os.tmpdir(), 'kakaslides-e2e-narration')
fs.mkdirSync(OUT, { recursive: true })
const EXPORT_PATH = path.join(OUT, 'narration.mp4')
try { fs.unlinkSync(EXPORT_PATH) } catch { /* first run */ }
process.env.KAKA_EXPORT_PATH = EXPORT_PATH
const { app } = require('electron')
const { onConsole } = require('./lib/test-env.cjs')
process.env.KAKA_LIBRARY_DIR = path.join(require('os').tmpdir(), 'kakaslides-e2e-no-library') // never the real templates, looks and brand kit
require(path.join(ROOT, 'out/main/index.js'))
const VOICE = path.join(ROOT, 'tests', 'fixtures', 'speech.wav')
const mu = (p) => 'media://local?path=' + encodeURIComponent(p)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
// Whisper's word-timed output for tests/fixtures/speech.wav (from the Windows run)
const cue = (id, start, end, text) => { const ws = text.split(' '); const d = (end - start) / ws.length
  return { id, start, end, text, words: ws.map((w, i) => ({ text: w, start: +(start + i * d).toFixed(3), end: +(start + (i + 1) * d - 0.03).toFixed(3) })) } }
const CUES = [cue('a', 0.14, 2.44, 'The main character finally snaps.'), cue('b', 2.68, 4.36, 'The whole sect trembles,'),
  cue('c', 4.6, 6.36, 'and nobody saw it coming.'), cue('d', 6.92, 8.56, 'Chapter 12 begins tonight.')]
let failed = false
const check = (ok, msg) => { console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`); if (!ok) failed = true }
app.on('browser-window-created', (_e, win) => {
  onConsole(win.webContents, (level, message) => { if (level >= 2 && !/Security Warning/.test(message)) console.log('[renderer]', message) })
  win.webContents.once('did-finish-load', async () => {
    try {
      win.setSize(1500, 1000); await sleep(600)
      const js = (c) => win.webContents.executeJavaScript(c, true)
      const notice = `(async () => { for (let i = 0; i < 50; i++) { await new Promise(r => setTimeout(r, 100)); const n = document.querySelector('[role=status],[role=alert]'); if (n) return n.textContent.replace('✕','').trim() } return '' })()`
      const starts = `(() => { const s = window.__kaka.useEditorStore.getState(); let c = 0; return s.slides.map(x => { const r = { id: x.id, start: c, dur: x.durationFrames, text: x.text, font: x.font, sfx: x.sfx }; c += x.durationFrames; return r }) })()`
      await js(`(() => { window.confirm = () => true; const { useEditorStore } = window.__kaka
        useEditorStore.setState({ fps: 30, aspect: '16:9', musicClips: [], sfxEnabled: false,
          voiceSrc: ${JSON.stringify(mu(VOICE))}, voiceVolume: 1, voiceOffsetSec: 1, duckMusic: false })
        useEditorStore.getState().setSlides([
          { id: 'look', preset: 'black', durationFrames: 90, text: 'old', font: 'mincho', animation: 'rise', pattern: 'halftone', patternColor: '#3a0d0d',
            vignette: true, textGlow: true, sfx: 'snap', transition: 'fade', transitionFrames: 6, subtext: 'remove me' }], { resetHistory: true })
        useEditorStore.getState().setCaptions(${JSON.stringify(CUES)}, { resetHistory: true })
        useEditorStore.getState().setCaptionStyle({ enabled: false })
        return true })()`)
      await js(`(() => { const b = document.querySelector('[data-rail=voice]'); if (!b.classList.contains('is-on')) b.click(); return true })()`)
      await sleep(500)
      const label = await js(`document.querySelector('[data-testid=make-narration-slides]').textContent`)
      check(label === 'Make 3 new slides', `live count on the button: "${label}"`)
      await js(`document.querySelector('[data-testid=make-narration-slides]').click(); true`)
      const n1 = await js(notice)
      check(/Made 3 slides/.test(n1), `make: ${n1}`)
      let sl = await js(starts)
      console.log('      ', sl.map(s => `${s.start}+${s.dur} "${s.text}"`).join(' | '))
      check(sl.length === 3 && sl[0].start === 0 && sl[1].start === Math.round((1 + 2.68 - 0.12) * 30) && sl[2].start === Math.round((1 + 6.92 - 0.12) * 30), 'slides cut just before each sentence (voice starts at 1 s)')
      check(sl[1].text === 'The whole sect trembles, and nobody saw it coming.' && sl.every(s => s.font === 'mincho' && s.sfx === 'none'), 'words on the slides, look copied, no sound')
      const total = sl.reduce((n, s) => n + s.dur, 0)
      check(total === Math.round((1 + 8.53 + 0.6) * 30), `ends 0.6 s after the last word (${total} frames)`)
      // undo restores the original slide
      await js(`window.__kaka.useEditorStore.getState().undo(); true`)
      sl = await js(starts)
      check(sl.length === 1 && sl[0].id === 'look', 'Ctrl+Z brings back the old slides')
      await js(`window.__kaka.useEditorStore.getState().redo(); true`)
      // render one frame of the middle slide for a screenshot
      await js(`window.__kaka.useEditorStore.getState().setCurrentFrame(150); true`); await sleep(900)
      fs.writeFileSync(path.join(OUT, 'make.png'), (await win.webContents.capturePage()).toPNG())

      // ---- Fit my own slides ----
      await js(`(() => { window.__kaka.useEditorStore.getState().setSlides([
        { id: 'intro', preset: 'white', durationFrames: 45, text: 'INTRO' },
        { id: 'p1', preset: 'black', durationFrames: 60, text: 'The main character' },
        { id: 'flash', preset: 'red', durationFrames: 4, text: '嘘', vertical: true },
        { id: 'p2', preset: 'black', durationFrames: 30, text: 'Betrayal' },
        { id: 'p3', preset: 'black', durationFrames: 30, text: 'Chapter 12' }]); window.__kaka.useEditorStore.getState().selectSlide('p1'); return true })()`)
      await sleep(300)
      await js(`(() => { const c = [...document.querySelectorAll('label')].find(l => l.textContent.startsWith('Only from the selected slide')).querySelector('input'); c.click(); return true })()`)
      await sleep(200)
      const fitLabel = await js(`document.querySelector('[data-testid=fit-narration-slides]').textContent`)
      check(fitLabel === 'Fit my 4 slides to the narration', `fit button: "${fitLabel}"`)
      await js(`document.querySelector('[data-testid=fit-narration-slides]').click(); true`)
      const n2 = await js(notice)
      check(/Retimed/.test(n2) && /1 started on their spoken words/.test(n2), `fit: ${n2}`)
      sl = await js(starts)
      console.log('      ', sl.map(s => `${s.id}@${s.start}+${s.dur}`).join(' | '))
      check(sl[0].dur === 45 && sl[1].start === 45, 'intro slide untouched')
      check(sl[2].dur === 4, 'flash keeps its 4 frames')
      check([Math.round((1 + 2.68 - 0.12) * 30), Math.round((1 + 4.6 - 0.12) * 30)].includes(sl[2].start), 'flash lands on a pause between lines')
      check(sl[4].start === Math.round((1 + 6.92 - 0.12) * 30), '"Chapter 12" starts as it is spoken')
      fs.writeFileSync(path.join(OUT, 'fit.png'), (await win.webContents.capturePage()).toPNG())

      // ---- export the made slides with the voice ----
      await js(`window.__kaka.useEditorStore.getState().undo(); window.__kaka.useEditorStore.getState().undo(); true`)
      sl = await js(starts)
      check(sl.length === 3 && sl[1].text.startsWith('The whole sect'), 'undo back to the made slides')
      const res = await js(`(async () => {
        const wait = (ms) => new Promise(r => setTimeout(r, ms))
        const btn = (t) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith(t))
        document.querySelector('[data-testid=export-menu]').click(); await wait(150)
        const sel = [...document.querySelectorAll('select')].find(s => [...s.options].some(o => o.textContent.startsWith('720p')))
        sel.value = '720'; sel.dispatchEvent(new Event('change', { bubbles: true })); await wait(80)
        btn('Choose file').click()
        for (let i = 0; i < 900; i++) { await wait(200); const n = document.querySelector('[role=status],[role=alert]'); if (n && /Exported|failed|cancelled/i.test(n.textContent)) return n.textContent.replace('✕','') }
        return 'timeout' })()`)
      check(/Exported/.test(res), 'export: ' + res)
      const r = spawnSync(require('ffmpeg-static'), ['-hide_banner', '-i', EXPORT_PATH, '-f', 'null', '-'], { encoding: 'utf8' })
      const frames = [...r.stderr.matchAll(/frame=\s*(\d+)/g)].pop()
      check(frames && Number(frames[1]) === 304, `304 frames, as long as the narration (got ${frames ? frames[1] : '?'})`)
      check(/Audio: aac/.test(r.stderr), 'voice is in the export')
    } catch (err) { check(false, 'crashed: ' + (err && err.stack || err)) }
    console.log(failed ? '\nNARRATION E2E FAILED' : `\nNARRATION E2E PASSED - files in ${OUT}`)
    app.exit(failed ? 1 : 0)
  })
})
