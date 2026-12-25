/*
 * Smoke test of the PACKAGED app (what `npm run build:win` / build:linux produces), because a
 * packaged build can break in ways the project folder never shows: FFmpeg and the speech engine
 * must be unpacked from the archive, fonts and sounds must be bundled, paths change.
 *
 *   npm run build:win            (or build:linux)
 *   node scripts/packaged-smoke.cjs [--no-transcribe]
 *
 * Starts the built app with its own throwaway profile, drives it through Chromium's remote
 * debugging port, and checks: it starts, FFmpeg runs (encoder check), an export through the real
 * Export menu produces a correct MP4 with sound, and speech-to-text works (downloads the model
 * into the throwaway profile the first time, as it would for a new user).
 */
const path = require('path')
const fs = require('fs')
const os = require('os')
const { spawn, spawnSync } = require('child_process')

const ROOT = path.join(__dirname, '..')
const unpacked = process.platform === 'win32' ? 'win-unpacked' : process.platform === 'darwin' ? 'mac' : 'linux-unpacked'
// KAKA_SMOKE_APP_DIR points the same checks at an installed copy (the folder with the .exe in it)
const appDir = process.env.KAKA_SMOKE_APP_DIR || path.join(ROOT, 'dist', unpacked)
const exe = path.join(appDir, process.platform === 'win32' ? 'kakaslides-editor.exe' : 'kakaslides-editor')
const resources = path.join(appDir, 'resources')
const OUT = path.join(os.tmpdir(), 'kakaslides-packaged-smoke')
const PORT = 9347
const transcribe = !process.argv.includes('--no-transcribe')

let failed = false
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)
  if (!ok) failed = true
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function main() {
  check(fs.existsSync(exe), `the packaged app exists (${path.relative(ROOT, exe)})`)
  if (failed) return
  if (process.platform === 'win32') {
    // The Visual C++ runtime the speech engine needs travels with the app (scripts/build/after-pack.cjs)
    const engine = path.join(resources, 'app.asar.unpacked', 'node_modules', 'onnxruntime-node', 'bin', 'napi-v6', 'win32', 'x64')
    const runtime = ['vcruntime140.dll', 'vcruntime140_1.dll', 'msvcp140.dll', 'msvcp140_1.dll', 'msvcp140_atomic_wait.dll']
    const absent = runtime.filter((n) => !fs.existsSync(path.join(engine, n)) || !fs.existsSync(path.join(path.dirname(exe), n)))
    check(absent.length === 0, `the Visual C++ runtime is inside the app${absent.length ? ` (missing: ${absent.join(', ')})` : ' (5 files, next to the speech engine and the .exe)'}`)
  }
  const ffmpeg = path.join(resources, 'app.asar.unpacked', 'node_modules', 'ffmpeg-static', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg')
  check(fs.existsSync(ffmpeg), 'FFmpeg is unpacked next to the app archive')
  check(fs.existsSync(path.join(resources, 'app.asar.unpacked', 'node_modules', 'onnxruntime-node')), 'the speech engine is unpacked next to the app archive')

  // A package without its start-up file opens a Windows error box instead of the app. Check the
  // archive first, so a broken build fails here quietly and never puts that box on screen.
  let entry = false
  try {
    const files = require('@electron/asar').listPackage(path.join(resources, 'app.asar'))
    entry = files.some((f) => f.replace(/\\/g, '/').replace(/^\//, '') === 'out/main/index.js')
  } catch (err) {
    console.log(`could not read the app archive: ${err && err.message}`)
  }
  check(entry, 'the app archive contains the start-up file (out/main/index.js)')
  if (failed) return

  fs.mkdirSync(OUT, { recursive: true })
  // A settings folder of its own, emptied first: this is a first launch, as for a new user
  const settingsDir = path.join(OUT, 'settings')
  fs.rmSync(settingsDir, { recursive: true, force: true })
  fs.mkdirSync(settingsDir, { recursive: true })
  // The profile is kept between runs for the speech model (a big download), but not what the
  // window stored: unsaved work from the last run would be offered at launch instead of the start screen
  for (const dir of ['Local Storage', 'Session Storage']) fs.rmSync(path.join(OUT, 'profile', dir), { recursive: true, force: true })
  const mp4 = path.join(OUT, 'packaged.mp4')
  try {
    fs.unlinkSync(mp4)
  } catch {
    /* first run */
  }
  const child = spawn(exe, [`--remote-debugging-port=${PORT}`, `--user-data-dir=${path.join(OUT, 'profile')}`, '--disable-features=CalculateNativeWinOcclusion'], {
    env: { ...process.env, KAKA_EXPORT_PATH: mp4, KAKA_LIBRARY_DIR: path.join(OUT, 'library'), KAKA_LOG_DIR: path.join(OUT, 'logs'), KAKA_QUIET_CRASH: '1', KAKA_SETTINGS_DIR: settingsDir },
    stdio: 'ignore'
  })
  try {
    // Find the editor's page
    let target = null
    for (let i = 0; i < 120 && !target; i++) {
      await sleep(500)
      try {
        const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()
        target = list.find((t) => t.type === 'page' && /index\.html/.test(t.url)) || null
      } catch {
        /* not listening yet */
      }
    }
    check(!!target, 'the app starts and opens its window')
    if (!target) return
    const ws = new WebSocket(target.webSocketDebuggerUrl)
    await new Promise((resolve, reject) => {
      ws.onopen = resolve
      ws.onerror = () => reject(new Error('could not connect to the app'))
    })
    let nextId = 0
    const pending = new Map()
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data)
      if (m.id && pending.has(m.id)) {
        pending.get(m.id)(m)
        pending.delete(m.id)
      }
    }
    const send = (method, params) =>
      new Promise((resolve) => {
        const id = ++nextId
        pending.set(id, resolve)
        ws.send(JSON.stringify({ id, method, params }))
      })
    const js = async (expression) => {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })
      if (r.error || r.result.exceptionDetails) throw new Error(JSON.stringify(r.error || r.result.exceptionDetails).slice(0, 600))
      return r.result.result.value
    }
    for (let i = 0; i < 60 && !(await js('!!(window.__kaka && document.querySelector("[data-testid=export-menu]"))')); i++) await sleep(500)
    check(await js('!!window.__kaka'), 'the editor is on screen')
    for (let i = 0; i < 40 && !(await js('!!document.querySelector("[data-testid=start-screen]")')); i++) await sleep(250)
    const start = await js('(document.querySelector("[data-testid=start-screen]") || {}).innerText || ""')
    check(/New project/.test(start) && /Recent projects/.test(start), 'a first launch opens on the start screen')
    await js('document.querySelector("[data-testid=start-close]") && document.querySelector("[data-testid=start-close]").click()')
    await sleep(400)
    const about = await js('window.appApi.info()')
    check(about.version === require(path.join(ROOT, 'package.json')).version, `the app knows its version (${about.version})`)

    const encoders = await js('window.videoApi.hardwareEncoders()')
    check(Array.isArray(encoders), `the bundled FFmpeg runs (graphics-card encoders found: ${encoders.join(', ') || 'none, software encoding'})`)

    const mu = (p) => 'media://local?path=' + encodeURIComponent(p)
    const speech = path.join(ROOT, 'tests', 'fixtures', 'speech.wav')
    const result = await js(`(async () => {
      const { useEditorStore } = window.__kaka
      const wait = (ms) => new Promise((r) => setTimeout(r, ms))
      useEditorStore.setState({ fps: 30, aspect: '16:9', sfxEnabled: true, sfxVolume: 1 })
      useEditorStore.getState().setSlides([
        { id: 'a', preset: 'black', durationFrames: 45, text: 'Packaged build', font: 'mincho', animation: 'rise', sfx: 'ding' },
        { id: 'b', preset: 'red', durationFrames: 30, text: '嘘', sfx: 'shutter' },
        { id: 'c', preset: 'white', durationFrames: 45, text: 'It works', font: 'impact', transition: 'flash', sfx: 'thud' }
      ], { resetHistory: true })
      useEditorStore.getState().setVoiceSrc(${JSON.stringify(mu(speech))})
      await wait(500)
      for (let i = 0; i < 10 && !document.querySelector('[data-testid=queue-add]'); i++) { document.querySelector('[data-testid=export-menu]').click(); await wait(250) }
      const size = [...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.textContent.startsWith('720p')))
      size.value = '720'
      size.dispatchEvent(new Event('change', { bubbles: true }))
      await wait(150)
      ;[...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith('Choose file')).click()
      for (let i = 0; i < 1200; i++) {
        await wait(100)
        const n = document.querySelector('[role=status],[role=alert]')
        if (n && /Exported|failed|cancelled/i.test(n.textContent)) return n.textContent.replace('✕', '').trim()
      }
      return 'timeout'
    })()`)
    check(/Exported/.test(result), `export through the Export menu: ${result}`)
    if (fs.existsSync(mp4)) {
      const info = spawnSync(ffmpeg, ['-hide_banner', '-i', mp4, '-vf', 'signalstats,metadata=print:key=lavfi.signalstats.YMAX', '-f', 'null', '-'], { encoding: 'utf8' }).stderr
      const frames = Number(([...info.matchAll(/frame=\s*(\d+)/g)].pop() || [])[1])
      check(frames === 120, `the MP4 has all 120 frames (got ${frames})`)
      check(/Video: h264.*1280x720/.test(info) && /Audio: aac/.test(info), 'H.264 1280×720 with an AAC sound track')
      const ymax = [...info.matchAll(/YMAX=(\d+)/g)].map((m) => Number(m[1]))
      check(ymax.slice(25, 40).some((v) => v > 180), 'the text is drawn on the black slide (bundled fonts work)')
      const vol = spawnSync(ffmpeg, ['-hide_banner', '-i', mp4, '-vn', '-af', 'volumedetect', '-f', 'null', '-'], { encoding: 'utf8' }).stderr
      const max = Number((/max_volume:\s*(-?[\d.]+)/.exec(vol) || [])[1])
      check(max > -30, `the sound track is not silent (bundled sounds and the voice are mixed in; peak ${max} dB)`)
    } else check(false, 'the exported file is missing')

    if (transcribe) {
      const t0 = Date.now()
      const heard = await js(`(async () => {
        const wait = (ms) => new Promise((r) => setTimeout(r, ms))
        const { useEditorStore } = window.__kaka
        const rail = document.querySelector('[data-rail=captions]')
        if (!rail.classList.contains('is-on')) rail.click()
        await wait(400)
        ;[...document.querySelectorAll('button')].find((b) => b.textContent.trim().startsWith('Transcribe voiceover')).click()
        for (let i = 0; i < 3000; i++) {
          await wait(200)
          const n = document.querySelector('[role=status],[role=alert]')
          if (n && /Transcribed|failed|No speech|could not/i.test(n.textContent)) return { notice: n.textContent.replace('✕', '').trim(), text: useEditorStore.getState().captions.map((c) => c.text).join(' ') }
        }
        return { notice: 'timeout', text: '' }
      })()`)
      check(/Transcribed/.test(heard.notice), `speech-to-text in the packaged app (${((Date.now() - t0) / 1000).toFixed(0)} s, model download included): ${heard.notice.slice(0, 90)}`)
      check(/main character/i.test(heard.text), `it understood the test recording ("${heard.text.slice(0, 70)}…")`)
    }
    const errors = path.join(OUT, 'logs', 'kakaslides-errors.jsonl')
    const logged = fs.existsSync(errors) ? fs.readFileSync(errors, 'utf8').trim().split('\n').filter(Boolean) : []
    check(logged.length === 0, `nothing was written to the error log (${logged.length} entries${logged[0] ? ': ' + logged[0].slice(0, 200) : ''})`)
    ws.close()
  } finally {
    child.kill()
  }
}

main()
  .catch((err) => check(false, `crashed: ${err && err.stack ? err.stack : err}`))
  .finally(() => {
    console.log(failed ? '\nPACKAGED SMOKE FAILED' : '\nPACKAGED SMOKE PASSED')
    process.exit(failed ? 1 : 0)
  })
