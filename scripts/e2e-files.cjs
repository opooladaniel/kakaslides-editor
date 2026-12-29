/*
 * End-to-end test for a project's files on disk:
 *   - a project whose pictures and sounds moved says so, and offers to find them
 *   - "Find…" replaces one file; "Look in a folder…" finds the rest by name
 *   - "Collect files into the project folder" copies everything next to the project and saves
 *
 *   electron scripts/e2e-files.cjs     (after `npx electron-vite build`)
 */
const path = require('path')
const fs = require('fs')
const os = require('os')
const { execFileSync } = require('child_process')
const { app } = require('electron')
const { onConsole } = require('./lib/test-env.cjs')

const ROOT = path.join(__dirname, '..')
const OUT = path.join(os.tmpdir(), 'kakaslides-e2e-files')
fs.rmSync(OUT, { recursive: true, force: true })
const PROJ = path.join(OUT, 'my project')
const LIB = path.join(OUT, 'library')
const MOVED = path.join(OUT, 'new drive', 'assets', 'library')
fs.mkdirSync(PROJ, { recursive: true })
fs.mkdirSync(LIB, { recursive: true })
const ffmpeg = require('ffmpeg-static')
const ff = (args) => execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'pipe' })
ff(['-f', 'lavfi', '-i', 'color=c=0x204060:s=640x360', '-frames:v', '1', path.join(LIB, 'scene.png')])
ff(['-f', 'lavfi', '-i', 'color=c=0xc03020:s=200x200', '-frames:v', '1', path.join(LIB, 'logo.png')])
ff(['-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-ar', '48000', path.join(LIB, 'song.wav')])
ff(['-f', 'lavfi', '-i', 'sine=frequency=220:duration=4', '-ar', '48000', path.join(LIB, 'voice.wav')])
const projectFile = path.join(PROJ, 'story.kaka.json')
const abs = (f) => path.join(LIB, f)
fs.writeFileSync(
  projectFile,
  JSON.stringify({
    version: 3,
    fps: 30,
    aspect: '16:9',
    slides: [
      { id: 'a', preset: 'scene', durationFrames: 60, text: 'Scene', bgImageSrc: abs('scene.png') },
      { id: 'b', preset: 'black', durationFrames: 60, text: 'Two' }
    ],
    layers: [{ id: 'l1', kind: 'image', start: 0, duration: 120, x: 0.85, y: 0.15, scale: 1, rotation: 0, opacity: 1, src: abs('logo.png'), width: 0.15 }],
    musicClips: [
      { id: 'm1', src: abs('song.wav'), start: 0, offsetSec: 0, duration: 60, volume: 1, fadeIn: 0, fadeOut: 0 },
      { id: 'm2', src: abs('song.wav'), start: 60, offsetSec: 2, duration: 60, volume: 1, fadeIn: 0, fadeOut: 0 }
    ],
    voicePath: abs('voice.wav'),
    sfxEnabled: true, sfxVolume: 0.7, bgmVolume: 0.5, bgmFadeOut: true, voiceVolume: 1, voiceOffsetSec: 0, duckMusic: true, duckAmount: 0.3, musicMuted: true,
    captions: [], markers: []
  })
)
// The library moves to another place (a renamed drive, a tidied folder…)
fs.mkdirSync(path.dirname(MOVED), { recursive: true })
fs.renameSync(LIB, MOVED)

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
    if (level >= 3 && !/Failed to load resource|ERR_FILE_NOT_FOUND|404/.test(message)) console.log('      [renderer error]', message.slice(0, 400))
  })
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(`(async () => { ${code} })()`, true)
    const used = () =>
      js(`const st = window.__kaka.useEditorStore.getState()
        const p = (u) => u ? decodeURIComponent(u.replace('media://local?path=', '')) : null
        return { scene: p(st.slides[0].bgImageSrc), logo: p(st.layers[0]?.src), songs: st.musicClips.map((c) => p(c.src)), voice: p(st.voiceSrc) }`)
    const norm = (p) => (p || '').replace(/\\/g, '/').toLowerCase()
    const inDir = (p, dir) => norm(p).startsWith(norm(dir) + '/')
    try {
      win.setContentSize(1440, 900)
      await sleep(800)
      await js(`window.confirm = () => true; window.__kakaOpen = window.projectApi.loadProject`)
      // Open the project the way "Open…" does, but without the file dialog
      win.webContents.send('project:open-request', projectFile)
      await sleep(300)
      let notice = ''
      for (let i = 0; i < 60; i++) {
        notice = await js(`return document.querySelector('#root [role=status], #root [role=alert]')?.textContent ?? ''`)
        if (/Missing file/.test(notice)) break
        await sleep(200)
      }
      const lanes = await js(`const s = window.__kaka.useEditorStore.getState(); return [s.musicMuted, s.voiceMuted]`)
      check(lanes[0] === true && lanes[1] === false, `a lane switched off on the timeline comes back switched off when the project is opened (music ${lanes[0]}, voice ${lanes[1]})`)
      check(/Missing files: /.test(notice) && /scene\.png/.test(notice) && /Find them/.test(notice), `opening a project whose files moved says so: ${notice.replace('✕', '').slice(0, 130)}`)
      await js(`[...document.querySelectorAll('#root [role=status] button, #root [role=alert] button')].find((b) => /Find them/.test(b.textContent)).click(); await new Promise((r) => setTimeout(r, 600))`)
      let rows = await js(`return [...document.querySelectorAll('[data-testid=missing-row]')].map((r) => r.innerText.split(String.fromCharCode(10)).join(' | '))`)
      check(rows.length === 4 && rows.some((r) => /song\.wav/.test(r) && /used 2 times/.test(r)) && rows.some((r) => /voice\.wav/.test(r) && /voiceover/.test(r)), `the dialog lists them: ${rows.join(' ; ').slice(0, 260)}`)
      await win.webContents.capturePage().then((img) => fs.writeFileSync(path.join(OUT, 'missing.png'), img.toPNG()))

      // One file by hand
      process.env.KAKA_PICK_FILE = path.join(MOVED, 'logo.png')
      await js(`document.querySelector('[aria-label="Find logo.png"]').click(); await new Promise((r) => setTimeout(r, 500))`)
      rows = await js(`return [...document.querySelectorAll('[data-testid=missing-row]')].map((r) => r.innerText)`)
      let u = await used()
      check(rows.length === 3 && norm(u.logo) === norm(path.join(MOVED, 'logo.png')), '"Find…" swaps one file, and it leaves the list')

      // The rest by folder: two levels above where they are
      process.env.KAKA_FIND_DIR = path.join(OUT, 'new drive')
      await js(`document.querySelector('[data-testid=missing-folder]').click()
        for (let i = 0; i < 50 && !document.querySelector('[data-testid=missing-note]'); i++) await new Promise((r) => setTimeout(r, 100))
        await new Promise((r) => setTimeout(r, 300))`)
      const note = await js(`return { note: document.querySelector('[data-testid=missing-note]')?.textContent ?? '', rows: document.querySelectorAll('[data-testid=missing-row]').length, title: document.querySelector('[data-testid=missing-dialog] h2').textContent }`)
      u = await used()
      check(/Found all 3/.test(note.note) && note.rows === 0 && /No missing files/.test(note.title), `"Look in a folder…" finds the rest by name, sub-folders included: ${note.note}`)
      check(inDir(u.scene, MOVED) && u.songs.every((x) => inDir(x, MOVED)) && inDir(u.voice, MOVED), 'the scene, both music clips and the voiceover point at the files in their new place')
      await js(`document.querySelector('[data-testid=missing-done]').click(); await new Promise((r) => setTimeout(r, 300))`)
      const inert = await js(`return !!document.querySelector('#root > div').inert`)
      check(!inert, 'closing the dialog gives the editor back')

      // Collect everything next to the project
      await js(`document.querySelector('[data-testid=file-menu]').click(); await new Promise((r) => setTimeout(r, 200)); document.querySelector('[data-testid=menu-collect]').click()`)
      for (let i = 0; i < 80; i++) {
        notice = await js(`return document.querySelector('#root [role=status], #root [role=alert]')?.textContent ?? ''`)
        if (/now in|already|Could not/.test(notice)) break
        await sleep(150)
      }
      const media = path.join(PROJ, 'media')
      const copied = fs.existsSync(media) ? fs.readdirSync(media).sort() : []
      check(/4 files/.test(notice) && /was saved/.test(notice), `"Collect files": ${notice.replace('✕', '').slice(0, 150)}`)
      check(JSON.stringify(copied) === JSON.stringify(['logo.png', 'scene.png', 'song.wav', 'voice.wav']), `the files are copied into the project's media folder: ${copied.join(', ')}`)
      check(fs.existsSync(path.join(MOVED, 'song.wav')), 'the originals are left where they were')
      u = await used()
      check(inDir(u.scene, media) && inDir(u.logo, media) && u.songs.every((x) => inDir(x, media)) && inDir(u.voice, media), 'the project now uses the copies')
      const disk = JSON.parse(fs.readFileSync(projectFile, 'utf8'))
      const rel = (p) => String(p).replace(/\\/g, '/')
      check(disk.musicMuted === true && disk.voiceMuted === false, `and it is written back into the project file (musicMuted ${disk.musicMuted}, voiceMuted ${disk.voiceMuted})`)
      check(rel(disk.slides[0].bgImageSrc) === 'media/scene.png' && rel(disk.musicClips[1].src) === 'media/song.wav' && rel(disk.voicePath) === 'media/voice.wav' && rel(disk.layers[0].src) === 'media/logo.png',
        `the saved project file points into its own folder (${rel(disk.slides[0].bgImageSrc)}, ${rel(disk.voicePath)}): the folder can be moved as one piece`)
      await js(`document.querySelector('[data-testid=file-menu]').click(); await new Promise((r) => setTimeout(r, 200)); document.querySelector('[data-testid=menu-collect]').click(); await new Promise((r) => setTimeout(r, 800))`)
      notice = await js(`return document.querySelector('#root [role=status], #root [role=alert]')?.textContent ?? ''`)
      check(/already in its folder/.test(notice) && fs.readdirSync(media).length === 4, 'collecting again copies nothing twice')

      // A save that fails after the copy is not reported as saved
      const fsp = require('fs/promises')
      const realRename = fsp.rename
      fsp.rename = async (from, to) => {
        if (String(to).endsWith('story.kaka.json')) throw new Error('ENOSPC: no space left on device')
        return realRename(from, to)
      }
      await js(`const st = window.__kaka.useEditorStore.getState()
        st.updateSlide(st.slides[0].id, { bgImageSrc: 'media://local?path=' + encodeURIComponent(${JSON.stringify(path.join(MOVED, 'scene.png'))}) })
        await new Promise((r) => setTimeout(r, 200))
        document.querySelector('[data-testid=file-menu]').click(); await new Promise((r) => setTimeout(r, 200)); document.querySelector('[data-testid=menu-collect]').click()`)
      for (let i = 0; i < 80; i++) {
        notice = await js(`return document.querySelector('#root [role=status], #root [role=alert]')?.textContent ?? ''`)
        if (/now in|already|Could not|Save failed/.test(notice)) break
        await sleep(150)
      }
      await sleep(400)
      notice = await js(`return document.querySelector('#root [role=status], #root [role=alert]')?.textContent ?? ''`)
      fsp.rename = realRename
      check(/Save failed/.test(notice) && /no space left/.test(notice) && !/was saved/.test(notice) && !/Error invoking/.test(notice), `a save that fails after collecting says so, with the reason: ${notice.replace('✕', '').slice(0, 120)}`)

      // The whole folder moved: it still opens complete
      const MOVED_PROJ = path.join(OUT, 'handed over')
      fs.cpSync(PROJ, MOVED_PROJ, { recursive: true })
      win.webContents.send('project:open-request', path.join(MOVED_PROJ, 'story.kaka.json'))
      await sleep(1200)
      u = await used()
      notice = await js(`return document.querySelector('#root [role=status], #root [role=alert]')?.textContent ?? ''`)
      check(inDir(u.scene, path.join(MOVED_PROJ, 'media')) && inDir(u.voice, path.join(MOVED_PROJ, 'media')) && !/Missing/.test(notice), 'a copy of the project folder opens complete, with nothing missing')
      await js(`document.querySelector('[data-testid=file-menu]').click(); await new Promise((r) => setTimeout(r, 200)); document.querySelector('[data-testid=menu-missing]').click(); await new Promise((r) => setTimeout(r, 600))`)
      const none = await js(`return document.querySelector('[data-testid=missing-dialog]')?.innerText ?? ''`)
      check(/No missing files/.test(none), '"Find missing files…" on a complete project says there are none')
    } catch (err) {
      check(false, `crashed: ${err && err.stack ? err.stack : err}`)
    }
    console.log(failed ? '\nFILES E2E FAILED' : `\nFILES E2E PASSED - files in ${OUT}`)
    app.exit(failed ? 1 : 0)
  })
})
