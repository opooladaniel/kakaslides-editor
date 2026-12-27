import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Slide, normalizeSlides } from '../src/renderer/src/types/slide'
import { OverlayLayer, newImageLayer, newTextLayer, normalizeLayers } from '../src/renderer/src/types/layer'
import { pathToMediaUrl } from '../src/renderer/src/utils/mediaUrl'
import { hasLook, lookFields, lookPatch, savedLookOf } from '../src/renderer/src/utils/looks'
import {
  BrandKit,
  DEFAULT_BRAND,
  LOGO_MARGIN,
  applyBrandToSlides,
  brandLogoLayer,
  brandNewSlidePatch,
  brandSlidePatch,
  findBrandLogo,
  followVideoLength,
  isDefaultBrand,
  normalizeBrand,
  withBrandLogo,
  withoutBrandLogo
} from '../src/renderer/src/utils/brandKit'
import {
  LIBRARY_KIND,
  MAX_NAME,
  MAX_TEMPLATES,
  UserLibrary,
  buildUserTemplate,
  describeMerge,
  emptyLibrary,
  libraryForDisk,
  libraryMediaPaths,
  makeLook,
  makeTemplate,
  mergeLibrary,
  normalizeLibrary,
  uniqueName
} from '../src/renderer/src/utils/userLibrary'

const slide = (extra: Partial<Slide> = {}): Slide => ({ id: 's1', preset: 'black', durationFrames: 30, text: 'Hello', ...extra })
const styled = (): Slide =>
  slide({
    id: 'styled',
    preset: 'red',
    durationFrames: 90,
    text: 'The *title*',
    subtext: 'SCENE 01',
    aboveText: 'above',
    footerText: 'footer',
    customBgColor: '#102030',
    customTextColor: '#FFEEDD',
    font: 'gothic',
    smallFont: 'charm',
    fontSizeScale: 1.4,
    textPosition: 'bottom',
    vignette: true,
    grain: true,
    pattern: 'dots',
    bgDim: 0.4,
    bgFit: 'blur',
    bgImageSrc: pathToMediaUrl('/pics/cover.png'),
    overlaySrc: pathToMediaUrl('/pics/texture.png'),
    animation: 'rise',
    camera: 'zoom-in',
    sfx: 'drum',
    sfxGain: 0.5,
    transition: 'fade',
    transitionFrames: 8,
    layout: 'cols-2',
    panels: [{ text: 'second panel' }]
  })
const brand = (extra: Partial<BrandKit> = {}): BrandKit => ({ ...DEFAULT_BRAND, name: '@channel', bgColor: '#123B2A', textColor: '#EEFFEE', accentColor: '#7DFF9A', titleFont: 'display', smallFont: 'gothic', ...extra })

/* ---------------------------------------------------------------- looks */

test('a saved look keeps how a slide looks, not its words, length, sound, transition, layout or picture', () => {
  const look = savedLookOf(styled())
  assert.deepEqual(look, {
    preset: 'red',
    customBgColor: '#102030',
    customTextColor: '#FFEEDD',
    font: 'gothic',
    smallFont: 'charm',
    fontSizeScale: 1.4,
    textPosition: 'bottom',
    vignette: true,
    grain: true,
    pattern: 'dots',
    bgDim: 0.4,
    bgFit: 'blur',
    overlaySrc: pathToMediaUrl('/pics/texture.png'),
    animation: 'rise',
    camera: 'zoom-in'
  })
})

test('applying a look changes the look only, and clears look settings the look does not have', () => {
  const target = slide({ id: 't', text: 'Keep me', durationFrames: 12, subtext: 'keep', sfx: 'ding', transition: 'flash', transitionFrames: 4, bgImageSrc: 'media://local?path=%2Fmine.png', letterbox: true, textGlow: true, font: 'pixel' })
  const look = savedLookOf(styled())
  const next: Slide = { ...target, ...lookPatch(target, look) }
  // untouched
  for (const k of ['id', 'text', 'durationFrames', 'subtext', 'sfx', 'transition', 'transitionFrames', 'bgImageSrc'] as const) assert.deepEqual(next[k], target[k], k)
  assert.equal(next.layout, undefined)
  assert.equal(next.panels, undefined)
  // the look arrived
  assert.equal(next.preset, 'red')
  assert.equal(next.customBgColor, '#102030')
  assert.equal(next.font, 'gothic')
  assert.equal(next.vignette, true)
  // settings the look doesn't have are gone, so the slide matches it exactly
  assert.equal(next.letterbox, undefined)
  assert.equal(next.textGlow, undefined)
  assert.deepEqual(savedLookOf(next), look)
  assert.equal(hasLook(next, look), true)
  assert.equal(hasLook(target, look), false)
  // the patch (what the store gets) never mentions words, timing, sound or transition
  const keys = Object.keys(lookPatch(target, look))
  for (const k of ['id', 'text', 'durationFrames', 'subtext', 'sfx', 'sfxGain', 'transition', 'transitionFrames', 'layout', 'panels', 'bgImageSrc']) assert.equal(keys.includes(k), false, k)
})

test('"Match the look" (several slides selected) still copies the transition and background, as before', () => {
  const l = lookFields(styled())
  assert.equal(l.transition, 'fade')
  assert.equal(l.bgImageSrc, pathToMediaUrl('/pics/cover.png'))
  assert.equal('text' in l || 'sfx' in l || 'durationFrames' in l || 'subtext' in l || 'panels' in l, false)
})

/* ---------------------------------------------------------------- brand */

test('a brand kit from a file is checked field by field', () => {
  assert.deepEqual(normalizeBrand(null), DEFAULT_BRAND)
  assert.deepEqual(normalizeBrand('nonsense'), DEFAULT_BRAND)
  const b = normalizeBrand({
    name: '  @my   channel \n',
    bgColor: '#abc',
    textColor: 'red',
    accentColor: '#12345G',
    titleFont: 'comic-sans',
    smallFont: 'pixel',
    logoSrc: 'https://example.com/logo.png',
    logoCorner: 'middle',
    logoSize: 99,
    logoOpacity: -3,
    nameSide: 'top',
    useForNewSlides: 'yes',
    extra: { evil: true }
  })
  assert.equal(b.name, '@my channel')
  assert.equal(b.bgColor, '#AABBCC')
  assert.equal(b.textColor, DEFAULT_BRAND.textColor)
  assert.equal(b.accentColor, DEFAULT_BRAND.accentColor)
  assert.equal(b.titleFont, 'mincho')
  assert.equal(b.smallFont, 'pixel')
  assert.equal(b.logoSrc, undefined) // web addresses are never loaded
  assert.equal(b.logoCorner, 'top-right')
  assert.equal(b.logoSize, 0.4)
  assert.equal(b.logoOpacity, 0.05)
  assert.equal(b.nameSide, 'none')
  assert.equal(b.useForNewSlides, false)
  assert.equal('extra' in b, false)
  assert.equal(normalizeBrand({ logoSrc: 'logo.png' }).logoSrc, undefined) // relative: no project folder to resolve it in
  assert.equal(normalizeBrand({ logoSrc: '/abs/clip.mp4' }).logoSrc, undefined) // a logo is a picture
  assert.equal(normalizeBrand({ logoSrc: '/abs/logo.png' }).logoSrc, pathToMediaUrl('/abs/logo.png'))
  assert.equal(normalizeBrand({ logoSrc: 'C:\\art\\logo.png' }).logoSrc, pathToMediaUrl('C:\\art\\logo.png'))
  assert.equal(normalizeBrand({ name: 'x'.repeat(500) }).name.length, 60)
})

test('applying the brand puts colours and fonts on slides and says how many changed', () => {
  const slides = [slide({ id: 'a', text: 'One', sfx: 'ding', vignette: true }), slide({ id: 'b', preset: 'white', text: 'Two', customBgColor: '#FFFFFF' }), slide({ id: 'c', text: 'Three' })]
  const all = applyBrandToSlides(slides, brand())
  assert.equal(all.changed, 3)
  for (const s of all.slides) {
    assert.equal(s.customBgColor, '#123B2A')
    assert.equal(s.customTextColor, '#EEFFEE')
    assert.equal(s.highlightColor, '#7DFF9A')
    assert.equal(s.font, 'display')
    assert.equal(s.smallFont, 'gothic')
  }
  // words, timing, sound and effects are not touched
  assert.equal(all.slides[0].text, 'One')
  assert.equal(all.slides[0].sfx, 'ding')
  assert.equal(all.slides[0].vignette, true)
  assert.equal(all.slides[1].preset, 'white')
  // a second press changes nothing and returns the very same slides
  const again = applyBrandToSlides(all.slides, brand())
  assert.equal(again.changed, 0)
  assert.equal(again.slides, all.slides)
  // only the chosen slides
  const some = applyBrandToSlides(slides, brand(), ['b'])
  assert.equal(some.changed, 1)
  assert.equal(some.slides[0], slides[0])
  assert.equal(some.slides[1].customBgColor, '#123B2A')
  // inputs are never modified
  assert.equal(slides[1].customBgColor, '#FFFFFF')
})

test('the default fonts are stored the way slides store them (no font = Mincho, small text follows the title)', () => {
  const p = brandSlidePatch(brand({ titleFont: 'mincho', smallFont: 'mincho' }), slide({ font: 'pixel', smallFont: 'charm' }))
  assert.equal('font' in p && p.font === undefined, true)
  assert.equal('smallFont' in p && p.smallFont === undefined, true)
  const [clean] = normalizeSlides([{ ...slide({ font: 'pixel' }), ...p }])
  assert.equal(clean.font, undefined)
})

test('the channel name goes along an edge only when asked, and character cards take the accent', () => {
  assert.equal(brandSlidePatch(brand(), slide()).sideLeftText, undefined)
  assert.equal(brandSlidePatch(brand({ nameSide: 'left' }), slide()).sideLeftText, '@channel')
  assert.equal(brandSlidePatch(brand({ nameSide: 'right', name: ' @x ' }), slide()).sideRightText, '@x')
  assert.equal(brandSlidePatch(brand({ nameSide: 'right', name: '' }), slide()).sideRightText, undefined)
  const card = slide({ layout: 'profile', profile: { title: 'Saint', accent: '#E0B84A' } })
  const r = applyBrandToSlides([card], brand())
  assert.deepEqual(r.slides[0].profile, { title: 'Saint', accent: '#7DFF9A' })
  assert.equal(applyBrandToSlides(r.slides, brand()).changed, 0)
})

test('"Use my brand for new slides" gives new slides the brand; a red flash stays red', () => {
  assert.equal(brandNewSlidePatch(brand(), 'black'), null)
  const on = brand({ useForNewSlides: true })
  assert.deepEqual(brandNewSlidePatch(on, 'black'), { customBgColor: '#123B2A', customTextColor: '#EEFFEE', highlightColor: '#7DFF9A', font: 'display', smallFont: 'gothic' })
  assert.deepEqual(brandNewSlidePatch(on, 'red'), { highlightColor: '#7DFF9A', font: 'display', smallFont: 'gothic' })
  // no undefined values, so a new slide has no empty fields
  assert.deepEqual(brandNewSlidePatch({ ...DEFAULT_BRAND, useForNewSlides: true }, 'white'), { customBgColor: '#000000', customTextColor: '#F4F4F4', highlightColor: '#FFD400' })
})

test('the logo sits inside the chosen corner with the same gap on both sides', () => {
  const place = { totalFrames: 300, frameWidth: 1920, frameHeight: 1080, imageWidth: 400, imageHeight: 200 }
  const b = brand({ logoSrc: pathToMediaUrl('/art/logo.png'), logoSize: 0.1, logoOpacity: 0.8 })
  const gap = LOGO_MARGIN * 1080
  const edges = (l: OverlayLayer) => {
    const w = (l.width ?? 0) * 1920
    const h = w * (200 / 400)
    return { left: l.x * 1920 - w / 2, right: l.x * 1920 + w / 2, top: l.y * 1080 - h / 2, bottom: l.y * 1080 + h / 2 }
  }
  const near = (a: number, e: number) => assert.ok(Math.abs(a - e) < 0.01, `${a} vs ${e}`)
  const tr = brandLogoLayer({ ...b, logoCorner: 'top-right' }, place)!
  near(edges(tr).right, 1920 - gap)
  near(edges(tr).top, gap)
  const bl = brandLogoLayer({ ...b, logoCorner: 'bottom-left' }, place)!
  near(edges(bl).left, gap)
  near(edges(bl).bottom, 1080 - gap)
  // whole video, marked, plain image layer that survives a project save and reopen
  assert.equal(tr.start, 0)
  assert.equal(tr.duration, 300)
  assert.equal(tr.opacity, 0.8)
  assert.equal(tr.role, 'brand-logo')
  assert.deepEqual(normalizeLayers([tr]), [tr])
  // portrait video: still inside the frame
  const tall = brandLogoLayer({ ...b, logoCorner: 'bottom-right', logoSize: 0.4 }, { ...place, frameWidth: 1080, frameHeight: 1920 })!
  assert.ok(tall.x < 1 && tall.y < 1 && tall.x > 0.5 && tall.y > 0.5)
  assert.equal(brandLogoLayer(brand(), place), null) // no logo chosen
})

test('adding the logo twice leaves one logo layer; removing it leaves the other layers alone', () => {
  const place = { totalFrames: 100, frameWidth: 1920, frameHeight: 1080, imageWidth: 100, imageHeight: 100 }
  const b = brand({ logoSrc: pathToMediaUrl('/art/logo.png') })
  const text = newTextLayer(0, 30)
  const picture = newImageLayer(0, 30, pathToMediaUrl('/art/sticker.png'))
  const first = withBrandLogo([text, picture], brandLogoLayer(b, place)!)
  assert.equal(first.updated, false)
  assert.equal(first.layers.length, 3)
  const moved = withBrandLogo([first.layers[2], text, picture], brandLogoLayer({ ...b, logoCorner: 'bottom-left', logoSize: 0.2 }, { ...place, totalFrames: 250 })!)
  assert.equal(moved.updated, true)
  assert.equal(moved.layers.length, 3)
  assert.equal(moved.layers.filter((l) => l.role === 'brand-logo').length, 1)
  // same layer (id and place in the stack), new settings
  assert.equal(moved.layers[0].id, first.layers[2].id)
  assert.equal(moved.layers[0].width, 0.2)
  assert.equal(moved.layers[0].duration, 250)
  assert.ok(moved.layers[0].x < 0.5 && moved.layers[0].y > 0.5)
  // a copy the user made of the logo stays as an ordinary picture
  const withCopy = withBrandLogo([...moved.layers, { ...moved.layers[0], id: 'copy' }], brandLogoLayer(b, place)!)
  assert.equal(withCopy.layers.length, 4)
  assert.equal(withCopy.layers.filter((l) => l.role === 'brand-logo').length, 1)
  assert.deepEqual(withoutBrandLogo(moved.layers), [text, picture])
  assert.equal(findBrandLogo([text, picture]), undefined)
})

test('a logo that covered the whole video keeps covering it when the video changes length', () => {
  const b = brand({ logoSrc: pathToMediaUrl('/art/logo.png') })
  const logo = brandLogoLayer(b, { totalFrames: 100, frameWidth: 16, frameHeight: 9, imageWidth: 1, imageHeight: 1 })!
  const text = newTextLayer(10, 30)
  const longer = followVideoLength([text, logo], 100, 160)
  assert.equal(longer[1].duration, 160)
  assert.equal(longer[0], text)
  assert.equal(followVideoLength(longer, 160, 40)[1].duration, 40)
  // a logo the user trimmed or moved is theirs to place
  const trimmed = [{ ...logo, duration: 50 }]
  assert.equal(followVideoLength(trimmed, 100, 160), trimmed)
  const movedLater = [{ ...logo, start: 5 }]
  assert.equal(followVideoLength(movedLater, 100, 160), movedLater)
  const none = [text]
  assert.equal(followVideoLength(none, 100, 160), none)
})

/* ---------------------------------------------------------------- library file */

const sampleLibrary = (): UserLibrary => {
  const lib = emptyLibrary()
  lib.templates.push(makeTemplate('Intro', [styled(), slide({ id: 'x', text: 'Second' })], 30))
  lib.looks.push(makeLook('Red night', styled()))
  lib.brand = brand({ logoSrc: pathToMediaUrl('/art/logo.png') })
  return lib
}

test('a template is a copy: new ids, and later edits to the slides do not reach it', () => {
  const src = [styled(), slide({ id: 'x', text: 'Second' })]
  const t = makeTemplate('  Intro   card ', src, 30)
  assert.equal(t.name, 'Intro card')
  assert.equal(t.slides.length, 2)
  assert.notEqual(t.slides[0].id, src[0].id)
  src[0].text = 'changed later'
  src[0].panels![0].text = 'changed later'
  assert.equal(t.slides[0].text, 'The *title*')
  assert.equal(t.slides[0].panels![0].text, 'second panel')
  assert.equal(makeTemplate('', src, 30).name, 'My template')
  assert.equal(makeTemplate('Intro', src, 30, ['intro', 'Intro (2)']).name, 'Intro (3)')
})

test('inserting a template gives fresh ids each time and rescales lengths to the project frame rate', () => {
  const t = makeTemplate('Intro', [styled()], 30)
  const a = buildUserTemplate(t, 30)
  const b = buildUserTemplate(t, 60)
  assert.notEqual(a[0].id, t.slides[0].id)
  assert.notEqual(a[0].id, b[0].id)
  assert.equal(a[0].durationFrames, 90)
  assert.equal(b[0].durationFrames, 180)
  assert.equal(b[0].transitionFrames, 16)
  assert.equal(a[0].text, 'The *title*')
  assert.equal(a[0].bgImageSrc, pathToMediaUrl('/pics/cover.png'))
  // the inserted slides are their own objects
  a[0].panels![0].text = 'edited in the project'
  assert.equal(t.slides[0].panels![0].text, 'second panel')
})

test('the library file holds absolute paths and reads back exactly as it was', () => {
  const lib = sampleLibrary()
  const disk = libraryForDisk(lib)
  assert.equal(disk.kind, LIBRARY_KIND)
  const text = JSON.stringify(disk)
  assert.equal(text.includes('media://'), false)
  assert.ok(text.includes('"/pics/cover.png"') && text.includes('"/art/logo.png"') && text.includes('"/pics/texture.png"'))
  const back = normalizeLibrary(JSON.parse(text))
  assert.equal(back.dropped, 0)
  assert.deepEqual(back.library, lib)
  assert.deepEqual(libraryMediaPaths(lib).sort(), ['/art/logo.png', '/pics/cover.png', '/pics/texture.png'])
})

test('a damaged or hostile library file never throws and never brings in web addresses', () => {
  for (const junk of [undefined, null, 7, 'text', [], [1, 2], { templates: 'no', looks: 5, brand: [] }, { templates: [null, 3, 'x', {}, { slides: [] }, { slides: 'x' }], looks: [null, {}, { look: 'x' }, { look: [] }] }]) {
    const r = normalizeLibrary(junk)
    assert.deepEqual(r.library, emptyLibrary())
  }
  assert.equal(normalizeLibrary({ templates: [null, {}, { slides: [] }], looks: [{}, { look: 4 }] }).dropped, 5)
  const r = normalizeLibrary({
    kind: LIBRARY_KIND,
    version: 99,
    __proto__: { polluted: true },
    templates: [
      {
        id: 'same',
        name: 'x'.repeat(500),
        fps: 1000,
        slides: [
          { preset: 'neon', durationFrames: -5, text: 42, bgImageSrc: 'https://evil.example/track.png', overlaySrc: '../../secret.png', sfxSrc: 'file:///etc/passwd', customBgColor: 'javascript:alert(1)', font: { toString: 'x' } },
          { preset: 'scene', durationFrames: 1e12, text: 'ok', bgImageSrc: '/home/me/pic.jpg', profile: { portraitSrc: 'http://evil.example/p.png', title: 'T' }, tiers: { rows: [{ label: 'S', items: [{ src: 'https://evil.example/i.png' }, { label: 'kept', src: 'relative.png' }, { src: '/abs/item.png' }] }] } },
          'not a slide'
        ]
      },
      { id: 'same', name: 'x'.repeat(500), slides: [{ text: 'second with the same id and name' }] }
    ],
    looks: [{ id: 'same', name: '', look: { preset: 'white', text: 'words do not belong in a look', durationFrames: 999, transition: 'fade', sfx: 'drum', bgImageSrc: '/x.png', overlaySrc: 'https://evil.example/o.png', vignette: 'yes', grain: true } }],
    brand: { bgColor: '#010203', logoSrc: 'data:image/png;base64,AAAA' }
  })
  assert.equal(JSON.stringify(r.library).includes('evil.example'), false)
  assert.equal(JSON.stringify(r.library).includes('secret'), false)
  assert.equal(JSON.stringify(r.library).includes('passwd'), false)
  assert.equal(({} as Record<string, unknown>).polluted, undefined)
  const [t1, t2] = r.library.templates
  assert.equal(t1.name.length, MAX_NAME)
  assert.notEqual(t1.name, t2.name) // two entries never share a name…
  assert.notEqual(t1.id, t2.id) // …or an id
  assert.equal(t1.fps, 30)
  assert.equal(t1.slides.length, 2)
  assert.equal(t1.slides[0].preset, 'black')
  assert.equal(t1.slides[0].durationFrames, 1)
  assert.equal(t1.slides[0].text, '')
  assert.equal(t1.slides[0].customBgColor, undefined)
  assert.equal(t1.slides[0].font, undefined)
  assert.equal(t1.slides[1].durationFrames, 36000)
  assert.equal(t1.slides[1].bgImageSrc, pathToMediaUrl('/home/me/pic.jpg'))
  assert.equal(t1.slides[1].profile?.portraitSrc, undefined)
  assert.deepEqual(t1.slides[1].tiers?.rows[0].items.map((i) => [i.label, i.src]), [['kept', undefined], [undefined, pathToMediaUrl('/abs/item.png')]])
  assert.deepEqual(r.library.looks[0].look, { preset: 'white', grain: true })
  assert.equal(r.library.looks[0].name, 'Untitled look')
  assert.equal(r.library.brand.bgColor, '#010203')
  assert.equal(r.library.brand.logoSrc, undefined)
  // far too many entries: the extra ones are left out and counted
  const many = normalizeLibrary({ templates: Array.from({ length: MAX_TEMPLATES + 25 }, (_, i) => ({ name: `T${i}`, slides: [{ text: String(i) }] })) })
  assert.equal(many.library.templates.length, MAX_TEMPLATES)
  assert.equal(many.dropped, 25)
})

test('names stay unique without losing either entry', () => {
  assert.equal(uniqueName('Intro', []), 'Intro')
  assert.equal(uniqueName('Intro', ['intro']), 'Intro (2)')
  assert.equal(uniqueName('Intro (2)', ['Intro', 'Intro (2)']), 'Intro (3)')
  const long = 'n'.repeat(MAX_NAME)
  const next = uniqueName(long, [long])
  assert.equal(next.length, MAX_NAME)
  assert.ok(next.endsWith(' (2)'))
})

test('importing the same file twice adds nothing the second time', () => {
  const mine = emptyLibrary()
  const file = normalizeLibrary(JSON.parse(JSON.stringify(libraryForDisk(sampleLibrary())))).library
  const once = mergeLibrary(mine, file)
  assert.equal(once.templatesAdded, 1)
  assert.equal(once.looksAdded, 1)
  assert.equal(once.duplicates, 0)
  assert.equal(once.brand, 'adopted') // my kit was untouched, so theirs becomes mine
  assert.equal(once.library.brand.name, '@channel')
  const twice = mergeLibrary(once.library, file)
  assert.equal(twice.templatesAdded + twice.looksAdded, 0)
  assert.equal(twice.duplicates, 2)
  assert.equal(twice.brand, 'same')
  assert.deepEqual(twice.library, once.library)
  assert.match(describeMerge(once), /Added 1 template and 1 look\./)
  assert.match(describeMerge(twice), /Nothing new to add\. 2 were already in your library\./)
  // nothing was changed in place
  assert.deepEqual(mine, emptyLibrary())
  // even after I rename my copy, the same content is not added again
  const renamed = { ...once.library, templates: once.library.templates.map((t) => ({ ...t, name: 'Opening' })) }
  assert.equal(mergeLibrary(renamed, file).templatesAdded, 0)
})

test('an import never replaces what I have: same name but different content keeps both', () => {
  const mine = sampleLibrary()
  mine.brand = brand({ name: '@mine', useForNewSlides: true })
  const theirs = emptyLibrary()
  theirs.templates.push({ ...makeTemplate('Intro', [slide({ text: 'A different intro' })], 30), id: mine.templates[0].id })
  theirs.looks.push(makeLook('Red night', slide({ preset: 'white' })))
  theirs.brand = brand({ name: '@theirs', bgColor: '#FF0000' })
  const before = JSON.stringify(mine)
  const m = mergeLibrary(mine, theirs)
  assert.equal(JSON.stringify(mine), before)
  assert.deepEqual(m.library.templates.map((t) => t.name), ['Intro', 'Intro (2)'])
  assert.deepEqual(m.library.looks.map((l) => l.name), ['Red night', 'Red night (2)'])
  assert.deepEqual(m.renamed, ['Intro (2)', 'Red night (2)'])
  assert.equal(new Set(m.library.templates.map((t) => t.id)).size, 2) // a clashing id gets a new one
  assert.deepEqual(m.library.templates[0], mine.templates[0])
  // my brand kit is kept; theirs is offered, not applied
  assert.equal(m.brand, 'different')
  assert.equal(m.library.brand.name, '@mine')
  assert.equal(m.incomingBrand?.name, '@theirs')
  assert.match(describeMerge(m), /Renamed to keep both: Intro \(2\), Red night \(2\)\./)
  assert.match(describeMerge(m), /different brand kit/)
  // an untouched kit in the file is not worth asking about
  assert.equal(mergeLibrary(mine, emptyLibrary()).brand, 'same')
  assert.equal(isDefaultBrand(emptyLibrary().brand), true)
  // adopting a kit keeps my own "use for new slides" switch
  const fresh = { ...emptyLibrary(), brand: { ...DEFAULT_BRAND, useForNewSlides: true } }
  const adopted = mergeLibrary(fresh, theirs)
  assert.equal(adopted.brand, 'adopted')
  assert.equal(adopted.library.brand.useForNewSlides, true)
  assert.equal(adopted.library.brand.bgColor, '#FF0000')
})

test('a full library says so instead of dropping entries silently', () => {
  const mine = emptyLibrary()
  for (let i = 0; i < MAX_TEMPLATES; i++) mine.templates.push(makeTemplate(`T${i}`, [slide({ text: `mine ${i}` })], 30))
  const theirs = emptyLibrary()
  theirs.templates.push(makeTemplate('One more', [slide({ text: 'theirs' })], 30))
  const m = mergeLibrary(mine, theirs)
  assert.equal(m.templatesAdded, 0)
  assert.equal(m.full, 1)
  assert.equal(m.library.templates.length, MAX_TEMPLATES)
  assert.match(describeMerge(m), /library is full/)
})

import { lookOf } from '../src/renderer/src/utils/narrationSync'
import { buildChapterCards } from '../src/renderer/src/utils/chapterCards'
import { videoEndFrame, getTotalFrames } from '../src/renderer/src/utils/timeline'

test('copying the look of the YouTube-thumbnail slide does not make more thumbnails', () => {
  const [thumb] = normalizeSlides([{ id: 't', preset: 'red', durationFrames: 30, text: 'BIG HEADLINE', thumbnail: true }])
  assert.equal(thumb.thumbnail, true)
  // Slides made from narration, chapter cards, "Match the look" and "Save this look" all start here
  assert.equal(lookOf(thumb).thumbnail, undefined)
  assert.equal(lookOf(thumb).preset, 'red')
  assert.equal('thumbnail' in lookFields(thumb), false)
  assert.equal('thumbnail' in savedLookOf(thumb), false)
  const cards = buildChapterCards([{ number: '1', title: 'One' }, { number: '2', title: 'Two' }], { fps: 30, seconds: 2, lookFrom: thumb, label: 'Chapter' })
  assert.ok(cards.every((c) => !c.thumbnail))
  // …so they are part of the exported video (trailing thumbnail slides are left out of it)
  const all = [...cards, thumb]
  assert.equal(videoEndFrame(all), getTotalFrames(cards))
})

