/*
 * End-to-end test for the error log and the "something went wrong" screen:
 *   - an error in the window is written to the log with the steps before it
 *   - what the user typed is never in the log
 *   - a slide with an unknown colour set no longer breaks the editor
 *   - if drawing the editor throws, a screen explains and Reload brings the editor back
 *   - the window process dying is logged too
 *
 *   electron scripts/e2e-crashlog.cjs     (after `npx electron-vite build`)
 */
const path = require('path')
const fs = require('fs')
const os = require('os')
const electron = require('electron')
const { onConsole } = require('./lib/test-env.cjs')
const { app } = electron

const ROOT = path.join(__dirname, '..')
const OUT = path.join(os.tmpdir(), 'kakaslides-e2e-crashlog')
fs.rmSync(path.join(OUT, 'logs'), { recursive: true, force: true })
fs.mkdirSync(OUT, { recursive: true })
process.env.KAKA_LOG_DIR = path.join(OUT, 'logs')
process.env.KAKA_QUIET_CRASH = '1'
let shown = null
electron.shell.showItemInFolder = (p) => {
  shown = p // don't open a file manager during the test
}
app.setPath('userData', path.join(OUT, 'profile'))
process.env.KAKA_LIBRARY_DIR = path.join(require('os').tmpdir(), 'kakaslides-e2e-no-library') // never the real templates, looks and brand kit
require(path.join(ROOT, 'out/main/index.js'))

const LOG = path.join(OUT, 'logs', 'kakaslides-errors.jsonl')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const entries = () => (fs.existsSync(LOG) ? fs.readFileSync(LOG, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : [])
let failed = false
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)
  if (!ok) failed = true
}

let started = false
app.on('browser-window-created', (_e, win) => {
  if (started) return
  started = true
  const js = (c) => win.webContents.executeJavaScript(c, true)
  const loaded = () => new Promise((r) => win.webContents.once('did-finish-load', r))
  win.webContents.once('did-finish-load', async () => {
    try {
      await sleep(900)
      // 1. Some steps, some typing, then an error
      await js(`(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms))
        const { useEditorStore } = window.__kaka
        useEditorStore.getState().setSlides([{ id: 'a', preset: 'black', durationFrames: 30, text: 'One' }], { resetHistory: true })
        useEditorStore.getState().selectSlide('a')
        await wait(200)
        document.querySelector('[data-rail=add]').click()
        await wait(100)
        document.querySelector('[data-tab=text]').click()
        await wait(100)
        const box = document.querySelector('[aria-label="Slide text"]')
        box.focus()
        for (const ch of 'my secret plot twist') {
          box.dispatchEvent(new KeyboardEvent('keydown', { key: ch, bubbles: true }))
        }
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box, 'my secret plot twist')
        box.dispatchEvent(new Event('input', { bubbles: true }))
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }))
        await wait(700)
        setTimeout(() => { throw new Error('boom-from-the-test') }, 0)
        await wait(400)
      })()`)
      await sleep(300)
      let log = entries()
      const boom = log.find((e) => /boom-from-the-test/.test(e.message))
      check(!!boom && boom.kind === 'window-error', `an error in the window is written to the log (${log.length} entr${log.length === 1 ? 'y' : 'ies'})`)
      const steps = (boom?.lastActions ?? []).map((a) => a.what)
      check(steps.some((s) => /^click .*add/i.test(s)) && steps.some((s) => /^key Ctrl\+z/i.test(s)), `with the steps before it (${steps.slice(-5).join(' → ')})`)
      check(steps.some((s) => /^type in textarea "Slide text"/.test(s)), 'typing is noted as "type in Slide text"')
      check(!/secret|plot twist/.test(fs.readFileSync(LOG, 'utf8')), 'what was typed is not in the log')
      check(!!boom && !!boom.app && !!boom.electron && !!boom.os, `each entry says which version and system (${boom?.app}, Electron ${boom?.electron})`)

      // 2. Unknown colour set: the editor survives
      const preset = await js(`(async () => {
        const { useEditorStore } = window.__kaka
        useEditorStore.getState().setSlides([{ id: 'x', preset: 'blue', durationFrames: 30, text: 'Odd' }], { resetHistory: true })
        await new Promise((r) => setTimeout(r, 400))
        return { preset: useEditorStore.getState().slides[0].preset, alive: !!document.querySelector('[data-testid=export-menu]'), broke: !!document.querySelector('[data-testid=error-screen]') }
      })()`)
      check(preset.preset === 'black' && preset.alive && !preset.broke, 'a slide with an unknown colour set is drawn as black instead of breaking the editor')

      // 3. The File menu opens the log
      await js(`(async () => {
        document.querySelector('button[title=File]').click()
        await new Promise((r) => setTimeout(r, 200))
        document.querySelector('[data-testid=show-log]').click()
        await new Promise((r) => setTimeout(r, 300))
      })()`)
      check(shown === LOG, 'File → Show the error log opens its folder')

      // 4. Drawing the editor throws: the screen explains, Reload brings it back
      const broke = await js(`(async () => {
        try { window.__kaka.useEditorStore.setState({ markers: null }) } catch (e) { /* the screen catches it */ }
        await new Promise((r) => setTimeout(r, 500))
        const s = document.querySelector('[data-testid=error-screen]')
        return { shown: !!s, text: s ? s.textContent : document.body.innerText.slice(0, 200) }
      })()`)
      check(broke.shown && /Something went wrong/.test(broke.text) && /Restore it/.test(broke.text), 'a broken screen shows what to do instead of an empty window')
      log = entries()
      check(log.some((e) => e.kind === 'window-screen-broke'), 'and is written to the log')
      const again = loaded()
      await js(`document.querySelector('[data-testid=error-reload]').click()`).catch(() => {})
      await again
      await sleep(900)
      const back = await js(`({ alive: !!document.querySelector('[data-testid=export-menu]'), slides: window.__kaka.useEditorStore.getState().slides.length })`)
      check(back.alive && back.slides > 0, 'Reload the editor brings the editor back')

      // 5. The window process dies
      const gone = new Promise((r) => app.once('render-process-gone', r))
      win.webContents.forcefullyCrashRenderer()
      await gone
      await sleep(400)
      log = entries()
      const crash = log.find((e) => e.kind === 'window-crashed')
      check(!!crash && Array.isArray(crash.lastActions) && crash.lastActions.length > 0, `the window dying is logged with the last steps (${crash?.message})`)
    } catch (err) {
      check(false, `crashed: ${err && err.stack ? err.stack : err}`)
    }
    console.log(failed ? '\nCRASH LOG E2E FAILED' : `\nCRASH LOG E2E PASSED - log in ${LOG}`)
    app.exit(failed ? 1 : 0)
  })
})
