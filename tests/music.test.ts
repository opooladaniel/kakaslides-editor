import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { useEditorStore } from '../src/renderer/src/store/useEditorStore'
import {
  MAX_MUSIC_CLIP_FRAMES,
  MusicClip,
  clipBeatsOnTimeline,
  clipFadeCurves,
  clipFadeGain,
  clipMixWindow,
  crossfadeMusicClip,
  crossfadeOverlap,
  endFadeGain,
  fitClipToFile,
  isValidMusicClip,
  legacyMusicClip,
  mergeBeats,
  musicClipName,
  musicClipsFromProject,
  normalizeMusicClips,
  packMusicRows,
  placeNewMusicClips,
  rescaleMusicClips,
  retimeMusicClip,
  sanitizeMusicClip,
  splitMusicClip
} from '../src/renderer/src/utils/musicClips'
import { setMusicFileSec } from '../src/renderer/src/utils/musicAnalysis'
import { mixHasAudio } from '../src/renderer/src/utils/sfxEngine'
import { PROJECT_VERSION, musicClipsForDisk, musicClipsFromDisk } from '../src/main/projectIo'

const mu = (p: string) => 'media://local?path=' + encodeURIComponent(p)
// A real absolute folder on this system (C:\\music on Windows, /music elsewhere), spelled the way the app spells paths
const MUSIC_DIR = path.resolve('/music')
const A = mu(path.join(MUSIC_DIR, 'a.mp3'))
const B = mu(path.join(MUSIC_DIR, 'b.mp3'))
const clip = (id: string, extra: Partial<MusicClip> = {}): MusicClip => ({ id, src: A, start: 0, offsetSec: 0, duration: 300, volume: 1, fadeIn: 0, fadeOut: 0, ...extra })
const st = () => useEditorStore.getState()
const near = (a: number, b: number, eps = 1e-6) => Math.abs(a - b) <= eps

function reset(): void {
  useEditorStore.setState({ fps: 30, isPlaying: false, playbackRate: 1, exporting: false, selectedIds: [], selectedLayerId: null })
  st().setSlides([{ id: 's0', preset: 'black', durationFrames: 900, text: 's0' }, { id: 's1', preset: 'black', durationFrames: 900, text: 's1' }], { resetHistory: true })
  st().setMusicClips([], { resetHistory: true })
  useEditorStore.setState({ past: [], future: [] })
  setMusicFileSec(A, undefined)
  setMusicFileSec(B, undefined)
}

/* ---------- loading and migration ---------- */

test('music clips from a file: junk is dropped, numbers are repaired, order is by start', () => {
  const out = normalizeMusicClips([
    null,
    'x',
    { id: 'web', src: 'https://tracker.example/a.mp3', start: 0, duration: 10 },
    { id: 'nosrc', start: 0, duration: 10 },
    { id: 'b', src: B, start: 200.4, offsetSec: -3, duration: 0, volume: 7, fadeIn: 99, fadeOut: 'x' },
    { id: 'a', src: A, start: 10, offsetSec: 1.5, duration: 100, volume: 0.5, fadeIn: 5, fadeOut: 20 },
    { id: 'a', src: A, start: -5, duration: Infinity }
  ])
  assert.equal(out.length, 3)
  assert.deepEqual(out[1], { id: 'a', src: A, start: 10, offsetSec: 1.5, duration: 100, volume: 0.5, fadeIn: 5, fadeOut: 20 })
  assert.deepEqual({ ...out[2] }, { id: 'b', src: B, start: 200, offsetSec: 0, duration: 1, volume: 1, fadeIn: 1, fadeOut: 0 })
  assert.equal(out[0].start, 0, 'a negative start becomes 0')
  assert.notEqual(out[0].id, 'a', 'a repeated id gets a new one')
  assert.ok(out.every(isValidMusicClip))
  assert.deepEqual(normalizeMusicClips('nope'), [])
})

test('migration: an older project with one music file opens as one clip that sounds the same', () => {
  const clips = musicClipsFromProject({ audioSrc: A, bgmStartSec: 12.5 })
  assert.deepEqual(clips, [{ id: 'music-1', src: A, start: 0, offsetSec: 12.5, duration: MAX_MUSIC_CLIP_FRAMES, volume: 1, fadeIn: 0, fadeOut: 0 }])
  assert.ok(isValidMusicClip(clips[0]))
  // Same maths as before clips: file time = skip + timeline time, for the whole video and for any range
  assert.deepEqual(clipMixWindow(clips[0], 30, 0, 60), { outAt: 0, fileAt: 12.5, dur: 60 })
  assert.deepEqual(clipMixWindow(clips[0], 30, 20, 4), { outAt: 0, fileAt: 32.5, dur: 4 })
  assert.deepEqual(clipFadeCurves(clips[0], 30, 0, 60), [], 'no fades of its own (the end-of-video fade is separate)')
  assert.equal(clipFadeGain(clips[0], 0), 1)
  // ...and it runs to the end of the file once the file's length is known (a 3-minute song, 12.5 s skipped)
  assert.equal(fitClipToFile(clips[0], 180, 30).duration, Math.ceil(167.5 * 30))
})

test('migration: no music stays no music, bad skip values become 0, and saved clips win over old fields', () => {
  assert.deepEqual(musicClipsFromProject({ audioSrc: null, bgmStartSec: 3 }), [])
  assert.deepEqual(musicClipsFromProject({}), [])
  assert.equal(musicClipsFromProject({ audioSrc: A, bgmStartSec: 'x' })[0].offsetSec, 0)
  assert.equal(musicClipsFromProject({ audioSrc: A, bgmStartSec: -4 })[0].offsetSec, 0)
  assert.equal(musicClipsFromProject({ audioSrc: A })[0].offsetSec, 0)
  const saved = [clip('k', { src: B, start: 30 })]
  assert.deepEqual(musicClipsFromProject({ musicClips: saved, audioSrc: A, bgmStartSec: 9 }), saved)
  assert.deepEqual(musicClipsFromProject({ musicClips: [], audioSrc: A }), [], 'a project saved with no clips has no music')
})

test('project file: version 3, and clip files are saved as paths relative to the project', () => {
  assert.equal(PROJECT_VERSION, 3)
  const dir = path.resolve('/projects/novel')
  const inside = mu(path.join(dir, 'music', 'opening theme.mp3'))
  const outside = mu(path.resolve('/elsewhere/ending.wav'))
  const clips = [clip('a', { src: inside, fadeOut: 12 }), clip('b', { src: outside, start: 280, fadeIn: 12, offsetSec: 4.25, volume: 0.6 })]
  const disk = musicClipsForDisk(clips, dir) as MusicClip[]
  assert.equal(disk[0].src, 'music/opening theme.mp3')
  assert.equal(disk[1].src, path.resolve('/elsewhere/ending.wav').replace(/\\/g, '/'))
  // save -> JSON -> reopen gives back exactly the same clips
  const back = normalizeMusicClips(musicClipsFromDisk(JSON.parse(JSON.stringify(disk)), dir))
  assert.deepEqual(back, clips)
  assert.equal(musicClipsFromDisk(undefined, dir), undefined, 'older files have no clip list')
})

test('the mix knows there is music from clips or from the older single-file options', () => {
  const slides = [{ id: 's', preset: 'black' as const, durationFrames: 30, text: '' }]
  const base = { sfxEnabled: false, sfxVolume: 0, bgmVolume: 1 }
  assert.equal(mixHasAudio(slides, base), false)
  assert.equal(mixHasAudio(slides, { ...base, musicClips: [clip('a')] }), true)
  assert.equal(mixHasAudio(slides, { ...base, audioSrc: A }), true)
  assert.equal(mixHasAudio(slides, { ...base, musicClips: [], audioSrc: A }), false, 'an explicit empty clip list means no music')
})

/* ---------- clip maths ---------- */

test('a clip never plays past the end of its file', () => {
  const c = clip('a', { offsetSec: 2, duration: 5000, fadeOut: 400 })
  const fit = fitClipToFile(c, 10, 30) // 8 s left = 240 frames
  assert.equal(fit.duration, 240)
  assert.equal(fit.fadeOut, 240, 'fades shrink with the clip')
  assert.equal(fitClipToFile(c, undefined, 30), c, 'unknown length: left alone')
  assert.equal(fitClipToFile(clip('b', { duration: 100 }), 10, 30).duration, 100)
  assert.equal(fitClipToFile(clip('c', { offsetSec: 50 }), 10, 30).duration, 1, 'offset past the end: one silent frame, never zero')
})

test('fades are equal power: silent at the ends, full in the middle, steady across a crossfade', () => {
  const a = clip('a', { duration: 300, fadeIn: 30, fadeOut: 60 })
  assert.equal(clipFadeGain(a, 0), 0)
  assert.ok(near(clipFadeGain(a, 15), Math.SQRT1_2))
  assert.equal(clipFadeGain(a, 30), 1)
  assert.equal(clipFadeGain(a, 239), 1)
  assert.ok(near(clipFadeGain(a, 270), Math.SQRT1_2))
  assert.ok(clipFadeGain(a, 299.99) < 0.01)
  assert.equal(clipFadeGain(a, 300), 0, 'nothing after the clip')
  assert.equal(clipFadeGain(a, -1), 0, 'nothing before it')
  // A crossfade: a fades out over the same 60 frames b fades in; the power stays 1 all the way
  const b = clip('b', { start: 240, fadeIn: 60 })
  for (let f = 240; f < 300; f += 7) assert.ok(near(clipFadeGain(a, f) ** 2 + clipFadeGain(b, f) ** 2, 1, 1e-9), `frame ${f}`)
})

test('the end-of-video fade covers the last 0.75 s (a third of a very short video)', () => {
  assert.equal(endFadeGain(5, 10), 1)
  assert.equal(endFadeGain(9.25, 10), 1)
  assert.ok(near(endFadeGain(9.625, 10), 0.5))
  assert.equal(endFadeGain(10, 10), 0)
  assert.ok(near(endFadeGain(0.8, 0.9), 1 / 3))
})

test('moving and trimming: edges stop at the ends of the file', () => {
  // 10 s file at 30 fps; the clip plays seconds 2..6 of it at frames 100..220
  const c = clip('a', { start: 100, offsetSec: 2, duration: 120, fadeIn: 30, fadeOut: 100 })
  assert.deepEqual(retimeMusicClip(c, 40, 120, 'move', 30, 10), { ...c, start: 40 })
  assert.equal(retimeMusicClip(c, -50, 120, 'move', 30, 10).start, 0)
  // Left edge to the right: starts later, skips more of the song, ends where it did
  const l = retimeMusicClip(c, 130, 0, 'trim-start', 30, 10)
  assert.deepEqual([l.start, l.duration, l.offsetSec], [130, 90, 3])
  assert.equal(l.fadeOut, 90, 'a fade longer than the trimmed clip shrinks to it')
  // Left edge to the left: stops at the first sample of the file (2 s = 60 frames earlier)
  const l2 = retimeMusicClip(c, 0, 0, 'trim-start', 30, 10)
  assert.deepEqual([l2.start, l2.duration, l2.offsetSec], [40, 180, 0])
  assert.equal(retimeMusicClip(c, 500, 0, 'trim-start', 30, 10).duration, 1, 'at least one frame stays')
  // Right edge: stops at the end of the file (8 s after the offset = 240 frames)
  assert.equal(retimeMusicClip(c, 100, 999, 'trim-end', 30, 10).duration, 240)
  assert.equal(retimeMusicClip(c, 100, 50, 'trim-end', 30, 10).duration, 50)
  assert.equal(retimeMusicClip(c, 100, 50, 'trim-end', 30, 10).fadeOut, 50)
  assert.equal(retimeMusicClip(c, 100, -9, 'trim-end', 30, 10).duration, 1)
  assert.equal(retimeMusicClip(c, 100, 999, 'trim-end', 30).duration, 999, 'file length not known yet: no limit')
  assert.equal(retimeMusicClip(c, 100, 120, 'trim-end', 30, 10), c, 'no change gives back the same clip')
})

test('splitting: two clips that play the same audio, seamless at the cut', () => {
  const c = clip('a', { start: 60, offsetSec: 1, duration: 240, volume: 0.7, fadeIn: 30, fadeOut: 45 })
  const halves = splitMusicClip(c, 150, 30, 'new')
  assert.ok(halves)
  const [x, y] = halves
  assert.deepEqual(x, { ...c, duration: 90, fadeOut: 0 })
  assert.deepEqual(y, { ...c, id: 'new', start: 150, offsetSec: 4, duration: 150, fadeIn: 0 })
  // every frame plays the same file second as before the split
  for (const f of [60, 149, 150, 299]) {
    const part = f < 150 ? x : y
    assert.ok(near(part.offsetSec + (f - part.start) / 30, c.offsetSec + (f - c.start) / 30, 1e-9))
  }
  assert.equal(splitMusicClip(c, 60, 30, 'n'), null, 'not at the first frame')
  assert.equal(splitMusicClip(c, 300, 30, 'n'), null, 'not after the end')
  assert.equal(splitMusicClip(c, 10, 30, 'n'), null)
  const short = splitMusicClip(clip('s', { duration: 40, fadeIn: 30, fadeOut: 30 }), 10, 30, 'n')
  assert.deepEqual([short?.[0].fadeIn, short?.[1].fadeOut], [10, 30], 'fades never end up longer than a piece')
})

test('crossfade: the earlier clip fades out and the later one fades in over exactly the overlap', () => {
  const a = clip('a', { start: 0, duration: 300 })
  const b = clip('b', { src: B, start: 240, duration: 300 })
  const c = clip('c', { src: B, start: 500, duration: 200 })
  assert.equal(crossfadeOverlap(a, b)?.frames, 60)
  assert.equal(crossfadeOverlap(b, a)?.frames, 60)
  assert.equal(crossfadeOverlap(a, c), null, 'no overlap')
  assert.equal(crossfadeOverlap(a, clip('in', { start: 100, duration: 50 })), null, 'a clip inside another is not a crossfade')
  assert.equal(crossfadeOverlap(a, clip('same', { start: 0, duration: 400 })), null)
  const one = crossfadeMusicClip([a, b, c], 'a')
  assert.equal(one.count, 1)
  assert.deepEqual(one.clips.map((x) => [x.fadeIn, x.fadeOut]), [[0, 60], [60, 0], [0, 0]])
  // The middle clip blends into both neighbours at once
  const both = crossfadeMusicClip([a, b, c], 'b')
  assert.equal(both.count, 2)
  assert.deepEqual(both.clips.map((x) => [x.fadeIn, x.fadeOut]), [[0, 60], [60, 40], [40, 0]])
  assert.equal(crossfadeMusicClip([a, c], 'a').count, 0)
  assert.equal(crossfadeMusicClip([a, b], 'nope').count, 0)
})

test('the first songs start with the video; later ones go at the playhead or after the last clip', () => {
  let n = 0
  const id = () => `n${++n}`
  const files = [{ src: A, fileSec: 10 }, { src: B, fileSec: 2.51 }]
  const first = placeNewMusicClips([], files, 45, 30, id)
  assert.deepEqual(first.map((c) => [c.id, c.src, c.start, c.duration]), [['n1', A, 0, 300], ['n2', B, 300, 76]])
  assert.ok(first.every((c) => c.volume === 1 && c.offsetSec === 0 && c.fadeIn === 0 && c.fadeOut === 0))
  // Playhead inside or before existing music: after the last clip, so nothing overlaps by accident
  assert.equal(placeNewMusicClips(first, [files[0]], 100, 30, id)[0].start, 376)
  // Playhead past all the music: at the playhead
  assert.equal(placeNewMusicClips(first, [files[0]], 600, 30, id)[0].start, 600)
})

test('overlapping clips get their own rows on the lane', () => {
  const rows = packMusicRows([clip('a', { start: 0, duration: 50 }), clip('b', { start: 20, duration: 50 }), clip('c', { start: 60, duration: 10 })])
  assert.deepEqual([rows.get('a'), rows.get('b'), rows.get('c')], [0, 1, 0])
})

test('beats: each clip puts the beats of its part of the song where it sits', () => {
  const fileBeats = [0, 15, 30, 45, 60, 75, 90, 105]
  // Old single-track behaviour (start 0, skip 1 s): beats shift left by the skip, the one at 0 is dropped
  assert.deepEqual(clipBeatsOnTimeline(legacyMusicClip(A, 1), fileBeats, 30), [15, 30, 45, 60, 75])
  // A clip at frame 200 playing file seconds 1..3
  assert.deepEqual(clipBeatsOnTimeline(clip('a', { start: 200, offsetSec: 1, duration: 60 }), fileBeats, 30), [200, 215, 230, 245])
  assert.deepEqual(mergeBeats([[5, 20, 40], [20, 30]]), [5, 20, 30, 40])
})

test('a frame-rate change keeps every clip as long in seconds', () => {
  const c = clip('a', { start: 90, duration: 300, fadeIn: 15, fadeOut: 30 })
  // "keep timing": everything doubles, so it starts at the same second too
  assert.deepEqual(rescaleMusicClips([c], 2, true)[0], { ...c, start: 180, duration: 600, fadeIn: 30, fadeOut: 60 })
  // frames kept: the clip stays on its frame (next to its slide) but still lasts 10 s
  assert.deepEqual(rescaleMusicClips([c], 2, false)[0], { ...c, start: 90, duration: 600, fadeIn: 30, fadeOut: 60 })
  assert.equal(rescaleMusicClips([legacyMusicClip(A)], 2, true)[0].duration, MAX_MUSIC_CLIP_FRAMES)
  assert.ok(rescaleMusicClips([clip('t', { duration: 1, fadeIn: 1 })], 0.4, true).every(isValidMusicClip))
})

test('export: only the part of a clip inside the range is mixed, from the right place in its file', () => {
  const c = clip('a', { start: 90, offsetSec: 5, duration: 150 }) // timeline 3 s .. 8 s
  assert.deepEqual(clipMixWindow(c, 30, 0, 20), { outAt: 3, fileAt: 5, dur: 5 })
  assert.deepEqual(clipMixWindow(c, 30, 4, 2), { outAt: 0, fileAt: 6, dur: 2 }, 'a range inside the clip')
  assert.deepEqual(clipMixWindow(c, 30, 7, 10), { outAt: 0, fileAt: 9, dur: 1 }, 'a range that starts inside it')
  assert.deepEqual(clipMixWindow(c, 30, 1, 3), { outAt: 2, fileAt: 5, dur: 1 }, 'a range that ends inside it')
  assert.equal(clipMixWindow(c, 30, 8, 5), null, 'a range after the clip: not decoded at all')
  assert.equal(clipMixWindow(c, 30, 0, 3), null, 'a range before it')
})

test('export: fade curves follow the clip, cut to the range', () => {
  const c = clip('a', { start: 30, duration: 300, fadeIn: 30, fadeOut: 60 }) // 1 s .. 11 s, fades 1 s in, 2 s out
  const whole = clipFadeCurves(c, 30, 0, 20)
  assert.equal(whole.length, 2)
  assert.ok(near(whole[0].at, 1) && near(whole[0].dur, 1))
  assert.equal(whole[0].values[0], 0)
  assert.ok(near(whole[0].values[whole[0].values.length - 1], 1))
  assert.ok(near(whole[1].at, 9) && near(whole[1].dur, 2))
  assert.equal(whole[1].values[0], 1)
  assert.equal(whole[1].values[whole[1].values.length - 1], 0)
  for (let i = 1; i < whole[1].values.length; i++) assert.ok(whole[1].values[i] <= whole[1].values[i - 1], 'fade out only goes down')
  // A range that starts half-way through the fade in starts at that level, at time 0
  const mid = clipFadeCurves(c, 30, 1.5, 3)
  assert.equal(mid.length, 1)
  assert.ok(near(mid[0].at, 0) && near(mid[0].dur, 0.5))
  assert.ok(near(mid[0].values[0], Math.SQRT1_2, 1e-6))
  assert.deepEqual(clipFadeCurves(c, 30, 3, 4), [], 'no fade inside this range')
  assert.deepEqual(clipFadeCurves(c, 30, 12, 4), [], 'clip not in this range')
  // Fades that meet or overlap become one curve (two automations may not overlap)
  const tight = clipFadeCurves(clip('t', { duration: 60, fadeIn: 40, fadeOut: 40 }), 30, 0, 5)
  assert.equal(tight.length, 1)
  assert.ok(near(tight[0].dur, 2))
  assert.ok(tight[0].values.every((v) => v >= 0 && v <= 1))
})

test('clip names come from the file', () => {
  assert.equal(musicClipName({ src: mu('C:\\Music\\My Song (final).mp3') }), 'My Song (final).mp3')
  assert.equal(musicClipName({ src: mu('/home/me/op.wav') }), 'op.wav')
})

/* ---------- the store ---------- */

test('store: add, move, trim, change, split, crossfade and delete are each one undo step', () => {
  reset()
  setMusicFileSec(A, 10)
  setMusicFileSec(B, 10)
  const [a, b] = placeNewMusicClips([], [{ src: A, fileSec: 10 }, { src: B, fileSec: 10 }], 0, 30, (() => { let n = 0; return () => `c${++n}` })())
  st().addMusicClips([a, b])
  assert.deepEqual(st().musicClips.map((c) => [c.id, c.start, c.duration]), [['c1', 0, 300], ['c2', 300, 300]])
  assert.equal(st().selectedMusicId, 'c1')
  const steps = st().past.length

  // A drag is one step however many moves it takes
  for (const s of [290, 280, 270, 240]) st().retimeMusicClip('c2', s, 300, 'move', 'g:music-time:c2:1')
  assert.equal(st().musicClips[1].start, 240)
  assert.equal(st().past.length, steps + 1)
  assert.equal(st().crossfadeMusicClip('c2'), 1)
  assert.deepEqual(st().musicClips.map((c) => [c.fadeIn, c.fadeOut]), [[0, 60], [60, 0]])
  st().retimeMusicClip('c2', 240, 9999, 'trim-end')
  assert.equal(st().musicClips[1].duration, 300, 'the right edge stops at the end of the file')
  st().retimeMusicClip('c2', 240, 200, 'trim-end')
  st().updateMusicClip('c2', { volume: 0.4, offsetSec: 1 })
  assert.deepEqual([st().musicClips[1].volume, st().musicClips[1].offsetSec, st().musicClips[1].duration], [0.4, 1, 200])
  st().setCurrentFrame(120)
  assert.equal(st().splitMusicClipAtPlayhead('c1'), true)
  assert.deepEqual(st().musicClips.map((c) => [c.start, c.duration, c.offsetSec, c.fadeIn, c.fadeOut]), [[0, 120, 0, 0, 0], [120, 180, 4, 0, 60], [240, 200, 1, 60, 0]])
  assert.equal(st().selectedMusicId, st().musicClips[1].id, 'the second half is selected')
  assert.equal(st().splitMusicClipAtPlayhead('c2'), false, 'the playhead is not inside that clip')
  st().deleteMusicClip('c1')
  assert.equal(st().musicClips.length, 2)

  st().undo() // delete
  assert.equal(st().musicClips.length, 3)
  st().undo() // split
  assert.equal(st().musicClips.length, 2)
  st().undo() // volume + offset
  assert.equal(st().musicClips[1].volume, 1)
  st().undo() // trim
  assert.equal(st().musicClips[1].duration, 300)
  st().undo() // crossfade
  assert.deepEqual(st().musicClips.map((c) => [c.fadeIn, c.fadeOut]), [[0, 0], [0, 0]])
  st().undo() // the whole drag
  assert.equal(st().musicClips[1].start, 300)
  st().undo() // add
  assert.equal(st().musicClips.length, 0)
  assert.equal(st().selectedMusicId, null)
  for (let i = 0; i < 7; i++) st().redo()
  assert.equal(st().musicClips.length, 2)
  assert.deepEqual(st().musicClips.map((c) => [c.start, c.duration]), [[120, 180], [240, 200]])
})

test('store: a clip from an older project is fitted to its file the first time it is edited', () => {
  reset()
  st().setAudioSrc(A)
  assert.deepEqual(st().musicClips, [legacyMusicClip(A)])
  setMusicFileSec(A, 20)
  st().setCurrentFrame(150)
  assert.equal(st().splitMusicClipAtPlayhead('music-1'), true)
  assert.deepEqual(st().musicClips.map((c) => [c.start, c.duration, c.offsetSec]), [[0, 150, 0], [150, 450, 5]])
  st().setAudioSrc(null)
  assert.deepEqual(st().musicClips, [])
  st().undo()
  assert.equal(st().musicClips.length, 2)
})

test('store: the offset cannot run past the end of the song', () => {
  reset()
  setMusicFileSec(A, 10)
  st().addMusicClips([clip('a', { duration: 300 })])
  st().updateMusicClip('a', { offsetSec: 4 })
  assert.deepEqual([st().musicClips[0].offsetSec, st().musicClips[0].duration], [4, 180], 'what is left of the song is 6 s')
  st().updateMusicClip('a', { offsetSec: 500 })
  assert.ok(st().musicClips[0].offsetSec < 10)
  assert.equal(st().musicClips[0].duration, 1)
})

test('store: replacing a clip\'s file keeps its place and settings, fitted to the new song', () => {
  reset()
  setMusicFileSec(A, 10)
  setMusicFileSec(B, 4)
  st().addMusicClips([clip('a', { start: 30, offsetSec: 1, duration: 240, volume: 0.5, fadeIn: 10, fadeOut: 200 })])
  st().replaceMusicClipFile('a', B)
  assert.deepEqual(st().musicClips[0], { id: 'a', src: B, start: 30, offsetSec: 1, duration: 90, volume: 0.5, fadeIn: 10, fadeOut: 90 })
  st().replaceMusicClipFile('a', 'https://example.com/x.mp3')
  assert.equal(st().musicClips[0].src, B, 'never a web address')
  st().undo()
  assert.equal(st().musicClips[0].src, A)
  assert.equal(st().musicClips[0].duration, 240)
})

test('store: clips are kept valid whatever asks for the change', () => {
  reset()
  useEditorStore.setState({
    musicClips: [
      { id: 'x', src: A, start: -40, offsetSec: NaN, duration: 0, volume: 9, fadeIn: 500, fadeOut: -3 },
      { id: 'y', src: B, start: 10.6, offsetSec: -1, duration: 20.2, volume: -1, fadeIn: 30, fadeOut: 30 }
    ]
  })
  assert.deepEqual(st().musicClips, [
    { id: 'x', src: A, start: 0, offsetSec: 0, duration: 1, volume: 1, fadeIn: 1, fadeOut: 0 },
    { id: 'y', src: B, start: 11, offsetSec: 0, duration: 20, volume: 0, fadeIn: 20, fadeOut: 20 }
  ])
  assert.ok(st().musicClips.every(isValidMusicClip))
  st().updateMusicClip('y', { fadeIn: 9999, fadeOut: -5, volume: 3 })
  assert.deepEqual([st().musicClips[1].fadeIn, st().musicClips[1].fadeOut, st().musicClips[1].volume], [20, 0, 1])
  st().retimeMusicClip('y', -100, 20, 'move')
  assert.equal(st().musicClips[0].start, 0)
  assert.equal(sanitizeMusicClip(st().musicClips[0]), st().musicClips[0], 'a valid clip is left untouched')
  // a selection that points at a removed clip is dropped
  st().selectMusicClip('y')
  useEditorStore.setState({ musicClips: [] })
  assert.equal(st().selectedMusicId, null)
})

test('store: selecting a slide or a layer lets go of the music clip, and Delete order follows', () => {
  reset()
  st().addMusicClips([clip('a')])
  assert.equal(st().selectedMusicId, 'a')
  st().selectSlide('s1')
  assert.equal(st().selectedMusicId, null)
  st().selectMusicClip('a')
  st().toggleSelect('s0')
  assert.equal(st().selectedMusicId, null)
  st().selectMusicClip('a')
  assert.deepEqual(st().selectedIds, [])
  st().deleteMusicClip('a')
  assert.equal(st().selectedMusicId, null)
})

test('store: changing the frame rate keeps the music in time, and undo brings both back', () => {
  reset()
  st().addMusicClips([clip('a', { start: 90, duration: 300, fadeOut: 30 })])
  st().setFps(60, true)
  assert.deepEqual([st().musicClips[0].start, st().musicClips[0].duration, st().musicClips[0].fadeOut], [180, 600, 60])
  st().undo()
  assert.deepEqual([st().fps, st().musicClips[0].start, st().musicClips[0].duration], [30, 90, 300])
  st().setFps(60, false)
  assert.deepEqual([st().musicClips[0].start, st().musicClips[0].duration], [90, 600])
  st().setFps(30, false)
  assert.deepEqual([st().musicClips[0].start, st().musicClips[0].duration], [90, 300])
})

test('store: a project keeps its clips exactly through save and reopen', () => {
  reset()
  setMusicFileSec(A, 10)
  st().addMusicClips([clip('a', { fadeIn: 7, volume: 0.35 }), clip('b', { src: B, start: 250, offsetSec: 1.2345, duration: 77, fadeIn: 50, fadeOut: 3 })])
  st().crossfadeMusicClip('a')
  const before = st().musicClips
  const disk = JSON.parse(JSON.stringify(musicClipsForDisk(before, MUSIC_DIR)))
  assert.equal(disk[0].src, 'a.mp3')
  st().setMusicClips(musicClipsFromProject({ musicClips: musicClipsFromDisk(disk, MUSIC_DIR) }), { resetHistory: true })
  assert.deepEqual(st().musicClips, before)
})
