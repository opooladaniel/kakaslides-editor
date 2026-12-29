import { test } from 'node:test'
import assert from 'node:assert/strict'
import { keepWhatScriptCannotSpell, parseScriptToSlides, serializeSlidesToScript } from '../src/renderer/src/utils/scriptParser'
import { pathToMediaUrl } from '../src/renderer/src/utils/mediaUrl'
import { normalizeSlides } from '../src/renderer/src/types/slide'

// Compare slides ignoring ids and property order
const strip = (slides: object[]) =>
  JSON.stringify(
    slides.map((s) =>
      Object.fromEntries(
        Object.entries(s)
          .filter(([k]) => k !== 'id')
          .sort(([a], [b]) => a.localeCompare(b))
      )
    )
  )

test('parses durations in f, s and ms', () => {
  const { slides, warnings } = parseScriptToSlides('[BLACK | 6f] a\n\n[RED | 1.5s] b\n\n[WHITE | 250ms] c', 30)
  assert.deepEqual(warnings, [])
  assert.deepEqual(slides.map((s) => s.durationFrames), [6, 45, 8])
})

test('round-trips every field, including escapes and colours', () => {
  const src = [
    '[BLACK | 6f | sfx:shutter | sub:SCENE 01 \\| a \\] b] 黒',
    '[WHITE | 1.5s | scale:0.9 | fg:#ff0000 | bgcolor:#112233 | v]',
    'line one',
    'line two',
    '[SCENE | 3s | bg:classroom.jpg | dim:0.4] hi\\n\\nthere'
  ].join('\n')
  const a = parseScriptToSlides(src, 30, { projectDir: 'C:/proj' })
  const text = serializeSlidesToScript(a.slides, { projectDir: 'C:/proj' })
  const b = parseScriptToSlides(text, 30, { projectDir: 'C:/proj' })
  assert.deepEqual(b.warnings, [])
  assert.equal(strip(a.slides), strip(b.slides))
  assert.equal(a.slides[2].bgImageSrc, pathToMediaUrl('C:/proj/classroom.jpg'))
})

test('reports bad options without dropping the slide', () => {
  const { slides, warnings } = parseScriptToSlides('[RED | pos:nope | wat | fg:red] x')
  assert.equal(slides.length, 1)
  assert.equal(warnings.length, 3)
})

test('normalizeSlides rejects garbage and clamps values', () => {
  const out = normalizeSlides([
    { preset: 'nope', durationFrames: -5, text: 7, fontSizeScale: 99, customBgColor: 'javascript:1' },
    null,
    'x'
  ])
  assert.equal(out.length, 1)
  assert.equal(out[0].preset, 'black')
  assert.equal(out[0].durationFrames, 1)
  assert.equal(out[0].fontSizeScale, 5)
  assert.equal(out[0].customBgColor, undefined)
})

test('round-trips motion, transition, camera, style and video options', () => {
  const src = [
    '[SCENE | 2s | bg:clips/fight.mp4 | start:12.5s | fit:blur | anim:typewriter/20f | tr:flash/4f | cam:zoom-in | font:gothic | at:bottom | vignette | letterbox | grain] The MC snaps',
    '[RED | 6f | in:punch | transition:glitch | font:impact] S-TIER'
  ].join('\n\n')
  const a = parseScriptToSlides(src, 30, { projectDir: '/proj' })
  assert.deepEqual(a.warnings, [])
  const s0 = a.slides[0]
  assert.equal(s0.bgImageSrc, pathToMediaUrl('/proj/clips/fight.mp4'))
  assert.equal(s0.bgVideoStart, 12.5)
  assert.equal(s0.bgFit, 'blur')
  assert.equal(s0.animation, 'typewriter')
  assert.equal(s0.animationFrames, 20)
  assert.equal(s0.transition, 'flash')
  assert.equal(s0.transitionFrames, 4)
  assert.equal(s0.camera, 'zoom-in')
  assert.equal(s0.font, 'gothic')
  assert.equal(s0.textPosition, 'bottom')
  assert.equal(s0.vignette && s0.letterbox && s0.grain, true)
  assert.equal(a.slides[1].animation, 'punch')
  assert.equal(a.slides[1].animationFrames, undefined)
  assert.equal(a.slides[1].transition, 'glitch')

  const text = serializeSlidesToScript(a.slides, { projectDir: '/proj' })
  const b = parseScriptToSlides(text, 30, { projectDir: '/proj' })
  assert.deepEqual(b.warnings, [])
  assert.equal(strip(a.slides), strip(b.slides))
})

test('warns on bad motion options', () => {
  const { slides, warnings } = parseScriptToSlides('[BLACK | anim:spin | tr:fade/xx | cam:orbit | fit:stretch | font:comic | at:left] x')
  assert.equal(slides.length, 1)
  assert.equal(warnings.length, 6)
})

test('normalizeSlides keeps valid new fields and drops bad ones', () => {
  const out = normalizeSlides([
    {
      id: 'a',
      preset: 'scene',
      durationFrames: 30,
      text: 'x',
      animation: 'typewriter',
      animationFrames: 12.4,
      transition: 'wipe-left',
      camera: 'drift',
      font: 'impact',
      textPosition: 'top',
      bgFit: 'contain',
      bgVideoStart: 3,
      grain: true
    },
    { id: 'a', text: 'dup id', animation: 'explode', transition: 'cut', camera: 'none', font: 'mincho', bgVideoStart: -1 }
  ])
  assert.equal(out[0].animation, 'typewriter')
  assert.equal(out[0].animationFrames, 12)
  assert.equal(out[0].transition, 'wipe-left')
  assert.equal(out[0].camera, 'drift')
  assert.equal(out[0].font, 'impact')
  assert.equal(out[0].textPosition, 'top')
  assert.equal(out[0].bgFit, 'contain')
  assert.equal(out[0].bgVideoStart, 3)
  assert.equal(out[0].grain, true)
  assert.notEqual(out[1].id, 'a') // duplicate ids are regenerated
  assert.equal(out[1].animation, undefined)
  assert.equal(out[1].transition, undefined)
  assert.equal(out[1].camera, undefined)
  assert.equal(out[1].font, undefined)
  assert.equal(out[1].bgVideoStart, undefined)
})

test('round-trips kakaslides card text, layouts, layers and looks', () => {
  const src = [
    '[BLACK | 2s | top:(12012023) | above:Welcome to Kakaslides | below:(welcome message) | footer:PNG \\| GIF\\npostcards / wallpaper | left:u/example | right:kakaslides | orn:arrow | font:yuji | smallfont:charm | align:left | glow | jitter:slow] - Create -',
    '[RED | 1s | layout:cols-3 | panel:Speed::Lv. 99::fastest | panel:Wits::top only] Power',
    '[SCENE | 3s | bg:pat.png | fit:tile | blend:multiply | opacity:0.6 | bgx:0.25 | bgy:0.75 | blur:moderate | bgmove:slide | pattern:rings | patcolor:#ffeedd | overlay:chara.png | oblend:screen | oopacity:0.8 | ofit:contain | ox:1 | oy:0 | vignette:large | letterbox:0.1 | barcolor:#220000] x',
    '[WHITE | 1s | layout:paragraph | align:center | blend:normal] long text'
  ].join('\n\n')
  const a = parseScriptToSlides(src, 30, { projectDir: '/p' })
  assert.deepEqual(a.warnings, [])
  const [s0, s1, s2, s3] = a.slides
  assert.equal(s0.topText, '(12012023)')
  assert.equal(s0.footerText, 'PNG | GIF\npostcards / wallpaper')
  assert.equal(s0.sideLeftText, 'u/example')
  assert.equal(s0.ornament, 'arrow')
  assert.equal(s0.smallFont, 'charm')
  assert.equal(s0.textAlign, 'left')
  assert.equal(s0.textGlow, true)
  assert.equal(s0.textJitter, 'slow')
  assert.equal(s1.layout, 'cols-3')
  assert.deepEqual(s1.panels, [{ text: 'Speed', top: 'Lv. 99', bottom: 'fastest' }, { text: 'Wits', top: 'top only' }])
  assert.equal(s2.bgFit, 'tile')
  assert.equal(s2.bgBlend, 'multiply')
  assert.equal(s2.bgOpacity, 0.6)
  assert.equal(s2.bgMotion, 'slide')
  assert.equal(s2.pattern, 'rings')
  assert.equal(s2.overlaySrc, pathToMediaUrl('/p/chara.png'))
  assert.equal(s2.overlayFit, 'contain')
  assert.equal(s2.vignette, true)
  assert.equal(s2.vignetteSize, 'large')
  assert.equal(s2.letterbox, true)
  assert.equal(s2.letterboxSize, 0.1)
  assert.equal(s2.letterboxColor, '#220000')
  assert.equal(s3.layout, 'paragraph')
  assert.equal(s3.textAlign, undefined) // centre is the default
  assert.equal(s3.bgBlend, undefined)

  const text = serializeSlidesToScript(a.slides, { projectDir: '/p' })
  const b = parseScriptToSlides(text, 30, { projectDir: '/p' })
  assert.deepEqual(b.warnings, [])
  assert.equal(strip(a.slides), strip(b.slides))
  // and the project-file validator keeps all of it
  const norm = (x: object[]) => x.map((o) => ({ ...o, id: undefined }))
  assert.deepEqual(norm(normalizeSlides(JSON.parse(JSON.stringify(a.slides)))), norm(a.slides))
})

test('a transparent background survives the script round trip', () => {
  const { slides } = parseScriptToSlides('[BLACK | 1s | transparent | glow] Chapter 12', 30)
  assert.equal(slides[0].transparentBg, true)
  const text = serializeSlidesToScript(slides)
  assert.match(text, /\| transparent/)
  assert.equal(parseScriptToSlides(text, 30).slides[0].transparentBg, true)
})

test('text outline, gradient and highlight colour survive the script round trip', () => {
  const { slides, warnings } = parseScriptToSlides('[BLACK | 1s | outline:0.08 | outlinecolor:#112233 | grad:#FFB000 | hl:#FF3355] The MC *finally* snaps', 30)
  assert.deepEqual(warnings, [])
  assert.equal(slides[0].textStroke, 0.08)
  assert.equal(slides[0].textStrokeColor, '#112233')
  assert.equal(slides[0].textGradient, '#FFB000')
  assert.equal(slides[0].highlightColor, '#FF3355')
  assert.equal(slides[0].text, 'The MC *finally* snaps')
  const again = parseScriptToSlides(serializeSlidesToScript(slides), 30).slides[0]
  assert.deepEqual(
    [again.textStroke, again.textStrokeColor, again.textGradient, again.highlightColor, again.text],
    [0.08, '#112233', '#FFB000', '#FF3355', 'The MC *finally* snaps']
  )
})

test('per-slide sound volume and timing survive the script round trip', () => {
  const { slides, warnings } = parseScriptToSlides('[BLACK | 1s | sfx:whoosh | sfxvol:1.5 | sfxat:-0.25] Here it comes', 30)
  assert.deepEqual(warnings, [])
  assert.equal(slides[0].sfx, 'whoosh')
  assert.equal(slides[0].sfxGain, 1.5)
  assert.equal(slides[0].sfxOffset, -0.25)
  const [again] = parseScriptToSlides(serializeSlidesToScript(slides), 30).slides
  assert.deepEqual([again.sfx, again.sfxGain, again.sfxOffset], ['whoosh', 1.5, -0.25])
})

test('scripts written with the old synthesised sound names still work', () => {
  const { slides, warnings } = parseScriptToSlides('[RED | 4f | sfx:snap] 嘘\n[BLACK | 1s | sfx:boom] 真\n[WHITE | 1s | sfx:riser] 実', 30)
  assert.deepEqual(warnings, [])
  assert.deepEqual(slides.map((s) => s.sfx), ['clapper', 'drum', 'whoosh'])
})

test('a slide longer than the limit is capped, with a warning (found by the chaos test)', () => {
  const r = parseScriptToSlides('[RED | 999999s] long', 30)
  assert.equal(r.slides[0].durationFrames, 36000)
  assert.ok(r.warnings.some((w) => /longer than one slide can be/.test(w)))
})

test('an edit in Script mode keeps what the script cannot write: ids, card data and a slide\'s own sound file', () => {
  const sound = pathToMediaUrl('/sounds/hit.wav')
  const old = normalizeSlides([
    { id: 'a', preset: 'black', durationFrames: 30, text: 'One', sfx: 'custom', sfxSrc: sound, sfxGain: 1.2 },
    { id: 'b', preset: 'red', durationFrames: 30, text: 'Two', sfx: 'custom', sfxSrc: sound },
    { id: 'c', preset: 'white', durationFrames: 30, text: 'Three' }
  ])
  // What the app does on Apply: write the script, the person edits it, read it back
  const script = serializeSlidesToScript(old).replace('One', 'One, edited').replace(/sfx:custom([^\]]*\] Two)/, 'sfx:none$1')
  const { slides: parsed } = parseScriptToSlides(script)
  const next = keepWhatScriptCannotSpell(parsed, old)
  assert.deepEqual(next.map((s) => s.id), ['a', 'b', 'c'])
  assert.equal(next[0].text, 'One, edited')
  assert.equal(next[0].sfx, 'custom')
  assert.equal(next[0].sfxSrc, sound, 'the sound file survives an unrelated edit')
  assert.equal(next[0].sfxGain, 1.2)
  assert.equal(next[1].sfx, 'none')
  assert.equal(next[1].sfxSrc, undefined, 'a sound switched off in the script does not keep its file')
  assert.equal(next[2].sfxSrc, undefined)
})

test('the fantasy transitions can be written in a script', () => {
  for (const tr of ['slash', 'ink', 'lightning', 'mist', 'formation', 'burn', 'shockwave', 'scroll', 'shatter', 'petals']) {
    const { slides, warnings } = parseScriptToSlides(`[BLACK | tr:${tr}/12f] x`)
    assert.deepEqual(warnings, [], tr)
    assert.equal(slides[0].transition, tr)
    assert.equal(slides[0].transitionFrames, 12)
  }
})

test('the cultivation text animations, camera moves and looks can be written in a script and come back out', () => {
  for (const anim of ['brush', 'stamp', 'ember', 'shimmer', 'pulse']) {
    const { slides, warnings } = parseScriptToSlides(`[BLACK | anim:${anim}/20f] x`)
    assert.deepEqual(warnings, [], anim)
    assert.equal(slides[0].animation, anim)
    assert.equal(slides[0].animationFrames, 20)
  }
  for (const cam of ['slam', 'descent']) {
    const { slides, warnings } = parseScriptToSlides(`[SCENE | cam:${cam}] x`)
    assert.deepEqual(warnings, [], cam)
    assert.equal(slides[0].camera, cam)
  }
  const { slides, warnings } = parseScriptToSlides('[BLACK | 2s | inkwash | scrollborder | goldleaf] The *Golden Core* forms')
  assert.deepEqual(warnings, [])
  assert.equal(slides[0].inkWash && slides[0].scrollBorder && slides[0].goldLeaf, true)
  const written = serializeSlidesToScript(slides)
  assert.match(written, /inkwash/)
  assert.match(written, /scrollborder/)
  assert.match(written, /goldleaf/)
  const again = parseScriptToSlides(written).slides[0]
  assert.equal(again.inkWash && again.scrollBorder && again.goldLeaf, true)
  // off by default, and not kept as `false`
  const plain = normalizeSlides([{ id: 'a', preset: 'black', durationFrames: 30, text: 'x', inkWash: false, scrollBorder: 'yes', goldLeaf: 0 }])[0]
  assert.equal(plain.inkWash, undefined)
  assert.equal(plain.scrollBorder, undefined)
  assert.equal(plain.goldLeaf, undefined)
})
