/*
 * End-to-end test for the timeline's small things: the track headers at its left edge, selecting
 * slides by dragging across empty timeline, the right-click menu, and the shortcuts for slides
 * (arrows, copy and paste, trimming to the playhead, zoom). The mouse and the keys are real input
 * events sent to the window, not calls into the page.
 *
 *   electron scripts/e2e-qol.cjs     (after `npx electron-vite build`)
 */
const path = require('path')
const fs = require('fs')
const os = require('os')
const { execFileSync } = require('child_process')
const { app } = require('electron')
const { onConsole } = require('./lib/test-env.cjs')

const ROOT = path.join(__dirname, '..')
const OUT = path.join(os.tmpdir(), 'kakaslides-e2e-qol')
fs.mkdirSync(OUT, { recursive: true })
const ffmpeg = require('ffmpeg-static')
execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'aevalsrc=0.5*sin(2*PI*330*t):d=12:s=48000', path.join(OUT, 'song.wav')])
process.env.KAKA_LIBRARY_DIR = path.join(os.tmpdir(), 'kakaslides-e2e-no-library')
require(path.join(ROOT, 'out/main/index.js'))

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let failed = false
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)
  if (!ok) failed = true
}
app.on('browser-window-created', (_e, win) => {
  onConsole(win.webContents, (level, message) => {
    if (level >= 3) console.log('      [renderer error]', message.slice(0, 400))
  })
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(`(async () => { ${code} })()`, true)
    const mu = (f) => 'media://local?path=' + encodeURIComponent(f.replace(/\\/g, '/'))
    const mouse = (type, x, y, extra = {}) => win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), ...extra })
    const key = async (keyCode, modifiers = []) => {
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers })
      win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers })
      await sleep(120)
    }
    const drag = async (x0, y, x1, modifiers = []) => {
      mouse('mouseMove', x0, y)
      mouse('mouseDown', x0, y, { button: 'left', clickCount: 1, modifiers })
      for (let i = 1; i <= 8; i++) {
        mouse('mouseMove', x0 + ((x1 - x0) * i) / 8, y, { button: 'left', modifiers: [...modifiers, 'leftButtonDown'] })
        await sleep(25)
      }
    }
    const drop = async (x, y, modifiers = []) => {
      mouse('mouseUp', x, y, { button: 'left', clickCount: 1, modifiers })
      await sleep(150)
    }
    /** [left, top, width, height] of the first element that matches */
    const box = (sel) => js(`const r = document.querySelector(${JSON.stringify(sel)})?.getBoundingClientRect(); return r ? [r.left, r.top, r.width, r.height] : null`)
    const state = () =>
      js(`const s = window.__kaka.useEditorStore.getState(); return { ids: s.slides.map((x) => x.id), durs: s.slides.map((x) => x.durationFrames), sel: s.selectedIds, one: s.selectedSlideId, frame: s.currentFrame, past: s.past.length }`)
    /** Middle of slide number i (0-based) on the timeline */
    const slideMid = async (i) => {
      const r = await box(`[data-slide-clip="${i}"]`)
      return [r[0] + r[2] / 2, r[1] + r[3] / 2]
    }
    try {
      win.setContentSize(1440, 900)
      await sleep(900)
      await js(`
        const { useEditorStore, setMusicFileSec } = window.__kaka
        const st = useEditorStore.getState()
        useEditorStore.setState({ fps: 30 })
        st.setSlides(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((id) => ({ id, preset: id < 'e' ? 'black' : 'white', durationFrames: 30, text: 'Slide ' + id })), { resetHistory: true })
        st.selectSlide('a')
        st.setCurrentFrame(0)`)
      await sleep(500)

      // ---- Track headers ----
      const heads = async () => js(`return [...document.querySelectorAll('[data-track-header]')].map((h) => { const r = h.getBoundingClientRect(); const l = document.querySelector('[data-lane="' + h.dataset.trackHeader + '"]').getBoundingClientRect(); return [h.dataset.trackHeader, Math.round(r.left), Math.abs(r.top - l.top) < 2.5 && Math.abs(r.height - l.height) < 2.5, r.right <= l.left + 1, h.textContent.trim()] })`)
      let h = await heads()
      check(JSON.stringify(h.map((x) => x[0])) === '["layers","slides","music","voice"]', `a project with slides only still shows its four lanes: ${h.map((x) => x[4]).join(', ')}`)
      const emptyRows = await js(`return ['music', 'voice'].map((l) => { const el = document.querySelector('[data-testid=empty-lane-' + l + ']'); return el ? el.textContent : null })`)
      check(/Drop a song/.test(emptyRows[0] || '') && /Drop a recording/.test(emptyRows[1] || ''), 'the empty Music and Voice rows say what to drop on them')
      check((await js(`return document.querySelectorAll('[data-testid=mute-music],[data-testid=mute-voice]').length`)) === 0, 'an empty lane has no speaker to switch off')
      check(h.every((x) => x[2] && x[3]), 'each header is level with its lane and sits to the left of it')
      const hint = await js(`return document.querySelector('[data-testid=layer-lane]')?.textContent ?? null`)
      check(Boolean(hint && /select slides/i.test(hint)), `the empty Layers row says what it is for ("${hint}")`)

      await js(`
        const { useEditorStore, setMusicFileSec } = window.__kaka
        const st = useEditorStore.getState()
        setMusicFileSec(${JSON.stringify(mu(path.join(OUT, 'song.wav')))}, 12)
        st.setMusicClips([{ id: 'm1', src: ${JSON.stringify(mu(path.join(OUT, 'song.wav')))}, start: 0, offsetSec: 0, duration: 240, volume: 1, fadeIn: 0, fadeOut: 0 }], { resetHistory: true })
        st.setVoiceSrc(${JSON.stringify(mu(path.join(ROOT, 'tests/fixtures/speech.wav')))})
        st.setCaptions([{ id: 'c1', start: 0.2, end: 2.4, text: 'The quick brown fox' }], { resetHistory: true })
        st.selectSlide('a')`)
      for (let i = 0; i < 60 && (await heads()).length < 5; i++) await sleep(150)
      h = await heads()
      check(JSON.stringify(h.map((x) => x[0])) === '["layers","slides","music","voice","captions"]', `with a song, a voiceover and captions there are five: ${h.map((x) => x[4]).join(', ')}`)
      check(h.every((x) => x[2] && x[3]), 'all five are level with their lanes')

      // They stay put when the timeline is zoomed in and scrolled sideways
      const leftBefore = h[1][1]
      await key('=')
      await key('=')
      await key('=')
      const wide = await js(`const el = document.querySelector('[data-testid=track-headers]').nextElementSibling; el.scrollLeft = 400; await new Promise((r) => setTimeout(r, 200)); return [el.scrollLeft, el.scrollWidth, el.clientWidth]`)
      h = await heads()
      check(wide[0] > 300 && wide[1] > wide[2] * 2, `"=" three times zooms the timeline in (${wide[1]} px wide in a ${wide[2]} px window, scrolled to ${wide[0]})`)
      check(h[1][1] === leftBefore && h.every((x) => x[2]), 'the headers do not move when the timeline scrolls sideways')
      await key('0')
      const fit = await js(`const el = document.querySelector('[data-testid=track-headers]').nextElementSibling; return [el.scrollWidth, el.clientWidth]`)
      check(fit[0] <= fit[1] + 2, `"0" fits the whole video again (${fit[0]} px in ${fit[1]} px)`)

      // A click on a name opens its panel
      await js(`document.querySelector('[data-track-header=music] .track-head').click(); await new Promise((r) => setTimeout(r, 300))`)
      check(await js(`return document.querySelector('[data-rail=music]').classList.contains('is-on')`), 'clicking "Music" at the left of its lane opens the Music panel')
      await js(`document.querySelector('[data-track-header=music] .track-head').click(); await new Promise((r) => setTimeout(r, 300))`)
      check(await js(`return document.querySelector('[data-rail=music]').classList.contains('is-on')`), 'clicking it again leaves the panel open (whatever panel the last session ended on)')
      await js(`document.querySelector('[data-rail=music]').click(); await new Promise((r) => setTimeout(r, 300))`)

      // The speaker silences the lane in the preview
      const musicVolume = async () => {
        await js(`window.__kaka.useEditorStore.getState().setCurrentFrame(10); window.__kaka.useEditorStore.getState().setIsPlaying(true)`)
        await sleep(900)
        const v = await js(`return window.__kaka.musicDebug().map((p) => p.volume)`)
        await js(`window.__kaka.useEditorStore.getState().setIsPlaying(false)`)
        await sleep(200)
        return v
      }
      const loud = await musicVolume()
      await js(`document.querySelector('[data-testid=mute-music]').click(); await new Promise((r) => setTimeout(r, 150))`)
      const quiet = await musicVolume()
      const pressed = await js(`return document.querySelector('[data-testid=mute-music]').getAttribute('aria-pressed')`)
      check(loud.length > 0 && loud[0] > 0.1 && quiet.length > 0 && quiet.every((v) => v === 0) && pressed === 'true', `the speaker beside Music silences it while playing (volume ${loud[0]} before, ${quiet[0]} after)`)
      await js(`document.querySelector('[data-testid=mute-music]').click(); await new Promise((r) => setTimeout(r, 150))`)
      const again = await musicVolume()
      check(again[0] === loud[0], `and a second click brings it back (${again[0]})`)

      // ---- Right-click a music clip, a layer, a marker and empty timeline ----
      const menuOf = async (selector, dx) => {
        const box = await js(`const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [r.left, r.top, r.width, r.height]`)
        const x = Math.round(box[0] + (dx ?? box[2] / 2)), y = Math.round(box[1] + box[3] / 2)
        mouse('mouseMove', x, y)
        mouse('mouseDown', x, y, { button: 'right', clickCount: 1 })
        mouse('mouseUp', x, y, { button: 'right', clickCount: 1 })
        await sleep(300)
        return js(`const m = document.querySelector('[data-testid=context-menu]'); return m ? [...m.querySelectorAll('[role=menuitem]')].map((b) => b.textContent) : null`)
      }
      const pickMenu = (id) => js(`document.querySelector('[data-testid=context-menu] [data-testid=${id}]').click(); await new Promise((r) => setTimeout(r, 200))`)
      const S2 = 'window.__kaka.useEditorStore.getState()'
      let entries = await menuOf('[data-music-clip]')
      check(Boolean(entries && entries.some((t) => /Split at the playhead/.test(t)) && entries.some((t) => /Crossfade/.test(t)) && entries.some((t) => /Duplicate/.test(t))), `right-clicking a music clip opens its menu (${entries ? entries.length : 0} entries)`)
      await pickMenu('menu-duplicate')
      let clips = await js(`return ${S2}.musicClips.map((c) => [c.start, c.duration])`)
      check(clips.length === 2 && clips[1][0] === clips[0][0] + clips[0][1], `Duplicate puts a second copy straight after the first (${JSON.stringify(clips)})`)
      await js(`${S2}.undo()`)
      await js(`const st = ${S2}; st.selectMusicClip(st.musicClips[0].id); st.setCurrentFrame(30)`)
      await key('c', ['control'])
      await key('v', ['control'])
      clips = await js(`return ${S2}.musicClips.map((c) => c.start)`)
      check(clips.length === 2 && clips.includes(30), `Ctrl+C then Ctrl+V on a music clip pastes it at the playhead (${clips})`)
      await js(`${S2}.undo()`)

      await js(`const st = ${S2}; st.setLayers([{ id: 'qt', kind: 'text', start: 10, duration: 40, x: 0.5, y: 0.5, scale: 1, rotation: 0, opacity: 1, text: 'Layer' }], { resetHistory: false }); await new Promise((r) => setTimeout(r, 300))`)
      entries = await menuOf('[data-layer-clip]')
      check(Boolean(entries && entries.some((t) => /Bring forward/.test(t)) && entries.some((t) => /Copy/.test(t))), `right-clicking a layer opens its menu (${entries ? entries.length : 0} entries)`)
      await pickMenu('menu-copy')
      await js(`${S2}.setCurrentFrame(60)`)
      await key('v', ['control'])
      let layers = await js(`return ${S2}.layers.map((l) => [l.start, l.text, l.id === ${S2}.selectedLayerId])`)
      check(layers.length === 2 && layers.some((l) => l[0] === 60 && l[1] === 'Layer' && l[2]), `Copy from the menu, then Ctrl+V, pastes the layer at the playhead and selects it (${JSON.stringify(layers)})`)
      await key('d', ['control'])
      check((await js(`return ${S2}.layers.length`)) === 3 && (await js(`return ${S2}.slides.length`)) === 8, 'Ctrl+D with a layer selected duplicates the layer, not a slide')
      await js(`const st = ${S2}; st.setLayers([], { resetHistory: false }); st.selectSlide('a')`)
      await key('c', ['control'])
      await key('v', ['control'])
      check((await js(`return ${S2}.slides.length`)) === 9 && (await js(`return ${S2}.layers.length`)) === 0, 'after copying a slide, Ctrl+V pastes the slide again (what was copied last)')
      await js(`${S2}.undo(); ${S2}.selectSlide('a')`)

      await js(`${S2}.addMarker(45, 'Here'); await new Promise((r) => setTimeout(r, 300))`)
      entries = await menuOf('[data-marker]', 4)
      check(Boolean(entries && entries.some((t) => /Delete the marker/.test(t))), `right-clicking a marker opens its menu (${entries ? entries.join(' / ') : 'none'})`)
      await pickMenu('menu-delete')
      check((await js(`return ${S2}.markers.length`)) === 0, 'Delete the marker removes it')
      entries = await menuOf('[data-testid=layer-lane]', 300)
      check(Boolean(entries && entries.some((t) => /Add a marker here/.test(t)) && entries.some((t) => /Select the slides after the playhead/.test(t))), `right-clicking empty timeline opens a menu (${entries ? entries.length : 0} entries)`)
      await pickMenu('menu-add-marker')
      const made = await js(`return ${S2}.markers.map((m) => m.frame)`)
      check(made.length === 1 && made[0] > 0, `Add a marker here puts one under the mouse (frame ${made[0]})`)
      await js(`const st = ${S2}; st.setMarkers([], { resetHistory: false }); st.selectSlide('a'); st.setCurrentFrame(0)`)

      // ---- Double-click a slide to type its words ----
      {
        const box = await js(`const r = document.querySelector('[data-slide-clip="1"]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]`)
        const x = Math.round(box[0]), y = Math.round(box[1])
        await js(`document.querySelector('[data-tab=look]').click(); await new Promise((r) => setTimeout(r, 200))`)
        for (const n of [1, 2]) {
          mouse('mouseDown', x, y, { button: 'left', clickCount: n })
          mouse('mouseUp', x, y, { button: 'left', clickCount: n })
        }
        await sleep(400)
        const focus = await js(`const a = document.activeElement; return [a && a.tagName, a && a.hasAttribute('data-slide-text'), ${S2}.selectedSlideId, a && a.value]`)
        check(focus[0] === 'TEXTAREA' && focus[1] && focus[2] === 'b', `double-clicking a slide opens the Text tab with the cursor in its words (${focus})`)
        await js(`document.activeElement.blur(); ${S2}.selectSlide('a')`)
      }
      await js(`const st = window.__kaka.useEditorStore.getState(); st.selectSlide('a'); st.setCurrentFrame(0)`)
      await sleep(300)

      // ---- Dragging across empty timeline selects the slides under the band ----
      const lane = await box('[data-testid=layer-lane]')
      const laneY = lane[1] + lane[3] / 2
      const [bx] = await slideMid(1)
      const [dx] = await slideMid(3)
      await drag(bx, laneY, dx)
      const bandNow = await js(`const b = document.querySelector('[data-testid=select-band]'); return b ? [Math.round(b.getBoundingClientRect().width), b.textContent.trim()] : null`)
      check(bandNow && Math.abs(bandNow[0] - (dx - bx)) < 6 && bandNow[1] === '3 slides', `dragging across the empty Layers row draws a band (${bandNow && bandNow[0]} px, "${bandNow && bandNow[1]}")`)
      await drop(dx, laneY)
      let s = await state()
      check(JSON.stringify(s.sel) === '["b","c","d"]', `it selects the slides under it: ${s.sel.join(', ')}`)
      check((await box('[data-testid=select-band]')) === null, 'the band is gone when the mouse is let go')

      const [gx] = await slideMid(6)
      const [hx] = await slideMid(7)
      await drag(gx, laneY, hx, ['shift'])
      await drop(hx, laneY, ['shift'])
      s = await state()
      check(JSON.stringify(s.sel) === '["b","c","d","g","h"]', `Shift and another drag adds to the selection: ${s.sel.join(', ')}`)

      const pastBefore = s.past
      await key('Delete')
      s = await state()
      check(JSON.stringify(s.ids) === '["a","e","f"]' && s.past === pastBefore + 1, `Delete removes all five at once, as one undo step (left: ${s.ids.join(', ')})`)
      await key('Z', ['control'])
      s = await state()
      check(s.ids.length === 8, `one Ctrl+Z brings all of them back (${s.ids.length} slides)`)

      await js(`window.__kaka.useEditorStore.setState({ selectedIds: ['a', 'b', 'c'], selectedSlideId: 'c' })`)
      mouse('mouseMove', bx, laneY)
      mouse('mouseDown', bx, laneY, { button: 'left', clickCount: 1 })
      await drop(bx, laneY)
      s = await state()
      check(s.sel.length === 0 && s.ids.length === 8, 'a plain click on empty timeline lets go of a selection of several slides')

      // ---- Shortcuts ----
      await js(`const st = window.__kaka.useEditorStore.getState(); st.selectSlide('b'); st.setCurrentFrame(30)`)
      await key('Down')
      s = await state()
      check(s.one === 'c' && s.frame === 60, `↓ goes to the next slide (${s.one}, frame ${s.frame})`)
      await key('Up')
      s = await state()
      check(s.one === 'b' && s.frame === 30, `↑ goes to the one before (${s.one}, frame ${s.frame})`)
      await key('Down', ['shift'])
      await key('Down', ['shift'])
      s = await state()
      check(JSON.stringify(s.sel) === '["b","c","d"]', `Shift+↓ twice grows the selection to three: ${s.sel.join(', ')}`)
      await key('Up', ['shift'])
      s = await state()
      check(JSON.stringify(s.sel) === '["b","c"]', `Shift+↑ shrinks it again: ${s.sel.join(', ')}`)

      await key('C', ['control'])
      await js(`window.__kaka.useEditorStore.getState().selectSlide('h')`)
      await key('V', ['control'])
      s = await state()
      const texts = await js(`return window.__kaka.useEditorStore.getState().slides.map((x) => x.text)`)
      check(s.ids.length === 10 && texts[8] === 'Slide b' && texts[9] === 'Slide c' && new Set(s.ids).size === 10 && s.sel.length === 2, `Ctrl+C then Ctrl+V puts copies in after the selected slide, with ids of their own (${texts.slice(7).join(' | ')})`)
      await key('X', ['control'])
      s = await state()
      check(s.ids.length === 8, `Ctrl+X takes the selected slides out again (${s.ids.length} slides)`)
      await js(`window.__kaka.useEditorStore.getState().selectSlide('a')`)
      await key('End', ['shift'])
      s = await state()
      check(s.sel.length === 8, `Shift+End selects from here to the last slide (${s.sel.length})`)

      await js(`const st = window.__kaka.useEditorStore.getState(); st.selectSlide('c'); st.setCurrentFrame(70)`)
      await key('Q')
      s = await state()
      check(s.durs[2] === 20 && s.frame === 60, `Q cuts off the part of the slide before the playhead (slide c is ${s.durs[2]} frames, playhead at ${s.frame})`)
      await js(`window.__kaka.useEditorStore.getState().setCurrentFrame(72)`)
      await key('W')
      s = await state()
      check(s.durs[2] === 12, `W cuts off the part after it (slide c is ${s.durs[2]} frames)`)
      await js(`window.__kaka.useEditorStore.getState().setCurrentFrame(15)`)
      await key('B', ['control'])
      s = await state()
      check(s.ids.length === 9 && s.durs[0] === 15 && s.durs[1] === 15, `Ctrl+B splits the slide at the playhead, like S (${s.durs[0]} + ${s.durs[1]} frames)`)

      // ---- Right-click menu ----
      const [rx, ry] = await slideMid(4)
      const target = (await state()).ids[4]
      mouse('mouseMove', rx, ry)
      mouse('mouseDown', rx, ry, { button: 'right', clickCount: 1 })
      mouse('mouseUp', rx, ry, { button: 'right', clickCount: 1 })
      await sleep(300)
      const items = await js(`return [...document.querySelectorAll('[data-testid=context-menu] [role=menuitem]')].map((b) => b.textContent)`)
      s = await state()
      check(items.length >= 8 && items.some((t) => /^Duplicate/.test(t)) && s.one === target, `right-clicking a slide selects it and opens a menu (${items.length} entries)`)
      const count = s.ids.length
      await js(`document.querySelector('[data-testid=menu-duplicate]').click(); await new Promise((r) => setTimeout(r, 200))`)
      s = await state()
      check(s.ids.length === count + 1 && (await box('[data-testid=context-menu]')) === null, 'picking Duplicate copies the slide and closes the menu')
      mouse('mouseMove', rx, ry)
      mouse('mouseDown', rx, ry, { button: 'right', clickCount: 1 })
      mouse('mouseUp', rx, ry, { button: 'right', clickCount: 1 })
      await sleep(250)
      await key('Escape')
      check((await box('[data-testid=context-menu]')) === null, 'Escape closes the menu')

      // ---- A slider goes back to its usual value on a double-click ----
      const back = await js(`
        const st = window.__kaka.useEditorStore.getState()
        const id = st.slides[0].id
        st.selectSlide(id)
        st.updateSlide(id, { fontSizeScale: 2 })
        await new Promise((r) => setTimeout(r, 300))
        document.querySelector('[data-tab=text]').click() // whichever tab was open last time
        await new Promise((r) => setTimeout(r, 300))
        const el = document.querySelector('input[type=range][aria-label="Size"]')
        if (!el) return 'no Size slider'
        el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
        await new Promise((r) => setTimeout(r, 200))
        return window.__kaka.useEditorStore.getState().slides[0].fontSizeScale`)
      check(back === 1, `double-clicking the text Size slider puts it back to 1.00× (${back})`)

      // ---- The number beside a slider can be typed ----
      {
        const at = await js(`const b = document.querySelector('input[type=range][aria-label="Size"]').parentElement.querySelector('button.num-type'); if (!b) return null; const r = b.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, b.textContent]`)
        check(Boolean(at) && at[2] === '1.00×', `the Size number is a button showing ${at ? at[2] : 'nothing'}`)
        mouse('mouseDown', at[0], at[1], { button: 'left', clickCount: 1 })
        mouse('mouseUp', at[0], at[1], { button: 'left', clickCount: 1 })
        await sleep(250)
        const editing = await js(`const a = document.activeElement; return [a.tagName, a.className, a.value]`)
        const typeText = async (text) => { for (const ch of text) { win.webContents.sendInputEvent({ type: 'char', keyCode: ch }); await sleep(40) } }
        await typeText('1.7') // the box opens with its number selected, so typing replaces it
        await key('Enter')
        await sleep(200)
        const typed = await js(`return window.__kaka.useEditorStore.getState().slides[0].fontSizeScale`)
        check(editing[0] === 'INPUT' && editing[2] === '1' && typed === 1.7, `clicking it opens a box holding "${editing[2]}"; typing 1.7 and Enter sets the size to ${typed}`)
        mouse('mouseDown', at[0], at[1], { button: 'left', clickCount: 1 })
        mouse('mouseUp', at[0], at[1], { button: 'left', clickCount: 1 })
        await sleep(250)
        await typeText('99')
        await key('Enter')
        await sleep(200)
        const capped = await js(`return window.__kaka.useEditorStore.getState().slides[0].fontSizeScale`)
        check(capped === 3, `a number past the end of the slider stops at its end (99 gives ${capped})`)
        await js(`const st = window.__kaka.useEditorStore.getState(); st.updateSlide(st.slides[0].id, { fontSizeScale: undefined })`)
      }

      // ---- Fonts are tiles in their own face; short lists are side by side ----
      {
        const fonts = await js(`const g = document.querySelector('[data-testid=font-tiles]'); if (!g) return null
          const tiles = [...g.querySelectorAll('[role=radio]')]
          return { n: tiles.length, faces: new Set(tiles.map((t) => getComputedStyle(t.querySelector('.tile-font')).fontFamily)).size, on: g.querySelector('[aria-checked=true]')?.dataset.choice }`)
        check(Boolean(fonts) && fonts.n === 9 && fonts.faces === 9 && fonts.on === 'mincho', `the Text tab shows the nine fonts as tiles, each in its own face (${JSON.stringify(fonts)})`)
        await js(`document.querySelector('[data-testid=font-tiles] [data-choice=gothic]').click(); await new Promise((r) => setTimeout(r, 200))`)
        check((await js(`return window.__kaka.useEditorStore.getState().slides[0].font`)) === 'gothic', 'choosing a font tile sets the slide\'s font')
        await js(`const st = window.__kaka.useEditorStore.getState(); st.updateSlide(st.slides[0].id, { font: undefined, vignette: true }); document.querySelector('[data-tab=look]').click(); await new Promise((r) => setTimeout(r, 300))`)
        const seg = await js(`const g = document.querySelector('[data-testid=vignette-seg]'); if (!g) return null; g.querySelector('[data-choice=large]').click(); await new Promise((r) => setTimeout(r, 200)); return [g.querySelectorAll('[role=radio]').length, window.__kaka.useEditorStore.getState().slides[0].vignetteSize]`)
        check(Boolean(seg) && seg[0] === 3 && seg[1] === 'large', `Vignette strength is three choices side by side (${seg})`)
        await js(`const st = window.__kaka.useEditorStore.getState(); st.updateSlide(st.slides[0].id, { vignette: undefined, vignetteSize: undefined }); document.querySelector('[data-tab=text]').click(); await new Promise((r) => setTimeout(r, 200))`)
      }

      // The inspector's Motion & sound tab: every choice is a tile in view, not a line in a drop-down
      await js(`const st = window.__kaka.useEditorStore.getState(); st.selectSlide(st.slides[1].id); await new Promise((r) => setTimeout(r, 200))
        document.querySelector('[data-tab=motion]').click(); await new Promise((r) => setTimeout(r, 400))`)
      const slide1 = () => js(`const s = window.__kaka.useEditorStore.getState().slides[1]; return { tr: s.transition ?? null, anim: s.animation ?? null, cam: s.camera ?? null, sfx: s.sfx ?? null }`)
      const tile = (group, choice) => js(`document.querySelector('[data-testid=${group}] [data-choice="${choice}"]').click(); await new Promise((r) => setTimeout(r, 250))`)
      const tiles = await js(`return ['transition-tiles', 'animation-tiles', 'camera-tiles', 'sfx-tiles'].map((g) => document.querySelectorAll('[data-testid=' + g + '] [role=radio]').length)`)
      check(tiles[0] === 21 && tiles[1] === 15 && tiles[2] === 9 && tiles[3] === 18, `the tab shows every transition, text animation, camera move and sound as a tile (${tiles.join(', ')})`)
      const pictures = await js(`return [...document.querySelectorAll('[data-testid=transition-tiles] canvas')].filter((c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) n += d[i + 3] > 0 ? 1 : 0; return n > c.width * c.height * 0.9 }).length`)
      check(pictures === 21, `each transition tile has its picture drawn (${pictures} of 21)`)
      await tile('transition-tiles', 'ink')
      await tile('animation-tiles', 'punch')
      await tile('camera-tiles', 'zoom-in')
      await tile('sfx-tiles', 'drum')
      let m = await slide1()
      check(m.tr === 'ink' && m.anim === 'punch' && m.cam === 'zoom-in' && m.sfx === 'drum', `clicking a tile chooses it (${JSON.stringify(m)})`)
      check(await js(`return document.querySelector('[data-testid=transition-tiles] [data-choice=ink]').getAttribute('aria-checked') === 'true' && document.querySelectorAll('[data-testid=transition-tiles] [aria-checked=true]').length === 1`), 'the chosen tile, and only it, is marked as chosen')
      await js(`for (const b of [...document.querySelectorAll('button')].filter((b) => b.textContent.trim() === 'Reset')) b.click(); await new Promise((r) => setTimeout(r, 300))`)
      m = await slide1()
      check(m.tr === null && m.anim === null && m.cam === null && m.sfx === null, `Reset in each group's header puts it back to nothing chosen (${JSON.stringify(m)})`)
      check(await js(`return [...document.querySelectorAll('button')].filter((b) => b.textContent.trim() === 'Reset').length`) === 0, 'Reset shows only while something is chosen')
    } catch (err) {
      check(false, `crashed: ${err && err.stack ? err.stack : err}`)
    }
    console.log(failed ? '\nQOL E2E FAILED' : '\nQOL E2E PASSED')
    app.exit(failed ? 1 : 0)
  })
})
