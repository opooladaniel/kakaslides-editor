/*
 * Chaos test: uses the real app at random, the way a careless or curious person would, and checks
 * after every action that nothing crashed, froze or got corrupted.
 *
 * One run = one seed. Run many with `npm run chaos` (scripts/chaos/run.cjs). Env:
 *   CHAOS_SEED     random seed (default: time)
 *   CHAOS_STEPS    actions in this run (default 400)
 *   CHAOS_OUT      folder for reports (default: <tmp>/kakaslides-chaos)
 *
 * Everything that would open a system dialog is answered automatically (with test files from
 * scripts/chaos/fixtures, made on first run, or "cancel"). Whisper transcription is replaced by a
 * fake so nothing is downloaded. On a failure it writes <seed>.json (what broke + every action
 * taken) and <seed>.png, and exits with code 1.
 */
const path = require('path')
const fs = require('fs')
const os = require('os')
const { app, dialog, ipcMain, crashReporter } = require('electron')
const { onConsole } = require('../lib/test-env.cjs')
const { makeFixtures } = require('./fixtures.cjs')

const ROOT = path.join(__dirname, '..', '..')
const SEED = Number(process.env.CHAOS_SEED || Date.now() % 1e9)
const STEPS = Number(process.env.CHAOS_STEPS || 400)
const OUT = process.env.CHAOS_OUT || path.join(os.tmpdir(), 'kakaslides-chaos')
const RUN = path.join(OUT, `run-${SEED}`)
const EXPORTS = path.join(RUN, 'exports')
fs.mkdirSync(EXPORTS, { recursive: true })
const FIX = makeFixtures(path.join(__dirname, 'fixtures'))
// Each run gets its own browser profile, so runs (or the real app) never share caches or storage
app.setPath('userData', path.join(RUN, 'profile'))
// The user's library (templates, looks, brand kit) is this run's own too, never the real one
process.env.KAKA_LIBRARY_DIR = path.join(RUN, 'library')
// Keep crash dumps locally (nothing is uploaded) so a renderer crash can be looked at afterwards
app.setPath('crashDumps', path.join(OUT, 'crash-dumps'))
crashReporter.start({ uploadToServer: false })
// The app's own crash handling must not wait on a dialog, and "Show the error log" must not open
// a file manager on every random click. (Each run's error log is in its profile: profile/logs.)
process.env.KAKA_QUIET_CRASH = '1'
require('electron').shell.showItemInFolder = () => {}

/* ---------- seeded randomness ---------- */
let s = SEED >>> 0 || 1
const rnd = () => {
  s = (s + 0x6d2b79f5) >>> 0
  let t = s
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const pick = (a) => a[Math.floor(rnd() * a.length)]
const int = (lo, hi) => lo + Math.floor(rnd() * (hi - lo + 1))
const chance = (p) => rnd() < p

/* ---------- dialogs answered automatically ---------- */
const fixturesFor = (exts) => FIX.filter((f) => exts.includes(path.extname(f).slice(1).toLowerCase()))
let saves = 0
dialog.showOpenDialog = async (a, b) => {
  const opts = b || a || {}
  if ((opts.properties || []).includes('openDirectory')) return chance(0.2) ? { canceled: true, filePaths: [] } : { canceled: false, filePaths: [EXPORTS] }
  if (chance(0.12)) return { canceled: true, filePaths: [] }
  const exts = (opts.filters || []).flatMap((f) => f.extensions || [])
  let pool = exts.length && chance(0.9) ? fixturesFor(exts) : FIX
  if (!pool.length) pool = FIX
  const n = (opts.properties || []).includes('multiSelections') ? int(1, 6) : 1
  const files = Array.from({ length: n }, () => pick(pool))
  return { canceled: false, filePaths: files }
}
dialog.showSaveDialog = async (a, b) => {
  const opts = b || a || {}
  if (chance(0.12)) return { canceled: true }
  const ext = (opts.filters && opts.filters[0] && opts.filters[0].extensions && opts.filters[0].extensions[0]) || path.extname(opts.defaultPath || '').slice(1) || 'bin'
  const isMedia = ['mp4', 'mov', 'webm', 'gif', 'png'].includes(ext)
  return { canceled: false, filePath: path.join(isMedia ? EXPORTS : RUN, `save-${++saves}.${ext === 'json' ? 'kaka.json' : ext}`) }
}
dialog.showMessageBoxSync = () => (chance(0.5) ? 0 : 1)
dialog.showMessageBox = async () => ({ response: chance(0.5) ? 0 : 1, checkboxChecked: false })
dialog.showErrorBox = () => {}

/* ---------- main-process failures ---------- */
let mainFailure = null
process.on('uncaughtException', (e) => (mainFailure = mainFailure || `main process: ${e && e.stack ? e.stack : e}`))
process.on('unhandledRejection', (e) => (mainFailure = mainFailure || `main process (promise): ${e && e.stack ? e.stack : e}`))

require(path.join(ROOT, 'out/main/index.js'))

// Fake transcription (the real one downloads a model): a few words, after a short wait
app.whenReady().then(() => {
  setTimeout(() => {
    try {
      ipcMain.removeHandler('transcribe:start')
      ipcMain.handle('transcribe:start', async () => {
        await new Promise((r) => setTimeout(r, 300))
        if (chance(0.2)) throw new Error('fake transcription failure')
        const words = ['Fake', 'words', 'from', 'the', 'chaos', 'test.'].map((w, i) => ({ text: w, start: i * 0.4, end: i * 0.4 + 0.35 }))
        return { words, durationSec: 3, model: 'fake' }
      })
    } catch (e) {
      console.log('could not replace transcription:', e)
    }
  }, 50)
})

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const TEXTS = ['', 'Hello', '漢字テスト', '🌸👹🔥', 'a'.repeat(3000), '-1', '0', '99999999', 'NaN', '1e400', '  ', '\n\n\n', '*star* and **double**', '[RED | 3f] 嘘', '<b>html</b>', 'Ω≈ç√∫', '١٢٣ عربى', 'line one\nline two\nline three']
const KEYS = [
  ['Space'], ['Left'], ['Right'], ['Home'], ['End'], ['S'], ['Delete'], ['Backspace'], ['Escape'], ['M'], ['J'], ['K'], ['L'], ['['], [']'], ['Tab'], ['Enter'],
  ['Z', 'control'], ['Z', 'control', 'shift'], ['Y', 'control'], ['D', 'control'], ['C', 'control'], ['V', 'control'], ['A', 'control'], ['S', 'control'], ['L', 'shift'], ['Left', 'shift'], ['Right', 'shift'], ['Up'], ['Down']
]

app.on('browser-window-created', (_e, win) => {
  // CHAOS_OFFSCREEN=1: keep the test window out of the way (off-screen, not in the taskbar)
  if (process.env.CHAOS_OFFSCREEN) {
    win.setSkipTaskbar(true)
    win.on('show', () => win.setPosition(-5000, 0))
    win.setPosition(-5000, 0)
  }
  const log = []
  const consoleErrors = []
  let rendererGone = null
  let unresponsive = false
  onConsole(win.webContents, (level, message, line, source) => {
    if (level >= 3 && !/Failed to load resource|net::ERR|Security Warning|Autofill|DevTools/.test(message)) consoleErrors.push(`${message} (${path.basename(source || '')}:${line})`)
  })
  win.webContents.on('render-process-gone', (_ev, d) => (rendererGone = `renderer crashed: ${d.reason} (exit code ${d.exitCode}); crash dumps in ${path.join(OUT, 'crash-dumps')}`))
  win.on('unresponsive', () => (unresponsive = true))
  win.on('responsive', () => (unresponsive = false))

  const js = (code, ms = 8000) =>
    Promise.race([win.webContents.executeJavaScript(code, true), sleep(ms).then(() => Promise.reject(new Error(`FROZE: no answer in ${ms / 1000}s`)))])

  let failed = false
  const memory = []
  /** Renderer memory in MB (working set), sampled as the run goes */
  const rendererMB = () => {
    const pid = win.webContents.getOSProcessId()
    const m = app.getAppMetrics().find((x) => x.pid === pid)
    return m ? Math.round(m.memory.workingSetSize / 1024) : 0
  }
  const fail = async (kind, message, step) => {
    if (failed) return
    failed = true
    const report = { seed: SEED, step, kind, message, consoleErrors: consoleErrors.slice(-10), memoryMB: memory, actions: log, when: new Date().toISOString() }
    fs.writeFileSync(path.join(OUT, `${SEED}.json`), JSON.stringify(report, null, 1))
    try {
      const img = await Promise.race([win.webContents.capturePage(), sleep(4000).then(() => null)])
      if (img) fs.writeFileSync(path.join(OUT, `${SEED}.png`), img.toPNG())
    } catch {
      /* window may be gone */
    }
    console.log(`FAIL seed ${SEED} step ${step}: ${kind}: ${String(message).split('\n')[0]}`)
    cleanup()
    app.exit(1)
  }
  const cleanup = () => {
    try {
      fs.rmSync(RUN, { recursive: true, force: true })
    } catch {
      /* ignore */
    }
  }

  /* ---------- real mouse / keyboard ---------- */
  const mouse = (type, x, y, extra = {}) => win.webContents.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), ...extra })
  const click = async (x, y, count = 1, button = 'left') => {
    mouse('mouseMove', x, y)
    mouse('mouseDown', x, y, { button, clickCount: count })
    await sleep(15)
    mouse('mouseUp', x, y, { button, clickCount: count })
  }
  const drag = async (x0, y0, x1, y1, steps = 8, modifiers = []) => {
    mouse('mouseMove', x0, y0)
    mouse('mouseDown', x0, y0, { button: 'left', clickCount: 1, modifiers })
    for (let i = 1; i <= steps; i++) {
      mouse('mouseMove', x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps, { modifiers: ['leftButtonDown', ...modifiers] })
      await sleep(16)
    }
    mouse('mouseUp', x1, y1, { button: 'left', clickCount: 1, modifiers })
  }
  const key = async (code, ...modifiers) => {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: code, modifiers })
    if (code.length === 1 && !modifiers.includes('control')) win.webContents.sendInputEvent({ type: 'char', keyCode: modifiers.includes('shift') ? code.toUpperCase() : code.toLowerCase(), modifiers })
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: code, modifiers })
  }
  /** Visible elements matching `sel` with their boxes */
  const targets = (sel) =>
    js(`[...document.querySelectorAll(${JSON.stringify(sel)})].map((el, i) => { const r = el.getBoundingClientRect(); const st = getComputedStyle(el)
      if (r.width < 2 || r.height < 2 || st.visibility === 'hidden' || st.pointerEvents === 'none' || el.closest('[aria-hidden=true]')) return null
      if (r.bottom < 0 || r.right < 0 || r.top > innerHeight || r.left > innerWidth) return null
      const label = (el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || el.dataset.testid || el.tagName).trim().replace(/\\s+/g, ' ').slice(0, 40)
      return { i, x: r.left, y: r.top, w: r.width, h: r.height, label, tag: el.tagName, type: el.type || '' } }).filter(Boolean)`)
  const inside = (t) => ({ x: t.x + t.w * (0.2 + rnd() * 0.6), y: t.y + t.h * (0.2 + rnd() * 0.6) })

  /* ---------- actions ---------- */
  const ACTIONS = [
    [30, 'click a control', async () => {
      // Off-screen runs skip Fullscreen: it would bring the test window onto your screen
      const ts = await targets(`button:not(:disabled)${process.env.CHAOS_OFFSCREEN ? ':not([aria-label="Fullscreen"])' : ''}, [role=tab], [data-rail], input[type=checkbox], [data-layer-clip], [data-music-clip], [data-music-item], [data-marker], [data-slide-clip], .seg button`)
      if (!ts.length) return 'nothing to click'
      const t = pick(ts)
      const p = inside(t)
      await click(p.x, p.y, chance(0.08) ? 2 : 1)
      return `click "${t.label}"`
    }],
    [4, 'right-click or click somewhere random', async () => {
      const [w, h] = win.getContentSize()
      const x = rnd() * w
      const y = rnd() * h
      await click(x, y, 1, chance(0.3) ? 'right' : 'left')
      return `click at ${Math.round(x)},${Math.round(y)}`
    }],
    [10, 'drag a slide clip', async () => {
      const ts = await targets('[data-slide-clip]')
      if (!ts.length) return 'no clips'
      const t = pick(ts)
      const p = inside(t)
      if (process.platform === 'win32') {
        // Dragging a clip starts Windows' own drag-and-drop loop, which only real mouse input can end
        // (synthetic events deadlock it). Exercise selection on Windows; Linux runs cover dragging.
        const mod = pick([[], ['control'], ['shift']])
        mouse('mouseMove', p.x, p.y)
        mouse('mouseDown', p.x, p.y, { button: 'left', clickCount: 1, modifiers: mod })
        mouse('mouseUp', p.x, p.y, { button: 'left', clickCount: 1, modifiers: mod })
        return `${mod.length ? mod[0] + '+' : ''}click clip "${t.label}"`
      }
      const dx = int(-400, 400)
      await drag(p.x, p.y, p.x + dx, p.y + int(-20, 20))
      return `drag clip "${t.label}" by ${dx}px`
    }],
    [10, 'trim a slide', async () => {
      const ts = await targets('[data-trim-handle]')
      if (!ts.length) return 'no trim handles'
      const t = pick(ts)
      const dx = int(-300, 300)
      await drag(t.x + t.w / 2, t.y + t.h / 2, t.x + t.w / 2 + dx, t.y + t.h / 2, 8, chance(0.2) ? ['shift'] : [])
      return `trim by ${dx}px`
    }],
    [6, 'drag a layer or its edge', async () => {
      const ts = await targets('[data-layer-clip]')
      if (!ts.length) return 'no layers'
      const t = pick(ts)
      const x0 = pick([t.x + 2, t.x + t.w - 2, t.x + t.w / 2])
      const dx = int(-300, 300)
      await drag(x0, t.y + t.h / 2, x0 + dx, t.y + t.h / 2 + int(-30, 30))
      return `drag layer "${t.label}" by ${dx}px`
    }],
    [2, 'add music', async () => {
      // Open the Music panel if it is closed, then "Add music" (the file dialog answers with test files, some unreadable)
      let ts = await targets('[data-testid=pick-music]:not(:disabled)')
      if (!ts.length) {
        await js(`(() => { const r = document.querySelector('[data-rail=music]'); r && r.click(); return true })()`)
        await sleep(200)
        ts = await targets('[data-testid=pick-music]:not(:disabled)')
      }
      if (!ts.length) return 'no Add music button'
      const p = inside(ts[0])
      await click(p.x, p.y)
      return 'add music'
    }],
    [6, 'drag a music clip or its edge', async () => {
      const ts = await targets('[data-music-clip]')
      if (!ts.length) return 'no music clips'
      const t = pick(ts)
      const x0 = pick([t.x + 2, t.x + t.w - 2, t.x + t.w / 2])
      const dx = int(-400, 400)
      await drag(x0, t.y + t.h / 2, x0 + dx, t.y + t.h / 2 + int(-30, 30), 8, chance(0.2) ? ['shift'] : [])
      return `drag music clip "${t.label}" by ${dx}px`
    }],
    [6, 'drag on the preview', async () => {
      const ts = await targets('[data-testid=preview-canvas]')
      if (!ts.length) return 'no preview'
      const t = ts[0]
      const a = inside(t)
      await drag(a.x, a.y, a.x + int(-300, 300), a.y + int(-200, 200), 10, chance(0.2) ? ['shift'] : [])
      return 'drag on preview'
    }],
    [4, 'scrub the ruler', async () => {
      const ts = await targets('[data-ruler]')
      if (!ts.length) return 'no ruler'
      const t = ts[0]
      await drag(t.x + rnd() * t.w, t.y + t.h / 2, t.x + rnd() * t.w, t.y + t.h / 2, 12)
      return 'scrub'
    }],
    [4, 'resize a panel', async () => {
      const ts = await targets('[data-splitter]')
      if (!ts.length) return 'no splitters'
      const t = pick(ts)
      const p = { x: t.x + t.w / 2, y: t.y + t.h / 2 }
      if (chance(0.15)) {
        await click(p.x, p.y, 2)
        return 'double-click splitter (reset)'
      }
      const d = int(-900, 900)
      await drag(p.x, p.y, t.w > t.h ? p.x : p.x + d, t.w > t.h ? p.y + d : p.y)
      return `drag splitter by ${d}px`
    }],
    [16, 'press a key', async () => {
      const [k, ...mods] = pick(KEYS)
      const times = chance(0.15) ? int(2, 12) : 1
      for (let i = 0; i < times; i++) await key(k, ...mods)
      return `key ${[...mods, k].join('+')}${times > 1 ? ` ×${times}` : ''}`
    }],
    [7, 'type into a field', async () => {
      // Real key presses, one character at a time (how most people type)
      const ts = await targets('input[type=text], input[type=number], input:not([type]), textarea')
      if (!ts.length) return 'no fields'
      const t = pick(ts)
      const p = inside(t)
      await click(p.x, p.y)
      await key('A', 'control')
      const text = pick(TEXTS.filter((x) => x.length <= 40))
      if (!text) await key('Backspace')
      for (const ch of text) {
        if (ch === '\n') await key('Enter')
        else win.webContents.sendInputEvent({ type: 'char', keyCode: ch })
      }
      if (chance(0.5)) await key(pick(['Enter', 'Tab', 'Escape']))
      return `type ${JSON.stringify(text)} into ${t.tag.toLowerCase()} "${t.label}"`
    }],
    [3, 'type via an input method', async () => {
      // How Japanese/Chinese/emoji keyboards and pasted dictation deliver text: one committed string
      const ts = await targets('input[type=text], input[type=number], input:not([type]), textarea')
      if (!ts.length) return 'no fields'
      const t = pick(ts)
      const p = inside(t)
      await click(p.x, p.y)
      await key('A', 'control')
      const text = pick(TEXTS)
      win.webContents.insertText(text)
      if (chance(0.5)) await key(pick(['Enter', 'Tab', 'Escape']))
      return `IME-type ${JSON.stringify(text.slice(0, 30))}${text.length > 30 ? `… (${text.length} chars)` : ''} into ${t.tag.toLowerCase()} "${t.label}"`
    }],
    [7, 'choose in a dropdown', async () => {
      const r = await js(`(() => { const sels = [...document.querySelectorAll('select')].filter((s) => s.offsetParent && !s.disabled)
        if (!sels.length) return null
        const sel = sels[Math.floor(${rnd()} * sels.length)]
        const opt = sel.options[Math.floor(${rnd()} * sel.options.length)]
        if (!opt) return null
        const set = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set
        set.call(sel, opt.value); sel.dispatchEvent(new Event('change', { bubbles: true }))
        return (sel.getAttribute('aria-label') || sel.parentElement.textContent || '').trim().slice(0, 30) + ' = ' + opt.textContent.trim().slice(0, 30) })()`)
      return r ? `select ${r}` : 'no dropdowns'
    }],
    [6, 'move a slider', async () => {
      const ts = await targets('input[type=range]')
      if (!ts.length) return 'no sliders'
      const t = pick(ts)
      const y = t.y + t.h / 2
      if (chance(0.5)) {
        await drag(t.x + rnd() * t.w, y, t.x + (chance(0.3) ? (chance(0.5) ? -50 : t.w + 50) : rnd() * t.w), y)
        return `drag slider "${t.label}"`
      }
      await click(t.x + rnd() * t.w, y)
      return `click slider "${t.label}"`
    }],
    [3, 'scroll / zoom', async () => {
      const ts = await targets('[data-ruler], [data-testid=preview-canvas], [data-slide-clip]')
      if (!ts.length) return 'nothing to scroll'
      const p = inside(pick(ts))
      win.webContents.sendInputEvent({ type: 'mouseWheel', x: Math.round(p.x), y: Math.round(p.y), deltaX: 0, deltaY: int(-600, 600), modifiers: chance(0.5) ? ['control'] : [] })
      return 'wheel'
    }],
    [3, 'undo/redo spam', async () => {
      const n = int(5, 30)
      const redo = chance(0.4)
      for (let i = 0; i < n; i++) await key('Z', 'control', ...(redo ? ['shift'] : []))
      return `${redo ? 'redo' : 'undo'} ×${n}`
    }],
    [2, 'resize the window', async () => {
      const w = int(700, 1920)
      const h = int(450, 1080)
      win.setSize(w, h)
      return `window ${w}×${h}`
    }],
    [2, 'edit the script', async () => {
      await js(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Script'); b && b.click(); return true })()`)
      await sleep(150)
      const ts = await targets('textarea')
      if (!ts.length) return 'no script box'
      const p = inside(ts[0])
      await click(p.x, p.y)
      if (chance(0.5)) await key('A', 'control')
      const text = pick(['[RED | 3f] 嘘\n[BLACK | 1s | anim:typewriter] Hello', '[[[[', '[WHITE | -5f] x', '[RED | 999999s] long', '[BLACK | bg:nowhere.png | cam:zoom-in | tr:flash/4f] scene', pick(TEXTS)])
      win.webContents.insertText(text)
      await js(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === ${chance(0.6) ? "'Apply script'" : "'Visual'"}); b && b.click(); return true })()`)
      return `script: ${JSON.stringify(text.slice(0, 40))}`
    }],
    [1, 'open a project from outside', async () => {
      const own = fs.readdirSync(RUN).filter((f) => f.endsWith('.kaka.json')).map((f) => path.join(RUN, f))
      const file = pick([...FIX.filter((f) => f.endsWith('.json')), ...own])
      if (!file) return 'no project file'
      win.webContents.send('project:open-request', file)
      return `open ${path.basename(file)}`
    }]
  ]
  // CHAOS_WEIGHTS="type via an input method=20,press a key=0" focuses a run on some actions
  for (const part of (process.env.CHAOS_WEIGHTS || '').split(',').filter(Boolean)) {
    const [name, w] = part.split('=')
    const a = ACTIONS.find((x) => x[1] === name.trim())
    if (a && Number.isFinite(Number(w))) a[0] = Number(w)
  }
  const total = ACTIONS.reduce((n, a) => n + a[0], 0)
  const chooseAction = () => {
    let r = rnd() * total
    for (const a of ACTIONS) if ((r -= a[0]) < 0) return a
    return ACTIONS[0]
  }

  /* ---------- checks ---------- */
  const STATE_CHECK = `(() => {
    const s = window.__kaka.useEditorStore.getState()
    const bad = []
    const walk = (v, p) => {
      if (typeof v === 'number' && !Number.isFinite(v)) bad.push(p + ' is ' + v)
      else if (Array.isArray(v)) v.forEach((x, i) => walk(x, p + '[' + i + ']'))
      else if (v && typeof v === 'object') for (const k of Object.keys(v)) walk(v[k], p + '.' + k)
    }
    walk({ slides: s.slides, layers: s.layers, markers: s.markers, captions: s.captions, musicClips: s.musicClips, currentFrame: s.currentFrame, fps: s.fps }, 'state')
    const ids = new Set()
    let total = 0
    s.slides.forEach((sl, i) => {
      if (!sl.id || ids.has(sl.id)) bad.push('slide ' + i + ' has a missing or duplicate id')
      ids.add(sl.id)
      if (!Number.isInteger(sl.durationFrames) || sl.durationFrames < 1) bad.push('slide ' + i + ' lasts ' + sl.durationFrames + ' frames')
      if (!['black', 'red', 'white', 'scene'].includes(sl.preset)) bad.push('slide ' + i + ' has preset ' + sl.preset)
      total += sl.durationFrames
    })
    if (s.slides.length && (s.currentFrame < 0 || s.currentFrame > Math.max(0, total - 1))) bad.push('playhead at ' + s.currentFrame + ' of ' + total)
    s.layers.forEach((l, i) => {
      if (l.start < 0 || l.duration < 1 || !Number.isInteger(l.duration)) bad.push('layer ' + i + ' timing ' + l.start + '+' + l.duration)
      ;(l.keyframes || []).forEach((k) => { if (k.frame < 0 || k.frame >= l.duration) bad.push('layer ' + i + ' keyframe at ' + k.frame + ' outside 0..' + (l.duration - 1)) })
    })
    s.markers.forEach((m, i) => { if (m.frame < 0) bad.push('marker ' + i + ' at ' + m.frame) })
    if (!Array.isArray(s.musicClips)) bad.push('the music clips are not a list')
    const musicIds = new Set()
    ;(Array.isArray(s.musicClips) ? s.musicClips : []).forEach((c, i) => {
      if (!c.id || musicIds.has(c.id)) bad.push('music clip ' + i + ' has a missing or duplicate id')
      musicIds.add(c.id)
      if (typeof c.src !== 'string' || !c.src) bad.push('music clip ' + i + ' has no file')
      if (!Number.isInteger(c.start) || c.start < 0) bad.push('music clip ' + i + ' starts at ' + c.start)
      if (!Number.isInteger(c.duration) || c.duration < 1) bad.push('music clip ' + i + ' lasts ' + c.duration + ' frames')
      if (!Number.isInteger(c.fadeIn) || c.fadeIn < 0 || c.fadeIn > c.duration) bad.push('music clip ' + i + ' fades in for ' + c.fadeIn + ' of ' + c.duration + ' frames')
      if (!Number.isInteger(c.fadeOut) || c.fadeOut < 0 || c.fadeOut > c.duration) bad.push('music clip ' + i + ' fades out for ' + c.fadeOut + ' of ' + c.duration + ' frames')
      if (!(c.volume >= 0 && c.volume <= 1)) bad.push('music clip ' + i + ' has volume ' + c.volume)
      if (!(c.offsetSec >= 0)) bad.push('music clip ' + i + ' has offset ' + c.offsetSec)
      if (i > 0 && c.start < s.musicClips[i - 1].start) bad.push('music clip ' + i + ' is out of timeline order')
    })
    if (s.selectedMusicId && !musicIds.has(s.selectedMusicId)) bad.push('selected music clip does not exist')
    if (s.selectedSlideId && !ids.has(s.selectedSlideId)) bad.push('selected slide does not exist')
    if (s.selectedLayerId && !s.layers.some((l) => l.id === s.selectedLayerId)) bad.push('selected layer does not exist')
    const root = document.getElementById('root')
    if (!root || !root.children.length || !document.body.innerText.trim()) bad.push('the window went blank')
    return { bad, errors: window.__chaos.errors.splice(0), exporting: Boolean(s.exporting), slides: s.slides.length }
  })()`

  /** Save through the app (Ctrl+S / Save as), open the saved file again, compare */
  const roundTrip = async (step) => {
    const ok = await js(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Visual'); if (b) b.click(); return !window.__kaka.useEditorStore.getState().exporting })()`)
    if (!ok) return
    await sleep(150)
    const before = await js(`JSON.stringify((({ slides, layers, markers, captions, musicClips, fps, aspect }) => ({ slides, layers, markers, captions, musicClips, fps, aspect }))(window.__kaka.useEditorStore.getState()))`)
    const file = path.join(RUN, `roundtrip-${step}.kaka.json`)
    const saved = await js(`(async () => { const s = window.__kaka.useEditorStore.getState()
      try { return await window.projectApi.saveProject({ version: 3, fps: s.fps, aspect: s.aspect, slides: s.slides, layers: s.layers, markers: s.markers, captions: s.captions, captionStyle: s.captionStyle, musicClips: s.musicClips }, ${JSON.stringify(file)}) } catch (e) { return 'ERR ' + e.message } })()`)
    if (typeof saved !== 'string' || saved.startsWith('ERR')) return fail('save failed', String(saved), step)
    await js(`window.__chaosConfirm = true; true`)
    win.webContents.send('project:open-request', file)
    await sleep(700)
    await js(`window.__chaosConfirm = null; true`)
    const after = await js(`JSON.stringify((({ slides, layers, markers, captions, musicClips, fps, aspect }) => ({ slides, layers, markers, captions, musicClips, fps, aspect }))(window.__kaka.useEditorStore.getState()))`)
    const canon = (v) => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, x[k]])) : x))
    const a = JSON.parse(before)
    const b = JSON.parse(after)
    if (canon(a) !== canon(b)) {
      const diffs = []
      const cmp = (x, y, p) => {
        if (diffs.length > 12) return
        if (canon(x) === canon(y)) return
        // A bare file name typed in the script (bg:pic.png) is resolved against the project folder once
        // the project is saved: expected, not a change
        if (typeof x === 'string' && typeof y === 'string' && !/^(media|https?|data|blob):/i.test(x) && /^media:/.test(y)) {
          try {
            if (decodeURIComponent(y).replace(/\\/g, '/').endsWith('/' + x.replace(/^\.\//, ''))) return
          } catch {
            /* fall through */
          }
        }
        if (x && y && typeof x === 'object' && typeof y === 'object') {
          for (const k of new Set([...Object.keys(x), ...Object.keys(y)])) cmp(x[k], y[k], p + '.' + k)
        } else diffs.push(`${p}: ${JSON.stringify(x)?.slice(0, 80)} → ${JSON.stringify(y)?.slice(0, 80)}`)
      }
      cmp(a, b, 'project')
      if (diffs.length) return fail('save + reopen changed the project', diffs.join('\n'), step)
    }
  }

  win.webContents.once('did-finish-load', async () => {
    try {
      win.setSize(1440, 900)
      if (process.env.CHAOS_OFFSCREEN) win.setPosition(-5000, 0)
      await sleep(900)
      await js(`(() => {
        window.__chaos = { errors: [] }
        addEventListener('error', (e) => window.__chaos.errors.push('uncaught error: ' + e.message + (e.error && e.error.stack ? '\\n' + e.error.stack : '')))
        addEventListener('unhandledrejection', (e) => window.__chaos.errors.push('unhandled promise rejection: ' + (e.reason && (e.reason.stack || e.reason.message) || String(e.reason))))
        let c = ${SEED} % 2147483647 || 7
        window.confirm = () => { if (window.__chaosConfirm != null) return window.__chaosConfirm; c = (c * 48271) % 2147483647; return c % 2 === 0 }
        window.alert = () => {}
        window.prompt = () => null
        // Windows runs native drag-and-drop in a loop only a real mouse can end; synthetic input would
        // deadlock it. Cancel native drags there (pointer-based dragging in the app is unaffected).
        if (${JSON.stringify(process.platform)} === 'win32') document.addEventListener('dragstart', (e) => e.preventDefault(), true)
        localStorage.clear()
        return true })()`)
      // Start from a project with some content, like a real session
      await js(`(() => { const s = window.__kaka.useEditorStore.getState(); s.setSlides(window.__kaka.buildTemplate('kaka-welcome', 30).concat(window.__kaka.buildTemplate('colour-roll', 30)), { resetHistory: true }); return true })()`)
      let step = 0
      let current = 'starting'
      if (process.env.CHAOS_VERBOSE) setInterval(() => console.log(`    [alive] step ${step}: ${current}`), 4000).unref()
      for (; step < STEPS; step++) {
        const [, name, run] = chooseAction()
        current = name
        if (process.env.CHAOS_VERBOSE) console.log(`  -> ${step} ${name}`)
        let what
        try {
          what = await run()
        } catch (e) {
          if (/FROZE/.test(e.message)) return fail('froze', `${name}: ${e.message}`, step)
          what = `(${name} could not run: ${e.message})`
        }
        current = `${name} done, checking`
        log.push({ step, action: name, what })
        if (process.env.CHAOS_VERBOSE) console.log(`  ${step} ${what}`)
        await sleep(chance(0.1) ? 500 : int(30, 120))
        if (rendererGone) return fail('crash', rendererGone, step)
        if (mainFailure) return fail('crash', mainFailure, step)
        let st
        try {
          st = await js(STATE_CHECK)
        } catch (e) {
          return fail('froze', e.message, step)
        }
        if (st.errors.length) return fail('error', st.errors.join('\n\n'), step)
        if (st.bad.length) return fail('broken state', st.bad.join('\n'), step)
        if (st.exporting) {
          // Let exports finish (or cancel some), then throw the file away
          for (let i = 0; i < 200 && (await js(`Boolean(window.__kaka.useEditorStore.getState().exporting)`)); i++) {
            // "Cancel export" asks first: sometimes go through with it, sometimes back out
            // ...and an export still going after 20 s is a long one (a slide of hours, 4K): stop it
            // for good. Only an export that does not stop is a freeze.
            if ((i === 20 && chance(0.5)) || i === 80 || i === 120) {
              const stop = i >= 80 || chance(0.8)
              await js(`(() => { document.querySelector('[data-testid=render-cancel]')?.click(); return true })()`)
              await sleep(150)
              await js(`(() => { document.querySelector('[data-testid=${stop ? 'render-stop' : 'render-keep'}]')?.click(); return true })()`)
            }
            await sleep(250)
          }
          // The result stays in front until closed: usually close it here, sometimes leave it to the random input
          if (chance(0.7)) await js(`(() => { document.querySelector('[data-testid=render-close]')?.click(); return true })()`)
          if (await js(`Boolean(window.__kaka.useEditorStore.getState().exporting)`)) return fail('froze', 'an export ran for more than 50 s', step)
          for (const f of fs.readdirSync(EXPORTS)) fs.rmSync(path.join(EXPORTS, f), { recursive: true, force: true })
        }
        if (step % 10 === 0) {
          const mb = rendererMB()
          memory.push([step, mb])
          if (process.env.CHAOS_VERBOSE) console.log(`    [memory] step ${step}: ${mb} MB`)
          if (mb > 2500) return fail('memory', `the window uses ${mb} MB after ${step} actions (samples: ${memory.map((x) => x.join(':')).join(' ')})`, step)
        }
        if (step > 0 && step % 60 === 0) await roundTrip(step)
        if (failed) return
      }
      await roundTrip(step)
      if (failed) return
      console.log(`PASS seed ${SEED}: ${STEPS} actions, nothing broke (memory ${memory[0] ? memory[0][1] : '?'} → ${rendererMB()} MB)${consoleErrors.length ? ` (${consoleErrors.length} console errors, see below)` : ''}`)
      for (const e of consoleErrors.slice(0, 5)) console.log('  console:', e.split('\n')[0])
      cleanup()
      app.exit(0)
    } catch (e) {
      await fail('tester error', e && e.stack ? e.stack : String(e), log.length)
    }
  })
})
