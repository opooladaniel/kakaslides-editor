import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defaultTierList, newTierItem, normalizeSlides, slideContentImages, tierItemsInOrder } from '../src/renderer/src/types/slide'
import { buildProfileSlide, buildTierSlide, moveTierItem, nextTierLabel, removeTierItem, tierRevealLength } from '../src/renderer/src/utils/cards'
import { parseScriptToSlides, serializeSlidesToScript } from '../src/renderer/src/utils/scriptParser'
import { frameCacheKey, profileStatGrow } from '../src/renderer/src/renderer/renderSlide'

test('character card data is validated on load: clamps stats, drops web images and junk', () => {
  const [s] = normalizeSlides([
    {
      id: 'c',
      preset: 'black',
      durationFrames: 90,
      text: 'Lin Feng',
      layout: 'profile',
      profile: {
        portraitSrc: 'https://example.com/face.png',
        title: 'The Sword Saint',
        rank: 'S',
        accent: 'gold',
        side: 'middle',
        stats: [{ label: 'Strength', value: 150 }, { label: 'Speed', value: -3, text: 'SSS' }, 'junk', ...Array(10).fill({ label: 'x', value: 1 })]
      }
    }
  ])
  assert.equal(s.layout, 'profile')
  assert.equal(s.profile?.portraitSrc, undefined)
  assert.equal(s.profile?.accent, undefined)
  assert.equal(s.profile?.side, undefined)
  assert.equal(s.profile?.stats?.length, 7) // at most 8 entries read, the junk one skipped
  assert.deepEqual(s.profile?.stats?.slice(0, 2), [
    { label: 'Strength', value: 100 },
    { label: 'Speed', value: 0, text: 'SSS' }
  ])
})

test('tier lists are validated on load: ids made unique, empty items and web images dropped', () => {
  const [s] = normalizeSlides([
    {
      id: 't',
      preset: 'black',
      durationFrames: 90,
      text: 'Ranking',
      layout: 'tierlist',
      tiers: {
        rows: [
          { id: 'r1', label: 'S', color: '#FF7F7F', items: [{ id: 'a', label: 'Aki' }, { id: 'a', label: 'Bo' }, { id: 'x' }] },
          { id: 'r2', label: 'A', color: 'red', items: [{ id: 'w', src: 'http://evil/x.png', label: 'Web' }] }
        ],
        unranked: [{ id: 'u', src: 'media://local?path=C%3A%5Cpic.png' }],
        reveal: 12.4
      }
    }
  ])
  const t = s.tiers!
  assert.deepEqual(t.rows[0].items.map((i) => i.label), ['Aki', 'Bo'])
  assert.notEqual(t.rows[0].items[0].id, t.rows[0].items[1].id)
  assert.equal(t.rows[1].color, '#BFBFBF')
  assert.deepEqual(t.rows[1].items, [{ id: 'w', label: 'Web' }])
  assert.equal(t.unranked?.length, 1)
  assert.equal(t.reveal, 12)
})

test('moving items between tiers and the unranked pool', () => {
  const t = defaultTierList()
  const a = newTierItem({ label: 'Aki' })
  const b = newTierItem({ label: 'Bo' })
  const c = newTierItem({ label: 'Cy' })
  let list = { ...t, unranked: [a, b, c] }
  list = moveTierItem(list, a.id, t.rows[0].id)
  list = moveTierItem(list, b.id, t.rows[0].id, 0)
  list = moveTierItem(list, c.id, t.rows[2].id)
  assert.deepEqual(list.rows[0].items.map((i) => i.label), ['Bo', 'Aki'])
  assert.deepEqual(list.rows[2].items.map((i) => i.label), ['Cy'])
  assert.equal(list.unranked?.length, 0)
  // reorder inside a row
  list = moveTierItem(list, a.id, t.rows[0].id, 0)
  assert.deepEqual(list.rows[0].items.map((i) => i.label), ['Aki', 'Bo'])
  // back to unranked, then remove
  list = moveTierItem(list, b.id, 'unranked')
  assert.deepEqual(list.unranked?.map((i) => i.label), ['Bo'])
  list = removeTierItem(list, b.id)
  assert.equal(list.unranked?.length, 0)
  // unknown id: unchanged
  assert.equal(moveTierItem(list, 'nope', t.rows[0].id), list)
  // reveal order goes top tier first, left to right
  assert.deepEqual(tierItemsInOrder(list).map((o) => o.item.label), ['Aki', 'Cy'])
})

test('tier helpers: next label, reveal length, images used', () => {
  const t = defaultTierList()
  assert.equal(nextTierLabel(t), 'E')
  assert.equal(nextTierLabel(defaultTierList(['S', 'A'])), 'B')
  const slide = buildTierSlide(30)
  assert.equal(tierRevealLength(slide.tiers!, 30), 0)
  assert.equal(tierRevealLength({ ...slide.tiers!, reveal: 10 }, 30), 5 * 10 + 45)
  slide.tiers!.rows[1].items.push(newTierItem({ src: 'media://x/a.png' }))
  assert.deepEqual(slideContentImages(slide), ['media://x/a.png'])
  const card = buildProfileSlide(30)
  assert.deepEqual(slideContentImages({ ...card, profile: { ...card.profile, portraitSrc: 'media://x/p.png' } }), ['media://x/p.png'])
  // a card's portrait doesn't count once the slide uses another layout
  assert.deepEqual(slideContentImages({ ...card, layout: 'single', profile: { portraitSrc: 'media://x/p.png' } }), [])
})

test('the script keeps the layout of cards and tier lists', () => {
  const text = serializeSlidesToScript([buildProfileSlide(30), buildTierSlide(30)])
  assert.match(text, /layout:profile/)
  assert.match(text, /layout:tierlist/)
  const { slides, warnings } = parseScriptToSlides(text, 30)
  assert.deepEqual(warnings, [])
  assert.deepEqual(slides.map((s) => s.layout), ['profile', 'tierlist'])
})

test('an exported character card is held still only once every stat bar is full', () => {
  // The exporter draws a slide's first "still" frame once and repeats it to the end of the slide
  const [card] = normalizeSlides([{ ...buildProfileSlide(30), durationFrames: 400 }])
  const stats = card.profile!.stats!
  assert.ok(stats.length >= 3)
  let firstStill = -1
  for (let f = 0; f < card.durationFrames && firstStill < 0; f++) if (frameCacheKey([card], f) !== null) firstStill = f
  assert.ok(firstStill > 0, 'the card settles at some point')
  stats.forEach((st, i) => assert.equal(profileStatGrow(card, i, firstStill), 1, `"${st.label}" is still growing in the frame the export repeats`))
  // …and not a frame later than needed
  assert.ok(stats.some((_, i) => profileStatGrow(card, i, firstStill - 1) < 1))
})
