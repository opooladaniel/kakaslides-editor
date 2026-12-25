/*
 * End-to-end test for the steady BPM grid with two songs at different speeds: each song is
 * measured for itself and keeps its own tempo.
 *
 *   electron scripts/e2e-tempo.cjs     (after `npx electron-vite build`)
 */
const path = require('path')
const fs = require('fs')
const os = require('os')
const { execFileSync } = require('child_process')
const { app } = require('electron')
const { onConsole } = require('./lib/test-env.cjs')

const ROOT = path.join(__dirname, '..')
const OUT = path.join(os.tmpdir(), 'kakaslides-e2e-tempo')
fs.mkdirSync(OUT, { recursive: true })
const ffmpeg = require('ffmpeg-static')
// Click tracks: a short beep every 0.5 s (120 BPM) and every 0.4 s (150 BPM)
for (const [name, period] of [['slow', 0.5], ['fast', 0.4]])
  execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `aevalsrc=0.8*sin(2*PI*1000*t)*lt(mod(t\\,${period})\\,0.03):d=16:s=48000`, path.join(OUT, `${name}.wav`)])
process.env.KAKA_LIBRARY_DIR = path.join(os.tmpdir(), 'kakaslides-e2e-no-library')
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
    const mu = (f) => 'media://local?path=' + encodeURIComponent(path.join(OUT, f).replace(/\\/g, '/'))
    const tempos = () => js(`const st = window.__kaka.useEditorStore.getState(); return { project: st.bpm, clips: st.musicClips.map((c) => [c.id, c.bpm ?? null]) }`)
    try {
      win.setContentSize(1440, 900)
      await sleep(800)
      await js(`
        const { useEditorStore, setMusicFileSec } = window.__kaka
        const st = useEditorStore.getState()
        useEditorStore.setState({ fps: 30 })
        st.setSlides([{ id: 's', preset: 'black', durationFrames: 900, text: 'Two songs' }], { resetHistory: true })
        for (const s of [${JSON.stringify(mu('slow.wav'))}, ${JSON.stringify(mu('fast.wav'))}]) setMusicFileSec(s, 16)
        const clip = (id, src, start, extra) => ({ id, src, start, offsetSec: 0, duration: 300, volume: 1, fadeIn: 0, fadeOut: 0, ...extra })
        st.setMusicClips([clip('a1', ${JSON.stringify(mu('slow.wav'))}, 0), clip('b', ${JSON.stringify(mu('fast.wav'))}, 300), clip('a2', ${JSON.stringify(mu('slow.wav'))}, 600, { offsetSec: 4 })], { resetHistory: true })
        st.setCurrentFrame(30)
        const beats = () => [...document.querySelectorAll('button')].find((b) => b.textContent.trim() === 'Beats')
        for (let i = 0; i < 100 && !beats(); i++) await new Promise((r) => setTimeout(r, 100))
        await new Promise((r) => setTimeout(r, 2500))
        beats().click()
        await new Promise((r) => setTimeout(r, 300))
        document.querySelector('[data-testid=bpm-grid]').click()
        for (let i = 0; i < 80 && !(useEditorStore.getState().bpm > 0); i++) await new Promise((r) => setTimeout(r, 100))
        await new Promise((r) => setTimeout(r, 300))`)
      let t = await tempos()
      const of = (id) => (t.clips.find((c) => c[0] === id) || [])[1]
      check(Math.abs(of('a1') - 120) < 1.5 && Math.abs(of('b') - 150) < 1.5, `turning the grid on measures each song for itself: ${of('a1')} and ${of('b')} BPM`)
      check(of('a2') === of('a1') && Math.abs(t.project - 120) < 1.5, 'both clips of the first song carry its tempo, which is also the project tempo')
      let ui = await js(`return { value: document.querySelector('[data-testid=bpm-value]').value, song: document.querySelector('[data-testid=bpm-song]')?.textContent ?? '' }`)
      check(Math.abs(Number(ui.value) - 120) < 1.5 && /slow/.test(ui.song), `with the playhead on the first song the Beats menu shows its tempo (${ui.value}): "${ui.song.slice(0, 40)}…"`)
      await js(`window.__kaka.useEditorStore.getState().setCurrentFrame(400); await new Promise((r) => setTimeout(r, 300))`)
      ui = await js(`return { value: document.querySelector('[data-testid=bpm-value]').value, song: document.querySelector('[data-testid=bpm-song]')?.textContent ?? '' }`)
      check(Math.abs(Number(ui.value) - 150) < 1.5 && /fast/.test(ui.song), `on the second song it shows that song's tempo (${ui.value})`)
      await js(`
        const input = document.querySelector('[data-testid=bpm-value]')
        input.focus()
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, '140')
        input.dispatchEvent(new Event('input', { bubbles: true }))
        input.dispatchEvent(new Event('change', { bubbles: true }))
        input.blur()
        await new Promise((r) => setTimeout(r, 400))`)
      t = await tempos()
      check(of('b') === 140 && Math.abs(of('a1') - 120) < 1.5 && Math.abs(t.project - 120) < 1.5, `typing a tempo changes only that song (${of('b')}); the first stays ${of('a1')}`)
      // The grid lines of the two songs are spaced differently on the timeline
      await js(`document.querySelector('[data-testid=bpm-align]').click(); await new Promise((r) => setTimeout(r, 300))`)
      const off = await js(`const st = window.__kaka.useEditorStore.getState(); return st.musicClips.find((c) => c.id === 'b').bpmOffsetSec`)
      check(Math.abs(off - (400 - 300) / 30) < 0.02, `"Put a beat on the playhead" moves that song's grid (a beat at ${off.toFixed(2)} s of the song)`)
    } catch (err) {
      check(false, `crashed: ${err && err.stack ? err.stack : err}`)
    }
    console.log(failed ? '\nTEMPO E2E FAILED' : '\nTEMPO E2E PASSED')
    app.exit(failed ? 1 : 0)
  })
})
