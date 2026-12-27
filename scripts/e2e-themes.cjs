/*
 * End-to-end test for the interface themes (Dark, Light, Blue): the Theme row in the File menu
 * changes the colours at once, the choice is remembered in the settings file, a reload and the
 * next launch come up in it from the first frame, Dark is what it was before themes existed, and
 * the slide in the preview is the same picture in every theme.
 *
 *   electron scripts/e2e-themes.cjs     (after `npx electron-vite build`)
 *
 * The "next launch" is a second copy of this script, started by the first with the same settings
 * folder (KAKA_THEMES_LAUNCH names the theme it expects).
 */
const path = require('path')
const fs = require('fs')
const os = require('os')
const { execFileSync, spawnSync } = require('child_process')
const { app } = require('electron')
const { onConsole } = require('./lib/test-env.cjs')

const ROOT = path.join(__dirname, '..')
const SECOND = process.env.KAKA_THEMES_LAUNCH || ''
const OUT = path.join(os.tmpdir(), SECOND ? 'kakaslides-e2e-themes-2' : 'kakaslides-e2e-themes')
fs.rmSync(OUT, { recursive: true, force: true })
fs.mkdirSync(OUT, { recursive: true })
process.env.KAKA_LIBRARY_DIR = path.join(os.tmpdir(), 'kakaslides-e2e-no-library')
// A profile of its own, so nothing left by another run (unsaved work, panel sizes) is on screen
app.setPath('userData', path.join(OUT, 'profile'))

// Stage colour of each theme (--bg-0), as the page reports it and as the window reports it
const STAGE = { dark: ['rgb(22, 22, 22)', '#161616'], light: ['rgb(218, 218, 218)', '#DADADA'], blue: ['rgb(11, 19, 51)', '#0B1333'] }
// Dark, exactly as released in 2.13.5: the variables of main.css and the colours that were written out in components
const DARK = {
  '--bg-0': '#161616', '--bg-1': '#1e1e1e', '--bg-2': '#262626', '--bg-3': '#2f2f2f', '--bg-4': '#3a3a3a',
  '--line': '#292929', '--line-2': '#383838', '--text': '#e8e8e8', '--text-2': '#a3a3a3', '--text-3': '#7c7c7c',
  '--accent': '#e8e8e8', '--accent-weak': 'rgba(255, 255, 255, 0.09)', '--now': '#e5322b',
  '--danger': '#ef7a72', '--warn': '#d8b26a', '--tint': '255, 255, 255', '--scrim': 'rgba(8, 8, 8, 0.72)',
  '--clip-music': '#232323', '--clip-layer': '#2c2c2c', '--wave-voice': 'rgba(225, 225, 225, 0.62)', '--wave-music': 'rgba(190, 190, 190, 0.36)'
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
/** The window's own background is this theme's stage colour (some systems report the opacity in front: #FFRRGGBB) */
const windowIs = (win, theme) => win.getBackgroundColor().toUpperCase().endsWith(STAGE[theme][1].slice(1))
let failed = false
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)
  if (!ok) failed = true
}
const settingsPath = () => path.join(process.env.KAKA_SETTINGS_DIR, 'settings.json')
const settings = () => {
  try {
    return JSON.parse(fs.readFileSync(settingsPath(), 'utf8'))
  } catch {
    return {}
  }
}

if (!SECOND) {
  // A click track for the music lane, whose waveform is painted on a canvas in the theme's colours
  execFileSync(require('ffmpeg-static'), ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'aevalsrc=0.8*sin(2*PI*440*t)*lt(mod(t\\,0.5)\\,0.2):d=8:s=48000', path.join(OUT, 'song.wav')])
}
require(path.join(ROOT, 'out/main/index.js'))

app.on('browser-window-created', (_e, win) => {
  onConsole(win.webContents, (level, message) => {
    if (level >= 3) console.log('      [renderer error]', message.slice(0, 400))
  })
  const js = (code) => win.webContents.executeJavaScript(`(async () => { ${code} })()`, true)
  const look = () =>
    js(`const cs = getComputedStyle(document.documentElement)
        const primary = document.querySelector('.btn-primary')
        return { theme: document.documentElement.dataset.theme ?? null, stage: getComputedStyle(document.body).backgroundColor, scheme: cs.colorScheme,
          primary: primary ? [getComputedStyle(primary).backgroundColor, getComputedStyle(primary).color] : null,
          vars: Object.fromEntries(${JSON.stringify(Object.keys(DARK))}.map((k) => [k, cs.getPropertyValue(k).trim()])) }`)
  const finish = () => {
    console.log(failed ? '\nSOME CHECKS FAILED' : '\nALL CHECKS PASSED')
    app.exit(failed ? 1 : 0)
  }

  if (SECOND) return secondLaunch(win, js, look, finish)

  win.webContents.once('did-finish-load', async () => {
    const mu = 'media://local?path=' + encodeURIComponent(path.join(OUT, 'song.wav').replace(/\\/g, '/'))
    const openMenu = () => js(`if (!document.querySelector('[data-testid=ui-theme]')) document.querySelector('[data-testid=file-menu]').click(); await new Promise((r) => setTimeout(r, 300))`)
    const pick = async (label) => {
      await openMenu()
      await js(`[...document.querySelectorAll('[data-testid=ui-theme] button')].find((b) => b.textContent.trim() === ${JSON.stringify(label)}).click(); await new Promise((r) => setTimeout(r, 500))`)
    }
    const row = () => js(`return [...document.querySelectorAll('[data-testid=ui-theme] button')].map((b) => [b.textContent.trim(), b.classList.contains('is-on'), b.getAttribute('aria-pressed')])`)
    // The most common opaque-ish colour of the music clip's waveform canvas
    const wave = () =>
      js(`const c = document.querySelector('[data-music-clip] canvas'); if (!c) return null
          const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, seen = {}
          for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 40) { const k = d[i] + ',' + d[i + 1] + ',' + d[i + 2]; seen[k] = (seen[k] || 0) + 1 }
          const top = Object.entries(seen).sort((a, b) => b[1] - a[1])[0]
          return top ? top[0].split(',').map(Number) : null`)
    const preview = () => js(`return document.querySelector('[data-testid=preview-canvas]').toDataURL('image/png')`)
    const remembered = async (want) => {
      for (let i = 0; i < 40 && settings().theme !== want; i++) await sleep(100)
      return settings().theme
    }
    try {
      win.setContentSize(1440, 900)
      await sleep(900)

      // ---- Dark, as it always was ----
      let v = await look()
      check(v.theme === 'dark' && v.stage === STAGE.dark[0], `with no theme chosen the app is dark (${v.theme}, stage ${v.stage})`)
      const off = Object.keys(DARK).filter((k) => v.vars[k] !== DARK[k])
      check(off.length === 0, `every dark colour is the one released in 2.13.5${off.length ? ': ' + off.map((k) => `${k} is ${v.vars[k]}`).join(', ') : ''}`)
      check(v.primary && v.primary[0] === 'rgb(232, 232, 232)' && v.primary[1] === 'rgb(22, 22, 22)', `the Export button is light with dark text (${v.primary})`)
      check(windowIs(win, 'dark'), `the window behind the page is the dark stage colour (${win.getBackgroundColor()})`)

      await js(`
        const { useEditorStore, setMusicFileSec } = window.__kaka
        const st = useEditorStore.getState()
        useEditorStore.setState({ fps: 30 })
        st.setSlides([{ id: 's', preset: 'red', durationFrames: 240, text: 'Theme test' }], { resetHistory: true })
        setMusicFileSec(${JSON.stringify(mu)}, 8)
        st.setMusicClips([{ id: 'm', src: ${JSON.stringify(mu)}, start: 0, offsetSec: 0, duration: 240, volume: 1, fadeIn: 0, fadeOut: 0 }], { resetHistory: true })
        st.setCurrentFrame(20)`)
      let w = null
      for (let i = 0; i < 80 && !(w = await wave()); i++) await sleep(150)
      check(w && w.every((c) => Math.abs(c - 190) <= 3), `the music waveform is drawn in the dark theme's grey (${w})`)
      await sleep(600)
      const pictureDark = await preview()

      await openMenu()
      let r = await row()
      check(JSON.stringify(r.map((b) => b[0])) === '["Dark","Light","Blue"]' && r[0][1] && r[0][2] === 'true' && !r[1][1] && !r[2][1], `File menu: Theme offers Dark, Light and Blue, with Dark switched on (${JSON.stringify(r)})`)

      // ---- Light ----
      await pick('Light')
      v = await look()
      check(v.theme === 'light' && v.stage === STAGE.light[0] && v.scheme === 'light', `Light changes the colours at once (${v.theme}, stage ${v.stage}, system controls ${v.scheme})`)
      check(v.primary && v.primary[0] === 'rgb(26, 26, 26)' && v.primary[1] === 'rgb(255, 255, 255)', `the Export button is dark with white text (${v.primary})`)
      check((await remembered('light')) === 'light', `the settings file remembers it (theme: ${settings().theme})`)
      check(windowIs(win, 'light'), `the window behind the page follows (${win.getBackgroundColor()})`)
      r = await row()
      check(r[1] && r[1][1] && !r[0][1], 'the menu shows Light switched on')
      w = await wave()
      check(w && w.every((c) => Math.abs(c - 40) <= 3), `the waveform was redrawn in the light theme's colour (${w})`)
      const pictureLight = await preview()
      check(pictureLight === pictureDark, 'the slide in the preview is the same picture as in Dark, pixel for pixel')

      // ---- Blue ----
      await pick('Blue')
      v = await look()
      check(v.theme === 'blue' && v.stage === STAGE.blue[0], `Blue changes the colours at once (${v.theme}, stage ${v.stage})`)
      check((await remembered('blue')) === 'blue', `the settings file remembers it (theme: ${settings().theme})`)
      check(windowIs(win, 'blue'), `the window behind the page follows (${win.getBackgroundColor()})`)
      w = await wave()
      check(w && w[2] > w[0] + 10 && w[2] > 200, `the waveform was redrawn in the blue theme's colour (${w})`)
      check((await preview()) === pictureDark, 'the slide in the preview is still the same picture')
      const now = await js(`const cs = getComputedStyle(document.documentElement); return [cs.getPropertyValue('--now').trim(), cs.getPropertyValue('--bg-0').trim()]`)
      check(now[0] === '#ff5a4e', `the playhead keeps its red, a brighter one against the blue (${now[0]} on ${now[1]})`)

      // ---- A reload comes back in the same theme, before the page has drawn anything ----
      const early = new Promise((resolve) => win.webContents.once('dom-ready', () => js(`return [document.documentElement.dataset.theme ?? null, getComputedStyle(document.body).backgroundColor]`).then(resolve, () => resolve(null))))
      const loaded = new Promise((resolve) => win.webContents.once('did-finish-load', resolve))
      win.webContents.reload()
      const e = await early
      await loaded
      check(e && e[0] === 'blue' && e[1] === STAGE.blue[0], `after a reload the page is blue as soon as it exists (${e})`)
      await sleep(900)
      v = await look()
      check(v.theme === 'blue', 'and it stays blue once the editor is up')

      // ---- Back to Dark: nothing is left behind ----
      await pick('Dark')
      v = await look()
      const off2 = Object.keys(DARK).filter((k) => v.vars[k] !== DARK[k])
      check(v.theme === 'dark' && v.stage === STAGE.dark[0] && off2.length === 0, `Dark again: every colour is back (${off2.join(', ') || 'all the same'})`)
      for (let i = 0; i < 40 && 'theme' in settings(); i++) await sleep(100)
      check(!('theme' in settings()), 'and the settings file no longer names a theme (Dark is the default)')

      // ---- The next launch ----
      await pick('Blue')
      await remembered('blue')
      await sleep(300)
      const launch = (expect) => {
        const run = spawnSync(process.execPath, process.argv.slice(1), { env: { ...process.env, KAKA_THEMES_LAUNCH: expect }, encoding: 'utf8', timeout: 90000, killSignal: 'SIGKILL' })
        const lines = (run.stdout || '').split(/\r?\n/).filter((l) => /^(PASS|FAIL|NOTE)  /.test(l))
        for (const l of lines) console.log(l.replace(/^(PASS|FAIL|NOTE)  /, '$1  next launch: '))
        // Passed: it finished by itself, it checked something, and nothing it checked was wrong
        return { status: run.status, ok: run.status === 0 && lines.filter((l) => l.startsWith('PASS')).length >= 3 && !lines.some((l) => l.startsWith('FAIL')) }
      }
      const second = launch('blue')
      check(second.ok, `the next launch came up in Blue (exit code ${second.status})`)
      // A settings file with a theme this version does not know is treated as Dark
      fs.writeFileSync(settingsPath(), JSON.stringify({ showStart: false, theme: 'sepia' }))
      const third = launch('dark')
      check(third.ok, `a settings file naming an unknown theme starts in Dark (exit code ${third.status})`)
    } catch (err) {
      check(false, `the test ran to the end (${err && err.message})`)
    }
    finish()
  })
})

/** A fresh start of the app with a settings file that already names a theme */
function secondLaunch(win, js, look, finish) {
  const want = SECOND
  win.webContents.once('dom-ready', async () => {
    const e = await js(`return [document.documentElement.dataset.theme ?? null, getComputedStyle(document.body).backgroundColor]`).catch(() => null)
    check(e && e[0] === want && e[1] === STAGE[want][0], `the page is ${want} as soon as it exists (${e})`)
    // Nothing has asked the window to change colour yet: this is the colour it was created with
    check(windowIs(win, want), `the window was created in the ${want} stage colour (${win.getBackgroundColor()})`)
  })
  // The first frame the window shows
  win.once('ready-to-show', async () => {
    try {
      const img = await win.webContents.capturePage()
      const { width, height } = img.getSize()
      if (img.isEmpty() || width < 20 || height < 20) return console.log('NOTE  the first frame could not be captured on this machine')
      const px = img.toBitmap() // BGRA
      const at = (x, y) => {
        const i = (y * width + x) * 4
        return [px[i + 2], px[i + 1], px[i]]
      }
      const corners = [at(6, 6), at(width - 7, 6), at(6, height - 7), at(width - 7, height - 7)]
      // Which theme's stage colour each corner is, if any (a machine that cannot capture a hidden window gives black or nothing)
      const rgb = (theme) => [1, 3, 5].map((i) => parseInt(STAGE[theme][1].slice(i, i + 2), 16))
      const themeOfPixel = (p) => Object.keys(STAGE).find((t) => rgb(t).every((c, i) => Math.abs(c - p[i]) <= 10)) ?? null
      const seen = corners.map(themeOfPixel)
      const shown = corners.map((c) => c.join(',')).join(' | ')
      if (seen.every((t) => t === want)) check(true, `the first frame shown is already ${want} (corner colours ${shown})`)
      else if (seen.some((t) => t && t !== want)) check(false, `the first frame shown is already ${want} (corner colours ${shown}: that is ${seen.find((t) => t && t !== want)})`)
      else console.log(`NOTE  the first frame was not captured as drawn on this machine (corner colours ${shown})`)
    } catch {
      console.log('NOTE  the first frame could not be captured on this machine')
    }
  })
  win.webContents.once('did-finish-load', async () => {
    try {
      await sleep(1200)
      const v = await look()
      check(v.theme === want && v.stage === STAGE[want][0], `the editor is up in ${want} (${v.theme}, stage ${v.stage})`)
    } catch (err) {
      check(false, `the second launch ran to the end (${err && err.message})`)
    }
    finish()
  })
}
