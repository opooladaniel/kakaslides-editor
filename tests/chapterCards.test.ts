import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildChapterCards, chapterCardText, parseChapterList } from '../src/renderer/src/utils/chapterCards'
import { normalizeSlides } from '../src/renderer/src/types/slide'

test('reads the ways people write chapter lists', () => {
  const list = parseChapterList(
    [
      'Prologue',
      'Chapter 1: The Awakening',
      'chapter 2 - A Debt Repaid',
      'Ch. 3 The Sect Trial',
      '4. Thunder Tribulation',
      '5) Old Enemies',
      '6 - The Auction',
      'Chapter 7',
      'Chapter 12.5: Interlude',
      'Part IV — The Capital',
      '第十二章 覚醒',
      '   ',
      '- Epilogue',
      '2001: A Space Odyssey'
    ].join('\n')
  )
  assert.deepEqual(list, [
    { title: 'Prologue' },
    { number: '1', title: 'The Awakening' },
    { number: '2', title: 'A Debt Repaid' },
    { number: '3', title: 'The Sect Trial' },
    { number: '4', title: 'Thunder Tribulation' },
    { number: '5', title: 'Old Enemies' },
    { number: '6', title: 'The Auction' },
    { number: '7', title: '' },
    { number: '12.5', title: 'Interlude' },
    { number: 'IV', title: 'The Capital' },
    { number: '十二', title: '覚醒' },
    { title: 'Epilogue' },
    { number: '2001', title: 'A Space Odyssey' }
  ])
})

test('a title that only starts with a word like "Chapel" or "Part-time" is not a chapter number', () => {
  assert.deepEqual(parseChapterList('Chapel of Bones\nPart-time Hero\nIvy and the Vine\nBook of the Dead'), [
    { title: 'Chapel of Bones' },
    { title: 'Part-time Hero' },
    { title: 'Ivy and the Vine' },
    { title: 'Book of the Dead' }
  ])
})

test('titles that start with the letters of a heading word and a roman numeral stay titles', () => {
  const titles = ['Child of Light', 'Chill Day', 'Chili Dogs', 'Epic Battle', 'Part Mix Tape', 'Book Civil War', 'Episode Mid Season', 'Child', 'Epic']
  assert.deepEqual(parseChapterList(titles.join('\n')), titles.map((title) => ({ title })))
  // Real roman numerals after a heading word still count
  assert.deepEqual(parseChapterList('Part IV\nCh. I The Gate\nBook II: Ashes\nCh12 Tight\nEpisode X'), [
    { number: 'IV', title: '' },
    { number: 'I', title: 'The Gate' },
    { number: 'II', title: 'Ashes' },
    { number: '12', title: 'Tight' },
    { number: 'X', title: '' }
  ])
})

test('a spreadsheet header that says "Ep" or "Chap" is skipped like any other header', () => {
  for (const head of ['Ep', 'Chap', 'Chapter', 'No.', 'Episode'])
    assert.deepEqual(parseChapterList(`${head},Title\n1,The Awakening\n2,A Debt Repaid`), [
      { number: '1', title: 'The Awakening' },
      { number: '2', title: 'A Debt Repaid' }
    ], head)
})

test('reads a spreadsheet export (CSV with a header, quoted commas) and tab-separated rows', () => {
  assert.deepEqual(parseChapterList('Chapter,Title\n1,The Awakening\n2,"Blood, Sweat and Qi"\n3,"He said ""no"""'), [
    { number: '1', title: 'The Awakening' },
    { number: '2', title: 'Blood, Sweat and Qi' },
    { number: '3', title: 'He said "no"' }
  ])
  assert.deepEqual(parseChapterList('No.\tName\n1\tThe Awakening\nChapter 2\tA Debt Repaid'), [
    { number: '1', title: 'The Awakening' },
    { number: '2', title: 'A Debt Repaid' }
  ])
  // A plain list with commas in the titles is not a spreadsheet
  assert.deepEqual(parseChapterList('Fire, then Ash\nThe End, Again'), [{ title: 'Fire, then Ash' }, { title: 'The End, Again' }])
})

test('card text: small "Chapter 12" line over the title; a bare number or bare title fills the big line', () => {
  assert.deepEqual(chapterCardText({ number: '12', title: 'The Awakening' }, 0, { label: 'Chapter' }), { small: 'Chapter 12', big: 'The Awakening' })
  assert.deepEqual(chapterCardText({ number: '12', title: '' }, 0, { label: 'Chapter' }), { big: 'Chapter 12' })
  assert.deepEqual(chapterCardText({ title: 'Prologue' }, 0, { label: 'Chapter' }), { big: 'Prologue' })
  assert.deepEqual(chapterCardText({ number: '3', title: 'X' }, 0, { label: '' }), { small: '3', big: 'X' })
  assert.deepEqual(chapterCardText({ number: '3', title: 'X' }, 6, { label: 'Episode', renumber: true }), { small: 'Episode 7', big: 'X' })
})

test('builds one valid card per chapter with the chosen length', () => {
  const cards = buildChapterCards(parseChapterList('Prologue\nChapter 1: One\nChapter 2: Two'), { fps: 30, seconds: 2.5, label: 'Chapter' })
  assert.equal(cards.length, 3)
  assert.deepEqual(cards.map((c) => [c.aboveText, c.text, c.durationFrames]), [
    [undefined, 'Prologue', 75],
    ['Chapter 1', 'One', 75],
    ['Chapter 2', 'Two', 75]
  ])
  assert.equal(new Set(cards.map((c) => c.id)).size, 3)
  assert.deepEqual(normalizeSlides(cards), cards)
})

test('renumbering counts only the numbered chapters, or everything when nothing is numbered', () => {
  const a = buildChapterCards(parseChapterList('Prologue\nChapter 7: One\nChapter 9: Two'), { fps: 30, seconds: 2, label: 'Chapter', renumber: true })
  assert.deepEqual(a.map((c) => c.aboveText), [undefined, 'Chapter 1', 'Chapter 2'])
  const b = buildChapterCards(parseChapterList('The Awakening\nA Debt Repaid'), { fps: 30, seconds: 2, label: 'Chapter', renumber: true })
  assert.deepEqual(b.map((c) => [c.aboveText, c.text]), [['Chapter 1', 'The Awakening'], ['Chapter 2', 'A Debt Repaid']])
})

test('cards can copy the look of a slide without its words or sound', () => {
  const [card] = buildChapterCards([{ number: '1', title: 'One' }], {
    fps: 30,
    seconds: 2,
    label: 'Chapter',
    lookFrom: { id: 'x', preset: 'red', durationFrames: 10, text: 'old words', subtext: 'old corner', font: 'impact', vignette: true, sfx: 'thud', layout: 'cols-2', panels: [{ text: 'p' }] }
  })
  assert.equal(card.preset, 'red')
  assert.equal(card.font, 'impact')
  assert.equal(card.vignette, true)
  assert.equal(card.text, 'One')
  assert.equal(card.aboveText, 'Chapter 1')
  assert.equal(card.subtext, undefined)
  assert.equal(card.panels, undefined)
  assert.equal(card.layout, 'single')
})
