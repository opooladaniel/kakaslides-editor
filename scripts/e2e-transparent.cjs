/*
 * End-to-end check of transparent export, through the real UI:
 *  see-through title slides (with a fade between them), then a wipe into an opaque red slide,
 *  exported as MOV (ProRes 4444), WebM (VP9 alpha), MP4 and a PNG frame. The alpha channel of
 *  chosen frames is read back with ffmpeg and checked pixel by pixel.
 *
 *   npm run e2e:transparent
 */
const path = require('path')
const fs = require('fs')
const os = require('os')
const { execFileSync, spawnSync } = require('child_process')
const { app } = require('electron')
const { onConsole } = require('./lib/test-env.cjs')

const ROOT = path.join(__dirname, '..')
const OUT = path.join(os.tmpdir(), 'kakaslides-e2e-transparent')
fs.mkdirSync(OUT, { recursive: true })
for (const f of fs.readdirSync(OUT)) fs.rmSync(path.join(OUT, f), { force: true })
const ffmpeg = require('ffmpeg-static')
process.env.KAKA_EXPORT_PATH = path.join(OUT, 'out.mp4')
process.env.KAKA_LIBRARY_DIR = path.join(require('os').tmpdir(), 'kakaslides-e2e-no-library') // never the real templates, looks and brand kit
require(path.join(ROOT, 'out/main/index.js'))

const W = 1280
const H = 720
let failed = false
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)
  if (!ok) failed = true
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/** RGBA pixels of frame n (decoder forced for VP9 so its alpha layer is read) */
function frame(file, n, decoder) {
  return execFileSync(
    ffmpeg,
    ['-v', 'error', ...(decoder ? ['-c:v', decoder] : []), '-i', file, '-vf', `select=eq(n\\,${n}),format=rgba`, '-frames:v', '1', '-f', 'rawvideo', '-'],
    { maxBuffer: 64 * 1024 * 1024 }
  )
}
const px = (buf, x, y) => {
  const i = (y * W + x) * 4
  return [buf[i], buf[i + 1], buf[i + 2], buf[i + 3]]
}
const solidCount = (buf) => {
  let n = 0
  for (let i = 3; i < buf.length; i += 4) if (buf[i] > 250) n++
  return n
}
const info = (file) => spawnSync(ffmpeg, ['-hide_banner', '-i', file], { encoding: 'utf8' }).stderr

function checkAlpha(file, label, decoder) {
  const f10 = frame(file, 10, decoder)
  check(px(f10, 5, 5)[3] === 0 && px(f10, W - 5, H - 5)[3] === 0, `${label}: background of the title slide is see-through`)
  check(solidCount(f10) > 2000, `${label}: the title text is solid (${solidCount(f10)} opaque pixels)`)
  const f35 = frame(file, 35, decoder)
  check(px(f35, 5, 5)[3] === 0 && solidCount(f35) > 1000, `${label}: the fade between two see-through slides stays see-through`)
  const f62 = frame(file, 62, decoder)
  check(px(f62, 5, H / 2)[3] === 0 && px(f62, W - 5, H / 2)[3] === 255, `${label}: mid-wipe, old part see-through and new red part solid`)
  const f75 = frame(file, 75, decoder)
  const [r, g, b, a] = px(f75, W / 2, 30)
  // The editor's red is #B50A0A (181,10,10); colour tags must make it decode back to that
  check(a === 255 && Math.abs(r - 181) <= 8 && g <= 22 && b <= 22, `${label}: opaque red slide stays the same red (rgba ${[r, g, b, a].join(',')})`)
}

app.on('browser-window-created', (_e, win) => {
  onConsole(win.webContents, (level, message) => {
    if (level >= 3) console.log('[renderer]', message)
  })
  win.webContents.once('did-finish-load', async () => {
    try {
      win.setSize(1440, 900)
      await sleep(800)
      const js = (code) => win.webContents.executeJavaScript(code, true)
      await js(`(() => { const { useEditorStore } = window.__kaka
        useEditorStore.setState({ fps: 30, aspect: '16:9', musicClips: [], voiceSrc: null, sfxEnabled: false })
        useEditorStore.getState().setCaptions([], { resetHistory: true })
        useEditorStore.getState().setSlides([
          { id: 't1', preset: 'black', durationFrames: 30, text: 'TITLE', font: 'gothic', fontSizeScale: 1.6, transparentBg: true },
          { id: 't2', preset: 'black', durationFrames: 30, text: 'NEXT', font: 'gothic', fontSizeScale: 1.6, transparentBg: true, transition: 'fade', transitionFrames: 10 },
          { id: 'r', preset: 'red', durationFrames: 20, text: '', transition: 'wipe-left', transitionFrames: 6 }
        ], { resetHistory: true })
        useEditorStore.getState().selectSlide('r')
        useEditorStore.getState().setCurrentFrame(10)
        return true })()`)
      await sleep(900)

      // The preview shows the checkerboard through the see-through slide
      const previewAlpha = await js(`(() => { const c = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0]
        return c.getContext('2d').getImageData(4, 4, 1, 1).data[3] })()`)
      check(previewAlpha === 0, `preview canvas is see-through on a transparent slide (alpha ${previewAlpha})`)
      fs.writeFileSync(path.join(OUT, 'preview.png'), (await win.webContents.capturePage()).toPNG())

      // The checkbox in Slide → Colours & effects
      const ticked = await js(`(async () => {
        document.querySelector('[data-tab=look]').click(); await new Promise((r) => setTimeout(r, 200))
        const box = document.querySelector('[data-testid=transparent-bg]')
        const before = box.checked
        box.click(); await new Promise((r) => setTimeout(r, 100))
        const after = window.__kaka.useEditorStore.getState().slides[2].transparentBg === true
        window.__kaka.useEditorStore.getState().undo()
        return !before && after && !window.__kaka.useEditorStore.getState().slides[2].transparentBg })()`)
      check(ticked, 'the "Transparent background" checkbox sets the slide and undoes')

      const exportAs = async (fmt) =>
        js(`(async () => {
          const wait = (ms) => new Promise((r) => setTimeout(r, ms))
          const btn = (t, exact) => [...document.querySelectorAll('button')].find((b) => exact ? b.textContent.trim() === t : b.textContent.trim().startsWith(t))
          const old = document.querySelector('[role=status],[role=alert]')
          if (old) old.querySelector('[aria-label=Dismiss]')?.click()
          document.querySelector('[data-testid=export-menu]').click(); await wait(150)
          btn(${JSON.stringify(fmt)}, true).click(); await wait(80)
          const size = [...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.textContent.startsWith('720p')))
          size.value = '720'; size.dispatchEvent(new Event('change', { bubbles: true })); await wait(80)
          btn('Choose file').click()
          for (let i = 0; i < 1200; i++) {
            await wait(200)
            const n = document.querySelector('[role=status],[role=alert]')
            if (n && /Exported|failed|cancelled/i.test(n.textContent)) return n.textContent.replace('✕', '').trim()
          }
          return 'timeout' })()`)

      // ---- MOV ----
      let res = await exportAs('MOV')
      const mov = path.join(OUT, 'out.mov')
      check(/Exported/.test(res) && fs.existsSync(mov), `MOV export: ${res}`)
      const movInfo = info(mov)
      check(/prores \(4444\)/.test(movInfo) && /yuva444p1[02]le/.test(movInfo), 'MOV is ProRes 4444 with an alpha channel')
      check(/bt709/.test(movInfo), 'MOV is tagged Rec.709 so editors show the right colours')
      checkAlpha(mov, 'MOV')

      // ---- WebM ----
      res = await exportAs('WebM')
      const webm = path.join(OUT, 'out.webm')
      check(/Exported/.test(res) && fs.existsSync(webm), `WebM export: ${res}`)
      check(/vp9/.test(info(webm)) && /alpha_mode\s*:\s*1/i.test(info(webm)), 'WebM is VP9 with an alpha layer')
      checkAlpha(webm, 'WebM', 'libvpx-vp9')

      // ---- MP4: no alpha, black behind see-through slides ----
      res = await exportAs('MP4')
      const mp4 = path.join(OUT, 'out.mp4')
      check(/Exported/.test(res), `MP4 export: ${res}`)
      const m10 = frame(mp4, 10)
      const [r, g, b] = px(m10, 5, 5)
      check(r < 24 && g < 24 && b < 24, `MP4: see-through background becomes black (rgb ${r},${g},${b})`)
      const frames = [...spawnSync(ffmpeg, ['-hide_banner', '-i', mp4, '-f', 'null', '-'], { encoding: 'utf8' }).stderr.matchAll(/frame=\s*(\d+)/g)].pop()
      check(frames && Number(frames[1]) === 80, `MP4: 80 frames (got ${frames ? frames[1] : '?'})`)

      // ---- PNG of the frame under the playhead ----
      res = await js(`(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms))
        window.__kaka.useEditorStore.getState().setCurrentFrame(10); await wait(200)
        const btn = (t) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith(t))
        document.querySelector('[data-testid=export-menu]').click(); await wait(150)
        btn('Save this frame as PNG').click()
        for (let i = 0; i < 100; i++) { await wait(100); const n = document.querySelector('[role=status],[role=alert]'); if (n && /png/i.test(n.textContent)) return n.textContent }
        return 'timeout' })()`)
      const png = path.join(OUT, 'out.png')
      check(fs.existsSync(png), `PNG saved: ${res.replace('✕', '').trim()}`)
      if (fs.existsSync(png)) {
        const p = execFileSync(ffmpeg, ['-v', 'error', '-i', png, '-vf', 'format=rgba', '-f', 'rawvideo', '-'], { maxBuffer: 64 * 1024 * 1024 })
        const pw = p.length / 4 / 1080 === 1920 ? 1920 : W
        check(p[3] === 0 && (() => { let n = 0; for (let i = 3; i < p.length; i += 4) if (p[i] > 250) n++; return n > 2000 })(), `PNG keeps the transparency (${pw} wide)`)
      }
    } catch (err) {
      check(false, `crashed: ${err && err.stack ? err.stack : err}`)
    }
    console.log(failed ? '\nTRANSPARENT E2E FAILED' : `\nTRANSPARENT E2E PASSED - files in ${OUT}`)
    app.exit(failed ? 1 : 0)
  })
})
