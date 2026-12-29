/*
 * End-to-end test for the cultivation and everyday motion graphics and the fantasy transitions:
 * each one draws something on the real preview, raises no error, and shows the same picture when
 * the playhead comes back to a frame (a frame depends on time alone, never on what was drawn before).
 *
 *   electron scripts/e2e-effects.cjs     (after `npx electron-vite build`)
 */
const path = require('path')
const fs = require('fs')
const os = require('os')
const { spawnSync } = require('child_process')
const { app } = require('electron')
const { onConsole } = require('./lib/test-env.cjs')

const ROOT = path.join(__dirname, '..')
const OUT = path.join(os.tmpdir(), 'kakaslides-e2e-effects')
fs.mkdirSync(OUT, { recursive: true })
const EXPORT_PATH = path.join(OUT, 'effects.mp4')
fs.rmSync(EXPORT_PATH, { force: true })
process.env.KAKA_LIBRARY_DIR = path.join(os.tmpdir(), 'kakaslides-e2e-no-library')
process.env.KAKA_EXPORT_PATH = EXPORT_PATH // skips the save dialog
require(path.join(ROOT, 'out/main/index.js'))

const MOTION = ['tribulation', 'breakthrough', 'formation', 'swords', 'aura', 'petals', 'leaves', 'rain', 'snow', 'fireflies', 'lanterns', 'steam', 'sunbeams']
const TRANSITIONS = ['slash', 'ink', 'lightning', 'mist', 'formation', 'burn']

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let failed = false
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)
  if (!ok) failed = true
}
app.on('browser-window-created', (_e, win) => {
  let errors = 0
  onConsole(win.webContents, (level, message) => {
    if (level >= 3) {
      errors++
      console.log('      [renderer error]', message.slice(0, 400))
    }
  })
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(`(async () => { ${code} })()`, true)
    // The preview at a frame, once it has stopped changing
    const at = async (frame) => {
      await js(`window.__kaka.useEditorStore.getState().setCurrentFrame(${frame})`)
      let last = ''
      for (let i = 0; i < 20; i++) {
        await sleep(120)
        const now = await js(`return document.querySelector('[data-testid=preview-canvas]').toDataURL('image/png')`)
        if (now === last) return now
        last = now
      }
      return last
    }
    try {
      win.setContentSize(1440, 900)
      await sleep(900)
      const scene = `st.setSlides([{ id: 'a', preset: 'scene', customBgColor: '#1a2230', durationFrames: 150, text: '' }], { resetHistory: true })`
      await js(`const st = window.__kaka.useEditorStore.getState(); window.__kaka.useEditorStore.setState({ fps: 30, layers: [] }); ${scene}`)
      const empty = await at(40)
      for (const fx of MOTION) {
        await js(`window.__kaka.useEditorStore.setState({ layers: [{ id: 'm', kind: 'motion', start: 0, duration: 120, x: 0.5, y: 0.6, scale: 1, rotation: 0, opacity: 1, fx: ${JSON.stringify(fx)}, speed: 1, seed: 7, fadeIn: 0, fadeOut: 0 }] })`)
        const first = await at(40)
        const later = await at(75)
        const again = await at(40)
        check(first !== empty && later !== first && again === first, `${fx}: draws, moves, and frame 40 is the same picture when the playhead comes back`)
      }
      const added = await js(`const row = () => document.querySelector('[data-testid=add-motion-menu]')
        const list = () => document.querySelector('[data-testid=motion-presets]')
        for (let i = 0; i < 40 && !list(); i++) {
          if (row().offsetParent === null) document.querySelector('[data-rail=add]').click() // the Add panel is closed
          else row().click()
          await new Promise((r) => setTimeout(r, 400))
        }
        return list() ? list().textContent : ''`)
      check(/Cultivation/.test(added) && /Everyday/.test(added) && /Formation array/.test(added) && /Sky lanterns/.test(added), 'the Add drawer lists the Cultivation and Everyday groups')
      await js(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await new Promise((r) => setTimeout(r, 200))`)

      await js(`const st = window.__kaka.useEditorStore.getState(); window.__kaka.useEditorStore.setState({ layers: [] })
        st.setSlides([{ id: 'a', preset: 'white', durationFrames: 30, text: 'BEFORE' }, { id: 'b', preset: 'red', durationFrames: 60, text: 'AFTER' }], { resetHistory: true })`)
      const before = await at(20)
      const after = await at(70)
      const cutMid = await at(42)
      check(cutMid === after, 'with a plain cut, frame 42 is already the new slide')
      for (const tr of TRANSITIONS) {
        await js(`window.__kaka.useEditorStore.getState().updateSlide('b', { transition: ${JSON.stringify(tr)}, transitionFrames: 24 })`)
        const mid = await at(42)
        const midAgain = (await at(36), await at(42))
        const end = await at(70)
        const start = await at(20)
        check(mid !== before && mid !== after && midAgain === mid && end === after && start === before, `${tr}: half-way it is neither slide, the same picture twice, and it ends on the new slide`)
      }
      const script = await js(`const st = window.__kaka.useEditorStore.getState(); return st.slides.find((s) => s.id === 'b').transition`)
      check(script === 'burn', `the last transition is on the slide (${script})`)

      // The same things through a real export: the file must hold the transition, not a cut
      const result = await js(`const st = window.__kaka.useEditorStore.getState()
        st.setSlides([{ id: 'a', preset: 'white', durationFrames: 30, text: '' }, { id: 'b', preset: 'red', durationFrames: 60, text: '', transition: 'ink', transitionFrames: 24 }], { resetHistory: true })
        window.__kaka.useEditorStore.setState({ layers: [{ id: 'm', kind: 'motion', start: 0, duration: 90, x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, fx: 'rain', speed: 1, seed: 7, fadeIn: 0, fadeOut: 0 }] })
        await new Promise((r) => setTimeout(r, 300))
        document.querySelector('[data-testid=export-menu]').click()
        await new Promise((r) => setTimeout(r, 300))
        const size = [...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.textContent.startsWith('720p')))
        size.value = '720'
        size.dispatchEvent(new Event('change', { bubbles: true }))
        await new Promise((r) => setTimeout(r, 100))
        ;[...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith('Choose file')).click()
        for (let i = 0; i < 1200; i++) {
          await new Promise((r) => setTimeout(r, 250))
          const n = document.querySelector('[role=status],[role=alert]')
          if (n && /Exported|failed|cancelled/i.test(n.textContent)) return n.textContent
        }
        return 'timeout'`)
      check(/Exported/.test(result), `an export with an ink bleed and rain finishes (${String(result).replace('✕', '').trim().slice(0, 80)})`)
      const ffmpeg = require('ffmpeg-static')
      // the average colour of one frame: [r, g, b]
      const colour = (frame) => [...spawnSync(ffmpeg, ['-v', 'error', '-i', EXPORT_PATH, '-vf', `select=eq(n\\,${frame}),scale=1:1:flags=area`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 20 }).stdout]
      const [white, mid, red] = [colour(10), colour(42), colour(80)]
      check(white[1] > 200 && red[1] < 60 && mid[1] > red[1] + 25 && mid[1] < white[1] - 25, `in the file, frame 42 is part white and part red (green channel ${white[1]}, ${mid[1]}, ${red[1]})`)
      check(errors === 0, `no errors from the window (${errors})`)
    } catch (err) {
      check(false, `crashed: ${err && err.stack ? err.stack : err}`)
    }
    console.log(failed ? '\nEFFECTS E2E FAILED' : '\nEFFECTS E2E PASSED')
    app.exit(failed ? 1 : 0)
  })
})
