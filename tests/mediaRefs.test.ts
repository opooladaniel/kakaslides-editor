import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { collectMediaPaths, countMediaUses, replaceMediaPaths } from '../src/renderer/src/utils/mediaRefs'
import { pathToMediaUrl } from '../src/renderer/src/utils/mediaUrl'

const A = path.resolve('/art/scene one.png')
const B = path.resolve('/music/bed.mp3')
const C = path.resolve('/art/portrait.png')
const project = {
  slides: [
    { id: 'a', text: 'no files here', bgImageSrc: '' },
    { id: 'b', bgImageSrc: pathToMediaUrl(A), profile: { portraitSrc: pathToMediaUrl(C) } },
    { id: 'c', tiers: { rows: [{ items: [{ src: pathToMediaUrl(C) }] }], unranked: [{ src: pathToMediaUrl(A) }] } }
  ],
  layers: [{ id: 'l', kind: 'image', src: pathToMediaUrl(A) }],
  musicClips: [{ id: 'm1', src: pathToMediaUrl(B) }, { id: 'm2', src: pathToMediaUrl(B) }]
}

test('media refs: every file a project mentions is found, wherever it is mentioned', () => {
  assert.deepEqual(collectMediaPaths(project).sort(), [A, B, C].sort())
  const uses = countMediaUses(project)
  assert.equal(uses.get(A), 3)
  assert.equal(uses.get(B), 2)
  assert.equal(uses.get(C), 2)
  assert.deepEqual(collectMediaPaths({ text: 'media is a word, not a file', n: 3, x: null }), [])
})

test('media refs: files are swapped everywhere, and untouched parts are not rebuilt', () => {
  const A2 = path.resolve('/moved/scene one.png')
  const next = replaceMediaPaths(project, { [A]: A2 })
  assert.deepEqual(collectMediaPaths(next).sort(), [A2, B, C].sort())
  assert.equal(next.slides[0], project.slides[0], 'a slide without the file is the same object')
  assert.equal(next.musicClips, project.musicClips, 'the songs were not touched')
  assert.notEqual(next.slides[1], project.slides[1])
  assert.equal(next.slides[1].profile.portraitSrc, project.slides[1].profile.portraitSrc)
  assert.equal(replaceMediaPaths(project, {}), project, 'nothing to move: the very same project')
  // The original is not changed
  assert.equal(project.layers[0].src, pathToMediaUrl(A))
})
