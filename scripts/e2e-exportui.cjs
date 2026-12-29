/*
 * End-to-end test for the Export page and the export dialog:
 *   - the Export button opens a full-window page with the settings and a picture of the frame
 *   - while the page is open, and while an export runs, the editor behind takes no real key
 *     presses or mouse clicks (checked with real input events, not DOM calls)
 *   - the dialog shows progress, asks before stopping, and stays up with the result until closed
 *   - a cancelled export and a failed export end the right way
 *
 *   electron scripts/e2e-exportui.cjs     (after `npx electron-vite build`)
 * Screenshots go next to the exported file (page.png, running.png, done.png, failed.png).
 */
const path = require('path')
const fs = require('fs')
const os = require('os')
const { execFileSync, spawnSync } = require('child_process')
const { app } = require('electron')
const { onConsole } = require('./lib/test-env.cjs')

const ROOT = path.join(__dirname, '..')
const OUT = path.join(os.tmpdir(), 'kakaslides-e2e-exportui')
fs.mkdirSync(OUT, { recursive: true })
const MP4 = path.join(OUT, 'exportui.mp4')
try {
  fs.unlinkSync(MP4)
} catch {
  /* first run */
}
const ffmpeg = require('ffmpeg-static')
// A "voice" at 220 Hz and "music" at 880 Hz, so each can be found in the exported sound
for (const [name, hz] of [['voice', 220], ['music', 880]])
  execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=${hz}:duration=6`, '-ar', '48000', path.join(OUT, `${name}.wav`)])
/** Loudness (dB) of the exported sound around one pitch */
const band = (hz) => {
  const f = `bandpass=f=${hz}:width_type=h:w=40`
  const err = spawnSync(ffmpeg, ['-hide_banner', '-i', MP4, '-vn', '-af', `${f},${f},${f},volumedetect`, '-f', 'null', '-'], { encoding: 'utf8' }).stderr
  return Number((/mean_volume:\s*(-?[\d.]+)/.exec(err) || [])[1])
}
process.env.KAKA_EXPORT_PATH = MP4
process.env.KAKA_LIBRARY_DIR = path.join(os.tmpdir(), 'kakaslides-e2e-no-library') // never the real templates, looks and brand kit
require(path.join(ROOT, 'out/main/index.js'))

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let failed = false
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)
  if (!ok) failed = true
}

app.on('browser-window-created', (_e, win) => {
  onConsole(win.webContents, (level, message) => {
    if (level >= 3) console.log('      [renderer error]', message.slice(0, 600))
  })
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(`(async () => { ${code} })()`, true)
    const shot = async (name) => fs.writeFileSync(path.join(OUT, name), (await win.webContents.capturePage()).toPNG())
    // Real input, as a person's keyboard and mouse send it
    const key = async (keyCode) => {
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode })
      win.webContents.sendInputEvent({ type: 'keyUp', keyCode })
      await sleep(250)
    }
    const click = async (x, y) => {
      win.webContents.sendInputEvent({ type: 'mouseMove', x, y })
      win.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 })
      win.webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 })
      await sleep(250)
    }
    const state = () =>
      js(`const st = window.__kaka.useEditorStore.getState()
        const d = document.querySelector('[data-testid=render-dialog]')
        const rail = document.querySelector('[data-rail=music]')
        return {
          playing: st.isPlaying, slides: st.slides.length,
          page: !!document.querySelector('[data-testid=export-page]'),
          dialog: d ? d.dataset.state : null,
          inert: !!document.querySelector('#root > div')?.inert,
          railOn: rail ? rail.classList.contains('is-on') : null,
          text: d ? d.innerText : ''
        }`)
    const waitFor = async (fn, ms = 60000) => {
      const t0 = Date.now()
      for (;;) {
        const s = await state()
        if (fn(s)) return s
        if (Date.now() - t0 > ms) return s
        await sleep(100)
      }
    }
    try {
      win.setContentSize(1440, 900)
      win.focus()
      win.webContents.focus()
      await sleep(800)
      const rail = await js(`
        const { useEditorStore } = window.__kaka
        useEditorStore.setState({ fps: 30, aspect: '16:9' })
        useEditorStore.getState().setSlides([
          { id: 'a', preset: 'black', durationFrames: 300, text: 'Export page', font: 'mincho', animation: 'rise' },
          { id: 'b', preset: 'red', durationFrames: 300, text: '嘘' },
          { id: 'c', preset: 'white', durationFrames: 300, text: 'Locked while it renders', font: 'impact' }
        ], { resetHistory: true })
        // Something that moves on every frame, so the export takes long enough to look at
        useEditorStore.setState({ layers: [{ id: 'm1', kind: 'motion', start: 0, duration: 900, x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, fx: 'embers', color: '#FF7A2F', color2: '#FFD27A', size: 0.4, amount: 0.5, speed: 1, seed: 7, fadeIn: 4, fadeOut: 8 }] })
        useEditorStore.getState().setCurrentFrame(60)
        await new Promise((r) => setTimeout(r, 400))
        const r = document.querySelector('[data-rail=music]').getBoundingClientRect()
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }`)
      let s = await state()
      check(!s.page && !s.dialog && !s.inert, 'at start: no Export page, no dialog, the editor is usable')

      // ---- the Export page ----
      await js(`document.querySelector('[data-testid=export-menu]').click()`)
      s = await waitFor((x) => x.page, 4000)
      check(s.page && s.inert, 'the Export button opens the Export page and locks the editor behind it')
      await js(`
        const sel = [...document.querySelectorAll('[data-testid=export-page] select')].find((x) => [...x.options].some((o) => o.textContent.startsWith('720p')))
        sel.value = '720'
        sel.dispatchEvent(new Event('change', { bubbles: true }))`)
      await sleep(900)
      const page = await js(`
        const pg = document.querySelector('[data-testid=export-page]')
        const cv = pg.querySelector('canvas')
        const px = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data
        let lit = 0
        for (let i = 0; i < px.length; i += 4 * 97) if (px[i] + px[i + 1] + px[i + 2] > 300) lit++
        return {
          summary: pg.querySelector('[data-testid=export-summary]').innerText.split(String.fromCharCode(10)).join(' | '),
          lit,
          groups: [...pg.querySelectorAll('h2')].map((h) => h.textContent.trim()).join(', '),
          go: pg.querySelector('[data-testid=export-go]').textContent.trim(),
          covers: document.elementFromPoint(${rail.x}, ${rail.y})?.closest('[data-testid=export-page]') !== null
        }`)
      check(/Whole timeline/.test(page.summary) && /30 s/.test(page.summary) && /1280×720/.test(page.summary) && /30 fps/.test(page.summary), `summary of what will be written: ${page.summary}`)
      check(page.lit > 20, `the page shows the frame under the playhead (${page.lit} lit samples: the white title on black)`)
      check(/Video file/.test(page.groups) && /Pictures/.test(page.groups) && /^Choose file & export MP4/.test(page.go), `settings are grouped (${page.groups}); main button: "${page.go}"`)
      check(page.covers, 'the page covers the editor')
      await shot('page.png')
      await key('Space')
      await key('Delete')
      s = await state()
      check(s.page && !s.playing && s.slides === 3, `with the page open, Space does not play the timeline and Delete does not remove a slide (page ${s.page}, playing ${s.playing}, slides ${s.slides})`)
      await key('Escape')
      s = await waitFor((x) => !x.page, 3000)
      check(!s.page && !s.inert, 'Escape goes back to the editor')

      // ---- exporting ----
      await js(`
        document.querySelector('[data-testid=export-menu]').click()
        await new Promise((r) => setTimeout(r, 400))
        document.querySelector('[data-testid=export-go]').click()`)
      s = await waitFor((x) => x.dialog === 'running' && /%/.test(x.text), 30000)
      check(s.dialog === 'running' && !s.page && s.inert, 'starting an export puts the export dialog in front and locks the editor')
      check(/Exporting MP4/.test(s.text) && /Elapsed \d+:\d\d/.test(s.text) && /locked/.test(s.text), `the dialog says what is happening: ${s.text.split('\n').filter(Boolean).slice(0, 4).join(' | ')}`)
      await shot('running.png')
      const railBefore = s.railOn
      await key('Space')
      await key('Delete')
      await click(rail.x, rail.y)
      s = await state()
      check(s.dialog === 'running', 'the export is still running after the key presses and the click')
      check(!s.playing && s.slides === 3 && s.railOn === railBefore, `while exporting: Space, Delete and a click on the tool rail do nothing (playing ${s.playing}, slides ${s.slides}, rail ${railBefore} -> ${s.railOn})`)
      await key('Escape')
      s = await state()
      check(s.dialog === 'running', 'Escape does not stop an export')
      await js(`document.querySelector('[data-testid=render-cancel]').click()`)
      await sleep(200)
      const ask = await js(`return { ask: /Stop this export\\?/.test(document.querySelector('[data-testid=render-dialog]').innerText), keep: !!document.querySelector('[data-testid=render-keep]') }`)
      check(ask.ask && ask.keep, '"Cancel export" asks first')
      await js(`document.querySelector('[data-testid=render-keep]').click()`)
      s = await waitFor((x) => x.dialog !== 'running', 120000)
      check(s.dialog === 'done' && /Export finished/.test(s.text) && /Exported to /.test(s.text) && /Took \d+:\d\d/.test(s.text), `"Keep exporting" let it finish: ${s.text.split('\n').filter(Boolean).slice(0, 3).join(' | ')}`)
      check(fs.existsSync(MP4) && fs.statSync(MP4).size > 20000, 'the MP4 was written')
      const leftovers = () => fs.readdirSync(OUT).filter((n) => n.startsWith('.kakaslides-exporting-'))
      check(leftovers().length === 0, 'the work folder next to the file is gone once the export is done')
      const done = await js(`return { status: document.querySelector('[data-testid=render-dialog] [role=status]')?.textContent ?? '', show: !!document.querySelector('[data-testid=render-show]'), focus: document.activeElement?.dataset?.testid ?? '' }`)
      check(/Exported to /.test(done.status) && done.show && done.focus === 'render-close', 'the result stays up with "Show in folder" and "Done" (Done has the focus)')
      await shot('done.png')
      await key('Delete')
      await click(rail.x, rail.y)
      s = await state()
      check(s.dialog === 'done' && s.inert && s.slides === 3 && s.railOn === railBefore, 'the editor stays locked until the result is closed')
      await js(`document.querySelector('[data-testid=render-close]').click()`)
      s = await waitFor((x) => !x.dialog, 3000)
      check(!s.dialog && !s.inert, '"Done" closes the dialog and unlocks the editor')
      await click(rail.x, rail.y)
      s = await state()
      check(s.railOn !== railBefore, 'the same click now works (so the earlier clicks were really blocked)')
      await click(rail.x, rail.y)

      // ---- cancelling ----
      await js(`
        document.querySelector('[data-testid=export-menu]').click()
        await new Promise((r) => setTimeout(r, 400))
        document.querySelector('[data-testid=export-go]').click()`)
      s = await waitFor((x) => x.dialog === 'running' && /%/.test(x.text), 30000)
      await js(`
        document.querySelector('[data-testid=render-cancel]').click()
        await new Promise((r) => setTimeout(r, 200))
        document.querySelector('[data-testid=render-stop]').click()`)
      s = await waitFor((x) => !x.dialog, 20000)
      const note = await js(`return document.querySelector('#root [role=status]')?.textContent ?? ''`)
      check(leftovers().length === 0, 'a stopped export leaves no work folder behind')
      check(!s.dialog && !s.inert && /Export cancelled/.test(note), `"Stop export" ends it and unlocks the editor (${note.replace('✕', '').trim()})`)

      // ---- presets, the picture's shape, a cut of selected slides, estimates ----
      const settingsFile = path.join(process.env.KAKA_SETTINGS_DIR, 'settings.json')
      const saved = () => JSON.parse(fs.readFileSync(settingsFile, 'utf8'))
      const pick = (testid, value) => js(`
        const el = document.querySelector('[data-testid=${testid}]')
        el.value = ${JSON.stringify(value)}
        el.dispatchEvent(new Event('change', { bubbles: true }))
        await new Promise((r) => setTimeout(r, 250))`)
      const pageInfo = () => js(`
        const pg = document.querySelector('[data-testid=export-page]')
        const cv = pg.querySelector('canvas')
        return { preset: pg.querySelector('[data-testid=export-preset]').value, shape: pg.querySelector('[data-testid=export-shape]').value,
          summary: pg.querySelector('[data-testid=export-summary]').innerText.split(String.fromCharCode(10)).join(' | '),
          canvas: [cv.width, cv.height], rangeText: [...pg.querySelectorAll('option')].find((o) => o.value === 'selected').textContent,
          savePreset: !!pg.querySelector('[data-testid=preset-save]'), long: !!pg.querySelector('[data-testid=shorts-long]') }`)
      await js(`
        window.__kaka.useEditorStore.setState({ selectedSlideId: 'b', selectedIds: ['b', 'c'] })
        document.querySelector('[data-testid=export-menu]').click()
        await new Promise((r) => setTimeout(r, 500))`)
      let pi = await pageInfo()
      check(pi.preset === '' && pi.savePreset && /Up to about \d/.test(pi.summary) && /to export/.test(pi.summary), `720p is no preset ("Custom"), and the page estimates size and time: ${pi.summary.split(' | ').slice(5).join(' | ')}`)
      await pick('export-preset', 'youtube-1080')
      pi = await pageInfo()
      check(pi.preset === 'youtube-1080' && /1920×1080/.test(pi.summary) && !pi.savePreset, 'picking "YouTube 1080p" sets the size')
      await pick('export-preset', 'shorts')
      pi = await pageInfo()
      check(pi.shape === '9:16' && /1080×1920/.test(pi.summary) && pi.canvas[0] < pi.canvas[1], `"Shorts" makes it vertical, and the picture on the page is drawn tall (${pi.canvas.join('×')}): ${pi.summary.split(' | ').slice(0, 4).join(' | ')}`)
      await shot('vertical.png')
      check(/Selected slides \(2 to 3\)/.test(pi.rangeText), `the range offers the slides selected on the timeline: "${pi.rangeText}"`)
      await js(`
        const pg = document.querySelector('[data-testid=export-page]')
        const set = (sel, v) => { sel.value = v; sel.dispatchEvent(new Event('change', { bubbles: true })) }
        set([...pg.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.textContent.startsWith('360p'))), '360')
        set([...pg.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === 'selected')), 'selected')
        await new Promise((r) => setTimeout(r, 300))`)
      pi = await pageInfo()
      check(/Slides 2 to 3/.test(pi.summary) && /20 s/.test(pi.summary) && /360×640/.test(pi.summary), `what will be written: ${pi.summary.split(' | ').slice(0, 5).join(' | ')}`)
      // Save these settings as a preset of your own
      await js(`
        document.querySelector('[data-testid=preset-save]').click()
        await new Promise((r) => setTimeout(r, 200))
        const input = document.querySelector('[data-testid=preset-name]')
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Tall cut')
        input.dispatchEvent(new Event('input', { bubbles: true }))
        await new Promise((r) => setTimeout(r, 100))
        document.querySelector('[data-testid=preset-save-ok]').click()
        await new Promise((r) => setTimeout(r, 500))`)
      pi = await pageInfo()
      const own = (saved().exportPresets || [])[0] || {}
      check(pi.preset === own.id && own.name === 'Tall cut' && own.shape === '9:16' && own.shortSide === 360, `your own preset is saved on this computer and selected ("${own.name}")`)
      check(saved().exportSettings && saved().exportSettings.shortSide === 360, 'the last settings are remembered for the next launch')
      await js(`document.querySelector('[data-testid=export-go]').click()`)
      s = await waitFor((x) => x.dialog === 'done' || x.dialog === 'failed', 90000)
      await js(`document.querySelector('[data-testid=render-close]')?.click(); await new Promise((r) => setTimeout(r, 200))`)
      const probe = spawnSync(ffmpeg, ['-hide_banner', '-i', MP4, '-f', 'null', '-'], { encoding: 'utf8' }).stderr
      const nFrames = Number(([...probe.matchAll(/frame=\s*(\d+)/g)].pop() || [])[1])
      check(s.dialog === 'done' && /360x640/.test(probe) && nFrames === 600, `the vertical cut is 360×640 and exactly slides 2 and 3 (${nFrames} frames)`)
      check(saved().exportSpeed && saved().exportSpeed['mp4:auto'] > 1000, 'the export speed is noted for the next time estimate')
      const project = await js(`return window.__kaka.useEditorStore.getState().aspect`)
      check(project === '16:9', 'the project itself is still 16:9')
      await js(`
        document.querySelector('[data-testid=export-menu]').click()
        await new Promise((r) => setTimeout(r, 400))
        document.querySelector('[data-testid=preset-delete]').click()
        await new Promise((r) => setTimeout(r, 400))`)
      check((saved().exportPresets || []).length === 0, 'a preset of your own can be removed')
      await pick('export-preset', 'youtube-1080')
      await pick('export-shape', 'project')
      await js(`
        const pg = document.querySelector('[data-testid=export-page]')
        const set = (sel, v) => { sel.value = v; sel.dispatchEvent(new Event('change', { bubbles: true })) }
        set([...pg.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.textContent.startsWith('720p'))), '720')
        set([...pg.querySelectorAll('select')].find((x) => [...x.options].some((o) => o.value === 'selected')), 'all')
        await new Promise((r) => setTimeout(r, 200))
        document.querySelector('[data-testid=export-back]').click()`)

      // ---- which sounds go into the file ----
      const mu = (f) => 'media://local?path=' + encodeURIComponent(path.join(OUT, f).replace(/\\/g, '/'))
      await js(`
        const { useEditorStore, setMusicFileSec } = window.__kaka
        const st = useEditorStore.getState()
        useEditorStore.setState({ layers: [], sfxEnabled: true, bgmVolume: 1, bgmFadeOut: false, duckMusic: false })
        st.setSlides([{ id: 's', preset: 'black', durationFrames: 150, text: 'Sound', sfx: 'none' }], { resetHistory: true })
        setMusicFileSec(${JSON.stringify(mu('music.wav'))}, 6)
        st.setMusicClips([{ id: 'm', src: ${JSON.stringify(mu('music.wav'))}, start: 0, offsetSec: 0, duration: 150, volume: 1, fadeIn: 0, fadeOut: 0 }], { resetHistory: true })
        st.setVoiceSrc(${JSON.stringify(mu('voice.wav'))})
        await new Promise((r) => setTimeout(r, 500))
        document.querySelector('[data-testid=export-menu]').click()
        await new Promise((r) => setTimeout(r, 500))`)
      const exportOnce = async () => {
        await js(`document.querySelector('[data-testid=export-go]').click()`)
        const r = await waitFor((x) => x.dialog === 'done' || x.dialog === 'failed', 60000)
        await js(`document.querySelector('[data-testid=render-close]')?.click(); await new Promise((r) => setTimeout(r, 200))`)
        return r
      }
      const boxes = () =>
        js(`const b = (k) => document.querySelector('[data-testid=export-sound-' + k + ']')
          return { voice: [b('voice').checked, b('voice').disabled], music: [b('music').checked, b('music').disabled], sfx: [b('sfx').checked, b('sfx').disabled],
            summary: document.querySelector('[data-testid=export-summary]').innerText.split(String.fromCharCode(10)).join(' | '),
            hint: document.querySelector('[data-testid=export-sound] .hint').textContent }`)
      let b = await boxes()
      check(b.voice[0] && !b.voice[1] && b.music[0] && !b.music[1] && !b.sfx[0] && b.sfx[1], 'Sound in the file: voiceover and music are ticked; sound effects cannot be (no slide has one)')
      s = await exportOnce()
      const both = { voice: band(220), music: band(880) }
      check(s.dialog === 'done' && both.voice > -30 && both.music > -30, `with everything ticked the file has the voice (${both.voice} dB) and the music (${both.music} dB)`)
      await js(`
        document.querySelector('[data-testid=export-menu]').click()
        await new Promise((r) => setTimeout(r, 500))
        document.querySelector('[data-testid=export-sound-music]').click()
        await new Promise((r) => setTimeout(r, 200))`)
      b = await boxes()
      check(!b.music[0] && /No music/.test(b.summary) && /no music/.test(b.hint), `unticking Music is shown before exporting: ${b.summary.split(' | ').slice(0, 6).join(' | ')}`)
      s = await exportOnce()
      const quiet = { voice: band(220), music: band(880) }
      check(s.dialog === 'done' && quiet.voice > -30 && quiet.music < -55, `the file keeps the voice (${quiet.voice} dB) and has no music (${quiet.music} dB)`)
      const kept = await js(`return window.__kaka.useEditorStore.getState().musicClips.length`)
      check(kept === 1, 'the project still has its music')
      await js(`
        document.querySelector('[data-testid=export-menu]').click()
        await new Promise((r) => setTimeout(r, 500))
        document.querySelector('[data-testid=export-sound-voice]').click()
        document.querySelector('[data-testid=export-sound-music]').click()
        await new Promise((r) => setTimeout(r, 200))`)
      b = await boxes()
      s = await exportOnce()
      const musicOnly = { voice: band(220), music: band(880) }
      check(/No voice/.test(b.summary) && musicOnly.voice < -55 && musicOnly.music > -30, `voice unticked, music back: music only (voice ${musicOnly.voice} dB, music ${musicOnly.music} dB)`)

      // ---- a lane switched off on the timeline is left out of the file, whatever is ticked ----
      await js(`
        window.__kaka.useEditorStore.getState().toggleLaneMute('music')
        document.querySelector('[data-testid=export-menu]').click()
        await new Promise((r) => setTimeout(r, 500))`)
      b = await boxes()
      const offNote = await js(`return document.querySelector('[data-testid=export-sound]').textContent`)
      check(!b.music[0] && b.music[1] && /switched off on the timeline/.test(offNote), 'with Music switched off on the timeline, the Export page shows it unticked and says why')
      s = await exportOnce()
      const laneOff = band(880)
      check(s.dialog === 'done' && !(laneOff > -55), `and the file has no music (${laneOff} dB)`)
      await js(`
        document.querySelector('[data-testid=export-menu]').click()
        await new Promise((r) => setTimeout(r, 500))
        document.querySelector('[data-testid=export-unmute-music]').click()
        await new Promise((r) => setTimeout(r, 300))`)
      b = await boxes()
      const laneBack = await js(`return window.__kaka.useEditorStore.getState().musicMuted`)
      s = await exportOnce()
      check(b.music[0] && !b.music[1] && laneBack === false && band(880) > -30, `Switch on, on the Export page, brings the music back (${band(880)} dB)`)

      // ---- loudness: the music against the voice, and the level for YouTube ----
      const lufs = () => {
        const err = spawnSync(ffmpeg, ['-hide_banner', '-nostats', '-i', MP4, '-vn', '-af', 'ebur128', '-f', 'null', '-'], { encoding: 'utf8' }).stderr
        return Number((/Integrated loudness:\s*I:\s*(-?[\d.]+) LUFS/.exec(err) || [])[1])
      }
      await js(`
        document.querySelector('[data-testid=export-menu]').click()
        await new Promise((r) => setTimeout(r, 400))
        document.querySelector('[data-testid=export-sound-voice]').click()
        for (let i = 0; i < 100 && !/dB|loud/.test(document.querySelector('[data-testid=mix-check]')?.textContent ?? ''); i++) await new Promise((r) => setTimeout(r, 100))`)
      let mixText = await js(`return { text: document.querySelector('[data-testid=mix-check]')?.textContent ?? '', fix: document.querySelector('[data-testid=mix-fix]')?.textContent ?? '' }`)
      check(/as loud as your voice/.test(mixText.text) && /Lower the music to \d+%/.test(mixText.fix), `the page measures the music against the voice and warns: "${mixText.text.slice(0, 70)}…" [${mixText.fix.trim()}]`)
      await js(`document.querySelector('[data-testid=mix-fix]').click(); await new Promise((r) => setTimeout(r, 300))`)
      mixText = await js(`return { text: document.querySelector('[data-testid=mix-check]')?.textContent ?? '', vol: window.__kaka.useEditorStore.getState().bgmVolume }`)
      check(/sits (19|20|21) dB under your voice/.test(mixText.text) && mixText.vol > 0.05 && mixText.vol < 0.2, `one click puts the music 20 dB under the voice (All music ${Math.round(mixText.vol * 100)}%): "${mixText.text.trim()}"`)
      s = await exportOnce()
      const before = { voice: band(220), music: band(880), lufs: lufs() }
      check(s.dialog === 'done' && Math.abs(before.voice - before.music - 20) < 2.5, `in the file the music is ${(before.voice - before.music).toFixed(1)} dB under the voice`)
      await js(`
        document.querySelector('[data-testid=export-menu]').click()
        await new Promise((r) => setTimeout(r, 400))
        document.querySelector('[data-testid=export-level]').click()
        await new Promise((r) => setTimeout(r, 300))`)
      s = await exportOnce()
      const after = { voice: band(220), music: band(880), lufs: lufs() }
      check(s.dialog === 'done' && Math.abs(after.lufs + 14) < 0.8 && Math.abs(before.lufs + 14) > 2, `"Even out the loudness for YouTube": ${before.lufs} LUFS without it, ${after.lufs} LUFS with it`)
      check(Math.abs(after.voice - after.music - (before.voice - before.music)) < 0.6, 'the balance between voice and music is unchanged by it')
      check(saved().exportLevel === true, 'the choice is remembered')
      await js(`
        document.querySelector('[data-testid=export-menu]').click()
        await new Promise((r) => setTimeout(r, 400))
        document.querySelector('[data-testid=export-level]').click()
        await new Promise((r) => setTimeout(r, 200))
        document.querySelector('[data-testid=export-back]').click()`)

      // ---- failing ----
      await js(`
        const st = window.__kaka.useEditorStore.getState()
        st.setSlides([{ id: 'a', preset: 'black', durationFrames: 30, text: 'x' }, { id: 'b', preset: 'red', durationFrames: 30, text: 'y' }], { resetHistory: true })`)
      await js(`
        const st = window.__kaka.useEditorStore.getState()
        st.updateSlide('b', { preset: 'scene', bgImageSrc: 'media://local?path=' + encodeURIComponent(${JSON.stringify(path.join(OUT, 'not-there.png'))}) })
        await new Promise((r) => setTimeout(r, 300))
        document.querySelector('[data-testid=export-menu]').click()
        await new Promise((r) => setTimeout(r, 400))
        document.querySelector('[data-testid=export-go]').click()`)
      s = await waitFor((x) => x.dialog === 'failed' || x.dialog === 'done', 60000)
      const alert = await js(`return document.querySelector('[data-testid=render-dialog] [role=alert]')?.textContent ?? ''`)
      check(s.dialog === 'failed' && /Export failed/.test(alert), `a failed export says why and waits to be closed: ${alert.slice(0, 110)}`)
      await shot('failed.png')
      await key('Escape')
      s = await waitFor((x) => !x.dialog, 3000)
      check(!s.dialog && !s.inert, 'Escape closes the result')
    } catch (err) {
      check(false, `crashed: ${err && err.stack ? err.stack : err}`)
    }
    console.log(failed ? '\nEXPORT UI E2E FAILED' : `\nEXPORT UI E2E PASSED - files in ${OUT}`)
    app.exit(failed ? 1 : 0)
  })
})
