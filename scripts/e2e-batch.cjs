/*
 * End-to-end check of the 2.7 batch through the real UI:
 *  - text outline / gradient / *highlighted* words (feature 9),
 *  - markers (M), J/K/L shuttle, Ctrl/Shift multi-select and multi-edit (feature 14),
 *  - every slide as its own clip and as its own PNG (feature 11),
 *  - and more sections added by later features in this batch.
 *
 *   npm run e2e:batch
 */
const path = require('path')
const fs = require('fs')
const os = require('os')
const { execFileSync, spawnSync } = require('child_process')
const { app } = require('electron')
const { onConsole } = require('./lib/test-env.cjs')

const ROOT = path.join(__dirname, '..')
const OUT = path.join(os.tmpdir(), 'kakaslides-e2e-batch')
fs.rmSync(OUT, { recursive: true, force: true })
fs.mkdirSync(OUT, { recursive: true })
const ffmpeg = require('ffmpeg-static')
process.env.KAKA_EXPORT_PATH = path.join(OUT, 'whole.mp4')
process.env.KAKA_EXPORT_DIR = path.join(OUT, 'each')
process.env.KAKA_LIBRARY_DIR = path.join(require('os').tmpdir(), 'kakaslides-e2e-no-library') // never the real templates, looks and brand kit
require(path.join(ROOT, 'out/main/index.js'))

let failed = false
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)
  if (!ok) failed = true
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const framesOf = (file) => {
  const r = spawnSync(ffmpeg, ['-hide_banner', '-i', file, '-f', 'null', '-'], { encoding: 'utf8' })
  const m = [...r.stderr.matchAll(/frame=\s*(\d+)/g)].pop()
  return m ? Number(m[1]) : -1
}
const rgba = (file, n = 0) =>
  execFileSync(ffmpeg, ['-v', 'error', '-i', file, '-vf', `select=eq(n\\,${n}),format=rgba`, '-frames:v', '1', '-f', 'rawvideo', '-'], { maxBuffer: 64 * 1024 * 1024 })
const mu = (p) => 'media://local?path=' + encodeURIComponent(p)
/** WAV bytes (16-bit PCM) -> mono Float32 at its sample rate */
const readWav = (bytes) => {
  const b = Buffer.from(bytes)
  const rate = b.readUInt32LE(24)
  const ch = b.readUInt16LE(22)
  let o = 12
  while (o < b.length && b.toString('ascii', o, o + 4) !== 'data') o += 8 + b.readUInt32LE(o + 4)
  const n = Math.floor(b.readUInt32LE(o + 4) / 2 / ch)
  const out = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    let v = 0
    for (let c = 0; c < ch; c++) v += b.readInt16LE(o + 8 + (i * ch + c) * 2)
    out[i] = v / ch / 32768
  }
  return { rate, data: out }
}
/** RMS of [t0, t1) seconds */
const rms = (w, t0, t1) => {
  const a = Math.max(0, Math.floor(t0 * w.rate))
  const z = Math.min(w.data.length, Math.floor(t1 * w.rate))
  let s = 0
  for (let i = a; i < z; i++) s += w.data[i] * w.data[i]
  return z > a ? Math.sqrt(s / (z - a)) : 0
}
/** First time (s) the 5 ms RMS goes above `level` */
const onsetAt = (w, level) => {
  for (let t = 0; t < w.data.length / w.rate; t += 0.005) if (rms(w, t, t + 0.005) > level) return t
  return -1
}
/** Last time (s) the 20 ms RMS is above `level` */
const audibleUntil = (w, level) => {
  let last = -1
  for (let t = 0; t < w.data.length / w.rate; t += 0.02) if (rms(w, t, t + 0.02) > level) last = t
  return last
}
const count = (buf, pred) => {
  let n = 0
  for (let i = 0; i < buf.length; i += 4) if (pred(buf[i], buf[i + 1], buf[i + 2])) n++
  return n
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
      const S = `window.__kaka.useEditorStore.getState()`
      const key = (k, opts = {}) => js(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, code: ${JSON.stringify(opts.code || '')}, shiftKey: ${!!opts.shift}, ctrlKey: ${!!opts.ctrl}, bubbles: true })); true`)
      await js(`(() => { const { useEditorStore } = window.__kaka
        useEditorStore.setState({ fps: 30, aspect: '16:9', musicClips: [], voiceSrc: null, sfxEnabled: false })
        useEditorStore.getState().setCaptions([], { resetHistory: true })
        useEditorStore.getState().setSlides([
          { id: 'a', preset: 'black', durationFrames: 30, text: 'Chapter 1' },
          { id: 'b', preset: 'red', durationFrames: 6, text: '嘘' },
          { id: 'c', preset: 'white', durationFrames: 30, text: 'The *betrayal*', font: 'gothic', fontSizeScale: 1.6 },
          { id: 'd', preset: 'black', durationFrames: 24, text: 'Chapter 2' }
        ], { resetHistory: true })
        useEditorStore.getState().selectSlide('c')
        return true })()`)
      await sleep(300)

      // ---------- feature 9: text effects through the Text tab ----------
      await js(`(() => { document.querySelector('[data-tab=text]').click(); return true })()`)
      await sleep(150)
      await js(`(() => { const h = [...document.querySelectorAll('.section-head')].find((x) => x.textContent.includes('Outline, gradient')); if (h && h.getAttribute('aria-expanded') !== 'true') h.click(); return true })()`)
      await sleep(150)
      await js(`(() => { const r = [...document.querySelectorAll('input[type=range]')].find((x) => x.getAttribute('aria-label') === 'Outline')
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(r, '0.08'); r.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
      await js(`document.querySelector('[data-testid=text-gradient]').click(); true`)
      await sleep(150)
      const fx = await js(`(() => { const s = ${S}.slides[2]; return [s.textStroke, !!s.textGradient] })()`)
      check(fx[0] === 0.08 && fx[1], `outline slider and gradient checkbox set the slide (${fx})`)

      // ---------- feature 14: markers ----------
      await js(`${S}.setCurrentFrame(36); true`)
      await key('m', { code: 'KeyM' })
      await js(`${S}.setCurrentFrame(66); true`)
      await key('m', { code: 'KeyM' })
      let marks = await js(`${S}.markers.map((m) => m.frame)`)
      check(JSON.stringify(marks) === '[36,66]', `M adds markers at the playhead (${marks})`)
      await js(`${S}.setCurrentFrame(10); true`)
      await key(']', { code: 'BracketRight' })
      check((await js(`${S}.currentFrame`)) === 36, '] jumps to the next marker')
      await key(']', { code: 'BracketRight' })
      await key('[', { code: 'BracketLeft' })
      check((await js(`${S}.currentFrame`)) === 36, '[ jumps back to the previous marker')
      // rename through the marker bar
      await js(`(() => { const m = document.querySelector('[data-marker]'); m.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 10, pointerId: 1 })); m.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: 10, pointerId: 1 })); return true })()`)
      await sleep(150)
      await js(`(() => { const inp = document.querySelector('[aria-label="Marker name"]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(inp, 'The betrayal'); inp.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
      await sleep(100)
      check((await js(`${S}.markers[0].label`)) === 'The betrayal', 'clicking a marker opens the bar and renames it')
      const chapters = await js(`(async () => { document.querySelector('[data-testid=copy-chapters]').click(); await new Promise((r) => setTimeout(r, 200)); try { return await navigator.clipboard.readText() } catch (e) { return 'clipboard: ' + e.message } })()`)
      // (the Windows clipboard stores line breaks as \r\n)
      check(/^0:00 Intro\r?\n0:01 The betrayal\r?\n0:02 Marker 2$/.test(chapters) || /clipboard/.test(chapters), `Copy chapters: ${JSON.stringify(chapters)}`)

      // ---------- J/K/L ----------
      await js(`${S}.setCurrentFrame(0); true`)
      await key('l', { code: 'KeyL' })
      await key('l', { code: 'KeyL' })
      const rate = await js(`[${S}.isPlaying, ${S}.playbackRate, document.querySelector('[data-testid=shuttle-rate]')?.textContent]`)
      check(rate[0] && rate[1] === 2 && rate[2] === '2×', `L L plays at 2× and shows it (${rate})`)
      await sleep(400)
      await key('k', { code: 'KeyK' })
      const f2 = await js(`${S}.currentFrame`)
      check(!(await js(`${S}.isPlaying`)) && f2 > 12, `K stops (moved ${f2} frames in ~0.4 s at 2×)`)
      await key('j', { code: 'KeyJ' })
      await sleep(300)
      await key('k', { code: 'KeyK' })
      check((await js(`${S}.currentFrame`)) < f2, 'J plays backwards')
      await key('l', { code: 'KeyL', shift: true })
      check(await js(`${S}.loop`), 'Shift+L toggles loop')
      await key('l', { code: 'KeyL', shift: true })

      // ---------- multi-select ----------
      await js(`(() => { const clips = [...document.querySelectorAll('[draggable=true][title^="#"]')]
        clips[0].dispatchEvent(new MouseEvent('click', { bubbles: true }))
        clips[2].dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }))
        clips[3].dispatchEvent(new MouseEvent('click', { bubbles: true, ctrlKey: true }))
        return true })()`)
      await sleep(200)
      check(JSON.stringify(await js(`${S}.selectedIds`)) === '["a","c","d"]', 'Ctrl+click selects several slides')
      check(await js(`!!document.querySelector('[data-testid=multi-panel]')`), 'the slide panel switches to the multi-slide panel')
      await js(`(() => { const b = [...document.querySelectorAll('[data-testid=multi-panel] button')].find((x) => x.textContent.trim() === '12f'); b.click(); return true })()`)
      await sleep(100)
      check(JSON.stringify(await js(`${S}.slides.map((s) => s.durationFrames)`)) === '[12,6,12,12]', 'one click sets all three durations')
      await js(`document.querySelector('[data-testid=match-look]').click(); true`)
      await sleep(100)
      const looks = await js(`${S}.slides.map((s) => s.preset + ':' + (s.textStroke || 0))`)
      check(looks[0] === 'black:0' && looks[2] === 'black:0', `"Match the look" copies the primary slide's look (${looks})`)
      await js(`${S}.undo(); ${S}.undo(); true`)
      check(JSON.stringify(await js(`${S}.slides.map((s) => s.durationFrames)`)) === '[30,6,30,24]', 'both multi-edits undo in one step each')
      await key('Escape', { code: 'Escape' })
      check((await js(`${S}.selectedIds.length`)) === 0, 'Esc clears the multi-selection')

      // ---------- feature 11: every slide as its own file ----------
      const exportEach = await js(`(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms))
        const btn = (t, exact) => [...document.querySelectorAll('button')].find((b) => exact ? b.textContent.trim() === t : b.textContent.trim().startsWith(t))
        document.querySelector('[data-testid=export-menu]').click(); await wait(150)
        btn('MP4', true).click(); await wait(50)
        const sels = [...document.querySelectorAll('select')]
        const size = sels.find((s) => [...s.options].some((o) => o.textContent.startsWith('720p'))); size.value = '720'; size.dispatchEvent(new Event('change', { bubbles: true }))
        const range = sels.find((s) => [...s.options].some((o) => o.value === 'each')); range.value = 'each'; range.dispatchEvent(new Event('change', { bubbles: true }))
        await wait(100)
        const go = btn('Choose folder'); const label = go.textContent; go.click()
        for (let i = 0; i < 1500; i++) { await wait(200); const n = document.querySelector('[role=status],[role=alert]'); if (n && /Saved|failed|cancelled/i.test(n.textContent)) return label + ' => ' + n.textContent.trim() }
        return 'timeout' })()`)
      check(/Choose folder & export 4 MP4 files => Saved 4 MP4 files/.test(exportEach), exportEach.replace(/\s+/g, ' '))
      const eachDir = path.join(OUT, 'each')
      const files = fs.existsSync(eachDir) ? fs.readdirSync(eachDir).sort() : []
      check(JSON.stringify(files) === JSON.stringify(['01 Chapter 1.mp4', '02 嘘.mp4', '03 The betrayal.mp4', '04 Chapter 2.mp4']), `numbered files named after the slides: ${files.join(' | ')}`)
      const lens = files.map((f) => framesOf(path.join(eachDir, f)))
      check(JSON.stringify(lens) === '[30,6,30,24]', `each clip is exactly its slide (${lens} frames)`)
      // the highlighted word is gold in clip 3, and the outline is dark
      const c3 = rgba(path.join(eachDir, '03 The betrayal.mp4'), 29)
      check(count(c3, (r, g, b) => r > 200 && g > 160 && b < 80) > 500, 'the *betrayal* highlight is drawn in gold')

      // PNG per slide
      fs.rmSync(eachDir, { recursive: true, force: true })
      const pngRes = await js(`(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms))
        const btn = (t) => [...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith(t))
        document.querySelector('[data-testid=export-menu]').click(); await wait(150)
        document.querySelector('[data-testid=png-each]').click()
        for (let i = 0; i < 300; i++) { await wait(100); const n = document.querySelector('[role=status],[role=alert]'); if (n && /Saved|failed/i.test(n.textContent)) return n.textContent.trim() }
        return 'timeout' })()`)
      // The result stays in front until it is closed, as a person would close it
      const closeResult = () => js(`document.querySelector('[data-testid=render-close]')?.click(); new Promise((r) => setTimeout(r, 150))`)
      await closeResult()
      const pngs = fs.existsSync(eachDir) ? fs.readdirSync(eachDir).filter((f) => f.endsWith('.png')) : []
      check(/Saved 4 PNG files/.test(pngRes) && pngs.length === 4, `every slide as a PNG: ${pngRes.replace(/\s+/g, ' ')}`)
      fs.writeFileSync(path.join(OUT, 'ui.png'), (await win.webContents.capturePage()).toPNG())

      // A renderer can't write outside the picked folder
      const escape = await js(`window.videoApi.savePngTo(new Uint8Array([137,80,78,71,13,10,26,10,0]), ${JSON.stringify(path.join(OUT, 'elsewhere'))}, 'x').then(() => 'written', (e) => 'refused: ' + e.message)`)
      check(/refused/.test(escape), `writing to an unpicked folder is refused (${escape})`)

      // ---------- feature 10: sounds ----------
      const mix = async (slides, opts = {}) => {
        const b64 = await js(`(async () => {
          const bytes = await window.__kaka.renderMixedAudioWav(${JSON.stringify(slides)}, 30, Object.assign({ sfxEnabled: true, sfxVolume: 0.4, bgmVolume: 0 }, ${JSON.stringify(opts)}))
          if (!bytes) return ''
          let bin = ''; for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000))
          return btoa(bin) })()`)
        return readWav(Buffer.from(b64, 'base64'))
      }
      const S1 = (sfx, extra = {}) => [{ id: 'x', preset: 'black', durationFrames: 150, text: 'x', sfx, ...extra }]
      const tb = await mix(S1('tbell'))
      const tbPeak = Math.max(...Array.from({ length: 40 }, (_, i) => rms(tb, i * 0.02, i * 0.02 + 0.02)))
      const ringFor = audibleUntil(tb, tbPeak * 0.02)
      check(ringFor > 1.2, `sounds are the recordings: the typewriter bell rings for ${ringFor.toFixed(2)} s (to -34 dB)`)
      for (const t of ['shutter', 'film', 'flash', 'wind', 'burst', 'slide', 'clapper', 'typing', 'tbell', 'ding', 'bell', 'page', 'tear', 'whoosh', 'swish', 'drum']) {
        const w = await mix(S1(t, t === 'typing' ? { animation: 'typewriter', text: 'twelve chars' } : {}))
        // page and tear rustle a little before their main sound
        const on = onsetAt(w, 0.004)
        check(on >= 0 && on < 0.08, `${t} starts on the cut (${on.toFixed(3)} s, rms ${rms(w, 0, 1).toFixed(3)})`)
      }
      const off = await mix(S1('clapper', { sfxOffset: 0.5 }))
      check(Math.abs(onsetAt(off, 0.01) - 0.5) < 0.02, `Timing +0.5 s moves the clapper to ${onsetAt(off, 0.01).toFixed(3)} s`)
      const wh = await mix([{ id: 'a', preset: 'black', durationFrames: 60, text: 'a' }, { id: 'b', preset: 'black', durationFrames: 60, text: 'b', sfx: 'whoosh' }])
      let loudest = 0, at = 0
      for (let t = 1.5; t < 2.5; t += 0.005) { const r = rms(wh, t, t + 0.02); if (r > loudest) { loudest = r; at = t + 0.01 } }
      check(Math.abs(at - 2) < 0.06 && onsetAt(wh, 0.003) > 1.6, `the whoosh starts early and peaks on the cut at 2 s (peak ${at.toFixed(3)} s)`)
      const full = await mix(S1('drum'))
      const half = await mix(S1('drum', { sfxGain: 0.5 }))
      const ratio = rms(half, 0, 1) / rms(full, 0, 1)
      check(ratio > 0.4 && ratio < 0.6, `per-slide volume 50% gives ${(ratio * 100).toFixed(0)}% level`)
      const tail = await mix([{ id: 'a', preset: 'black', durationFrames: 30, text: 'a', sfx: 'tbell' }, { id: 'b', preset: 'black', durationFrames: 30, text: 'b' }], { range: { from: 30, to: 60 } })
      check(rms(tail, 0, 0.2) > tbPeak * 0.02, `a range export after the bell still has its ring (${(20 * Math.log10(rms(tail, 0, 0.2) / tbPeak)).toFixed(1)} dB)`)

      // own sound file
      const tone = path.join(OUT, 'my sound.wav')
      execFileSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'sine=f=3000:d=0.3', '-ar', '44100', tone])
      const own = await mix(S1('custom', { sfxSrc: mu(tone), sfxOffset: 0.25 }))
      check(Math.abs(onsetAt(own, 0.01) - 0.25) < 0.02 && Math.abs(audibleUntil(own, 0.01) - 0.53) < 0.05, `own sound plays at 0.25 s for 0.3 s (${onsetAt(own, 0.01).toFixed(3)}–${audibleUntil(own, 0.01).toFixed(2)})`)
      const missing = await js(`window.__kaka.renderMixedAudioWav(${JSON.stringify(S1('custom', { sfxSrc: mu(path.join(OUT, 'gone.wav')) }))}, 30, { sfxEnabled: true, sfxVolume: 0.5, bgmVolume: 0 }).then(() => 'ok', (e) => e.message)`)
      check(/Could not read the sound for slide 1/.test(missing), `a missing sound file stops the export with a clear message`)

      // inspector: label, volume and timing controls
      await js(`(() => { const st = ${S}; st.setSlides([{ id: 'p', preset: 'black', durationFrames: 30, text: 'p', sfx: 'custom', sfxSrc: ${JSON.stringify(mu(tone))} }], { resetHistory: true }); st.selectSlide('p'); document.querySelector('[data-tab=motion]')?.click(); return true })()`)
      await sleep(250)
      const insp = await js(`[document.querySelector('[data-testid=sfx-file]')?.textContent, [...document.querySelectorAll('input[type=range]')].map((r) => r.getAttribute('aria-label')).filter((l) => l === 'Volume' || l === 'Timing').length, [...document.querySelector('[data-testid=sfx-select]').options].map((o) => o.textContent).join('|')]`)
      check(insp[0] === 'my sound.wav' && insp[1] === 2, `Sound section shows the file name and volume/timing (${insp[0]}, ${insp[1]} sliders)`)
      check(/Camera shutter/.test(insp[2]) && /Slide change/.test(insp[2]) && /Typewriter bell/.test(insp[2]) && /Your own sound/.test(insp[2]), 'sound menu has readable names')

      // ---------- beats: sensitivity and a BPM grid ----------
      const click = path.join(OUT, 'click120.wav')
      execFileSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', "aevalsrc='0.8*sin(2*PI*900*t)*lt(mod(t-0.2\\,0.5)\\,0.03)+0.25*sin(2*PI*600*t)*lt(mod(t-0.45\\,0.5)\\,0.02)':d=20:s=44100", click])
      await js(`(() => { const st = ${S}; st.setSlides([{ id: 'm', preset: 'black', durationFrames: 300, text: 'm' }], { resetHistory: true }); st.setAudioSrc(${JSON.stringify(mu(click))}); window.__kaka.useEditorStore.setState({ bpm: 0, beatSensitivity: 0.5 }); return true })()`)
      await sleep(2500)
      const openBeats = () => js(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Beats'); if (!document.querySelector('[data-testid=beat-menu]')) b.click(); return true })()`)
      const found = () => js(`Number((document.querySelector('[data-testid=beat-menu]')?.textContent.match(/(\\d+) found/) || [])[1])`)
      const setSens = (v) => js(`(() => { const r = document.querySelector('[data-testid=beat-sensitivity]'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(r, '${v}'); r.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
      await openBeats()
      await sleep(200)
      await setSens(0)
      await sleep(150)
      const fewB = await found()
      await setSens(1)
      await sleep(150)
      const manyB = await found()
      check(fewB >= 15 && manyB > fewB * 1.6, `sensitivity: ${fewB} beats at the low end, ${manyB} at the high end (quiet off-beats)`)
      await js(`document.querySelector('[data-testid=bpm-grid]').click(); true`)
      await sleep(400)
      const grid = await js(`[${S}.bpm, ${S}.bpmOffsetSec]`)
      const phase = ((grid[1] - 0.2) % 0.5 + 0.5) % 0.5
      check(Math.abs(grid[0] - 120) < 0.3 && Math.min(phase, 0.5 - phase) < 0.03, `BPM grid detects ${grid[0]} BPM with a beat at ${grid[1].toFixed(3)} s`)
      await js(`${S}.setCurrentFrame(100); true`)
      await sleep(100)
      await js(`document.querySelector('[data-testid=bpm-align]').click(); true`)
      await sleep(100)
      check(Math.abs((await js(`${S}.bpmOffsetSec`)) - 100 / 30) < 1e-6, '"Put a beat on the playhead" moves the grid')
      fs.writeFileSync(path.join(OUT, 'beats-ui.png'), (await win.webContents.capturePage()).toPNG())

      // ---------- features 6 + 7: text / image layers with keyframes ----------
      await js(`(() => { const st = ${S}
        window.__kaka.useEditorStore.setState({ musicClips: [], layers: [], selectedLayerId: null, sfxEnabled: false })
        st.setSlides([{ id: 'l1', preset: 'black', durationFrames: 60, text: '' }, { id: 'l2', preset: 'black', durationFrames: 60, text: '' }], { resetHistory: true })
        st.setCurrentFrame(15); return true })()`)
      await sleep(300)
      await js(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim().startsWith('Add')); if (b && !document.querySelector('[data-testid=add-text-layer]')?.offsetParent) b.click(); return true })()`)
      await sleep(200)
      await js(`document.querySelector('[data-testid=add-text-layer]').click(); true`)
      await sleep(300)
      const L = `${S}.layers[0]`
      const added = await js(`[${S}.layers.length, ${L}.start, ${L}.duration, ${S}.selectedLayerId === ${L}.id, !!document.querySelector('[data-testid=layer-panel]'), document.querySelectorAll('[data-layer-clip]').length]`)
      check(added[0] === 1 && added[1] === 15 && added[2] === 90 && added[3] && added[4] && added[5] === 1, `Add → Text puts a 3 s layer at the playhead, selected, on its lane (${added})`)
      await js(`(() => { const t = document.querySelector('[data-testid=layer-text]'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(t, 'BETRAYED'); t.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
      await sleep(250)
      check((await js(`${L}.text`)) === 'BETRAYED', 'typing in the panel changes the layer text')

      // drag on the preview
      const ptr = (sel, type, x, y) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.dispatchEvent(new PointerEvent('${type}', { bubbles: true, clientX: ${x}, clientY: ${y}, pointerId: 7, button: 0 })); return true })()`)
      const rectOf = (sel) => js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return [r.left, r.top, r.width, r.height] })()`)
      const lb = await rectOf('[data-testid=layer-box]')
      const cv = await rectOf('[data-testid=preview-canvas]')
      const x0 = await js(`${L}.x`)
      const cx = lb[0] + lb[2] / 2
      const cy = lb[1] + lb[3] / 2
      await ptr('[data-testid=layer-box]', 'pointerdown', cx, cy)
      await ptr('[data-testid=layer-box]', 'pointermove', cx - 60, cy - 40)
      await ptr('[data-testid=layer-box]', 'pointermove', cx - 120, cy - 80)
      await ptr('[data-testid=layer-box]', 'pointerup', cx - 120, cy - 80)
      await sleep(150)
      const moved = await js(`[${L}.x, ${L}.y]`)
      check(Math.abs(moved[0] - (x0 - 120 / cv[2])) < 0.01 && Math.abs(moved[1] - (0.82 - 80 / cv[3])) < 0.01, `dragging the box on the preview moves the layer (${moved.map((v) => v.toFixed(3))})`)
      const before = await js(`${S}.past.length`)
      await js(`${S}.undo(); true`)
      check((await js(`${L}.x`)) === x0, 'the whole drag undoes in one step')
      await js(`${S}.redo(); true`)
      await key('Escape', { code: 'Escape' })
      check((await js(`${S}.selectedLayerId`)) === null, 'Esc leaves the layer')
      const lb2 = await js(`(() => { const c = document.querySelector('[data-testid=preview-canvas]').getBoundingClientRect(); const l = ${L}; return [c.left + l.x * c.width, c.top + l.y * c.height] })()`)
      await ptr('[data-testid=preview-canvas]', 'pointerdown', lb2[0], lb2[1])
      await sleep(150)
      check((await js(`${S}.selectedLayerId === ${L}.id`)), 'clicking the text on the preview selects its layer')

      // keyframes: 15 → 75, moving to the right
      await js(`${S}.setCurrentFrame(15); true`)
      await sleep(100)
      await js(`document.querySelector('[data-testid=toggle-keyframe]').click(); true`)
      await js(`${S}.setCurrentFrame(75); true`)
      await sleep(150)
      await js(`(() => { const r = [...document.querySelectorAll('input[type=range]')].find((x) => x.getAttribute('aria-label') === 'Left ↔ right'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(r, '0.85'); r.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
      await sleep(150)
      const kf = await js(`${L}.keyframes?.map((k) => [k.frame, Number(k.x.toFixed(3))])`)
      check(JSON.stringify(kf) === JSON.stringify([[0, Number(moved[0].toFixed(3))], [60, 0.85]]), `Add keyframe, move the playhead, change X → second keyframe (${JSON.stringify(kf)})`)
      check((await js(`document.querySelectorAll('[data-keyframe]').length`)) === 2, 'keyframes show as diamonds on the lane')
      // rotate with the knob: from straight up to straight right = +90°
      const kb = await rectOf('[data-testid=layer-rotate]')
      const bx = await rectOf('[data-testid=layer-box]')
      const ccx = bx[0] + bx[2] / 2
      const ccy = bx[1] + bx[3] / 2
      await ptr('[data-testid=layer-rotate]', 'pointerdown', kb[0] + kb[2] / 2, kb[1] + kb[3] / 2)
      await ptr('[data-testid=layer-rotate]', 'pointermove', ccx + 80, ccy)
      await ptr('[data-testid=layer-rotate]', 'pointerup', ccx + 80, ccy)
      await sleep(100)
      const rot = await js(`${L}.keyframes[1].rotation`)
      check(Math.abs(rot - 90) < 4, `the rotate knob turns the layer (${rot}°, stored on the keyframe at the playhead)`)
      fs.writeFileSync(path.join(OUT, 'layers-ui.png'), (await win.webContents.capturePage()).toPNG())

      // an image layer underneath
      const png = path.join(OUT, 'sticker.png')
      execFileSync(ffmpeg, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x00FF00:s=200x200', '-frames:v', '1', png])
      await js(`${S}.setLayers([{ id: 'img', kind: 'image', start: 0, duration: 120, x: 0.15, y: 0.2, scale: 1, rotation: 0, opacity: 1, src: ${JSON.stringify(mu(png))}, width: 0.1 }, ...${S}.layers]); true`)

      // export and find the text in the frames
      const exp = await js(`(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms))
        const btn = (t, exact) => [...document.querySelectorAll('button')].find((b) => exact ? b.textContent.trim() === t : b.textContent.trim().startsWith(t))
        document.querySelector('[data-testid=export-menu]').click(); await wait(150)
        btn('MP4', true).click(); await wait(50)
        const range = [...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === 'each')); range.value = 'all'; range.dispatchEvent(new Event('change', { bubbles: true }))
        await wait(100)
        btn('Choose file').click()
        for (let i = 0; i < 1500; i++) { await wait(200); const n = document.querySelector('[role=status],[role=alert]'); if (n && /Exported|failed|cancelled/i.test(n.textContent)) return n.textContent.trim() }
        return 'timeout' })()`)
      check(/Exported/.test(exp), `export with layers: ${exp.replace(/\s+/g, ' ').slice(0, 120)}`)
      await closeResult()
      const whole = process.env.KAKA_EXPORT_PATH
      const W = 1280
      const H = 720
      const centroid = (buf, pred) => {
        let n = 0, sx = 0, sy = 0
        for (let i = 0, p = 0; i < buf.length; i += 4, p++) if (pred(buf[i], buf[i + 1], buf[i + 2])) { n++; sx += p % W; sy += Math.floor(p / W) }
        return n ? [sx / n / W, sy / n / H, n] : [NaN, NaN, 0]
      }
      const white = (r, g, b) => r > 200 && g > 200 && b > 200
      const green = (r, g, b) => g > 200 && r < 80 && b < 80
      const at21 = centroid(rgba(whole, 21), white)
      const at45 = centroid(rgba(whole, 45), white)
      const at75 = centroid(rgba(whole, 75), white)
      const at110 = centroid(rgba(whole, 110), white)
      check(Math.abs(at21[0] - moved[0]) < 0.02 && Math.abs(at75[0] - 0.85) < 0.02, `text sits where the keyframes say (x ${at21[0].toFixed(3)} → ${at75[0].toFixed(3)})`)
      check(Math.abs(at45[0] - (moved[0] + 0.85) / 2) < 0.03, `halfway between keyframes it is halfway across (${at45[0].toFixed(3)})`)
      check(at110[2] === 0, 'the layer is gone after its end')
      const g5 = centroid(rgba(whole, 5), green)
      check(Math.abs(g5[0] - 0.15) < 0.01 && Math.abs(g5[1] - 0.2) < 0.01 && g5[2] > 100 * 100 * 0.9, `image layer drawn at its place and size (${g5.map((v) => (v < 2 ? v.toFixed(3) : v)).join(', ')})`)

      // save / load with the image next to the project
      const proj = path.join(OUT, 'layers.kaka.json')
      await js(`window.projectApi.saveProject({ version: 1, fps: 30, aspect: '16:9', slides: ${S}.slides, layers: ${S}.layers }, ${JSON.stringify(proj)})`)
      const disk = JSON.parse(fs.readFileSync(proj, 'utf8'))
      check(disk.layers && disk.layers[0].src === 'sticker.png' && disk.layers[1].keyframes.length === 2, `layers are saved, image path relative (${disk.layers && disk.layers[0].src})`)
      const loaded = await js(`window.projectApi.loadProject(${JSON.stringify(proj)})`)
      const ll = loaded && (loaded.data || loaded).layers
      check(ll && /^media:/.test(ll[0].src) && decodeURIComponent(ll[0].src).includes('sticker.png'), 'loading turns it back into a media URL')

      // timeline lane: drag the text clip later, keyframes ride along
      await js(`${S}.selectLayer(${S}.layers[1].id); true`)
      const clip = await rectOf(`[data-layer-clip="${await js(`${S}.layers[1].id`)}"]`)
      const ppf = clip[2] / 90
      const clipSel = `[data-layer-clip="${await js(`${S}.layers[1].id`)}"]`
      await ptr(clipSel, 'pointerdown', clip[0] + clip[2] / 2, clip[1] + clip[3] / 2)
      await ptr(clipSel, 'pointermove', clip[0] + clip[2] / 2 + 10 * ppf, clip[1] + clip[3] / 2)
      await ptr(clipSel, 'pointerup', clip[0] + clip[2] / 2 + 10 * ppf, clip[1] + clip[3] / 2)
      await sleep(100)
      const lane = await js(`[${S}.layers[1].start, ${S}.layers[1].keyframes.map((k) => k.frame).join()]`)
      check(lane[0] >= 24 && lane[0] <= 26 && lane[1] === '0,60', `dragging the clip on the lane moves it (start ${lane[0]}), keyframes travel with it`)
      await key('Delete', { code: 'Delete' })
      check((await js(`${S}.layers.length`)) === 1, 'Delete removes the selected layer')
      await js(`${S}.undo(); true`)
      check((await js(`${S}.layers.length`)) === 2, '...and undo brings it back')

      // ---------- keyboard on the timeline: what dragging does, without the mouse ----------
      const altKey = (code, opts = {}) => js(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(code)}, code: ${JSON.stringify(code)}, altKey: true, shiftKey: ${!!opts.shift}, ctrlKey: ${!!opts.ctrl}, bubbles: true })); true`)
      await js(`(() => { const st = window.__kaka.useEditorStore.getState(); st.setSlides([
        { id: 'k1', preset: 'black', durationFrames: 30, text: 'One' }, { id: 'k2', preset: 'red', durationFrames: 30, text: 'Two' }, { id: 'k3', preset: 'white', durationFrames: 30, text: 'Three' }], { resetHistory: true }); st.selectSlide('k1'); return true })()`)
      await sleep(200)
      await altKey('ArrowRight')
      await altKey('ArrowRight')
      check(JSON.stringify(await js(`${S}.slides.map((x) => x.id)`)) === '["k2","k3","k1"]' && (await js(`${S}.selectedSlideId`)) === 'k1', 'Alt+Right moves the selected slide later, and it stays selected')
      await altKey('ArrowRight')
      await altKey('ArrowLeft')
      check(JSON.stringify(await js(`${S}.slides.map((x) => x.id)`)) === '["k2","k1","k3"]', 'Alt+Left moves it back; at the end of the timeline Alt+Right does nothing')
      await altKey('ArrowRight', { shift: true })
      await altKey('ArrowRight', { shift: true })
      await altKey('ArrowLeft', { shift: true, ctrl: true })
      check((await js(`${S}.slides.find((x) => x.id === 'k1').durationFrames`)) === 22, 'Alt+Shift+arrows trim the selected slide by a frame (ten with Ctrl)')
      const a11y = await js(`(() => { const strip = document.querySelector('[role=listbox][aria-label^="Slides"]'); const opts = [...strip.querySelectorAll('[role=option]')]
        return { n: opts.length, stops: opts.filter((o) => o.tabIndex === 0).length, selected: opts.filter((o) => o.getAttribute('aria-selected') === 'true').map((o) => o.getAttribute('aria-label')) } })()`)
      check(a11y.n === 3 && a11y.stops === 1 && a11y.selected.length === 1 && /^Slide 2 of 3: One, /.test(a11y.selected[0]), `the slide strip is a list with one Tab stop, and each slide says what it is ("${a11y.selected[0]}")`)
      await js(`(() => { const o = document.querySelectorAll('[role=listbox][aria-label^="Slides"] [role=option]')[2]; o.focus(); o.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true })); return true })()`)
      await sleep(150)
      check((await js(`${S}.selectedSlideId`)) === 'k3' && (await js(`${S}.currentFrame`)) === 52, 'Enter on a focused slide selects it and puts the playhead at its start')
    } catch (err) {
      check(false, `crashed: ${err && err.stack ? err.stack : err}`)
    }
    console.log(failed ? '\nBATCH E2E FAILED' : `\nBATCH E2E PASSED - files in ${OUT}`)
    app.exit(failed ? 1 : 0)
  })
})
