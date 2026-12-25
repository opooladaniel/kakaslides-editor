/*
 * End-to-end test for three smaller features, through the real UI:
 *   1. Chapter cards from a pasted list
 *   2. YouTube thumbnail: a slide parked at the end (left out of the video), a cut-out with a
 *      sticker outline, saved as a 1280×720 JPG under 2 MB
 *   3. Fix captions from a pasted script
 *
 *   electron scripts/e2e-extras.cjs     (after `npx electron-vite build`)
 */
const path = require('path')
const fs = require('fs')
const os = require('os')
const { execFileSync, spawnSync } = require('child_process')
const { app } = require('electron')
const { onConsole } = require('./lib/test-env.cjs')

const ROOT = path.join(__dirname, '..')
const OUT = path.join(os.tmpdir(), 'kakaslides-e2e-extras')
fs.mkdirSync(OUT, { recursive: true })
for (const f of fs.readdirSync(OUT)) if (/\.(mp4|jpg)$/.test(f)) fs.unlinkSync(path.join(OUT, f))
const ffmpeg = require('ffmpeg-static')
const ff = (args) => execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'pipe' })
// A "cut-out": a solid blue disc on a see-through background
ff(['-f', 'lavfi', '-i', 'color=c=0x2060FF:s=400x400,format=rgba,geq=r=\'r(X,Y)\':g=\'g(X,Y)\':b=\'b(X,Y)\':a=\'if(lte(hypot(X-200,Y-200),150),255,0)\'', '-frames:v', '1', path.join(OUT, 'cutout.png')])

process.env.KAKA_EXPORT_PATH = path.join(OUT, 'video.mp4')
process.env.KAKA_LIBRARY_DIR = path.join(require('os').tmpdir(), 'kakaslides-e2e-no-library') // never the real templates, looks and brand kit
require(path.join(ROOT, 'out/main/index.js'))

let failed = false
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)
  if (!ok) failed = true
}
const probe = (file) => spawnSync(ffmpeg, ['-hide_banner', '-i', file, '-f', 'null', '-'], { encoding: 'utf8' }).stderr
function pixels(file, w, h) {
  return execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: w * h * 3 + 1024 })
}

const SCENARIO = (dir) => `(async () => {
  let step = 'start'
  try {
    const mu = (p) => 'media://local?path=' + encodeURIComponent(p)
    const { useEditorStore } = window.__kaka
    const st = () => useEditorStore.getState()
    const wait = (ms) => new Promise((r) => setTimeout(r, ms))
    const until = async (fn, ms = 4000) => { for (let i = 0; i < ms / 50; i++) { const v = fn(); if (v) return v; await wait(50) } return fn() }
    const setText = (el, v) => {
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v)
      el.dispatchEvent(new Event('input', { bubbles: true }))
    }
    const q = (s) => document.querySelector(s)
    const notice = () => (q('[role=status],[role=alert]')?.textContent ?? '').replace('✕', '').trim()
    const rail = async (id) => { const b = q('[data-rail=' + id + ']'); if (!b.classList.contains('is-on')) b.click(); await wait(200) }
    const out = {}
    useEditorStore.setState({ fps: 30, aspect: '16:9' })
    st().setSlides([
      { id: 'a', preset: 'red', durationFrames: 30, text: 'Intro', font: 'impact' },
      { id: 'b', preset: 'black', durationFrames: 30, text: 'Body' }
    ], { resetHistory: true })
    st().setLayers([], { resetHistory: true })
    st().selectSlide('a')
    await wait(300)

    step = 'chapter cards'
    await rail('add')
    q('[data-testid=add-cards-menu]').click()
    await until(() => q('[data-testid=add-chapters]'))
    q('[data-testid=add-chapters]').click()
    await until(() => q('[data-testid=chapter-text]'))
    out.makeDisabled = q('[data-testid=chapter-make]').disabled
    setText(q('[data-testid=chapter-text]'), 'Prologue\\nChapter 1: The Awakening\\n2. A Debt Repaid\\n\\nChapter 3')
    await wait(150)
    out.count = q('[data-testid=chapter-count]').textContent
    out.makeLabel = q('[data-testid=chapter-make]').textContent
    const look = q('[data-testid=chapter-look]')
    look.value = 'selected'
    look.dispatchEvent(new Event('change', { bubbles: true }))
    await wait(100)
    q('[data-testid=chapter-make]').click()
    await wait(300)
    out.afterChapters = st().slides.map((s) => [s.aboveText ?? null, s.text, s.preset, s.font ?? null, s.durationFrames])
    out.chapterNotice = notice()
    st().undo()
    await wait(150)
    out.afterUndo = st().slides.length
    st().redo()
    await wait(150)

    step = 'thumbnail'
    await rail('add')
    q('[data-testid=add-thumbnail]').click()
    await wait(300)
    const slides1 = st().slides
    out.thumbLast = slides1[slides1.length - 1].thumbnail === true
    out.thumbLayers = st().layers.length
    const total1 = slides1.reduce((n, s) => n + s.durationFrames, 0)
    const thumbStart1 = total1 - slides1[slides1.length - 1].durationFrames
    out.layersOnThumb = st().layers.every((l) => l.start === thumbStart1)
    out.badge = !!q('[data-testid=thumbnail-clip]')
    // A second click goes to the existing one
    q('[data-testid=add-thumbnail]').click()
    await wait(200)
    out.oneThumb = st().slides.filter((s) => s.thumbnail).length
    // New slides go before it, and its layers move with it
    st().selectSlide(null)
    st().insertSlides([{ id: 'late', preset: 'white', durationFrames: 45, text: 'Added later' }])
    await wait(200)
    const slides2 = st().slides
    out.stillLast = slides2[slides2.length - 1].thumbnail === true && slides2[slides2.length - 2].id === 'late'
    out.layersMoved = st().layers.every((l) => l.start === thumbStart1 + 45)
    st().undo()
    await wait(150)
    out.undoMovesBack = st().layers.every((l) => l.start === thumbStart1) && !st().slides.some((s) => s.id === 'late')
    st().redo()
    await wait(150)
    // The cut-out character, with a sticker outline
    const thumbStart = thumbStart1 + 45
    st().addLayer({ id: 'cut', kind: 'image', start: thumbStart, duration: 60, x: 0.76, y: 0.56, scale: 1, rotation: 0, opacity: 1, src: mu(${JSON.stringify(dir)} + '/cutout.png'), width: 0.42, stroke: 0.02, strokeColor: '#FFFFFF' })
    await wait(300)
    // A title far too long for one line shrinks to fit instead of running off the picture
    const headline = st().layers.find((l) => l.kind === 'text' && /HEADLINE/.test(l.text))
    st().updateLayer(headline.id, { text: 'THE MOUNTAIN SECT RISES AGAIN TONIGHT' })
    await wait(300)
    out.videoFramesExpected = st().slides.filter((s) => !s.thumbnail).reduce((n, s) => n + s.durationFrames, 0)
    const openExport = async () => { for (let i = 0; i < 10 && !q('[data-testid=save-thumbnail]'); i++) { q('[data-testid=export-menu]').click(); await wait(250) } }
    await openExport()
    q('[data-testid=save-thumbnail]').click()
    out.thumbNotice = await until(() => (/Saved .*\.jpg|Could not/.test(notice()) ? notice() : null), 15000)

    step = 'video export'
    await openExport()
    ;[...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.textContent.startsWith('720p'))).value = '720'
    ;[...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.textContent.startsWith('720p'))).dispatchEvent(new Event('change', { bubbles: true }))
    await wait(100)
    ;[...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith('Choose file')).click()
    out.videoNotice = await until(() => (/Exported|failed/i.test(notice()) ? notice() : null), 60000)

    step = 'script match'
    const word = (text, i) => ({ text, start: 0.5 + i * 0.3, end: 0.5 + i * 0.3 + 0.28 })
    const heard = 'When you think of ruin you think of Chin Row Wen'.split(' ')
    st().setCaptions([
      { id: 'c1', start: 0.5, end: 2.6, text: heard.slice(0, 5).join(' '), words: heard.slice(0, 5).map(word) },
      { id: 'c2', start: 2.6, end: 4.2, text: heard.slice(5).join(' '), words: heard.slice(5).map((w, i) => word(w, i + 5)) }
    ], { resetHistory: true })
    await rail('captions')
    const head = await until(() => [...document.querySelectorAll('button, summary, [role=button], span')].find((e) => e.textContent.trim() === 'Fix names and spellings from your script'))
    if (!q('[data-testid=script-match-text]')) head.click()
    await until(() => q('[data-testid=script-match-text]'))
    setText(q('[data-testid=script-match-text]'), 'When you think of ruin, you think of Qin Rowen.')
    await wait(100)
    q('[data-testid=script-match-compare]').click()
    await until(() => q('[data-testid=script-match-result]') || q('[data-testid=script-match-problem]'))
    out.matchText = (q('[data-testid=script-match-result]') ?? q('[data-testid=script-match-problem]')).textContent
    q('[data-testid=script-match-apply]').click()
    await wait(300)
    out.fixed = st().captions.map((c) => [c.id, c.start, c.text])
    out.lastWordEnd = st().captions[1].words[st().captions[1].words.length - 1].end
    out.matchNotice = notice()
    st().undo()
    await wait(150)
    out.undoneCaption = st().captions[1].text
    // A script for something else is refused
    setText(q('[data-testid=script-match-text]'), 'A completely different text about cooking pasta with tomato sauce tonight.')
    await wait(100)
    q('[data-testid=script-match-compare]').click()
    out.problem = (await until(() => q('[data-testid=script-match-problem]')))?.textContent
    return out
  } catch (e) {
    return { error: 'at step ' + step + ': ' + e.message }
  }
})()`

app.on('browser-window-created', (_e, win) => {
  onConsole(win.webContents, (level, message) => {
    if (level >= 3) console.log('      [renderer error]', message.slice(0, 400))
  })
  win.webContents.once('did-finish-load', async () => {
    try {
      await new Promise((r) => setTimeout(r, 800))
      const r = await win.webContents.executeJavaScript(SCENARIO(OUT.replace(/\\/g, '/')), true)
      if (r.error) throw new Error(r.error)

      check(r.makeDisabled && /4 cards/.test(r.count) && /Make 4 cards/.test(r.makeLabel), `the form counts the chapters as you paste (${r.count}; "${r.makeLabel}")`)
      const want = [
        [null, 'Intro'],
        [null, 'Prologue'],
        ['Chapter 1', 'The Awakening'],
        ['Chapter 2', 'A Debt Repaid'],
        [null, 'Chapter 3'],
        [null, 'Body']
      ]
      check(JSON.stringify(r.afterChapters.map((s) => s.slice(0, 2))) === JSON.stringify(want), `four cards go in after the selected slide (${r.afterChapters.map((s) => s[1]).join(' | ')})`)
      check(r.afterChapters.slice(1, 5).every((s) => s[2] === 'red' && s[3] === 'impact' && s[4] === 75), '"Like the selected slide" copies its colour and font; each card is 2.5 s')
      check(r.afterUndo === 2, 'one undo removes all the cards')

      check(r.thumbLast && r.thumbLayers === 2 && r.layersOnThumb && r.badge, 'Add → YouTube thumbnail puts a marked slide at the end with two text layers over it')
      check(r.oneThumb === 1, 'a second click goes to the thumbnail instead of adding another')
      check(r.stillLast && r.layersMoved, 'a slide added later lands before the thumbnail, and the thumbnail text moves with it')
      check(r.undoMovesBack, 'undo puts both back')
      check(/Saved .*\.jpg \(1280×720, \d+ KB\)/.test(r.thumbNotice || ''), `thumbnail saved: ${r.thumbNotice}`)
      const jpg = path.join(OUT, 'video.jpg')
      if (fs.existsSync(jpg)) {
        const info = probe(jpg)
        check(/mjpeg.*1280x720/.test(info) && fs.statSync(jpg).size < 2 * 1024 * 1024, `it is a 1280×720 JPG under 2 MB (${Math.round(fs.statSync(jpg).size / 1024)} KB)`)
        const px = pixels(jpg, 1280, 720)
        const at = (x, y) => [...px.subarray((y * 1280 + x) * 3, (y * 1280 + x) * 3 + 3)]
        // Cut-out: centre at 0.76 × 1280, 0.56 × 720; width 0.42 × 1280 = 538 px, the disc is 3/4 of that
        const cx = Math.round(0.76 * 1280)
        const cy = Math.round(0.56 * 720)
        const centre = at(cx, cy)
        check(centre[2] > 200 && centre[0] < 90, `the cut-out is on the right (rgb ${centre})`)
        const discR = (538 * 150) / 400
        const ring = at(Math.round(cx - discR - 5), cy)
        check(ring[0] > 215 && ring[1] > 215 && ring[2] > 215, `a white outline follows its edge (rgb ${ring})`)
        const outside = at(Math.round(cx - discR - 40), cy)
        check(outside[0] < 90 && outside[1] < 90, `...and stops (rgb ${outside})`)
        let bright = 0
        for (let y = 180; y < 420; y += 2) for (let x = 100; x < 760; x += 2) if (at(x, y)[0] > 230 && at(x, y)[1] > 230) bright++
        check(bright > 400, `the headline is on the left (${bright} white samples)`)
        let edge = 0
        for (let y = 100; y < 520; y += 2) for (let x = 0; x < 14; x += 2) if (at(x, y)[0] > 200 && at(x, y)[1] > 200) edge++
        check(edge === 0, `a title too long for one line shrinks to fit instead of running off the edge (${edge} white samples at the left edge)`)
      } else check(false, 'thumbnail file is missing')
      check(/Exported/.test(r.videoNotice || ''), `video exported: ${r.videoNotice}`)
      const info = probe(path.join(OUT, 'video.mp4'))
      const frames = Number(([...info.matchAll(/frame=\s*(\d+)/g)].pop() || [])[1])
      check(frames === r.videoFramesExpected, `the video leaves the thumbnail slide out (${frames} frames, ${r.videoFramesExpected} without it)`)

      check(/2 of 2 captions will change/.test(r.matchText) && /Chin Row Wen/.test(r.matchText) && /Qin Rowen/.test(r.matchText), `comparing shows what will change (${r.matchText.slice(0, 110)})`)
      check(
        JSON.stringify(r.fixed) === JSON.stringify([['c1', 0.5, 'When you think of ruin,'], ['c2', 2.6, 'you think of Qin Rowen.']]),
        `captions take the script's spelling, same lines and times (${r.fixed.map((c) => c[2]).join(' / ')})`
      )
      check(Math.abs(r.lastWordEnd - (0.5 + 10 * 0.3 + 0.28)) < 1e-6, '"Rowen." ends when "Wen" ended')
      check(r.undoneCaption === 'you think of Chin Row Wen', 'undo puts the old captions back')
      check(/doesn't look like the script/.test(r.problem || ''), `a different text is refused (${(r.problem || '').slice(0, 70)}…)`)
    } catch (err) {
      check(false, `crashed: ${err && err.stack ? err.stack : err}`)
    }
    console.log(failed ? '\nEXTRAS E2E FAILED' : `\nEXTRAS E2E PASSED - files in ${OUT}`)
    app.exit(failed ? 1 : 0)
  })
})
