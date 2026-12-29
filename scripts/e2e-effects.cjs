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

const MOTION = ['tribulation', 'breakthrough', 'formation', 'swords', 'aura', 'crescents', 'core', 'talismans', 'lotus', 'inksplash', 'dragon', 'qi', 'domain', 'emblem', 'route', 'petals', 'leaves', 'rain', 'snow', 'fireflies', 'lanterns', 'steam', 'sunbeams']
const TRANSITIONS = ['slash', 'ink', 'lightning', 'mist', 'formation', 'burn', 'shockwave', 'scroll', 'shatter', 'petals']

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
        await js(`window.__kaka.useEditorStore.setState({ layers: [{ id: 'm', kind: 'motion', start: 0, duration: 120, x: 0.5, y: 0.6, scale: 1, rotation: 0, opacity: 1, fx: ${JSON.stringify(fx)}, text: 'A\\nAzure Cloud\\nIron Peak', speed: 1, seed: 7, fadeIn: 0, fadeOut: 0 }] })`)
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
      check(script === 'petals', `the last transition is on the slide (${script})`)

      // Text animations: they move while they play, and settle on exactly the plain slide
      const words = (extra) => js(`window.__kaka.useEditorStore.getState().setSlides([{ id: 'a', preset: 'black', durationFrames: 90, text: 'Heaven and *Earth*', ...${JSON.stringify(extra || {})} }], { resetHistory: true })`)
      await words()
      const settledPlain = await at(60)
      for (const anim of ['brush', 'stamp', 'ember', 'shimmer', 'pulse']) {
        await words({ animation: anim, animationFrames: 24 })
        const early = await at(6)
        const settled = await at(60)
        check(early !== settledPlain && settled === settledPlain, `${anim}: the words are still arriving at frame 6 and are the plain slide once it has played`)
      }
      // Camera moves: the picture moves, and the same frame is the same picture when you come back
      for (const cam of ['slam', 'descent']) {
        await words({ camera: cam })
        const one = await at(1)
        const late = await at(70)
        const back = await at(1)
        check(one !== late && back === one && one !== settledPlain, `${cam}: the camera moves, and frame 1 is the same picture twice`)
      }
      // Looks: each one changes the picture
      for (const [look, patch] of [['ink wash', { inkWash: true }], ['scroll border', { scrollBorder: true }], ['gold leaf', { goldLeaf: true }]]) {
        await words({ customBgColor: '#2a5fa8' })
        const without = await at(30)
        await words({ customBgColor: '#2a5fa8', ...patch })
        check((await at(30)) !== without, `${look}: switching it on changes the slide`)
      }
      const looks = await js(`const st = window.__kaka.useEditorStore.getState(); st.selectSlide('a'); await new Promise((r) => setTimeout(r, 300))
        const tab = document.querySelector('[data-tab=look]'); if (tab) tab.click(); await new Promise((r) => setTimeout(r, 300))
        const box = document.querySelector('[data-testid=look-inkWash]'); if (!box) return 'no checkbox'
        box.click(); await new Promise((r) => setTimeout(r, 200))
        document.querySelector('[data-tab=text]').click() // the tab is remembered: leave it where the other suites expect it
        await new Promise((r) => setTimeout(r, 200))
        return String(window.__kaka.useEditorStore.getState().slides[0].inkWash)`)
      check(looks === 'true', `the Ink wash checkbox in the inspector switches it on (${looks})`)

      // Cards: a template can bring its motion graphic with it, in one undo step
      await js(`const st = window.__kaka.useEditorStore.getState(); window.__kaka.useEditorStore.setState({ layers: [] }); st.setSlides([{ id: 'z', preset: 'white', durationFrames: 20, text: 'before' }], { resetHistory: true }); st.selectSlide('z')`)
      const card = await js(`const row = () => document.querySelector('[data-testid=add-templates-menu]')
        const item = () => [...document.querySelectorAll('.menu-item')].find((b) => b.firstElementChild && b.firstElementChild.textContent === 'Sect emblem')
        for (let i = 0; i < 40 && !item(); i++) {
          if (row().offsetParent === null) document.querySelector('[data-rail=add]').click() // the Add panel is closed
          else row().click()
          await new Promise((r) => setTimeout(r, 400))
        }
        if (!item()) return { found: false }
        const names = [...document.querySelectorAll('.menu-item')].map((b) => b.firstElementChild ? b.firstElementChild.textContent : '')
        item().click(); await new Promise((r) => setTimeout(r, 300))
        const s = window.__kaka.useEditorStore.getState()
        const out = { found: true, names, slides: s.slides.length, layers: s.layers.map((l) => [l.fx, l.start, l.duration]), length: s.slides[1] && s.slides[1].durationFrames }
        s.undo(); const u = window.__kaka.useEditorStore.getState()
        return { ...out, afterUndo: [u.slides.length, u.layers.length] }`)
      check(card.found && ['Technique card', 'Breakthrough card', 'Versus card', 'Sect emblem', 'Map with a route'].every((n) => card.names.includes(n)), 'the five cultivation cards are in the Templates list')
      check(card.found && card.slides === 2 && card.layers.length === 1 && card.layers[0][0] === 'emblem' && card.layers[0][1] === 20 && card.layers[0][2] === card.length, `the Sect emblem card adds its slide with the emblem over it (${JSON.stringify(card.layers)})`)
      check(card.found && card.afterUndo[0] === 1 && card.afterUndo[1] === 0, `one undo takes the card and its emblem away (${JSON.stringify(card.afterUndo)})`)
      await js(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); await new Promise((r) => setTimeout(r, 200))`)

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
