/*
 * End-to-end test for what surrounds a project: the start screen, recent projects, earlier
 * versions kept at each save, the shortcut list, the About box with its update check, and the
 * interface size.
 *
 *   electron scripts/e2e-startup.cjs     (after `npx electron-vite build`)
 */
process.env.KAKA_KEEP_START = '1' // this test wants the start screen (test-env turns it off otherwise)
const path = require('path')
const fs = require('fs')
const os = require('os')
const http = require('http')
const { app, dialog } = require('electron')
const { onConsole } = require('./lib/test-env.cjs')

const ROOT = path.join(__dirname, '..')
const OUT = path.join(os.tmpdir(), 'kakaslides-e2e-startup')
fs.rmSync(OUT, { recursive: true, force: true })
fs.mkdirSync(OUT, { recursive: true })
const PROJECT = path.join(OUT, 'My story.kaka.json')
const VERSION = app.getVersion() // what the app itself reports (the package's version in a real build)

// A local "update address" that says a much newer version exists
const feed = http.createServer((_req, res) => {
  res.setHeader('Content-Type', 'application/json')
  res.end(JSON.stringify({ version: '99.0.0', url: 'https://example.com/kakaslides/download', notes: 'A test release.' }))
})
process.env.KAKA_UPDATE_FEED = 'http://127.0.0.1:9/not-listening-yet'
feed.listen(0, '127.0.0.1', () => {
  process.env.KAKA_UPDATE_FEED = `http://127.0.0.1:${feed.address().port}/latest.json`
})
process.env.KAKA_LIBRARY_DIR = path.join(os.tmpdir(), 'kakaslides-e2e-no-library')
// A profile of its own: unsaved work left by another run would be offered at launch, and the start
// screen steps aside for that
app.setPath('userData', path.join(OUT, 'profile'))
// "Save as" goes to the test folder instead of asking
dialog.showSaveDialog = async () => ({ canceled: false, filePath: PROJECT })
require(path.join(ROOT, 'out/main/index.js'))

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let failed = false
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)
  if (!ok) failed = true
}

let started = false
app.on('browser-window-created', (_e, win) => {
  if (started) return
  started = true
  onConsole(win.webContents, (level, message) => {
    if (level >= 3) console.log('      [renderer error]', message.slice(0, 400))
  })
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(`(async () => { ${code} })()`, true)
    const shot = async (name) => fs.writeFileSync(path.join(OUT, name), (await win.webContents.capturePage()).toPNG())
    const settings = () => JSON.parse(fs.readFileSync(path.join(process.env.KAKA_SETTINGS_DIR, 'settings.json'), 'utf8'))
    const notice = () => js(`return document.querySelector('#root [role=status], #root [role=alert]')?.textContent ?? ''`)
    const click = (testid) => js(`document.querySelector('[data-testid=${testid}]').click(); await new Promise((r) => setTimeout(r, 350))`)
    const menu = async (testid) => {
      await js(`if (!document.querySelector('[data-testid=${testid}]')) document.querySelector('[data-testid=file-menu]').click(); await new Promise((r) => setTimeout(r, 200))`)
      await click(testid)
    }
    const save = () => js(`document.querySelector('[aria-label=Save]').click(); for (let i = 0; i < 40 && !/Saved/.test(document.querySelector('#root [role=status]')?.textContent ?? ''); i++) await new Promise((r) => setTimeout(r, 100))`)
    const setText = (t) => js(`const st = window.__kaka.useEditorStore.getState(); st.updateSlide(st.slides[0].id, { text: ${JSON.stringify(t)} }); await new Promise((r) => setTimeout(r, 150))`)
    const firstText = () => js(`return window.__kaka.useEditorStore.getState().slides[0].text`)
    try {
      win.setContentSize(1440, 900)
      await js(`window.confirm = () => true`)
      let s
      for (let i = 0; i < 50; i++) {
        s = await js(`return { start: !!document.querySelector('[data-testid=start-screen]'), inert: !!document.querySelector('#root > div')?.inert }`)
        if (s.start) break
        await sleep(100)
      }
      check(s.start && s.inert, 'the app opens on the start screen')
      await sleep(400)
      const first = await js(`const el = document.querySelector('[data-testid=start-screen]')
        return { text: el.innerText, templates: el.querySelectorAll('[data-testid=start-template]').length, recent: el.querySelectorAll('[data-testid=start-recent-item]').length }`)
      check(/New project/.test(first.text) && /Open a project/.test(first.text) && first.templates >= 3 && first.recent === 0 && /show up here/.test(first.text), `it offers a new project, opening one, ${first.templates} templates, and says where recent projects will be`)
      await shot('start.png')

      // Shortcut list and About, from the start screen
      await click('start-shortcuts')
      const keys = await js(`const d = document.querySelector('[data-testid=shortcuts-dialog]'); return { rows: d.querySelectorAll('dd').length, text: d.innerText }`)
      check(keys.rows >= 20 && /Play or pause/.test(keys.text) && /Split the slide/.test(keys.text) && /Ctrl\+S|⌘\+S/.test(keys.text), `the shortcut list is in the app (${keys.rows} rows)`)
      await shot('shortcuts.png')
      win.webContents.focus()
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
      win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' })
      await sleep(300)
      s = await js(`return { keys: !!document.querySelector('[data-testid=shortcuts-dialog]'), start: !!document.querySelector('[data-testid=start-screen]') }`)
      check(!s.keys && s.start, 'Escape closes the list and the start screen is back')
      await click('start-about')
      let about = await js(`return document.querySelector('[data-testid=about-dialog]').innerText`)
      check(about.includes('Version ' + VERSION), `About shows the version (${VERSION})`)
      await js(`document.querySelector('[data-testid=about-check]').click()
        for (let i = 0; i < 60 && !/is out|newest|Could not/.test(document.querySelector('[data-testid=about-update]').innerText); i++) await new Promise((r) => setTimeout(r, 100))`)
      about = await js(`return { text: document.querySelector('[data-testid=about-update]').innerText, get: !!document.querySelector('[data-testid=about-get]') }`)
      check(/Version 99\.0\.0 is out/.test(about.text) && /A test release/.test(about.text) && about.get, `"Check for a newer version" asks the update address: ${about.text.split('\n')[0]}`)
      await shot('about.png')
      await click('modal-close')

      // From a template
      await js(`document.querySelector('[data-testid=start-template]').click(); await new Promise((r) => setTimeout(r, 500))`)
      s = await js(`const st = window.__kaka.useEditorStore.getState(); return { start: !!document.querySelector('[data-testid=start-screen]'), slides: st.slides.length, inert: !!document.querySelector('#root > div').inert }`)
      check(!s.start && !s.inert && s.slides >= 1, `picking a template starts a project with its ${s.slides} slide${s.slides === 1 ? '' : 's'} and goes to the editor`)
      let n = ''
      for (let i = 0; i < 40 && !/99\.0\.0/.test(n); i++) {
        n = await notice()
        await sleep(100)
      }
      check(/Version 99\.0\.0 of Kakaslides Editor is out/.test(n) && /Open the download page/.test(n), `a newer version is announced once at launch: ${n.replace('✕', '').slice(0, 90)}`)
      check(settings().updateCheckedAt > 0, 'and the check is not repeated for a day')

      // Saving keeps the version before
      await setText('Version one')
      await save()
      check(fs.existsSync(PROJECT), 'the project is saved')
      await setText('Version two')
      await save()
      await setText('Version three')
      await save()
      const backups = path.join(process.env.KAKA_SETTINGS_DIR, 'backups')
      const dirs = fs.existsSync(backups) ? fs.readdirSync(backups) : []
      const kept = dirs.length ? fs.readdirSync(path.join(backups, dirs[0])) : []
      check(dirs.length === 1 && /^My story-[0-9a-f]{8}$/.test(dirs[0]) && kept.length === 1 && /^\d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d\.kaka\.json$/.test(kept[0]), `saving over a project puts the version before aside, named by when it was saved (${kept[0]}); saves minutes apart do not pile up`)
      process.env.KAKA_PICK_BACKUP = 'oldest'
      await menu('menu-backup')
      await sleep(600)
      n = await notice()
      const back = await firstText()
      const title = await js(`return document.querySelector('[data-testid=file-menu]').innerText`)
      check(back === 'Version one' && /This is the version saved \d{4}/.test(n) && /My story/.test(title), `"Open an earlier version" brings it back as the same project: "${back}" (${n.replace('✕', '').slice(0, 60)}…)`)
      check(JSON.parse(fs.readFileSync(PROJECT, 'utf8')).slides[0].text === 'Version three', 'the file on disk is untouched until you save')

      // Recent projects
      await menu('menu-start')
      await sleep(400)
      let rec = await js(`return [...document.querySelectorAll('[data-testid=start-recent-item]')].map((b) => b.innerText.split(String.fromCharCode(10)).join(' | '))`)
      check(rec.length === 1 && /My story/.test(rec[0]) && /just now|minute/.test(rec[0]), `the start screen lists the project: ${rec[0]}`)
      await js(`document.querySelector('[data-testid=start-recent-item]').click(); await new Promise((r) => setTimeout(r, 900))`)
      s = await js(`return { start: !!document.querySelector('[data-testid=start-screen]') }`)
      check(!s.start && (await firstText()) === 'Version three', 'clicking it opens the saved project')
      fs.renameSync(PROJECT, path.join(OUT, 'renamed.kaka.json'))
      await menu('menu-start')
      await sleep(400)
      rec = await js(`const b = document.querySelector('[data-testid=start-recent-item]'); return { text: b.innerText, disabled: b.disabled }`)
      check(/not found/.test(rec.text) && rec.disabled, 'a project whose file is gone is shown as not found, not as a dead link')
      await js(`document.querySelector('[aria-label^="Remove My story"]').click(); await new Promise((r) => setTimeout(r, 500))`)
      rec = await js(`return document.querySelectorAll('[data-testid=start-recent-item]').length`)
      check(rec === 0 && (settings().recent || []).length === 0, 'and can be taken off the list')
      await click('start-show')
      check(settings().showStart === false, '"Show this when the app starts" can be switched off')
      await click('start-close')

      // Interface size
      const w0 = await js(`return window.innerWidth`)
      await js(`document.querySelector('[data-testid=file-menu]').click(); await new Promise((r) => setTimeout(r, 200)); [...document.querySelectorAll('[data-testid=ui-scale] button')].find((b) => b.textContent === '130%').click(); await new Promise((r) => setTimeout(r, 500))`)
      const w1 = await js(`return window.innerWidth`)
      check(Math.abs(w1 - w0 / 1.3) < 4 && settings().uiScale === 1.3, `Interface size 130% makes everything larger (the window is ${w0} wide, now laid out as ${w1}) and is remembered`)
      await shot('large.png')
      await js(`if (!document.querySelector('[data-testid=ui-scale]')) document.querySelector('[data-testid=file-menu]').click(); await new Promise((r) => setTimeout(r, 200)); [...document.querySelectorAll('[data-testid=ui-scale] button')].find((b) => b.textContent === '100%').click(); await new Promise((r) => setTimeout(r, 300))`)
      check((await js(`return window.innerWidth`)) === w0 && settings().uiScale === undefined, 'and 100% puts it back')
    } catch (err) {
      check(false, `crashed: ${err && err.stack ? err.stack : err}`)
    }
    feed.close()
    console.log(failed ? '\nSTARTUP E2E FAILED' : `\nSTARTUP E2E PASSED - files in ${OUT}`)
    app.exit(failed ? 1 : 0)
  })
})
