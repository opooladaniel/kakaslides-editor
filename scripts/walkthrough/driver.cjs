/*
 * Walkthrough driver: lets a tester (a person at a keyboard, or an AI agent that has never seen
 * the code) use the real app with nothing but screenshots, mouse and keyboard.
 *
 * Every run starts the app fresh, replays the session's earlier actions, performs the new ones
 * and saves screenshots. That makes a session reproducible (actions.jsonl is the whole story) and
 * works where a program can't be left running between commands.
 *
 *   WALK_DIR=/tmp/walk/s1 WALK_NEW=3 electron scripts/walkthrough/driver.cjs
 *
 *   $WALK_DIR/actions.jsonl   one action per line (see ACTIONS below); the last WALK_NEW are new
 *   $WALK_DIR/shots/          screenshots: one per {"a":"shot"} action and one at the end
 *   $WALK_DIR/files/          the tester's "own files" that file pickers choose from
 *   $WALK_DIR/saved/          where Save / Export dialogs write
 *
 * File pickers and message boxes can't be clicked from here, so they are answered automatically
 * and reported on the console: a picker takes the file named by the last {"a":"nextfile"} action
 * (or the first file of the right type), a message box takes its default button unless a
 * {"a":"nextanswer","button":"…"} action named another.
 *
 * ACTIONS
 *   {"a":"click","x":100,"y":200}            also "dblclick", "rightclick"
 *   {"a":"hover","x":100,"y":200}            move the mouse there (tooltips appear after ~1 s: add a wait)
 *   {"a":"drag","x1":10,"y1":10,"x2":200,"y2":10}
 *   {"a":"scroll","x":700,"y":800,"dy":-300} wheel at a point (negative dy scrolls down)
 *   {"a":"type","text":"Hello"}              types into whatever has focus
 *   {"a":"paste","text":"long text…"}        the same, in one go (like Ctrl+V)
 *   {"a":"key","key":"Enter"}                also "mods":["control","shift"]; keys: Enter, Escape, Tab, Delete, Backspace, Space, Left, Right, Up, Down, Home, End, or a letter
 *   {"a":"wait","ms":1500}
 *   {"a":"shot"}                             take a screenshot now
 *   {"a":"nextfile","name":"narration.wav"}  which of the files the next file picker takes (a list for several: "names")
 *   {"a":"nextanswer","button":"Discard changes"}
 */
const path = require('path')
const fs = require('fs')
const { execFileSync } = require('child_process')
const electron = require('electron')
const { onConsole } = require('../lib/test-env.cjs')
const { app, dialog, ipcMain } = electron

const ROOT = path.join(__dirname, '..', '..')
const DIR = process.env.WALK_DIR
if (!DIR) {
  console.log('Set WALK_DIR to a session folder.')
  process.exit(2)
}
const W = Number(process.env.WALK_W || 1440)
const H = Number(process.env.WALK_H || 900)
const FILES = path.join(DIR, 'files')
const SAVED = path.join(DIR, 'saved')
const SHOTS = path.join(DIR, 'shots')
for (const d of [FILES, SAVED, SHOTS]) fs.mkdirSync(d, { recursive: true })
fs.rmSync(path.join(DIR, 'profile'), { recursive: true, force: true })
app.setPath('userData', path.join(DIR, 'profile'))
process.env.KAKA_QUIET_CRASH = '1'
electron.shell.showItemInFolder = (p) => console.log(`FOLDER WINDOW would open, showing: ${p}`)
electron.shell.openExternal = async (u) => console.log(`WEB BROWSER would open: ${u}`)

const actions = fs.existsSync(path.join(DIR, 'actions.jsonl'))
  ? fs.readFileSync(path.join(DIR, 'actions.jsonl'), 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l))
  : []
const firstNew = Math.max(0, actions.length - Number(process.env.WALK_NEW || actions.length))

/* ---------- the tester's files ---------- */
function makeFiles() {
  if (fs.existsSync(path.join(FILES, '.made'))) return
  const ffmpeg = require('ffmpeg-static')
  const ff = (args) => execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio: 'pipe' })
  // A moody "cover" picture, a second picture, and a character on a see-through background
  ff(['-f', 'lavfi', '-i', 'gradients=s=1600x900:c0=0x1b1033:c1=0xb5320a:c2=0x08121f:x0=200:y0=100:x1=1500:y1=800:nb_colors=3', '-frames:v', '1', path.join(FILES, 'cover.jpg')])
  ff(['-f', 'lavfi', '-i', 'gradients=s=1600x900:c0=0x0a2a2a:c1=0x1f6f5f:c2=0x04080f:nb_colors=3', '-frames:v', '1', path.join(FILES, 'mountain-sect.jpg')])
  ff(['-f', 'lavfi', '-i', "color=c=0x2a2f6b:s=500x700,format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lte(hypot(X-250,Y-170),120)+between(X,130,370)*between(Y,300,700),255,0)'", '-frames:v', '1', path.join(FILES, 'character.png')])
  // "Narration": tone bursts with the rhythm of the words in narration.srt; music: a slow chord
  ff(['-f', 'lavfi', '-i', "sine=frequency=180:duration=14,volume='if(lt(mod(t,0.42),0.3),0.8,0.02)':eval=frame", '-ar', '44100', path.join(FILES, 'narration.wav')])
  ff(['-f', 'lavfi', '-i', 'sine=frequency=110:duration=40', '-f', 'lavfi', '-i', 'sine=frequency=165:duration=40', '-filter_complex', 'amix=inputs=2,tremolo=f=0.5:d=0.6', '-ar', '44100', '-b:a', '128k', path.join(FILES, 'music.mp3')])
  ff(['-f', 'lavfi', '-i', 'sine=frequency=147:duration=25', '-f', 'lavfi', '-i', 'sine=frequency=220:duration=25', '-filter_complex', 'amix=inputs=2,tremolo=f=1:d=0.5', '-ar', '44100', '-b:a', '128k', path.join(FILES, 'battle-theme.mp3')])
  const lines = [
    ['When you think of ruin,', 0.4, 2.6],
    ['you think of Qin Rowen.', 2.7, 4.6],
    ['He burned the Mountain Sect in a single night,', 5.2, 8.3],
    ['and nobody in the valley heard a sound.', 8.4, 11.2],
    ['This is why he is the cruelest villain.', 11.6, 13.8]
  ]
  const t = (s) => `00:00:${String(Math.floor(s)).padStart(2, '0')},${String(Math.round((s % 1) * 1000)).padStart(3, '0')}`
  fs.writeFileSync(path.join(FILES, 'narration.srt'), lines.map((l, i) => `${i + 1}\n${t(l[1])} --> ${t(l[2])}\n${l[0]}\n`).join('\n'))
  fs.writeFileSync(path.join(FILES, 'script.txt'), lines.map((l) => l[0]).join(' ') + '\n')
  fs.writeFileSync(path.join(FILES, 'chapters.txt'), 'Prologue\nChapter 1: The Awakening\nChapter 2: A Debt Repaid\nChapter 3: The Mountain Sect\n')
  fs.writeFileSync(path.join(FILES, '.made'), '')
}
makeFiles()
const myFiles = () => fs.readdirSync(FILES).filter((f) => !f.startsWith('.')).sort()

/* ---------- dialogs ---------- */
let nextFiles = []
let nextAnswer = null
const say = (s) => console.log(s)
dialog.showOpenDialog = async (a, b) => {
  const opts = b || a || {}
  if ((opts.properties || []).includes('openDirectory')) {
    say(`FOLDER PICKER "${opts.title || ''}" → picked ${SAVED}`)
    return { canceled: false, filePaths: [SAVED] }
  }
  const exts = (opts.filters || []).flatMap((f) => f.extensions || []).map((e) => e.toLowerCase())
  const fits = myFiles().filter((f) => !exts.length || exts.includes('*') || exts.includes(path.extname(f).slice(1).toLowerCase()))
  const multi = (opts.properties || []).includes('multiSelections')
  let picked = nextFiles.filter((f) => myFiles().includes(f))
  nextFiles = []
  if (!picked.length) picked = fits.slice(0, 1)
  if (!multi) picked = picked.slice(0, 1)
  say(`FILE PICKER "${opts.title || 'Open'}" (accepts: ${exts.join(', ') || 'anything'}) → ${picked.length ? 'picked ' + picked.join(', ') : 'cancelled, no suitable file'}  [your files: ${myFiles().join(', ')}]`)
  return picked.length ? { canceled: false, filePaths: picked.map((f) => path.join(FILES, f)) } : { canceled: true, filePaths: [] }
}
dialog.showSaveDialog = async (a, b) => {
  const opts = b || a || {}
  const name = path.basename(opts.defaultPath || 'untitled')
  const file = path.join(SAVED, name)
  say(`SAVE DIALOG "${opts.title || 'Save'}" → saved as ${file}`)
  return { canceled: false, filePath: file }
}
const answer = (opts) => {
  const buttons = opts.buttons && opts.buttons.length ? opts.buttons : ['OK']
  let i = nextAnswer ? buttons.findIndex((x) => x.toLowerCase() === String(nextAnswer).toLowerCase()) : -1
  if (i === -1) i = opts.defaultId ?? 0
  nextAnswer = null
  say(`MESSAGE BOX "${opts.message || ''}" ${opts.detail ? '(' + opts.detail.replace(/\s+/g, ' ') + ') ' : ''}buttons: [${buttons.join(' | ')}] → chose "${buttons[i]}"`)
  return i
}
dialog.showMessageBoxSync = (a, b) => answer(b || a || {})
dialog.showMessageBox = async (a, b) => ({ response: answer(b || a || {}), checkboxChecked: false })
dialog.showErrorBox = (t, c) => say(`ERROR BOX "${t}" ${c}`)

process.env.KAKA_LIBRARY_DIR = path.join(DIR, 'library') // never the real templates, looks and brand kit
require(path.join(ROOT, 'out/main/index.js'))

// Speech recognition needs a model download; here it "hears" the narration.srt words instead
app.whenReady().then(() => {
  setTimeout(() => {
    try {
      ipcMain.removeHandler('transcribe:start')
      ipcMain.handle('transcribe:start', async () => {
        await new Promise((r) => setTimeout(r, 1500))
        const heard = 'When you think of ruin, you think of Chin Row Wen. He burned the mountain sect in a single night, and nobody in the valley heard a sound. This is why he is the cruelest villain.'.split(' ')
        const words = heard.map((w, i) => ({ text: w, start: 0.4 + i * 0.38, end: 0.4 + i * 0.38 + 0.33 }))
        return { words, durationSec: 14, model: 'stand-in' }
      })
    } catch (e) {
      say('could not replace transcription: ' + e)
    }
  }, 50)
})

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const KEYMAP = { Space: 'Space', Left: 'Left', Right: 'Right', Up: 'Up', Down: 'Down', Enter: 'Return', Escape: 'Escape', Tab: 'Tab', Delete: 'Delete', Backspace: 'Backspace', Home: 'Home', End: 'End' }

let started = false
app.on('browser-window-created', (_e, win) => {
  if (started) return
  started = true
  const wc = win.webContents
  onConsole(wc, (level, message) => {
    if (level >= 3 && !/Failed to load resource|net::ERR|Autofill|DevTools|Security Warning/.test(message)) say(`(an error appeared in the app's console: ${message.slice(0, 200)})`)
  })
  wc.on('render-process-gone', (_ev, d) => say(`THE APP WINDOW CRASHED (${d.reason})`))
  let shots = fs.readdirSync(SHOTS).filter((f) => f.endsWith('.png')).length
  const shot = async (label) => {
    await sleep(350)
    const img = await Promise.race([wc.capturePage(), sleep(5000).then(() => null)])
    if (!img) return say('(screenshot failed: the window did not answer)')
    const name = `${String(++shots).padStart(3, '0')}.png`
    fs.writeFileSync(path.join(SHOTS, name), img.toPNG())
    say(`SCREENSHOT ${name}${label ? ' ' + label : ''}`)
  }
  const mouse = (type, x, y, extra = {}) => wc.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), ...extra })
  const click = async (x, y, button = 'left', count = 1) => {
    mouse('mouseMove', x, y)
    await sleep(40)
    for (let i = 1; i <= count; i++) {
      mouse('mouseDown', x, y, { button, clickCount: i })
      await sleep(30)
      mouse('mouseUp', x, y, { button, clickCount: i })
      await sleep(40)
    }
  }
  const run = async (act, isNew) => {
    switch (act.a) {
      case 'click': return click(act.x, act.y)
      case 'dblclick': return click(act.x, act.y, 'left', 2)
      case 'rightclick': return click(act.x, act.y, 'right')
      case 'hover': return void mouse('mouseMove', act.x, act.y)
      case 'drag': {
        mouse('mouseMove', act.x1, act.y1)
        await sleep(40)
        mouse('mouseDown', act.x1, act.y1, { button: 'left', clickCount: 1 })
        const n = act.steps || 12
        for (let i = 1; i <= n; i++) {
          mouse('mouseMove', act.x1 + ((act.x2 - act.x1) * i) / n, act.y1 + ((act.y2 - act.y1) * i) / n, { button: 'left' })
          await sleep(16)
        }
        mouse('mouseUp', act.x2, act.y2, { button: 'left', clickCount: 1 })
        return
      }
      case 'scroll': return void wc.sendInputEvent({ type: 'mouseWheel', x: act.x, y: act.y, deltaX: 0, deltaY: act.dy || 0 })
      case 'type':
        for (const ch of String(act.text)) {
          if (ch === '\n') {
            wc.sendInputEvent({ type: 'keyDown', keyCode: 'Return' })
            wc.sendInputEvent({ type: 'char', keyCode: 'Return' })
            wc.sendInputEvent({ type: 'keyUp', keyCode: 'Return' })
          } else wc.sendInputEvent({ type: 'char', keyCode: ch })
          await sleep(isNew ? 12 : 2)
        }
        return
      case 'paste': return wc.insertText(String(act.text))
      case 'key': {
        const keyCode = KEYMAP[act.key] || String(act.key)
        const modifiers = act.mods || []
        wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers })
        if (keyCode.length === 1 && !modifiers.some((m) => /control|meta|alt/i.test(m))) wc.sendInputEvent({ type: 'char', keyCode, modifiers })
        wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers })
        return
      }
      case 'wait': return sleep(Math.min(isNew ? 60000 : 2500, Number(act.ms) || 500))
      case 'shot': return isNew ? shot() : undefined
      case 'nextfile':
        nextFiles = act.names || [act.name]
        return
      case 'nextanswer':
        nextAnswer = act.button
        return
      default:
        say(`(unknown action ${JSON.stringify(act)})`)
    }
  }
  wc.once('did-finish-load', async () => {
    try {
      win.setContentSize(W, H)
      await sleep(1200)
      for (let i = 0; i < actions.length; i++) {
        const isNew = i >= firstNew
        if (isNew) say(`> ${JSON.stringify(actions[i])}`)
        await run(actions[i], isNew)
        await sleep(isNew ? 250 : 90)
      }
      await shot('(after your last action)')
      const saved = fs.readdirSync(SAVED)
      if (saved.length) say(`FILES IN YOUR SAVE FOLDER: ${saved.map((f) => `${f} (${Math.max(1, Math.round(fs.statSync(path.join(SAVED, f)).size / 1024))} KB)`).join(', ')}`)
    } catch (err) {
      say(`driver error: ${err && err.stack ? err.stack : err}`)
    }
    app.exit(0)
  })
})
