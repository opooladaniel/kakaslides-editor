/*
 * Opens a project the way a user would (as if passed on the command line) and saves stills of
 * the preview at chosen times. Used to check a project before handing it over.
 *
 *   set KAKA_PROJECT=C:\path\project.kaka.json
 *   set KAKA_SHOTS=C:\path\shots            (folder for the PNGs)
 *   set KAKA_TIMES=0,21.5,47,90             (seconds; default: the middle of every slide)
 *   npx electron scripts/tools/preview-project.cjs
 */
const path = require('path')
const fs = require('fs')
const { app } = require('electron')
const { onConsole } = require('../lib/test-env.cjs')

const ROOT = path.join(__dirname, '..', '..')
const PROJECT = process.env.KAKA_PROJECT
const SHOTS = process.env.KAKA_SHOTS
if (!PROJECT || !SHOTS) {
  console.error('Set KAKA_PROJECT and KAKA_SHOTS')
  process.exit(2)
}
fs.mkdirSync(SHOTS, { recursive: true })
process.argv.push(PROJECT)
require(path.join(ROOT, 'out/main/index.js'))
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

app.on('browser-window-created', (_e, win) => {
  onConsole(win.webContents, (level, message) => {
    if (level >= 2 && !/Security Warning/.test(message)) console.log('[renderer]', message)
  })
  win.webContents.once('did-finish-load', async () => {
    let code = 0
    try {
      win.setSize(1600, 1000)
      const js = (c) => win.webContents.executeJavaScript(c, true)
      let n = 0
      for (let i = 0; i < 100 && n < 2; i++) {
        await sleep(200)
        n = await js(`window.__kaka.useEditorStore.getState().slides.length`)
      }
      await sleep(1500)
      const info = await js(`(() => { const s = window.__kaka.useEditorStore.getState()
        const notice = document.querySelector('[role=status],[role=alert]')
        return { slides: s.slides.length, fps: s.fps, captions: s.captions.length, markers: s.markers.map((m) => m.label),
          voice: !!s.voiceSrc, music: s.musicClips.length, notice: notice ? notice.textContent : '' } })()`)
      console.log(JSON.stringify(info))
      fs.writeFileSync(path.join(SHOTS, 'window.png'), (await win.webContents.capturePage()).toPNG())
      const starts = await js(`(() => { let f = 0; return window.__kaka.useEditorStore.getState().slides.map((s) => { const m = f + Math.floor(s.durationFrames / 2); f += s.durationFrames; return m }) })()`)
      const frames = process.env.KAKA_TIMES ? process.env.KAKA_TIMES.split(',').map((t) => Math.round(Number(t) * info.fps)) : starts
      for (let i = 0; i < frames.length; i++) {
        await js(`window.__kaka.useEditorStore.getState().setCurrentFrame(${frames[i]})`)
        await sleep(i === 0 ? 1200 : 260)
        const url = await js(`(() => { const c = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0]; return c.toDataURL('image/jpeg', 0.8) })()`)
        fs.writeFileSync(path.join(SHOTS, `f${String(i).padStart(3, '0')}.jpg`), Buffer.from(url.split(',')[1], 'base64'))
      }
      console.log(`saved ${frames.length} stills to ${SHOTS}`)
    } catch (err) {
      console.error(err && err.stack ? err.stack : err)
      code = 1
    }
    app.exit(code)
  })
})
