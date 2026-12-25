/*
 * Transcribes a voiceover with the app's own local Whisper and writes the captions
 * (with word timings) to a JSON file. Used to start a project from a narration.
 *
 *   set KAKA_VOICE=C:\path\voice.mp3
 *   set KAKA_OUT=C:\path\captions.json
 *   set KAKA_WHISPER=small            (tiny | base | small, default small)
 *   npx electron scripts/tools/transcribe.cjs
 */
const path = require('path')
const fs = require('fs')
const { app } = require('electron')
const { onConsole } = require('../lib/test-env.cjs')

const ROOT = path.join(__dirname, '..', '..')
const VOICE = process.env.KAKA_VOICE
const OUT = process.env.KAKA_OUT
const SIZE = process.env.KAKA_WHISPER || 'small'
if (!VOICE || !OUT) {
  console.error('Set KAKA_VOICE and KAKA_OUT')
  process.exit(2)
}
require(path.join(ROOT, 'out/main/index.js'))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const mu = (p) => 'media://local?path=' + encodeURIComponent(p)

app.on('browser-window-created', (_e, win) => {
  onConsole(win.webContents, (level, message) => {
    if (level >= 3) console.log('[renderer]', message)
  })
  win.webContents.once('did-finish-load', async () => {
    let code = 0
    try {
      await sleep(800)
      const js = (c) => win.webContents.executeJavaScript(c, true)
      await js(`(() => { const { useEditorStore } = window.__kaka
        useEditorStore.setState({ voiceSrc: ${JSON.stringify(mu(VOICE))}, voiceOffsetSec: 0 })
        useEditorStore.getState().setCaptions([], { resetHistory: true })
        return true })()`)
      await js(`(() => { const b = document.querySelector('[data-rail=captions]'); if (!b.classList.contains('is-on')) b.click(); return true })()`)
      await sleep(500)
      await js(`(() => {
        const s = [...document.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === 'small'))
        const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set
        set.call(s, ${JSON.stringify(SIZE)}); s.dispatchEvent(new Event('change', { bubbles: true })); return true })()`)
      await sleep(300)
      const t0 = Date.now()
      const timer = setInterval(async () => {
        const p = await js(`(document.querySelector('[role=progressbar]') || {}).getAttribute ? document.querySelector('[role=progressbar]').getAttribute('aria-valuenow') : ''`).catch(() => '')
        console.log(`  ${((Date.now() - t0) / 1000).toFixed(0)}s ${p ? p + '%' : ''}`)
      }, 15000)
      const result = await js(`(async () => {
        ;[...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith('Transcribe voiceover')).click()
        for (let i = 0; i < 18000; i++) {
          await new Promise((r) => setTimeout(r, 200))
          const n = document.querySelector('[role=status],[role=alert]')
          if (n && /Transcribed|failed|No speech/i.test(n.textContent)) return n.textContent.replace('✕', '').trim()
        }
        return 'timeout'
      })()`)
      clearInterval(timer)
      console.log(`${result} (${((Date.now() - t0) / 1000).toFixed(0)}s)`)
      const caps = await js(`JSON.stringify(window.__kaka.useEditorStore.getState().captions)`)
      fs.writeFileSync(OUT, caps)
      console.log('wrote', OUT)
      if (!/Transcribed/.test(result)) code = 1
    } catch (err) {
      console.error(err && err.stack ? err.stack : err)
      code = 1
    }
    app.exit(code)
  })
})
