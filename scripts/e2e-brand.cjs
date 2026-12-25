/*
 * End-to-end test for your own templates, saved looks and the channel brand kit, through the real UI:
 *   - saves two slides as a template, inserts it (new ids, one undo step), renames and deletes
 *   - saves a slide's look and puts it on another slide (words, length, sound, transition untouched)
 *   - fills in the brand kit with a logo, applies it to slides, adds the logo, presses Add again
 *     (still one logo layer), and turns on "Use my brand for new slides"
 *   - reloads the app and finds the library still there; exports an MP4 and checks with FFmpeg that
 *     the logo is in its corner and the slides have the brand background
 *   - exports the library to a file and imports it into an empty library (twice: no duplicates),
 *     imports a file whose picture is missing, and starts with a damaged library file
 *
 * The library lives in a temp folder (KAKA_LIBRARY_DIR), never in the real app data folder.
 *
 *   electron scripts/e2e-brand.cjs     (after `npx electron-vite build`)
 */
const path = require('path')
const fs = require('fs')
const os = require('os')
const { execFileSync, spawnSync } = require('child_process')
const { app, dialog } = require('electron')
const { onConsole } = require('./lib/test-env.cjs')

const ROOT = path.join(__dirname, '..')
const OUT = path.join(os.tmpdir(), 'kakaslides-e2e-brand')
fs.rmSync(OUT, { recursive: true, force: true })
fs.mkdirSync(OUT, { recursive: true })
const ffmpeg = require('ffmpeg-static')
const ff = (args) => execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'pipe' })

// A logo nobody could mistake for a slide: solid magenta, twice as wide as tall
const LOGO = path.join(OUT, 'logo.png')
ff(['-f', 'lavfi', '-i', 'color=c=0xFF00FF:s=200x100', '-frames:v', '1', LOGO])

const LIB_A = path.join(OUT, 'library-a')
const LIB_B = path.join(OUT, 'library-b')
const LIB_C = path.join(OUT, 'library-c')
const LIB_D = path.join(OUT, 'library-d')
const SHARED = path.join(OUT, 'shared.kakalib')
const MISSING = path.join(OUT, 'missing-picture.kakalib')
const EXPORT_PATH = path.join(OUT, 'export.mp4')
app.setPath('userData', path.join(OUT, 'profile')) // its own browser profile too
process.env.KAKA_LIBRARY_DIR = LIB_A // the library goes here instead of the real app data folder
process.env.KAKA_LIBRARY_EXPORT_PATH = SHARED // skips the Export… save dialog
process.env.KAKA_LIBRARY_IMPORT_PATH = SHARED // skips the Import… open dialog
process.env.KAKA_EXPORT_PATH = EXPORT_PATH // skips the video save dialog
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [LOGO] }) // "Choose a logo image…"
require(path.join(ROOT, 'out/main/index.js'))

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let failed = false
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)
  if (!ok) failed = true
}
function pixel(file, frame, x, y) {
  const raw = execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-i', file, '-vf', `select=eq(n\\,${frame}),format=rgb24,crop=1:1:${x}:${y}`, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])
  return [...raw.subarray(0, 3)]
}
const near = (rgb, want, tol = 10) => rgb.every((v, i) => Math.abs(v - want[i]) <= tol)
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))

/** Helpers every step starts with (they run in the page) */
const PRELUDE = `
  const { useEditorStore } = window.__kaka
  const { useLibraryStore } = window.__kakaLibrary
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const st = () => useEditorStore.getState()
  const lib = () => useLibraryStore.getState().library
  const $ = (sel, root = document) => root.querySelector(sel)
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)]
  const need = (sel, root = document) => { const el = root.querySelector(sel); if (!el) throw new Error('not on screen: ' + sel); return el }
  const until = async (fn, what, ms = 6000) => { for (let t = 0; t < ms; t += 50) { const v = fn(); if (v) return v; await wait(50) } throw new Error('timed out waiting for ' + what) }
  const setValue = (el, v) => {
    const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, String(v))
    el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  }
  const notice = () => ($('[role=status],[role=alert]')?.textContent ?? '').replace('✕', '').trim()
  // On screen, not just in the page (the Add drawer stays mounted while another drawer is open)
  const shown = (sel) => { const el = $(sel); return el && el.offsetParent !== null ? el : null }
  const openRail = async (id, testId) => { for (let i = 0; i < 10 && !shown(testId); i++) { need('[data-rail=' + id + ']').click(); await wait(200) } if (!shown(testId)) throw new Error('could not open the ' + id + ' drawer') }
  const openTemplates = async () => { await openRail('add', '[data-testid=add-templates-menu]'); for (let i = 0; i < 10 && !$('[data-testid=templates-menu]'); i++) { need('[data-testid=add-templates-menu]').click(); await wait(200) } return need('[data-testid=templates-menu]') }
  const openBrand = () => openRail('brand', '[data-testid=brand-panel]')
  const nameIt = async (root, name) => { setValue(await until(() => $('[data-testid=name-input]', root), 'the name box'), name); await wait(50); need('[data-testid=name-save]', root).click(); await wait(250) }
  const plain = (v) => JSON.parse(JSON.stringify(v))
`
const step = (body) => `(async () => { let at = 'start'; try { ${PRELUDE}\n${body} } catch (e) { return { error: 'at "' + at + '": ' + e.message + ' | notice: ' + (document.querySelector('[role=status],[role=alert]')?.textContent ?? '') } } })()`

/* ---------- 1: templates, looks, brand kit (library A, empty at first) ---------- */
const STEP_MAKE = step(`
  const out = {}
  const slides = [
    { id: 'a', preset: 'black', durationFrames: 30, text: 'Alpha', sfx: 'ding' },
    { id: 'b', preset: 'red', durationFrames: 30, text: 'Bravo', customBgColor: '#224466', customTextColor: '#FFEEAA', font: 'gothic', vignette: true, textPosition: 'bottom', sfx: 'drum' },
    { id: 'c', preset: 'white', durationFrames: 45, text: 'Charlie', subtext: 'keep me', transition: 'fade', transitionFrames: 6, sfx: 'page', letterbox: true },
    { id: 'd', preset: 'black', durationFrames: 30, text: 'Delta' }
  ]
  useEditorStore.setState({ fps: 30, aspect: '16:9' })
  st().setSlides(slides, { resetHistory: true })
  await until(() => useLibraryStore.getState().loaded, 'the library to load')
  out.startEmpty = lib().templates.length === 0 && lib().looks.length === 0

  at = 'save two slides as a template'
  st().selectSlide('a')
  st().selectRange('b')
  await wait(150)
  let fly = await openTemplates()
  out.emptyText = need('[data-testid=templates-empty]', fly).textContent
  out.saveLabel = need('[data-testid=save-template]', fly).textContent.trim()
  out.groupsInOrder = $$('.group-label', fly).map((e) => e.textContent)
  need('[data-testid=save-template]', fly).click()
  await nameIt(fly, 'My opener')
  out.savedNotice = notice()
  out.templateRows = $$('[data-testid=template-row]', fly).map((r) => r.dataset.name)
  out.templateDetail = need('[data-testid=template-row] .hint', fly).textContent
  out.yoursAboveBuiltIn = need('[data-testid=template-row]', fly).getBoundingClientRect().top < [...fly.querySelectorAll('button')].find((b) => b.textContent.startsWith('Kakaslides card')).getBoundingClientRect().top
  out.thumb = await until(() => $('[data-testid=template-row] img', fly), 'the template preview picture').then((img) => img.src.slice(0, 22))

  at = 'insert the template'
  st().selectSlide('d')
  const pastBefore = st().past.length
  need('[data-testid=template-use]', fly).click()
  await wait(300)
  out.afterInsert = st().slides.map((s) => s.text)
  out.insertedIds = st().slides.slice(4).map((s) => s.id)
  out.insertedCopy = plain(st().slides[5])
  out.menuClosed = !$('[data-testid=templates-menu]')
  out.insertUndoSteps = st().past.length - pastBefore
  st().undo()
  await wait(150)
  out.afterUndo = st().slides.map((s) => s.text)

  at = 'rename and delete a template'
  st().selectSlide('d')
  fly = await openTemplates()
  need('[data-testid=save-template]', fly).click()
  await nameIt(fly, 'My opener')
  out.secondName = $$('[data-testid=template-row]', fly).map((r) => r.dataset.name)
  $$('[data-testid=template-rename]', fly)[0].click()
  await nameIt(fly, 'Opener v2')
  out.afterRename = $$('[data-testid=template-row]', fly).map((r) => r.dataset.name)
  $$('[data-testid=template-delete]', fly)[1].click()
  await wait(150)
  out.askedFirst = lib().templates.length === 2 && /Delete “My opener \\(2\\)”\\?/.test(fly.textContent)
  need('[data-testid=template-delete-yes]', fly).click()
  await wait(200)
  out.afterDelete = lib().templates.map((t) => t.name)
  document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  await wait(150)

  at = 'save a look'
  st().selectSlide('b')
  await wait(150)
  need('[data-tab=look]').click()
  await wait(200)
  let sec = need('[data-section="Saved looks"]')
  out.looksEmpty = need('[data-testid=looks-empty]', sec).textContent
  need('[data-testid=save-look]', sec).click()
  await nameIt(sec, 'Bravo look')
  out.lookSaved = plain(lib().looks)
  out.lookNotice = notice()

  at = 'apply the look to another slide'
  st().selectSlide('c')
  await wait(200)
  const before = plain(st().slides[2])
  const past2 = st().past.length
  sec = need('[data-section="Saved looks"]')
  need('[data-testid=look-use]', sec).click()
  await wait(250)
  out.lookApplied = plain(st().slides[2])
  out.lookUndoSteps = st().past.length - past2
  out.lookApplyNotice = notice()
  st().undo()
  await wait(150)
  out.lookUndone = JSON.stringify(plain(st().slides[2])) === JSON.stringify(before)
  st().redo()
  await wait(150)
  // several slides at once (the multi-select panel has the same list)
  st().selectSlide('a')
  st().selectRange('d')
  await wait(250)
  need('[data-testid=multi-panel] [data-testid=look-use]').click()
  await wait(250)
  out.lookOnMany = st().slides.map((s) => [s.customBgColor, s.text, s.durationFrames, s.sfx ?? null, s.transition ?? null])
  out.lookManyNotice = notice()
  st().undo()
  await wait(100)
  st().selectSlide('a')

  at = 'fill in the brand kit'
  await openBrand()
  const panel = need('[data-testid=brand-panel]')
  out.drawerTitle = need('.panel-title').textContent
  setValue(need('[data-testid=brand-name]', panel), '@kaka tales')
  setValue(need('[aria-label="Background colour"]', panel), '#123b2a')
  setValue(need('[aria-label="Text colour"]', panel), '#eeffee')
  setValue(need('[aria-label="Accent colour"]', panel), '#7dff9a')
  setValue(need('[data-testid=brand-title-font]', panel), 'display')
  setValue(need('[data-testid=brand-small-font]', panel), 'gothic')
  out.addLogoDisabledWithoutLogo = need('[data-testid=brand-add-logo]', panel).disabled
  need('[data-testid=brand-pick-logo]', panel).click()
  await until(() => $('[data-testid=brand-logo-file]', panel), 'the logo file name')
  out.logoFile = need('[data-testid=brand-logo-file]', panel).textContent
  setValue(need('[data-testid=brand-corner]', panel), 'top-right')
  setValue(need('[aria-label="Size"]', panel), 0.2)
  setValue(need('[aria-label="Opacity"]', panel), 1)
  await wait(700)
  out.brand = plain(lib().brand)
  // the live preview: brand background, and the magenta logo in the top right corner
  const cv = need('[data-testid=brand-preview]', panel)
  const px = (x, y) => [...cv.getContext('2d').getImageData(Math.round(x * cv.width), Math.round(y * cv.height), 1, 1).data].slice(0, 3)
  await until(() => px(0.87, 0.13)[0] > 200 && px(0.87, 0.13)[1] < 60, 'the logo in the preview')
  out.preview = { corner: px(0.87, 0.13), background: px(0.1, 0.9) }

  at = 'apply the brand'
  st().selectSlide('a')
  await wait(100)
  const past3 = st().past.length
  need('[data-testid=brand-apply-selected]', panel).click()
  await wait(200)
  out.selectedOnly = st().slides.map((s) => s.customBgColor ?? null)
  out.selectedNotice = notice()
  need('[data-testid=brand-apply-all]', panel).click()
  await wait(200)
  out.allNotice = notice()
  out.afterBrand = plain(st().slides)
  out.brandUndoSteps = st().past.length - past3
  st().undo()
  await wait(100)
  out.oneUndoBack = st().slides.map((s) => s.customBgColor ?? null)
  st().redo()
  await wait(100)
  need('[data-testid=brand-apply-all]', panel).click()
  await wait(200)
  out.againNotice = notice()

  at = 'add the logo'
  const total = () => st().slides.reduce((n, s) => n + s.durationFrames, 0)
  const past4 = st().past.length
  out.addLabel = need('[data-testid=brand-add-logo]', panel).textContent.trim()
  need('[data-testid=brand-add-logo]', panel).click()
  await until(() => st().layers.length === 1, 'the logo layer')
  out.logo1 = plain(st().layers[0])
  out.logoNotice = notice()
  out.logoUndoSteps = st().past.length - past4
  out.logoWholeVideo = st().layers[0].start === 0 && st().layers[0].duration === total()
  out.inspectorStillOnSlide = st().selectedLayerId === null
  await wait(150)
  out.updateLabel = need('[data-testid=brand-add-logo]', panel).textContent.trim()
  need('[data-testid=brand-add-logo]', panel).click()
  await wait(400)
  out.layersAfterSecondPress = st().layers.length
  out.secondNotice = notice()
  setValue(need('[data-testid=brand-corner]', panel), 'bottom-left')
  await wait(150)
  need('[data-testid=brand-add-logo]', panel).click()
  await until(() => st().layers[0].x < 0.5, 'the logo to move')
  out.logo2 = plain(st().layers)
  need('[data-testid=brand-remove-logo]', panel).click()
  await wait(200)
  out.afterRemove = st().layers.length
  st().undo()
  await wait(150)
  out.afterRemoveUndo = st().layers.length

  at = 'use my brand for new slides'
  need('[data-testid=brand-new-slides]', panel).click()
  await wait(150)
  await openRail('add', '[data-add-slide=black]')
  st().selectSlide('d')
  const past5 = st().past.length
  need('[data-add-slide=black]').click()
  await wait(250)
  out.newSlide = plain(st().slides[4])
  out.newSlideUndoSteps = st().past.length - past5
  out.logoFollowsLongerVideo = st().layers[0].duration === total()
  need('[data-add-slide=red]').click()
  await wait(200)
  out.newRed = plain(st().slides[5])
  st().undo()
  st().undo()
  await wait(200)
  out.backToFour = st().slides.length
  out.logoFollowsBack = st().layers[0].duration === total()

  at = 'saved to disk'
  await wait(900)
  return out
`)

/* ---------- 2: after a reload the library is still there; it works on a new project ---------- */
const STEP_RELOADED = step(`
  const out = {}
  await until(() => useLibraryStore.getState().loaded, 'the library to load')
  out.templates = lib().templates.map((t) => [t.name, t.slides.length, t.slides.map((s) => s.text).join('+')])
  out.looks = lib().looks.map((l) => l.name)
  out.brand = plain(lib().brand)
  const fly = await openTemplates()
  out.rowsOnScreen = $$('[data-testid=template-row]', fly).map((r) => r.dataset.name)
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  await openBrand()
  const panel = need('[data-testid=brand-panel]')
  out.nameBox = need('[data-testid=brand-name]', panel).value
  out.logoFile = need('[data-testid=brand-logo-file]', panel).textContent
  out.newSlidesOn = need('[data-testid=brand-new-slides]', panel).checked

  at = 'a new project gets the brand in two clicks'
  useEditorStore.setState({ fps: 30, aspect: '16:9' })
  st().setSlides([{ id: 'x', preset: 'black', durationFrames: 30, text: '' }, { id: 'y', preset: 'white', durationFrames: 30, text: '' }], { resetHistory: true })
  st().setLayers([], { resetHistory: true })
  await wait(200)
  need('[data-testid=brand-apply-all]', panel).click()
  await wait(150)
  out.applyNotice = notice()
  need('[data-testid=brand-add-logo]', panel).click()
  await until(() => st().layers.length === 1, 'the logo layer')
  out.layer = plain(st().layers[0])

  at = 'the project keeps plain values (it does not need the library)'
  out.project = plain({ slides: st().slides, layers: st().layers })
  const libBefore = JSON.stringify(lib())
  st().updateSlide('x', { customBgColor: '#123B2A' })
  out.libraryUntouched = JSON.stringify(lib()) === libBefore

  at = 'export the library'
  need('[data-testid=library-export]', panel).click()
  await until(() => /Saved your templates/.test(notice()), 'the library export notice')
  out.exportNotice = notice()

  at = 'export the video'
  for (let i = 0; i < 10 && !$('[data-testid=queue-add]'); i++) { need('[data-testid=export-menu]').click(); await wait(250) }
  const size = $$('select').find((s) => [...s.options].some((o) => o.textContent.startsWith('720p')))
  setValue(size, '720')
  await wait(100)
  $$('button').find((b) => b.textContent.trim().startsWith('Choose file')).click()
  await until(() => /Exported|failed|cancelled/i.test(notice()), 'the video export', 120000)
  out.videoNotice = notice()
  return out
`)

/* ---------- 3: an empty library (B) takes the exported file; twice adds nothing ---------- */
const STEP_IMPORT = step(`
  const out = {}
  await until(() => useLibraryStore.getState().loaded, 'the library to load')
  out.emptyAtStart = lib().templates.length === 0 && lib().looks.length === 0 && lib().brand.name === ''
  await openBrand()
  const panel = need('[data-testid=brand-panel]')
  need('[data-testid=library-import]', panel).click()
  await until(() => lib().templates.length > 0, 'the import')
  await wait(200)
  out.firstNotice = notice()
  out.afterFirst = plain(lib())
  need('[data-testid=library-import]', panel).click()
  await until(() => /already in your library/.test(notice()), 'the second import')
  out.secondNotice = notice()
  out.afterSecond = [lib().templates.length, lib().looks.length]
  out.askedAboutBrand = !!$('[data-testid=incoming-brand]')

  at = 'my brand differs from the file: ask, never replace'
  setValue(need('[data-testid=brand-name]', panel), '@mine')
  await wait(150)
  need('[data-testid=library-import]', panel).click()
  const ask = await until(() => $('[data-testid=incoming-brand]'), 'the question about the brand kit')
  out.askText = ask.textContent
  out.nameWhileAsked = lib().brand.name
  need('[data-testid=incoming-brand-keep]').click()
  await wait(150)
  out.nameAfterKeep = lib().brand.name
  need('[data-testid=library-import]', panel).click()
  await until(() => $('[data-testid=incoming-brand]'), 'the question again')
  need('[data-testid=incoming-brand-use]').click()
  await wait(150)
  out.nameAfterUse = lib().brand.name
  out.countsStill = [lib().templates.length, lib().looks.length]

  at = 'the imported template inserts with its text and look'
  st().setSlides([{ id: 'p', preset: 'black', durationFrames: 30, text: 'Mine' }], { resetHistory: true })
  const fly = await openTemplates()
  need('[data-testid=template-use]', fly).click()
  await wait(300)
  out.inserted = st().slides.map((s) => [s.text, s.customBgColor ?? null])
  await wait(700)
  return out
`)

/* ---------- 3b: a shared file whose picture is not on this computer ---------- */
const STEP_MISSING = step(`
  const out = {}
  await openBrand()
  const panel = need('[data-testid=brand-panel]')
  need('[data-testid=library-import]', panel).click()
  await until(() => lib().templates.some((t) => t.name === 'Cover card'), 'the import')
  await until(() => /not on this computer/.test(notice()), 'the missing-file notice')
  out.importNotice = notice()
  out.noWebAddress = !JSON.stringify(lib()).includes('example.com')
  out.rowWarning = await until(() => $$('[data-testid=template-row]', panel).find((r) => r.dataset.name === 'Cover card')?.querySelector('[title^="Not found"]'), 'the warning on the row').then((el) => el.textContent)

  at = 'still usable'
  st().setSlides([{ id: 'p', preset: 'black', durationFrames: 30, text: 'Mine' }], { resetHistory: true })
  $$('[data-testid=template-row]', panel).find((r) => r.dataset.name === 'Cover card').querySelector('[data-testid=template-use]').click()
  await until(() => /^Inserted “Cover card”/.test(notice()) && st().slides.length === 2, 'the insert with a missing file')
  out.insertNotice = notice()
  out.inserted = st().slides.map((s) => s.text)
  st().setCurrentFrame(40)
  await wait(500)
  out.previewAlive = !!$('canvas') && st().slides.length === 2
  return out
`)

/* ---------- 4: a damaged library file ---------- */
const STEP_DAMAGED = step(`
  const out = {}
  await until(() => useLibraryStore.getState().loaded, 'the library to load')
  out.empty = lib().templates.length === 0 && lib().looks.length === 0
  out.startupNotice = notice()
  await openBrand()
  out.inPanel = need('[data-testid=library-problem]').textContent
  st().selectSlide(st().slides[0].id)
  await wait(100)
  need('[data-testid=brand-panel] [data-testid=save-template]').click()
  await nameIt(need('[data-testid=brand-panel]'), 'After the damage')
  out.saved = lib().templates.map((t) => t.name)
  await wait(800)
  return out
`)

/* ---------- 5: a hand-edited library file with some entries that can't be used ---------- */
const STEP_HAND_EDITED = step(`
  const out = {}
  await until(() => useLibraryStore.getState().loaded, 'the library to load')
  out.templates = lib().templates.map((t) => t.name)
  out.looks = lib().looks.length
  await openBrand()
  out.inPanel = need('[data-testid=library-problem]').textContent
  await wait(900)
  return out
`)

app.on('browser-window-created', (_e, win) => {
  onConsole(win.webContents, (level, message) => {
    if (level >= 3 && !/Failed to load resource|net::ERR/.test(message)) console.log('      [renderer error]', message.slice(0, 600))
  })
  const run = async (code) => {
    const r = await win.webContents.executeJavaScript(code, true)
    if (r.error) throw new Error(r.error)
    return r
  }
  const reload = async () => {
    const loaded = new Promise((r) => win.webContents.once('did-finish-load', r))
    win.webContents.reload()
    await loaded
    await sleep(800)
  }
  win.webContents.once('did-finish-load', async () => {
    try {
      await sleep(800)

      /* 1 */
      let r = await run(STEP_MAKE)
      check(r.startEmpty, 'a new library starts empty')
      check(/No templates yet\. Select slides and save them here/.test(r.emptyText), `the empty state invites action ("${r.emptyText}")`)
      check(r.saveLabel === 'Save 2 slides as a template…', `the button says what it will save ("${r.saveLabel}")`)
      check(JSON.stringify(r.groupsInOrder) === JSON.stringify(['Your templates', 'Ready-made']) && r.yoursAboveBuiltIn, 'your templates are a group of their own above the ready-made ones')
      check(JSON.stringify(r.templateRows) === JSON.stringify(['My opener']) && /2 slides, 2\.0 s/.test(r.templateDetail), `two slides saved as a template (${r.templateRows}: ${r.templateDetail})`)
      check(/^data:image\//.test(r.thumb), 'the template has a small preview picture')
      check(/Saved “My opener” \(2 slides\)/.test(r.savedNotice), `saving says what happened ("${r.savedNotice}")`)
      check(JSON.stringify(r.afterInsert) === JSON.stringify(['Alpha', 'Bravo', 'Charlie', 'Delta', 'Alpha', 'Bravo']), `the template inserts after the selected slide (${r.afterInsert})`)
      check(r.insertedIds.length === 2 && !r.insertedIds.includes('a') && !r.insertedIds.includes('b') && r.insertedIds[0] !== r.insertedIds[1], 'inserted slides get new ids')
      check(r.insertedCopy.customBgColor === '#224466' && r.insertedCopy.font === 'gothic' && r.insertedCopy.sfx === 'drum' && r.insertedCopy.durationFrames === 30, 'inserted slides keep their look, sound and length')
      check(r.menuClosed && r.insertUndoSteps === 1 && r.afterUndo.length === 4, 'inserting closes the menu and undoes in one step')
      check(JSON.stringify(r.secondName) === JSON.stringify(['My opener', 'My opener (2)']), `a name already taken gets a number instead of replacing (${r.secondName})`)
      check(JSON.stringify(r.afterRename) === JSON.stringify(['Opener v2', 'My opener (2)']), `a template can be renamed (${r.afterRename})`)
      check(r.askedFirst && JSON.stringify(r.afterDelete) === JSON.stringify(['Opener v2']), `deleting asks first, then deletes (${r.afterDelete})`)

      check(/No saved looks yet/.test(r.looksEmpty), 'saved looks start with an invitation')
      const look = r.lookSaved[0]
      check(
        r.lookSaved.length === 1 && look.name === 'Bravo look' && JSON.stringify(look.look) === JSON.stringify({ preset: 'red', customBgColor: '#224466', customTextColor: '#FFEEAA', font: 'gothic', textPosition: 'bottom', vignette: true }),
        `the saved look has no words, length or sound in it (${JSON.stringify(look && look.look)})`
      )
      const c = r.lookApplied
      check(c.preset === 'red' && c.customBgColor === '#224466' && c.customTextColor === '#FFEEAA' && c.font === 'gothic' && c.vignette === true && c.textPosition === 'bottom' && c.letterbox === undefined, 'the look is on the other slide (and its old effects are replaced)')
      check(c.text === 'Charlie' && c.subtext === 'keep me' && c.durationFrames === 45 && c.sfx === 'page' && c.transition === 'fade' && c.transitionFrames === 6 && c.id === 'c', 'its text, length, sound and transition are untouched')
      check(r.lookUndoSteps === 1 && r.lookUndone, 'applying a look is one undo step')
      check(/Put the look “Bravo look” on 1 slide/.test(r.lookApplyNotice), `applying says what changed ("${r.lookApplyNotice}")`)
      check(
        r.lookOnMany.every((s) => s[0] === '#224466') && JSON.stringify(r.lookOnMany.map((s) => s.slice(1))) === JSON.stringify([['Alpha', 30, 'ding', null], ['Bravo', 30, 'drum', null], ['Charlie', 45, 'page', 'fade'], ['Delta', 30, null, null]]),
        `a look goes onto several selected slides at once (${r.lookManyNotice})`
      )

      check(r.drawerTitle === 'Your brand and library', `the Brand item on the tool rail opens its drawer ("${r.drawerTitle}")`)
      const b = r.brand
      check(b.name === '@kaka tales' && b.bgColor === '#123B2A' && b.textColor === '#EEFFEE' && b.accentColor === '#7DFF9A' && b.titleFont === 'display' && b.smallFont === 'gothic', 'name, colours and fonts are stored as typed')
      check(r.addLogoDisabledWithoutLogo && r.logoFile === 'logo.png' && b.logoCorner === 'top-right' && b.logoSize === 0.2 && b.logoOpacity === 1 && /logo\.png$/.test(decodeURIComponent(b.logoSrc)), `the logo is chosen with its corner, size and opacity (${r.logoFile})`)
      check(near(r.preview.corner, [255, 0, 255], 12) && near(r.preview.background, [0x12, 0x3b, 0x2a], 6), `the live preview shows the brand background and the logo in its corner (${r.preview.corner} / ${r.preview.background})`)
      check(JSON.stringify(r.selectedOnly) === JSON.stringify(['#123B2A', '#224466', '#224466', null]) && /put on 1 slide/.test(r.selectedNotice), `"Apply to the selected slide" changes only that one (${r.selectedNotice})`)
      check(/put on 3 slides \(1 already had them\)/.test(r.allNotice), `"Apply to all" says how many slides changed ("${r.allNotice}")`)
      check(
        r.afterBrand.every((s) => s.customBgColor === '#123B2A' && s.customTextColor === '#EEFFEE' && s.highlightColor === '#7DFF9A' && s.font === 'display' && s.smallFont === 'gothic') &&
          JSON.stringify(r.afterBrand.map((s) => [s.text, s.durationFrames, s.sfx ?? null])) === JSON.stringify([['Alpha', 30, 'ding'], ['Bravo', 30, 'drum'], ['Charlie', 45, 'page'], ['Delta', 30, null]]),
        'every slide has the brand colours and fonts; words, lengths and sounds are the same'
      )
      check(r.brandUndoSteps === 2 && JSON.stringify(r.oneUndoBack) === JSON.stringify(['#123B2A', '#224466', '#224466', null]), 'each apply is one undo step')
      check(/already use your brand/.test(r.againNotice), `pressing again changes nothing and says so ("${r.againNotice}")`)

      const l1 = r.logo1
      check(r.addLabel === 'Add logo' && l1.kind === 'image' && l1.role === 'brand-logo' && /logo\.png$/.test(decodeURIComponent(l1.src)) && Math.abs(l1.width - 0.2) < 1e-9 && l1.x > 0.5 && l1.y < 0.5, `the logo is an image layer in the top right corner (x ${l1.x.toFixed(3)}, y ${l1.y.toFixed(3)})`)
      check(r.logoWholeVideo && r.logoUndoSteps === 1 && r.inspectorStillOnSlide, 'it covers the whole video, is one undo step and leaves the slide selected')
      check(r.updateLabel === 'Update logo' && r.layersAfterSecondPress === 1 && /still one logo layer/.test(r.secondNotice), `pressing again updates it: still one logo layer ("${r.secondNotice}")`)
      const l2 = r.logo2[0]
      check(r.logo2.length === 1 && l2.id === l1.id && l2.x < 0.5 && l2.y > 0.5, 'changing the corner and pressing again moves the same layer')
      check(r.afterRemove === 0 && r.afterRemoveUndo === 1, 'the logo can be removed (and undo brings it back)')

      const n = r.newSlide
      check(n.text === 'New Slide' && n.customBgColor === '#123B2A' && n.customTextColor === '#EEFFEE' && n.font === 'display' && n.smallFont === 'gothic' && r.newSlideUndoSteps === 1, '"Use my brand for new slides": a new blank slide starts with the brand')
      check(r.newRed.preset === 'red' && r.newRed.customBgColor === undefined && r.newRed.font === 'display', 'a red flash stays red and takes the fonts')
      check(r.logoFollowsLongerVideo && r.backToFour === 4 && r.logoFollowsBack, 'the logo keeps covering the whole video when slides are added or removed')

      const fileA = path.join(LIB_A, 'library.json')
      const onDisk = fs.existsSync(fileA) ? readJson(fileA) : null
      check(
        onDisk && onDisk.kind === 'kakaslides-library' && onDisk.templates.length === 1 && onDisk.templates[0].name === 'Opener v2' && onDisk.looks.length === 1 && onDisk.brand.name === '@kaka tales' && onDisk.brand.logoSrc === LOGO && onDisk.brand.useForNewSlides === true,
        `the library is one JSON file in the library folder, with the logo as an absolute path (${fileA})`
      )
      check(!fs.readdirSync(LIB_A).some((f) => f.endsWith('.tmp')), 'no half-written temp file is left behind')

      /* 2 */
      await reload()
      r = await run(STEP_RELOADED)
      check(JSON.stringify(r.templates) === JSON.stringify([['Opener v2', 2, 'Alpha+Bravo']]) && JSON.stringify(r.looks) === JSON.stringify(['Bravo look']), `after a restart the templates and looks are still there (${JSON.stringify(r.templates)}, ${r.looks})`)
      check(r.brand.name === '@kaka tales' && r.brand.bgColor === '#123B2A' && r.brand.logoCorner === 'bottom-left' && r.brand.logoSize === 0.2 && r.nameBox === '@kaka tales' && r.logoFile === 'logo.png' && r.newSlidesOn, 'and so is the brand kit, logo and switch included')
      check(JSON.stringify(r.rowsOnScreen) === JSON.stringify(['Opener v2']), 'the Templates menu lists the saved template')
      check(/put on 2 slides/.test(r.applyNotice) && r.layer.role === 'brand-logo' && r.layer.duration === 60, 'a new project gets the colours, fonts and logo in two clicks')
      const proj = JSON.stringify(r.project)
      check(r.project.slides.every((s) => s.customBgColor === '#123B2A' && s.font === 'display') && r.project.layers[0].src.startsWith('media://local?path=') && !/brandId|libraryId|templateId|lookId/.test(proj), 'the project holds plain colours, fonts and an ordinary image layer (nothing points back at the library)')
      check(r.libraryUntouched, 'editing the project does not change the library')
      check(/Saved your templates, looks and brand kit to .*shared\.kakalib/.test(r.exportNotice) && fs.existsSync(SHARED), `Export… writes one file (${r.exportNotice.slice(0, 90)}…)`)
      const shared = fs.existsSync(SHARED) ? readJson(SHARED) : {}
      check(shared.kind === 'kakaslides-library' && shared.templates?.length === 1 && shared.looks?.length === 1 && shared.brand?.name === '@kaka tales' && !JSON.stringify(shared).includes('media://'), 'the file has the templates, looks and brand kit, with plain file paths')

      check(/Exported/.test(r.videoNotice) && fs.existsSync(EXPORT_PATH), `the video exports (${r.videoNotice})`)
      if (fs.existsSync(EXPORT_PATH)) {
        const info = spawnSync(ffmpeg, ['-hide_banner', '-i', EXPORT_PATH, '-f', 'null', '-'], { encoding: 'utf8' }).stderr
        check(/Video: h264.*1280x720/.test(info) && Number(([...info.matchAll(/frame=\s*(\d+)/g)].pop() || [])[1]) === 60, 'MP4 is 1280x720 with the 60 frames of both slides')
        // Logo: 20% of the width (256 px) by half that (128 px), 3% of the short side (21.6 px) from the bottom-left corner
        const BG = [0x12, 0x3b, 0x2a]
        const MAGENTA = [255, 0, 255]
        for (const frame of [5, 45]) {
          const inLogo = pixel(EXPORT_PATH, frame, 150, 634)
          const logoEdge = [pixel(EXPORT_PATH, frame, 30, 580), pixel(EXPORT_PATH, frame, 268, 690)]
          const outside = [pixel(EXPORT_PATH, frame, 10, 634), pixel(EXPORT_PATH, frame, 292, 634), pixel(EXPORT_PATH, frame, 150, 556), pixel(EXPORT_PATH, frame, 150, 712)]
          const otherCorners = [pixel(EXPORT_PATH, frame, 150, 86), pixel(EXPORT_PATH, frame, 1130, 86), pixel(EXPORT_PATH, frame, 1130, 634)]
          const middle = pixel(EXPORT_PATH, frame, 640, 360)
          check(near(inLogo, MAGENTA, 14) && logoEdge.every((p) => near(p, MAGENTA, 14)), `slide ${frame < 30 ? 1 : 2}: the logo's pixels are in the bottom-left corner (rgb ${inLogo})`)
          check(outside.every((p) => near(p, BG, 10)), `slide ${frame < 30 ? 1 : 2}: the logo has the right size and gap (just outside it is background: ${outside.join(' | ')})`)
          check(otherCorners.every((p) => near(p, BG, 10)) && near(middle, BG, 10), `slide ${frame < 30 ? 1 : 2}: the brand background colour is on the slide, and no logo in the other corners (rgb ${middle})`)
        }
      }

      /* 3 */
      process.env.KAKA_LIBRARY_DIR = LIB_B
      await reload()
      r = await run(STEP_IMPORT)
      check(r.emptyAtStart, 'another library starts empty')
      check(/shared\.kakalib: Added 1 template and 1 look\. The brand kit from the file is now yours\./.test(r.firstNotice), `Import… says what came in ("${r.firstNotice}")`)
      const got = r.afterFirst
      check(got.templates.length === 1 && got.templates[0].name === 'Opener v2' && got.templates[0].slides.map((s) => s.text).join('+') === 'Alpha+Bravo' && got.looks[0].name === 'Bravo look' && got.looks[0].look.customBgColor === '#224466', 'the templates and looks arrive complete')
      check(got.brand.name === '@kaka tales' && got.brand.bgColor === '#123B2A' && /logo\.png$/.test(decodeURIComponent(got.brand.logoSrc || '')) && got.brand.useForNewSlides === false, 'an untouched brand kit takes the one from the file (my "new slides" switch stays mine)')
      check(JSON.stringify(r.afterSecond) === JSON.stringify([1, 1]) && /Nothing new to add\. 2 were already in your library\./.test(r.secondNotice) && !r.askedAboutBrand, `importing the same file again adds no duplicates ("${r.secondNotice}")`)
      check(/has its own brand kit \(@kaka tales\)/.test(r.askText) && r.nameWhileAsked === '@mine' && r.nameAfterKeep === '@mine', 'a different brand kit is never replaced silently: the app asks, and "Keep mine" keeps it')
      check(r.nameAfterUse === '@kaka tales' && JSON.stringify(r.countsStill) === JSON.stringify([1, 1]), '"Use theirs" takes the brand kit from the file')
      check(JSON.stringify(r.inserted) === JSON.stringify([['Mine', null], ['Alpha', null], ['Bravo', '#224466']]), 'the imported template inserts like any other')
      const fileB = path.join(LIB_B, 'library.json')
      check(fs.existsSync(fileB) && readJson(fileB).templates.length === 1, 'the merged library is saved in its own folder')

      /* 3b: a file from someone else: a picture that is not here, a web address, junk entries */
      fs.writeFileSync(
        MISSING,
        JSON.stringify({
          kind: 'kakaslides-library',
          version: 1,
          templates: [
            { name: 'Cover card', fps: 30, slides: [{ preset: 'scene', durationFrames: 30, text: 'Cover', bgImageSrc: path.join(OUT, 'not-here', 'cover.png'), overlaySrc: 'https://example.com/tracker.png' }] },
            { name: 'Broken', slides: 'nope' },
            42
          ],
          looks: [{ name: 'No look in here' }],
          brand: { name: '@kaka tales', bgColor: '#123B2A', textColor: '#EEFFEE', accentColor: '#7DFF9A', titleFont: 'display', smallFont: 'gothic', logoCorner: 'bottom-left', logoSize: 0.2, logoOpacity: 1, logoSrc: path.join(OUT, 'not-here', 'their-logo.png') }
        })
      )
      process.env.KAKA_LIBRARY_IMPORT_PATH = MISSING
      r = await run(STEP_MISSING)
      check(/Added 1 template\./.test(r.importNotice) && /3 entries in the file were not usable/.test(r.importNotice) && /cover\.png/.test(r.importNotice), `unusable entries are left out and counted, missing pictures are named ("${r.importNotice}")`)
      check(r.noWebAddress, 'a web address inside an imported file is dropped')
      check(/Missing: cover\.png/.test(r.rowWarning), `the template that needs the missing picture is marked ("${r.rowWarning}")`)
      check(JSON.stringify(r.inserted) === JSON.stringify(['Mine', 'Cover']) && /missing: cover\.png/.test(r.insertNotice) && r.previewAlive, `it still inserts and the app stays usable ("${r.insertNotice}")`)

      /* The brand kit in that file differs only by its logo path: accept it to see the missing-logo state */
      r = await run(
        step(`
        const out = {}
        const ask = await until(() => $('[data-testid=incoming-brand]'), 'the question about the brand kit')
        need('[data-testid=incoming-brand-use]').click()
        const panel = need('[data-testid=brand-panel]')
        out.logoWarning = (await until(() => $('[data-testid=brand-logo-missing]', panel), 'the logo warning')).textContent
        out.addLogoDisabled = need('[data-testid=brand-add-logo]', panel).disabled
        out.addLogoTitle = need('[data-testid=brand-add-logo]', panel).title
        need('[data-testid=brand-pick-logo]', panel).click()
        await until(() => !$('[data-testid=brand-logo-missing]', panel) && !need('[data-testid=brand-add-logo]', panel).disabled, 'the logo to be fixed by choosing it again')
        out.fixed = need('[data-testid=brand-logo-file]', panel).textContent
        await wait(600)
        return out
      `)
      )
      check(/Can't find their-logo\.png/.test(r.logoWarning) && /not-here/.test(r.logoWarning) && r.addLogoDisabled && /missing/.test(r.addLogoTitle), `a missing logo is named, with where it was and what to do ("${r.logoWarning.slice(0, 70)}…")`)
      check(r.fixed === 'logo.png', 'choosing the logo again fixes it')

      /* Pictures travel inside the exported file: on a computer where its paths do not exist they are unpacked */
      {
        const packed = readJson(SHARED)
        const keys = Object.keys(packed.embedded || {})
        const logoKey = keys.find((k) => /logo\.png$/i.test(k))
        check(!!logoKey && packed.embedded[logoKey].name === 'logo.png' && packed.embedded[logoKey].data.length > 100, `the exported file carries its pictures inside (${keys.length} file${keys.length === 1 ? '' : 's'})`)
        const far = new Map(keys.map((k) => [k, path.join(OUT, 'a-drive-that-is-not-here', path.basename(k))]))
        const walk = (v) => (typeof v === 'string' ? (far.get(v) ?? v) : Array.isArray(v) ? v.map(walk) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [far.get(k) ?? k, walk(x)])) : v)
        const elsewhere = path.join(OUT, 'from-another-computer.kakalib')
        fs.writeFileSync(elsewhere, JSON.stringify(walk(packed)))
        process.env.KAKA_LIBRARY_IMPORT_PATH = elsewhere
        const got = await win.webContents.executeJavaScript('window.libraryApi.importFile()', true)
        const logo = got && got.data && got.data.brand ? got.data.brand.logoSrc : ''
        check(!!logo && /library-media/.test(logo) && fs.existsSync(logo) && !!logoKey && fs.readFileSync(logo).equals(fs.readFileSync(logoKey)), `imported where those paths do not exist, the logo is unpacked next to the library and used from there (${path.basename(logo || '')})`)
        check(got && !got.data.embedded, 'the packed copies are not kept in the library itself')
        process.env.KAKA_LIBRARY_IMPORT_PATH = SHARED
        const same = await win.webContents.executeJavaScript('window.libraryApi.importFile()', true)
        check(same && same.data.brand.logoSrc === logoKey, 'on the computer that made the file, the original picture is used and nothing is unpacked twice')
      }

      /* 4 */
      fs.mkdirSync(LIB_C, { recursive: true })
      fs.writeFileSync(path.join(LIB_C, 'library.json'), '{ "kind": "kakaslides-library", "templates": [ { "name": "cut off in the mid')
      process.env.KAKA_LIBRARY_DIR = LIB_C
      await reload()
      r = await run(STEP_DAMAGED)
      const kept = fs.readdirSync(LIB_C).filter((f) => /^library\.damaged-.*\.json$/.test(f))
      check(r.empty && kept.length === 1 && fs.readFileSync(path.join(LIB_C, kept[0]), 'utf8').includes('cut off in the mid'), `a damaged library file does not stop the app: it starts empty and keeps the file aside (${kept[0]})`)
      check(/could not be read/.test(r.inPanel) && /library\.damaged-/.test(r.inPanel) && /empty library/.test(r.inPanel), `and says so in plain words ("${r.inPanel.slice(0, 110)}…")`)
      const fileC = path.join(LIB_C, 'library.json')
      check(JSON.stringify(r.saved) === JSON.stringify(['After the damage']) && fs.existsSync(fileC) && readJson(fileC).templates[0].name === 'After the damage', 'saving works again afterwards')

      /* 5 */
      fs.mkdirSync(LIB_D, { recursive: true })
      const handEdited = JSON.stringify({ kind: 'kakaslides-library', version: 1, templates: [{ name: 'Good one', fps: 30, slides: [{ preset: 'black', durationFrames: 30, text: 'ok' }] }, { name: 'Typo', slides: {} }], looks: ['oops'], brand: { name: '@edited by hand' } })
      fs.writeFileSync(path.join(LIB_D, 'library.json'), handEdited)
      process.env.KAKA_LIBRARY_DIR = LIB_D
      await reload()
      r = await run(STEP_HAND_EDITED)
      const copies = fs.readdirSync(LIB_D).filter((f) => /^library\.before-cleanup-.*\.json$/.test(f))
      check(JSON.stringify(r.templates) === JSON.stringify(['Good one']) && r.looks === 0, `a hand-edited file loads the entries that are usable (${r.templates})`)
      check(/2 entries in your library file could not be used/.test(r.inPanel) && copies.length === 1 && fs.readFileSync(path.join(LIB_D, copies[0]), 'utf8') === handEdited, `the rest is left out, and the file as it was is kept (${copies[0]})`)
      check(readJson(path.join(LIB_D, 'library.json')).templates.length === 1 && readJson(path.join(LIB_D, 'library.json')).brand.name === '@edited by hand', 'the library file itself is tidy again')
    } catch (err) {
      check(false, `crashed: ${err && err.stack ? err.stack : err}`)
    }
    console.log(failed ? '\nBRAND E2E FAILED' : `\nBRAND E2E PASSED - files in ${OUT}`)
    app.exit(failed ? 1 : 0)
  })
})
