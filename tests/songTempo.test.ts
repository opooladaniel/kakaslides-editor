import { test } from 'node:test'
import assert from 'node:assert/strict'
import { MusicClip, normalizeMusicClips, songTempo, withSongTempo } from '../src/renderer/src/utils/musicClips'

const clip = (id: string, src: string, start: number, extra: Partial<MusicClip> = {}): MusicClip => ({ id, src, start, offsetSec: 0, duration: 300, volume: 1, fadeIn: 0, fadeOut: 0, ...extra })
const A = 'media://local?path=%2Fmusic%2Fslow.mp3'
const B = 'media://local?path=%2Fmusic%2Ffast.mp3'

test('song tempo: a song with its own tempo uses it, the others use the project tempo', () => {
  let clips = [clip('a1', A, 0), clip('a2', A, 300, { offsetSec: 10 }), clip('b', B, 600)]
  assert.deepEqual(songTempo(clips, A, 120, 0.5), { bpm: 120, offsetSec: 0.5 }, 'no own tempo: the project one')
  assert.equal(songTempo(clips, A, 0, 0), null, 'no tempo anywhere')
  clips = withSongTempo(clips, B, { bpm: 174.004, offsetSec: 0.21 })
  assert.deepEqual(songTempo(clips, B, 120, 0.5), { bpm: 174, offsetSec: 0.21 })
  assert.deepEqual(songTempo(clips, A, 120, 0.5), { bpm: 120, offsetSec: 0.5 }, 'the other song is untouched')
  // Every clip of a song carries the tempo, so splitting or deleting one of them loses nothing
  clips = withSongTempo(clips, A, { bpm: 92, offsetSec: 1 })
  assert.deepEqual(clips.filter((c) => c.src === A).map((c) => c.bpm), [92, 92])
  assert.deepEqual(songTempo(clips.slice(1), A, 120, 0), { bpm: 92, offsetSec: 1 })
  // Taking it away again
  clips = withSongTempo(clips, A, null)
  assert.ok(!('bpm' in clips[0]) && !('bpmOffsetSec' in clips[0]))
  assert.deepEqual(songTempo(clips, A, 120, 0.5), { bpm: 120, offsetSec: 0.5 })
})

test('song tempo survives the project file, and nonsense is dropped', () => {
  const back = normalizeMusicClips(JSON.parse(JSON.stringify([clip('a', A, 0, { bpm: 128.5, bpmOffsetSec: 0.3 }), { ...clip('b', B, 300), bpm: 9999, bpmOffsetSec: 'x' }, { ...clip('c', B, 600), bpm: 'fast' }])))
  assert.equal(back[0].bpm, 128.5)
  assert.equal(back[0].bpmOffsetSec, 0.3)
  assert.ok(!('bpm' in back[1]) && !('bpm' in back[2]), 'out-of-range and non-number tempos are not kept')
})
