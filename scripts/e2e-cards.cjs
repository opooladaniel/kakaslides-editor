/*
 * End-to-end check of character cards and tier lists, through the real UI:
 *  1. Add → Character card, give it a portrait, check the card draws and animates (bars fill),
 *  2. Add → Tier list: the tier board opens; add names, drag one into S, rank one with the keyboard,
 *     add pictures, switch on the one-by-one reveal and fit the slide to it,
 *  3. save the project: card and tier pictures are stored relative to the project; reload resolves them,
 *  4. export an MP4 and check the reveal (items appear over time) and the length.
 *
 *   npm run e2e:cards
 */
const path = require('path')
const fs = require('fs')
const os = require('os')
const { execFileSync, spawnSync } = require('child_process')
const { app } = require('electron')
const { onConsole } = require('./lib/test-env.cjs')

const ROOT = path.join(__dirname, '..')
const OUT = path.join(os.tmpdir(), 'kakaslides-e2e-cards')
fs.mkdirSync(path.join(OUT, 'pics'), { recursive: true })
const ffmpeg = require('ffmpeg-static')
const ff = (args) => execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'pipe' })
ff(['-f', 'lavfi', '-i', 'testsrc2=s=600x800', '-frames:v', '1', path.join(OUT, 'pics', 'portrait.png')])
const PICS = ['mandelbrot=s=256x256', 'smptebars=s=256x256', 'rgbtestsrc=s=256x256'].map((src, i) => {
  const p = path.join(OUT, 'pics', `hero${i + 1}.png`)
  ff(['-f', 'lavfi', '-i', src, '-frames:v', '1', p])
  return p
})
const EXPORT_PATH = path.join(OUT, 'cards.mp4')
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

/** Frame n of the export as RGBA */
const frame = (n) =>
  execFileSync(ffmpeg, ['-v', 'error', '-i', EXPORT_PATH, '-vf', `select=eq(n\\,${n}),format=rgba`, '-frames:v', '1', '-f', 'rawvideo', '-'], {
    maxBuffer: 64 * 1024 * 1024
  })
const diff = (a, b) => {
  let n = 0
  for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 40) n++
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
      await js(`(() => { const { useEditorStore } = window.__kaka
        useEditorStore.setState({ fps: 30, aspect: '16:9', musicClips: [], voiceSrc: null, sfxEnabled: false })
        useEditorStore.getState().setCaptions([], { resetHistory: true })
        useEditorStore.getState().setSlides([{ id: 'intro', preset: 'black', durationFrames: 15, text: 'Ranking' }], { resetHistory: true })
        useEditorStore.getState().selectSlide('intro')
        const add = document.querySelector('[data-rail=add]'); if (!add.classList.contains('is-on')) add.click()
        return true })()`)
      await sleep(300)

      // ---------- Character card ----------
      await js(`(() => { const add = document.querySelector('[data-rail=add]'); if (!add.classList.contains('is-on')) add.click(); return true })()`)
      await sleep(150)
      await js(`document.querySelector('[data-testid=add-cards-menu]').click(); true`)
      await sleep(150)
      await js(`document.querySelector('[data-testid=add-profile]').click(); true`)
      await sleep(200)
      const card = await js(`(() => { const s = ${S}.slides[1]; return { layout: s.layout, name: s.text, stats: s.profile.stats.length, sel: ${S}.selectedSlideId === s.id } })()`)
      check(card.layout === 'profile' && card.stats === 4 && card.sel, `Add → Character card makes a selected card slide (${card.name}, ${card.stats} stats)`)
      await js(`(() => { document.querySelector('[data-tab=text]').click(); const s = ${S}.slides[1]
        ${S}.updateSlide(s.id, { profile: { ...s.profile, portraitSrc: ${JSON.stringify(mu(path.join(OUT, 'pics', 'portrait.png')))} } }); return true })()`)
      await sleep(300)
      const editor = await js(`(() => ({ portrait: !!document.querySelector('[data-testid=pick-portrait]'), statRows: document.querySelectorAll('[aria-label="Stat name"]').length }))()`)
      check(editor.portrait && editor.statRows === 4, 'the Text tab shows the card fields and 4 stat rows')
      // edit a stat through the UI
      await js(`(() => { const inp = document.querySelectorAll('[aria-label="Stat value (0 to 100)"]')[0]
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(inp, '100'); inp.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
      await sleep(100)
      check((await js(`${S}.slides[1].profile.stats[0].value`)) === 100, 'editing a stat value updates the card')
      await js(`${S}.setCurrentFrame(15 + 60); true`)
      await sleep(1200)
      fs.writeFileSync(path.join(OUT, 'card-editor.png'), (await win.webContents.capturePage()).toPNG())

      // ---------- Tier list ----------
      await js(`(() => { const add = document.querySelector('[data-rail=add]'); if (!add.classList.contains('is-on')) add.click(); document.querySelector('[data-testid=add-cards-menu]').click(); return true })()`)
      await sleep(150)
      await js(`document.querySelector('[data-testid=add-tierlist]').click(); true`)
      await sleep(300)
      check(await js(`!!document.querySelector('[data-testid=tier-board]')`), 'Add → Tier list opens the tier board')
      const T = `${S}.slides.find((x) => x.layout === 'tierlist')`
      await js(`(() => { const inp = document.querySelector('[data-testid=tier-add-text]')
        const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(inp, 'Aki, Bo')
        inp.dispatchEvent(new Event('input', { bubbles: true })); return true })()`)
      await sleep(50)
      await js(`(() => { const inp = document.querySelector('[data-testid=tier-add-text]'); inp.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return true })()`)
      await sleep(150)
      const un = await js(`${T}.tiers.unranked.map((i) => i.label)`)
      check(JSON.stringify(un) === '["Aki","Bo"]', `typing names adds them to Unranked (${un.join(', ')})`)

      // drag "Aki" into the S tier, in front of the item already there
      await js(`(() => {
        const t = ${T}.tiers; const aki = t.unranked[0].id; const sRow = t.rows[0]
        const item = document.querySelector('[data-item="' + aki + '"]')
        const target = document.querySelector('[data-item="' + sRow.items[0].id + '"]')
        const dt = new DataTransfer()
        item.dispatchEvent(new DragEvent('dragstart', { bubbles: true, dataTransfer: dt }))
        const r = target.getBoundingClientRect()
        target.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + 2, clientY: r.top + 5 }))
        return true })()`)
      await sleep(50)
      await js(`(() => { const t = ${T}.tiers; const target = document.querySelector('[data-item="' + t.rows[0].items[0].id + '"]'); const r = target.getBoundingClientRect()
        const dt = new DataTransfer(); dt.setData('application/x-kaka-tier-item', t.unranked[0].id)
        target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + 2, clientY: r.top + 5 })); return true })()`)
      await sleep(150)
      const sRow = await js(`${T}.tiers.rows[0].items.map((i) => i.label)`)
      check(sRow[0] === 'Aki' && sRow.length === 2, `dragging Aki onto the first S item puts it first in S (${sRow.join(', ')})`)

      // keyboard: click Bo, press B
      await js(`(() => { const t = ${T}.tiers; document.querySelector('[data-item="' + t.unranked[0].id + '"]').click(); return true })()`)
      await sleep(80)
      await js(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', bubbles: true })); true`)
      await sleep(120)
      const bRow = await js(`${T}.tiers.rows[2].items.map((i) => i.label)`)
      check(bRow.includes('Bo') && (await js(`${T}.tiers.unranked.length`)) === 0, `click Bo then press B ranks it in B (${bRow.join(', ')})`)
      check((await js(`${S}.slides.length`)) === 3, 'ranking with the keyboard did not touch the slides')
      // Bo is still selected: Ctrl+S is Save, not "move to tier S"
      const { dialog } = require('electron')
      const realSaveDialog = dialog.showSaveDialog
      dialog.showSaveDialog = async () => ({ canceled: true }) // the project has no file yet: Save asks where, and nobody is there to answer
      await js(`document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true })); true`)
      await sleep(120)
      const afterCtrlS = await js(`({ b: ${T}.tiers.rows[2].items.map((i) => i.label), s: ${T}.tiers.rows[0].items.map((i) => i.label) })`)
      dialog.showSaveDialog = realSaveDialog
      check(afterCtrlS.b.includes('Bo') && !afterCtrlS.s.includes('Bo'), `Ctrl+S with an item selected leaves it in its tier (B: ${afterCtrlS.b.join(', ')}; S: ${afterCtrlS.s.join(', ')})`)

      // pictures (the file dialog can't be scripted: add them the way "Add pictures…" does)
      await js(`(() => { const s = ${T}; const pics = ${JSON.stringify(PICS.map((p, i) => ({ src: mu(p), label: 'Hero ' + (i + 1) })))}
        const rows = s.tiers.rows.map((r, i) => i === 1 ? { ...r, items: [...r.items, ...pics.map((p, k) => ({ id: 'pic' + k, ...p }))] } : r)
        ${S}.updateSlide(s.id, { tiers: { ...s.tiers, rows } }); return true })()`)
      await sleep(400)
      check((await js(`document.querySelectorAll('[data-testid=tier-board] img').length`)) === 3, 'pictures show as thumbnails on the board')

      // one-by-one reveal + fit the slide to it
      await js(`(() => { const sel = document.querySelector('[data-testid=tier-reveal]'); sel.value = '15'; sel.dispatchEvent(new Event('change', { bubbles: true })); return true })()`)
      await sleep(150)
      await js(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.startsWith('Make the slide')); b && b.click(); return true })()`)
      await sleep(150)
      const tl = await js(`(() => { const s = ${T}; let n = 0; s.tiers.rows.forEach((r) => (n += r.items.length)); return { n, reveal: s.tiers.reveal, dur: s.durationFrames } })()`)
      check(tl.reveal === 15 && tl.dur === tl.n * 15 + 45, `reveal every 15 frames; slide fitted to ${tl.n} items (${tl.dur} frames)`)
      const tierStart = await js(`(() => { let c = 0; for (const s of ${S}.slides) { if (s.layout === 'tierlist') return c; c += s.durationFrames } })()`)
      await js(`${S}.setCurrentFrame(${tierStart} + ${tl.dur} - 2); true`)
      await sleep(1200)
      fs.writeFileSync(path.join(OUT, 'tier-board.png'), (await win.webContents.capturePage()).toPNG())

      // undo goes back step by step
      const before = await js(`${S}.past.length`)
      check(before > 5, `every board change is undoable (${before} undo steps)`)

      // ---------- save / load ----------
      const projPath = path.join(OUT, 'cards.kaka.json')
      const saved = await js(`window.projectApi.saveProject({ version: 1, fps: 30, aspect: '16:9', slides: ${S}.slides }, ${JSON.stringify(projPath)})`)
      const disk = JSON.parse(fs.readFileSync(projPath, 'utf8'))
      const dSlides = disk.slides || (disk.data && disk.data.slides) || []
      const dCard = dSlides.find((s) => s.layout === 'profile')
      const dTier = dSlides.find((s) => s.layout === 'tierlist')
      check(saved && dCard && dCard.profile.portraitSrc === 'pics/portrait.png', `saved portrait path is relative (${dCard && dCard.profile.portraitSrc})`)
      check(dTier && dTier.tiers.rows[1].items.some((i) => i.src === 'pics/hero1.png'), 'saved tier pictures are relative')
      const loaded = await js(`window.projectApi.loadProject(${JSON.stringify(projPath)})`)
      const lSlides = (loaded && (loaded.slides || (loaded.data && loaded.data.slides))) || []
      const lCard = lSlides.find((s) => s.layout === 'profile')
      check(lCard && /^media:/.test(lCard.profile.portraitSrc) && decodeURIComponent(lCard.profile.portraitSrc).includes('portrait.png'), 'loading turns them back into media URLs')

      // ---------- export ----------
      const res = await js(`(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms))
        const btn = (t, exact) => [...document.querySelectorAll('button')].find((b) => exact ? b.textContent.trim() === t : b.textContent.trim().startsWith(t))
        document.querySelector('[data-testid=export-menu]').click(); await wait(150)
        btn('MP4', true).click(); await wait(50)
        const size = [...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.textContent.startsWith('720p')))
        size.value = '720'; size.dispatchEvent(new Event('change', { bubbles: true })); await wait(80)
        btn('Choose file').click()
        for (let i = 0; i < 1500; i++) { await wait(200); const n = document.querySelector('[role=status],[role=alert]'); if (n && /Exported|failed|cancelled/i.test(n.textContent)) return n.textContent.trim() }
        return 'timeout' })()`)
      check(/Exported/.test(res), `export: ${res.replace(/\s+/g, ' ')}`)
      const total = await js(`${S}.slides.reduce((n, s) => n + s.durationFrames, 0)`)
      const r = spawnSync(ffmpeg, ['-hide_banner', '-i', EXPORT_PATH, '-f', 'null', '-'], { encoding: 'utf8' })
      const frames = [...r.stderr.matchAll(/frame=\s*(\d+)/g)].pop()
      check(frames && Number(frames[1]) === total, `${total} frames (got ${frames ? frames[1] : '?'})`)
      // card: bars grow during the intro
      const cardStart = 15
      check(diff(frame(cardStart + 8), frame(cardStart + 40)) > 2000, 'the card animates in (early and settled frames differ)')
      // tier list: first item only vs. everything revealed
      const early = frame(tierStart + 3)
      const late = frame(tierStart + tl.dur - 3)
      check(diff(early, late) > 3000, 'the tier list reveals items over time')
      fs.writeFileSync(path.join(OUT, 'tier-late.rgba'), late)
    } catch (err) {
      check(false, `crashed: ${err && err.stack ? err.stack : err}`)
    }
    console.log(failed ? '\nCARDS E2E FAILED' : `\nCARDS E2E PASSED - files in ${OUT}`)
    app.exit(failed ? 1 : 0)
  })
})
