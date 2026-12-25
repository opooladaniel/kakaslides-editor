/*
 * End-to-end test for split layouts (2 or 3 columns / rows): the Text tab shows ONE list of
 * panels, each with its own text and small lines; panels can be swapped; a third panel is kept
 * while two are showing; and the preview draws each panel's text in its own part of the frame.
 *
 *   electron scripts/e2e-panels.cjs     (after `npx electron-vite build`)
 */
const path = require('path')
const { app } = require('electron')
const { onConsole } = require('./lib/test-env.cjs')

const ROOT = path.join(__dirname, '..')
process.env.KAKA_LIBRARY_DIR = path.join(require('os').tmpdir(), 'kakaslides-e2e-no-library') // never the real templates, looks and brand kit
require(path.join(ROOT, 'out/main/index.js'))

let failed = false
const check = (ok, msg) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${msg}`)
  if (!ok) failed = true
}

const SCENARIO = `(async () => {
  let step = 'start'
  try {
    const { useEditorStore } = window.__kaka
    const wait = (ms) => new Promise((r) => setTimeout(r, ms))
    const st = () => useEditorStore.getState()
    const slide = () => st().slides[0]
    const setText = (el, v) => {
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v)
      el.dispatchEvent(new Event('input', { bubbles: true }))
    }
    const pickLayout = async (v) => {
      const sel = document.querySelector('[data-testid=layout-select]')
      sel.value = v
      sel.dispatchEvent(new Event('change', { bubbles: true }))
      await wait(150)
    }
    const cards = () => [...document.querySelectorAll('[data-testid=panel-list] [data-panel]')]
    const names = () => cards().map((c) => c.querySelector('span').textContent)
    // How much of each third of the preview is covered by text (not the flat background)
    const coverage = (vertical) => {
      const c = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0]
      const g = c.getContext('2d')
      const d = g.getImageData(0, 0, c.width, c.height).data
      const out = [0, 0, 0]
      for (let y = 0; y < c.height; y += 2) for (let x = 0; x < c.width; x += 2) {
        const i = (y * c.width + x) * 4
        if (d[i] + d[i + 1] + d[i + 2] > 380) out[Math.min(2, Math.floor(((vertical ? y / c.height : x / c.width)) * 3))]++
      }
      return out
    }
    const out = {}
    useEditorStore.setState({ fps: 30, aspect: '16:9' })
    st().setSlides([{ id: 'p', preset: 'black', durationFrames: 90, text: 'ALPHA', aboveText: 'first line' }], { resetHistory: true })
    st().selectSlide ? st().selectSlide('p') : useEditorStore.setState({ selectedSlideId: 'p' })
    st().setCurrentFrame(60)
    await wait(400)
    document.querySelector('[data-tab=text]').click()
    await wait(150)

    step = 'single'
    out.singleHasList = !!document.querySelector('[data-testid=panel-list]')
    out.layoutOptions = [...document.querySelector('[data-testid=layout-select]').options].map((o) => o.textContent)

    step = 'three columns'
    await pickLayout('cols-3')
    out.names3 = names()
    out.first = { text: cards()[0].querySelector('textarea').value, above: cards()[0].querySelectorAll('input')[0].value }
    setText(cards()[1].querySelector('textarea'), 'BRAVO')
    await wait(60)
    setText(cards()[2].querySelector('textarea'), 'CHARLIE')
    await wait(60)
    setText(cards()[2].querySelectorAll('input')[1], 'last line')
    await wait(300)
    out.stored3 = JSON.parse(JSON.stringify({ text: slide().text, above: slide().aboveText, panels: slide().panels }))
    out.cov3 = coverage(false)

    step = 'swap'
    cards()[0].querySelector('[aria-label="Move Left panel later"]').click()
    await wait(300)
    out.afterSwap = JSON.parse(JSON.stringify({ text: slide().text, above: slide().aboveText ?? null, panels: slide().panels }))
    out.firstDisabled = cards()[0].querySelector('[aria-label="Move Left panel earlier"]').disabled

    step = 'two columns'
    await pickLayout('cols-2')
    out.names2 = names()
    out.kept = slide().panels.length
    step = 'three rows'
    await pickLayout('rows-3')
    out.namesRows = names()
    out.rowsTexts = cards().map((c) => c.querySelector('textarea').value)
    await wait(300)
    out.covRows = coverage(true)

    step = 'undo'
    const before = JSON.stringify(slide())
    setText(cards()[1].querySelector('textarea'), 'CHANGED')
    await wait(700)
    out.changed = slide().panels[0].text
    st().undo()
    await wait(200)
    out.undone = JSON.stringify(slide()) === before

    step = 'back to single'
    await pickLayout('single')
    out.singleAgain = !document.querySelector('[data-testid=panel-list]') && document.querySelector('[aria-label="Slide text"]').value
    return out
  } catch (e) {
    return { error: 'at step ' + step + ': ' + e.message }
  }
})()`

app.on('browser-window-created', (_e, win) => {
  onConsole(win.webContents, (level, message) => {
    if (level >= 3) console.log('      [renderer error]', message.slice(0, 400))
  })
  win.webContents.once('did-finish-load', async () => {
    try {
      await new Promise((r) => setTimeout(r, 800))
      const r = await win.webContents.executeJavaScript(SCENARIO, true)
      if (r.error) throw new Error(r.error)
      check(!r.singleHasList, 'a one-block slide has just its text box')
      check(r.layoutOptions.includes('3 columns') && r.layoutOptions.includes('Wall of text') && !r.layoutOptions.some((o) => /cols|rows-/.test(o)), `layouts have plain names (${r.layoutOptions.join(', ')})`)
      check(JSON.stringify(r.names3) === JSON.stringify(['Left panel', 'Middle panel', 'Right panel']), `3 columns lists every panel by where it is (${r.names3})`)
      check(r.first.text === 'ALPHA' && r.first.above === 'first line', 'the first panel shows the text the slide already had')
      check(
        r.stored3.text === 'ALPHA' && r.stored3.panels.length === 2 && r.stored3.panels[0].text === 'BRAVO' && r.stored3.panels[1].text === 'CHARLIE' && r.stored3.panels[1].bottom === 'last line',
        `typing in each panel is stored (${JSON.stringify(r.stored3)})`
      )
      check(r.cov3.every((n) => n > 40), `the preview draws text in all three columns (${r.cov3})`)
      check(
        r.afterSwap.text === 'BRAVO' && r.afterSwap.above === null && r.afterSwap.panels[0].text === 'ALPHA' && r.afterSwap.panels[0].top === 'first line',
        `swapping moves a whole panel, small lines included (${JSON.stringify(r.afterSwap)})`
      )
      check(r.firstDisabled, 'the first panel cannot move earlier')
      check(JSON.stringify(r.names2) === JSON.stringify(['Left panel', 'Right panel']) && r.kept === 2, `2 columns shows two panels and keeps the third (${r.names2})`)
      check(
        JSON.stringify(r.namesRows) === JSON.stringify(['Top panel', 'Middle panel', 'Bottom panel']) && JSON.stringify(r.rowsTexts) === JSON.stringify(['BRAVO', 'ALPHA', 'CHARLIE']),
        `3 rows brings the third panel back (${r.rowsTexts})`
      )
      check(r.covRows.every((n) => n > 40), `the preview draws text in all three rows (${r.covRows})`)
      check(r.changed === 'CHANGED' && r.undone, 'a panel edit undoes in one step')
      check(r.singleAgain === 'BRAVO', 'back to one block keeps the first panel as the slide text')
    } catch (err) {
      check(false, `crashed: ${err && err.stack ? err.stack : err}`)
    }
    console.log(failed ? '\nPANELS E2E FAILED' : '\nPANELS E2E PASSED')
    app.exit(failed ? 1 : 0)
  })
})
