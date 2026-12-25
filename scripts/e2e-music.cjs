/*
 * End-to-end test for music clips, driven through the real window:
 *   - "Add music" with two songs (and one unreadable file) puts them one after another
 *   - dragging a clip to overlap another, Crossfade, trimming an edge (never past the file),
 *     Split at playhead, the Delete key and undo, the drawer's volume and fade boxes
 *   - the preview plays the right clips at the right place and volume
 *   - save, reopen: the clips come back exactly; an older single-music project opens as one clip
 *   - the exported audio is checked with FFmpeg: tone A early, tone B late, both during the
 *     crossfade, silence where there is no clip, and a "selected slide" export has the right part
 *
 *   electron scripts/e2e-music.cjs     (after `npx electron-vite build`)
 */
const path = require('path')
const fs = require('fs')
const os = require('os')
const { execFileSync, spawnSync } = require('child_process')
const { app, dialog } = require('electron')
const { onConsole } = require('./lib/test-env.cjs')

const ROOT = path.join(__dirname, '..')
const OUT = path.join(os.tmpdir(), 'kakaslides-e2e-music')
fs.rmSync(OUT, { recursive: true, force: true })
fs.mkdirSync(OUT, { recursive: true })
const ffmpeg = require('ffmpeg-static')
const ff = (args) => execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'pipe' })

// Test songs: A is a 440 Hz tone, B a 1320 Hz tone (6 s each). "old" changes pitch after 2 s, so a
// skipped start can be heard.
const FA = 440
const FB = 1320
const FOLD = 2640
ff(['-f', 'lavfi', '-i', `sine=frequency=${FA}:duration=6`, '-ar', '44100', path.join(OUT, 'song a.wav')])
ff(['-f', 'lavfi', '-i', `sine=frequency=${FB}:duration=6`, '-ar', '44100', path.join(OUT, 'song b.wav')])
ff(['-f', 'lavfi', '-i', `sine=frequency=${FA}:duration=2`, '-f', 'lavfi', '-i', `sine=frequency=${FOLD}:duration=3`, '-filter_complex', 'concat=n=2:v=0:a=1', '-ar', '44100', path.join(OUT, 'old.wav')])
fs.writeFileSync(path.join(OUT, 'not a song.mp3'), 'this is not audio')
const PROJECT = path.join(OUT, 'music.kaka.json')
const OLD_PROJECT = path.join(OUT, 'old.kaka.json')
fs.writeFileSync(
  OLD_PROJECT,
  JSON.stringify({
    version: 2,
    fps: 30,
    aspect: '16:9',
    audioPath: 'old.wav',
    bgmStartSec: 2,
    bgmVolume: 1,
    bgmFadeOut: false,
    sfxEnabled: false,
    slides: [{ id: 'o1', preset: 'black', durationFrames: 180, text: 'Old project' }]
  })
)

// Dialogs are answered here instead of opening
let pickedFiles = []
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: pickedFiles })
dialog.showSaveDialog = async () => ({ canceled: false, filePath: PROJECT })
const EXPORTS = { whole: path.join(OUT, 'whole.mp4'), slide: path.join(OUT, 'slide2.mp4'), old: path.join(OUT, 'old.mp4') }
process.env.KAKA_EXPORT_PATH = EXPORTS.whole // skips the export's save dialog
process.env.KAKA_LIBRARY_DIR = path.join(require('os').tmpdir(), 'kakaslides-e2e-no-library') // never the real templates, looks and brand kit
require(path.join(ROOT, 'out/main/index.js'))

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
let failed = false
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)
  if (!ok) failed = true
}

/** Loudness (dB) of one pitch in a time window of a file's audio, or of everything when freq is null */
function level(file, freq, t0, t1) {
  const band = freq ? `,bandpass=f=${freq}:width_type=h:w=${Math.round(freq / 8)},bandpass=f=${freq}:width_type=h:w=${Math.round(freq / 8)}` : ''
  const r = spawnSync(ffmpeg, ['-hide_banner', '-i', file, '-vn', '-af', `atrim=${t0}:${t1},asetpts=PTS-STARTPTS${band},volumedetect`, '-f', 'null', '-'], { encoding: 'utf8' })
  const m = /mean_volume:\s*(-?[\d.]+|-inf) dB/.exec(r.stderr)
  return m ? (m[1] === '-inf' ? -120 : Number(m[1])) : NaN
}
const duration = (file) => {
  const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(spawnSync(ffmpeg, ['-hide_banner', '-i', file], { encoding: 'utf8' }).stderr)
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : NaN
}
const db = (n) => (Number.isFinite(n) ? n.toFixed(1) : String(n))

app.on('browser-window-created', (_e, win) => {
  onConsole(win.webContents, (lvl, message) => {
    if (lvl >= 3 && !/Failed to load resource|net::ERR/.test(message)) console.log('      [renderer error]', message.slice(0, 500))
  })
  const js = (code) => win.webContents.executeJavaScript(code, true)
  const S = 'window.__kaka.useEditorStore.getState()'
  const clips = () => js(`JSON.parse(JSON.stringify(${S}.musicClips))`)
  const mouse = (type, x, y, extra = {}) => win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), ...extra })
  const click = async (x, y) => {
    mouse('mouseMove', x, y)
    mouse('mouseDown', x, y, { button: 'left', clickCount: 1 })
    await sleep(30)
    mouse('mouseUp', x, y, { button: 'left', clickCount: 1 })
    await sleep(120)
  }
  const drag = async (x0, y0, x1, y1, steps = 12) => {
    mouse('mouseMove', x0, y0)
    mouse('mouseDown', x0, y0, { button: 'left', clickCount: 1 })
    for (let i = 1; i <= steps; i++) {
      mouse('mouseMove', x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps, { modifiers: ['leftButtonDown'] })
      await sleep(20)
    }
    mouse('mouseUp', x1, y1, { button: 'left', clickCount: 1 })
    await sleep(150)
  }
  const key = async (code, ...modifiers) => {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: code, modifiers })
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: code, modifiers })
    await sleep(150)
  }
  const rect = (sel) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; el.scrollIntoView({ block: 'nearest' }); const r = el.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height } })()`)
  const clipRect = (id) => rect(`[data-music-clip="${id}"]`)
  const press = (testid) => js(`(() => { const b = document.querySelector('[data-testid=${testid}]'); if (!b || b.disabled) return false; b.click(); return true })()`)
  const notice = () => js(`(document.querySelector('[role=status],[role=alert]')?.textContent || '').replace('✕', '').trim()`)
  const waitFor = async (code, ms = 15000) => {
    for (let t = 0; t < ms; t += 100) {
      if (await js(code)) return true
      await sleep(100)
    }
    return false
  }
  /** Export through the Export menu, to `file`; `range` is the value of the range dropdown */
  const exportTo = async (file, range) => {
    process.env.KAKA_EXPORT_PATH = file
    await js(`(async () => { const wait = (ms) => new Promise((r) => setTimeout(r, ms))
      const n = document.querySelector('[role=status] button[aria-label], [role=alert] button[aria-label]'); if (n) n.click()
      for (let i = 0; i < 10 && ![...document.querySelectorAll('select')].some((s) => [...s.options].some((o) => o.value === 'selected')); i++) { document.querySelector('[data-testid=export-menu]').click(); await wait(250) }
      const pick = (has, value) => { const sel = [...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === has)); sel.value = value; sel.dispatchEvent(new Event('change', { bubbles: true })) }
      pick('360', '360'); pick('selected', ${JSON.stringify(range)}); await wait(150)
      ;[...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith('Choose file')).click()
      return true })()`)
    for (let i = 0; i < 600; i++) {
      await sleep(200)
      const n = await notice()
      if (/Exported to|failed|cancelled/i.test(n) && n.includes(path.basename(file)) || /failed|cancelled/i.test(n)) return n
    }
    return 'timeout'
  }

  win.webContents.once('did-finish-load', async () => {
    try {
      win.setSize(1440, 900)
      await sleep(900)
      await js(`(() => { window.confirm = () => true; localStorage.clear()
        const { useEditorStore } = window.__kaka
        useEditorStore.setState({ fps: 30, aspect: '16:9', sfxEnabled: false, bgmVolume: 1, bgmFadeOut: false, voiceSrc: null })
        useEditorStore.getState().setSlides([1, 2, 3, 4].map((n) => ({ id: 's' + n, preset: n % 2 ? 'black' : 'red', durationFrames: 90, text: 'Slide ' + n })), { resetHistory: true })
        document.querySelector('[data-rail=music]')?.click()
        return true })()`)
      await sleep(300)

      // ---------- add two songs (and a file that is not audio) ----------
      pickedFiles = [path.join(OUT, 'song a.wav'), path.join(OUT, 'not a song.mp3'), path.join(OUT, 'song b.wav')]
      check(await press('pick-music'), 'the Music panel has an "Add music" button')
      check(await waitFor(`${S}.musicClips.length === 2`), 'two songs were added as clips')
      let c = await clips()
      const [A, B] = c.map((x) => x.id)
      check(c[0].start === 0 && c[0].duration === 180 && c[1].start === 180 && c[1].duration === 180, `they sit one after another from the playhead (${c.map((x) => `${x.start}+${x.duration}`).join(', ')})`)
      check(c.every((x) => x.volume === 1 && x.offsetSec === 0 && x.fadeIn === 0 && x.fadeOut === 0), 'new clips play the whole song at full volume, no fades')
      const n1 = await notice()
      check(/not a song\.mp3/.test(n1) && /Could not read/.test(n1) && /MP3 or WAV/.test(n1), `the unreadable file is named, with what to do ("${n1.slice(0, 150)}")`)
      const lane = await js(`[...document.querySelectorAll('[data-music-clip]')].map((el) => ({ text: el.textContent, row: el.dataset.musicRow, canvas: !!el.querySelector('canvas') }))`)
      check(lane.length === 2 && /song a\.wav/.test(lane[0].text) && /song b\.wav/.test(lane[1].text) && lane.every((l) => l.canvas && l.row === '0'), 'the lane shows both clips with their file names and waveforms')
      const list = await js(`[...document.querySelectorAll('[data-testid=music-list] [data-music-item]')].map((el) => el.textContent)`)
      check(list.length === 2 && /song a\.wav/.test(list[0]) && /0:00 to 0:06/.test(list[0]) && /0:06 to 0:12/.test(list[1]), `the drawer lists the clips (${list.join(' | ')})`)
      await waitFor(`(() => { const cv = document.querySelector('[data-music-clip="${A}"] canvas'); const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; for (let i = 3; i < d.length; i += 4) if (d[i]) return true; return false })()`, 8000)

      // ---------- drag B left so it overlaps the end of A ----------
      let ra = await clipRect(A)
      let rb = await clipRect(B)
      const ppf = ra.w / 180
      await drag(rb.x + rb.w / 2, rb.y + rb.h / 2, rb.x + rb.w / 2 - 30 * ppf, rb.y + rb.h / 2)
      c = await clips()
      check(c[1].start === 150 && c[1].duration === 180, `dragging a clip moves it (B now starts at frame ${c[1].start})`)
      const two = await js(`[${JSON.stringify(A)}, ${JSON.stringify(B)}].map((id) => { const el = document.querySelector('[data-music-clip="' + id + '"]'); const r = el.getBoundingClientRect(); return { row: el.dataset.musicRow, top: r.top, bottom: r.bottom, w: r.width } })`)
      check(two[0].row === '0' && two[1].row === '1' && two[1].top >= two[0].bottom - 1 && two[0].w > 20 && two[1].w > 20, `overlapping clips are on two rows, both whole and grabbable (rows ${two[0].row} and ${two[1].row})`)
      check((await js(`${S}.selectedMusicId`)) === B, 'the dragged clip is selected')

      // ---------- crossfade ----------
      check(await press('music-crossfade'), 'the selected clip offers Crossfade when it overlaps another')
      c = await clips()
      check(c[0].fadeOut === 30 && c[1].fadeIn === 30 && c[0].fadeIn === 0 && c[1].fadeOut === 0, `crossfade sets A's fade out and B's fade in to the 30 overlapping frames (${c[0].fadeOut}, ${c[1].fadeIn})`)
      await js(`(document.activeElement && document.activeElement.blur(), true)`)
      await key('Z', 'control')
      const undone = await clips()
      await key('Z', 'control', 'shift')
      c = await clips()
      check(undone[0].fadeOut === 0 && undone[1].fadeIn === 0 && c[0].fadeOut === 30 && c[1].fadeIn === 30, 'Ctrl+Z undoes the crossfade, Ctrl+Shift+Z brings it back')

      // ---------- trim: edges stop at the ends of the file ----------
      rb = await clipRect(B)
      await drag(rb.x + rb.w - 2, rb.y + rb.h / 2, rb.x + rb.w - 2 - 60 * ppf, rb.y + rb.h / 2)
      c = await clips()
      check(c[1].start === 150 && c[1].duration === 120, `dragging the right edge trims the end (B is ${c[1].duration} frames)`)
      rb = await clipRect(B)
      await drag(rb.x + rb.w - 2, rb.y + rb.h / 2, rb.x + rb.w - 2 + 200 * ppf, rb.y + rb.h / 2)
      c = await clips()
      check(c[1].duration === 180, `the right edge cannot go past the end of the song (${c[1].duration} frames)`)
      rb = await clipRect(B)
      await drag(rb.x + 2, rb.y + rb.h / 2, rb.x + 2 - 80 * ppf, rb.y + rb.h / 2)
      c = await clips()
      check(c[1].start === 150 && c[1].offsetSec === 0, 'the left edge cannot go before the start of the song')
      rb = await clipRect(B)
      await drag(rb.x + rb.w - 2, rb.y + rb.h / 2, rb.x + rb.w - 2 - 60 * ppf, rb.y + rb.h / 2)
      c = await clips()
      check(c[1].duration === 120 && c[1].fadeIn === 30, 'trimmed again to end at 9 s; the crossfade is kept')

      // ---------- split A at 2 s ----------
      ra = await clipRect(A)
      await click(ra.x + 60.5 * ppf, ra.y + ra.h / 2)
      check((await js(`${S}.selectedMusicId`)) === A && (await js(`${S}.currentFrame`)) === 60, `clicking a clip selects it and puts the playhead there (frame ${await js(`${S}.currentFrame`)})`)
      check(await press('music-split'), 'Split at playhead is offered')
      c = await clips()
      check(c.length === 3 && c[0].duration === 60 && c[1].start === 60 && c[1].duration === 120 && Math.abs(c[1].offsetSec - 2) < 1e-9 && c[0].fadeOut === 0 && c[1].fadeOut === 30, `the clip is cut in two that play on seamlessly (${c.map((x) => `${x.start}+${x.duration}@${x.offsetSec}`).join(', ')})`)
      const A1 = c[0].id
      const A2 = c[1].id

      // ---------- Delete key + undo ----------
      await js(`(document.activeElement && document.activeElement.blur(), true)`)
      await key('Delete')
      const afterDelete = await clips()
      await key('Z', 'control')
      c = await clips()
      check(afterDelete.length === 2 && !afterDelete.some((x) => x.id === A2) && c.length === 3, 'Delete removes the selected clip and undo brings it back')

      // ---------- the drawer: the first piece gets 25% volume and a half-second fade in ----------
      await js(`document.querySelector('[data-music-item="${A1}"]').click(); true`)
      await sleep(150)
      const drawer = await js(`(() => { const box = document.querySelector('[data-testid=music-selected]'); return box ? box.textContent : '' })()`)
      check(/This clip/.test(drawer) && /Fade in/.test(drawer) && /Fade out/.test(drawer) && /Offset into the song/.test(drawer), 'the selected clip shows volume, fade in, fade out and offset')
      await js(`(() => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
        const vol = document.querySelector('[data-testid=music-selected] input[type=range]'); set.call(vol, '0.25'); vol.dispatchEvent(new Event('input', { bubbles: true }))
        const fin = document.querySelector('[data-testid=music-fade-in]'); set.call(fin, '0.5'); fin.dispatchEvent(new Event('input', { bubbles: true }))
        return true })()`)
      await sleep(150)
      c = await clips()
      check(c[0].volume === 0.25 && c[0].fadeIn === 15, `the drawer's boxes change the clip (volume ${c[0].volume}, fade in ${c[0].fadeIn} frames)`)
      await js(`(() => { const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
        const fin = document.querySelector('[data-testid=music-fade-in]'); set.call(fin, 'abc'); fin.dispatchEvent(new Event('input', { bubbles: true })); fin.blur(); return true })()`)
      check((await clips())[0].fadeIn === 15, 'a half-typed value in a number box changes nothing')

      // ---------- preview playback ----------
      const dbg = () => js(`({ frame: ${S}.currentFrame, playing: ${S}.isPlaying, els: window.__kaka.musicDebug() })`)
      await js(`(${S}.setCurrentFrame(100), ${S}.togglePlay(), true)`)
      await sleep(900)
      let p = await dbg()
      let el = p.els.find((e) => e.id === A2 && !e.paused)
      const wantA2 = 2 + (p.frame - 60) / 30
      check(!!el && Math.abs(el.currentTime - wantA2) < 0.25 && Math.abs(el.volume - 1) < 0.01 && !p.els.some((e) => e.id === A1 && !e.paused) && !p.els.some((e) => e.id === B && !e.paused),
        `playing from the middle of a clip starts it at the right place (frame ${p.frame}: song at ${el ? el.currentTime.toFixed(2) : '?'} s, expected ${wantA2.toFixed(2)} s)`)
      check(p.playing && p.frame > 105, `the playhead moves with the music (frame ${p.frame})`)
      // Jump into the crossfade while playing: both songs play, each part-way down
      await js(`(${S}.setCurrentFrame(160), true)`)
      await sleep(500)
      p = await dbg()
      const ea = p.els.find((e) => e.id === A2)
      const eb = p.els.find((e) => e.id === B)
      const fa = Math.sin(((180 - p.frame) / 30) * Math.PI / 2)
      const fb = Math.sin(((p.frame - 150) / 30) * Math.PI / 2)
      check(p.frame < 180 && ea && eb && !ea.paused && !eb.paused && Math.abs(ea.volume - fa) < 0.12 && Math.abs(eb.volume - fb) < 0.12 && Math.abs(eb.currentTime - (p.frame - 150) / 30) < 0.25,
        `in the crossfade both songs play, A at ${ea ? ea.volume.toFixed(2) : '?'} and B at ${eb ? eb.volume.toFixed(2) : '?'} (frame ${p.frame}, expected ${fa.toFixed(2)} / ${fb.toFixed(2)})`)
      // Past every clip: nothing plays
      await js(`(${S}.setCurrentFrame(300), true)`)
      await sleep(400)
      p = await dbg()
      check(p.els.every((e) => e.paused), 'where there is no clip, no music plays')
      // L twice = double speed; the music follows
      await js(`(${S}.setIsPlaying(false), ${S}.setCurrentFrame(70), ${S}.shuttle(1), ${S}.shuttle(1), true)`)
      await sleep(600)
      p = await dbg()
      el = p.els.find((e) => e.id === A2 && !e.paused)
      check(!!el && el.rate === 2 && Math.abs(el.currentTime - (2 + (p.frame - 60) / 30)) < 0.4, `shuttle at 2x plays the clip at 2x from the right place (rate ${el ? el.rate : '?'})`)
      // J = backwards: no sound (audio cannot play in reverse), the playhead still moves
      await js(`(${S}.setIsPlaying(false), ${S}.setCurrentFrame(120), ${S}.shuttle(-1), true)`)
      await sleep(400)
      p = await dbg()
      check(p.playing && p.frame < 120 && p.els.every((e) => e.paused), `shuttling backwards is silent (frame ${p.frame})`)
      // Loop: at the end of the video the music starts again from the first clip
      await js(`(${S}.setIsPlaying(false), ${S}.setLoop(true), ${S}.setCurrentFrame(352), ${S}.togglePlay(), true)`)
      await sleep(1100)
      p = await dbg()
      el = p.els.find((e) => e.id === A1 && !e.paused)
      check(p.playing && p.frame < 60 && !!el && Math.abs(el.currentTime - p.frame / 30) < 0.25 && el.volume <= 0.26, `looping starts the first clip again (frame ${p.frame}, song at ${el ? el.currentTime.toFixed(2) : '?'} s, volume ${el ? el.volume.toFixed(2) : '?'})`)
      await js(`(${S}.setIsPlaying(false), ${S}.setLoop(false), ${S}.setCurrentFrame(0), true)`)
      await sleep(200)
      check((await dbg()).els.every((e) => e.paused), 'pausing stops the music')

      // ---------- save, reopen ----------
      const before = await clips()
      await js(`(document.activeElement && document.activeElement.blur(), true)`)
      await key('S', 'control')
      check(await waitFor(`/Saved music\\.kaka\\.json/.test(document.querySelector('[role=status],[role=alert]')?.textContent || '')`, 8000), 'Ctrl+S saves the project')
      const saved = JSON.parse(fs.readFileSync(PROJECT, 'utf8'))
      check(saved.version === 3 && saved.musicClips.length === 3 && saved.musicClips[0].src === 'song a.wav' && saved.musicClips[2].src === 'song b.wav' && !('audioPath' in saved) && !('bgmStartSec' in saved),
        `the file is version 3 with clip files saved relative to the project (${saved.musicClips.map((x) => x.src).join(', ')})`)
      await js(`(${S}.setMusicClips([]), true)`)
      win.webContents.send('project:open-request', PROJECT)
      check(await waitFor(`${S}.musicClips.length === 3 && ${S}.past.length === 0`, 8000), 'the saved project opens again')
      const after = await clips()
      check(JSON.stringify(after) === JSON.stringify(before), 'every clip comes back exactly as it was saved (position, offset, length, volume, fades)')
      check(!(await js(`document.title`)).startsWith('•'), 'a reopened project has no unsaved changes')

      // ---------- export: whole timeline ----------
      let res = await exportTo(EXPORTS.whole, 'all')
      check(/Exported/.test(res) && fs.existsSync(EXPORTS.whole), `whole timeline exported (${res.slice(0, 80)})`)
      if (fs.existsSync(EXPORTS.whole)) {
        const f = EXPORTS.whole
        const ref = level(f, FA, 3, 4.5) // A at full volume
        check(ref > -32, `tone A is heard early (${db(ref)} dB at 3 to 4.5 s)`)
        check(level(f, FB, 3, 4.5) < ref - 30, `tone B is not heard there (${db(level(f, FB, 3, 4.5))} dB)`)
        const quiet = level(f, FA, 0.8, 1.8)
        check(Math.abs(quiet - (ref - 12.04)) < 1.5, `the first piece plays at its own 25% volume (${db(quiet - ref)} dB against the next piece, expected -12.0)`)
        const fadeStart = level(f, FA, 0.02, 0.12)
        check(fadeStart < quiet - 8, `its fade in starts from near silence (${db(fadeStart - quiet)} dB in the first tenth of a second)`)
        const xa = level(f, FA, 5.4, 5.6)
        const xb = level(f, FB, 5.4, 5.6)
        check(Math.abs(xa - (ref - 3)) < 2 && Math.abs(xb - (ref - 3)) < 2, `both tones are heard half-way through the crossfade (A ${db(xa - ref)} dB, B ${db(xb - ref)} dB, expected about -3 each)`)
        const a0 = level(f, FA, 5.0, 5.15)
        const a1 = level(f, FA, 5.85, 6.0)
        const b0 = level(f, FB, 5.0, 5.15)
        const b1 = level(f, FB, 5.85, 6.0)
        check(a0 > a1 + 8 && b1 > b0 + 8, `during the crossfade A goes down (${db(a0 - ref)} to ${db(a1 - ref)} dB) while B comes up (${db(b0 - ref)} to ${db(b1 - ref)} dB)`)
        const late = level(f, FB, 6.5, 8.5)
        check(Math.abs(late - ref) < 1.5 && level(f, FA, 6.5, 8.5) < ref - 30, `tone B alone is heard late (${db(late)} dB at 6.5 to 8.5 s, A at ${db(level(f, FA, 6.5, 8.5))} dB)`)
        const gap = level(f, null, 9.3, 11.7)
        check(gap < -70, `silence where there is no clip (${db(gap)} dB at 9.3 to 11.7 s)`)
      }

      // ---------- export: selected slide only (slide 2 = 3 s to 6 s) ----------
      await js(`(${S}.selectSlide('s2'), true)`)
      res = await exportTo(EXPORTS.slide, 'selected')
      check(/Exported/.test(res) && fs.existsSync(EXPORTS.slide), `selected slide exported (${res.slice(0, 80)})`)
      if (fs.existsSync(EXPORTS.slide)) {
        const f = EXPORTS.slide
        check(Math.abs(duration(f) - 3) < 0.15, `the file is the slide's 3 seconds (${duration(f)} s)`)
        const ref = level(f, FA, 0.3, 1.7)
        check(ref > -32 && level(f, FB, 0.3, 1.7) < ref - 30, `it starts with tone A from the middle of the song (${db(ref)} dB), no B yet`)
        const xa = level(f, FA, 2.4, 2.6)
        const xb = level(f, FB, 2.4, 2.6)
        check(Math.abs(xa - (ref - 3)) < 2 && Math.abs(xb - (ref - 3)) < 2, `and ends in the crossfade, at the same point as in the whole video (A ${db(xa - ref)} dB, B ${db(xb - ref)} dB)`)
      }

      // ---------- ranges decode only what they need; a missing file is named ----------
      const mixTry = (range) => js(`(() => { const s = ${S}
        const gone = { id: 'gone', src: 'media://local?path=' + encodeURIComponent(${JSON.stringify(path.join(OUT, 'gone.wav'))}), start: 300, offsetSec: 0, duration: 30, volume: 1, fadeIn: 0, fadeOut: 0 }
        return window.__kaka.renderMixedAudioWav(s.slides, 30, { sfxEnabled: false, sfxVolume: 0, bgmVolume: 1, musicClips: [...s.musicClips, gone], range: ${JSON.stringify(range)} }).then((b) => 'ok ' + b.length, (e) => 'error: ' + e.message) })()`)
      const inRange = await mixTry({ from: 90, to: 180 })
      const outRange = await mixTry({ from: 270, to: 360 })
      check(/^ok/.test(inRange), `a clip outside the exported range is not read at all (${inRange.slice(0, 60)})`)
      check(/Could not read the music "gone\.wav"/.test(outRange) && /still exists/.test(outRange), `a missing song stops the export and is named (${outRange.slice(0, 110)})`)

      // ---------- Replace file: another song in the same place ----------
      pickedFiles = [path.join(OUT, 'old.wav')]
      await js(`(${S}.selectMusicClip(${JSON.stringify(B)}), true)`)
      await sleep(150)
      const wasB = (await clips()).find((x) => x.id === B)
      check(await press('music-replace'), 'the selected clip offers "Replace file"')
      await waitFor(`/old\.wav/.test(${S}.musicClips.find((x) => x.id === ${JSON.stringify(B)}).src)`, 6000)
      const nowB = (await clips()).find((x) => x.id === B)
      check(/old\.wav/.test(nowB.src) && nowB.start === wasB.start && nowB.duration === wasB.duration && nowB.fadeIn === wasB.fadeIn, 'the clip plays the new file from the same place, with the same fades')
      await js(`(${S}.undo(), true)`)
      check(/song%20b\.wav/.test((await clips()).find((x) => x.id === B).src), 'and undo puts the old song back')

      // ---------- a long export (over 3 minutes: whole files are decoded, each once) ----------
      const MIX_TOOLS = `const mu = (p) => 'media://local?path=' + encodeURIComponent(p)
        const pcmOf = (bytes) => new Int16Array(bytes.slice(44).buffer)
        // Strength of one pitch between two times (0 = absent, about 0.105 = a full-volume test tone)
        const amp = (pcm, f, t0, t1) => { const i0 = Math.floor(t0 * 48000), i1 = Math.floor(t1 * 48000); let re = 0, im = 0
          for (let i = i0; i < i1; i++) { const v = pcm[i * 2] / 32768, ph = (2 * Math.PI * f * i) / 48000; re += v * Math.cos(ph); im -= v * Math.sin(ph) }
          return (2 * Math.hypot(re, im)) / (i1 - i0) }
        const clip = (id, file, start, duration, extra) => Object.assign({ id, src: mu(${JSON.stringify(OUT.replace(/\\/g, '/'))} + '/' + file), start, offsetSec: 0, duration, volume: 1, fadeIn: 0, fadeOut: 0 }, extra)`
      const long = await js(`(async () => { ${MIX_TOOLS}
        const slides = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ id: 'L' + n, preset: 'black', durationFrames: 900, text: '' }))
        const musicClips = [clip('l1', 'song a.wav', 0, 180), clip('l3', 'song a.wav', 3000, 60, { offsetSec: 3 }), clip('l2', 'song b.wav', 5400, 120, { offsetSec: 1, volume: 0.5 })]
        const t0 = performance.now()
        const pcm = pcmOf(await window.__kaka.renderMixedAudioWav(slides, 30, { sfxEnabled: false, sfxVolume: 0, bgmVolume: 1, bgmFadeOut: false, musicClips }))
        return { ms: Math.round(performance.now() - t0), sec: pcm.length / 2 / 48000,
          a1: amp(pcm, ${FA}, 1, 2), b1: amp(pcm, ${FB}, 1, 2), a100: amp(pcm, ${FA}, 100.2, 101.8), gapA: amp(pcm, ${FA}, 102.3, 103.3), gap50: amp(pcm, ${FA}, 50, 51) + amp(pcm, ${FB}, 50, 51),
          b181: amp(pcm, ${FB}, 180.3, 183.7), a181: amp(pcm, ${FA}, 180.3, 183.7), after: amp(pcm, ${FB}, 184.3, 185.3) } })()`)
      check(Math.abs(long.sec - 210) < 0.01 && long.a1 > 0.09 && long.b1 < 0.002 && Math.abs(long.a100 / long.a1 - 1) < 0.05 && long.gapA < 0.002 && long.gap50 < 0.002,
        `a 3.5-minute mix (${long.ms} ms) has the first song at the start and again at 1:40, silence between (${long.a1.toFixed(3)}, ${long.a100.toFixed(3)}, ${long.gap50.toFixed(4)})`)
      check(Math.abs(long.b181 / long.a1 - 0.5) < 0.04 && long.a181 < 0.002 && long.after < 0.002, `and the second song at 3:00 at its own 50% volume, ending with its clip (${(long.b181 / long.a1).toFixed(2)} of full volume)`)

      // ---------- the voiceover lowers ALL the music ----------
      const duck = await js(`(async () => { ${MIX_TOOLS}
        const slides = [{ id: 'D1', preset: 'black', durationFrames: 120, text: '' }]
        const musicClips = [clip('d1', 'song a.wav', 0, 120), clip('d2', 'song b.wav', 0, 120)]
        const voice = (on) => ({ src: mu(${JSON.stringify(path.join(ROOT, 'tests', 'fixtures', 'speech.wav').replace(/\\/g, '/'))}), volume: 0, offsetSec: 0, duck: on, duckAmount: 0.1 })
        const mix = async (on) => pcmOf(await window.__kaka.renderMixedAudioWav(slides, 30, { sfxEnabled: false, sfxVolume: 0, bgmVolume: 1, bgmFadeOut: false, musicClips, voice: voice(on) }))
        const off = await mix(false), on = await mix(true)
        return { a: amp(on, ${FA}, 1, 3) / amp(off, ${FA}, 1, 3), b: amp(on, ${FB}, 1, 3) / amp(off, ${FB}, 1, 3) } })()`)
      check(duck.a < 0.6 && duck.b < 0.6 && Math.abs(duck.a - duck.b) < 0.05, `while the voice speaks, both overlapping songs are lowered together (to ${(duck.a * 100).toFixed(0)}% and ${(duck.b * 100).toFixed(0)}%)`)

      // ---------- a project from before music clips ----------
      win.webContents.send('project:open-request', OLD_PROJECT)
      check(await waitFor(`${S}.slides.length === 1 && ${S}.musicClips.length === 1`, 8000), 'an older project (one music file) opens')
      c = await clips()
      check(c[0].start === 0 && c[0].offsetSec === 2 && c[0].volume === 1 && c[0].fadeIn === 0 && c[0].fadeOut === 0 && /old\.wav/.test(c[0].src), `its music is one clip from frame 0 with the same skip (${c[0].offsetSec} s)`)
      check(!(await js(`document.title`)).startsWith('•'), 'opening it does not count as an unsaved change')
      await waitFor(`(() => { const el = document.querySelector('[data-music-clip]'); const strip = document.querySelector('[data-slide-clip="0"]'); return el && strip && Math.abs(el.getBoundingClientRect().width / strip.getBoundingClientRect().width - 0.5) < 0.03 })()`, 8000)
      const widths = await js(`[document.querySelector('[data-music-clip]').getBoundingClientRect().width, document.querySelector('[data-slide-clip="0"]').getBoundingClientRect().width]`)
      check(Math.abs(widths[0] / widths[1] - 0.5) < 0.03, `the lane draws it to the end of its file (3 of the video's 6 seconds: ${(widths[0] / widths[1]).toFixed(2)})`)
      res = await exportTo(EXPORTS.old, 'all')
      check(/Exported/.test(res) && fs.existsSync(EXPORTS.old), `older project exported (${res.slice(0, 80)})`)
      if (fs.existsSync(EXPORTS.old)) {
        const f = EXPORTS.old
        const hi = level(f, FOLD, 0.3, 2.7)
        check(hi > -32 && level(f, FA, 0.3, 2.7) < hi - 30, `it sounds as before: the song starts 2 s in (${db(hi)} dB of the later pitch from the first second, none of the earlier one)`)
        check(level(f, null, 3.3, 5.7) < -70, `and runs to the end of the file, then silence (${db(level(f, null, 3.3, 5.7))} dB)`)
      }
    } catch (err) {
      check(false, `crashed: ${err && err.stack ? err.stack : err}`)
    }
    console.log(failed ? '\nMUSIC E2E FAILED' : `\nMUSIC E2E PASSED - files in ${OUT}`)
    app.exit(failed ? 1 : 0)
  })
})
